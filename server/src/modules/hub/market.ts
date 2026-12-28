import { and, desc, eq, gt, gte, ilike, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { farmerProfiles, listingReports, listings, marketPrices, users } from '../../db/schema';
import { AppError, badRequest, forbidden, notFound, tooMany } from '../../lib/core';
import { audit } from '../../lib/services';
import { PROVINCE_CODES } from '../../data/provinces';
import { notify } from './library';
import type { AppDeps } from '../../app';

const idParam = z.object({ id: z.string().uuid() });
const toMinor = (v: number, c: 'KHR' | 'USD') => (c === 'USD' ? Math.round(v * 100) : Math.round(v));
const fromMinor = (v: number | null, c: 'KHR' | 'USD') => (v == null ? null : c === 'USD' ? v / 100 : v);

export const REPORTS_TO_HIDE = 3;          // reports that send a live listing back to moderation
export const LISTINGS_PER_DAY = 5;         // anti-spam
export const LISTING_DAYS = 30;            // listings expire automatically

const listingBody = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().max(2000).nullish(),
  quantity: z.number().positive().max(10_000_000),
  unit: z.enum(['kg', 'tonne', 'head', 'piece', 'bunch', 'sack']),
  price: z.number().positive().max(10_000_000_000).nullish(),
  currency: z.enum(['KHR', 'USD']).default('KHR'),
  provinceCode: z.enum(PROVINCE_CODES).optional(),
  district: z.string().trim().max(80).nullish(),
  showPhone: z.boolean().default(false),
});
const priceBody = z.object({
  product: z.string().trim().min(2).max(80), productKm: z.string().trim().min(1).max(120), productEn: z.string().trim().max(120).nullish(),
  market: z.string().trim().min(2).max(120), provinceCode: z.enum(PROVINCE_CODES).nullish(),
  unit: z.enum(['kg', 'tonne', 'head']), price: z.number().positive().max(10_000_000_000), currency: z.enum(['KHR', 'USD']).default('KHR'),
  observedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  source: z.string().trim().min(3).max(200), sourceKind: z.enum(['official', 'market_survey', 'other']), sourceUrl: z.string().url().max(500).nullish(),
});

export async function marketRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db, requireAuth } = deps;
  const uid = (r: { auth: { userId: string } | null }) => r.auth!.userId;
  const presentListing = (l: typeof listings.$inferSelect) => { const { priceMinor, ...rest } = l; return { ...rest, price: fromMinor(priceMinor, l.currency) }; };

  /* ---------------- Prices (staff-entered, always with source and date) ---------------- */
  app.get('/market/prices', { preHandler: requireAuth('self:read') }, async (req) => {
    const { province } = z.object({ province: z.enum(PROVINCE_CODES).optional() }).parse(req.query);
    // Latest record per product+market.
    const rows = await db.execute(sql`
      select distinct on (product, market) id, product, product_km as "productKm", product_en as "productEn", market, province_code as "provinceCode",
        unit, price_minor as "priceMinor", currency, observed_on as "observedOn", source, source_kind as "sourceKind", source_url as "sourceUrl", is_demo as "isDemo"
      from market_prices ${province ? sql`where province_code = ${province} or province_code is null` : sql``}
      order by product, market, observed_on desc, created_at desc`);
    const list = ((rows as unknown as { rows?: unknown[] }).rows ?? (rows as unknown as unknown[])) as { priceMinor: number; currency: 'KHR' | 'USD'; [k: string]: unknown }[];
    return { prices: list.map(({ priceMinor, ...r }) => ({ ...r, price: fromMinor(Number(priceMinor), r.currency) })) };
  });
  app.post('/admin/market/prices', { preHandler: requireAuth('knowledge:manage') }, async (req, reply) => {
    const { price, ...body } = priceBody.parse(req.body);
    const [row] = await db.insert(marketPrices).values({ ...body, priceMinor: toMinor(price, body.currency), createdBy: uid(req) }).returning();
    await audit(db, { actorId: uid(req), action: 'price.recorded', targetType: 'market_price', targetId: row.id, metadata: { product: body.product, source: body.source } });
    reply.code(201);
    return { price: row };
  });
  app.get('/admin/market/prices', { preHandler: requireAuth('knowledge:manage') }, async () => ({
    prices: (await db.select().from(marketPrices).orderBy(desc(marketPrices.observedOn), desc(marketPrices.createdAt)).limit(300))
      .map(({ priceMinor, ...r }) => ({ ...r, price: fromMinor(priceMinor, r.currency) })),
  }));
  app.patch('/admin/market/prices/:id', { preHandler: requireAuth('knowledge:manage') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { price, ...body } = priceBody.partial().parse(req.body);
    const [cur] = await db.select().from(marketPrices).where(eq(marketPrices.id, id)).limit(1);
    if (!cur) throw notFound();
    const currency = body.currency ?? cur.currency;
    const amount = price ?? (fromMinor(cur.priceMinor, cur.currency) as number);
    const [row] = await db.update(marketPrices).set({ ...body, priceMinor: toMinor(amount, currency) }).where(eq(marketPrices.id, id)).returning();
    await audit(db, { actorId: uid(req), action: 'price.edited', targetType: 'market_price', targetId: id, metadata: { product: row.product } });
    const { priceMinor: _m, ...rest } = row;
    return { price: { ...rest, price: amount } };
  });
  app.delete('/admin/market/prices/:id', { preHandler: requireAuth('knowledge:manage') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [row] = await db.delete(marketPrices).where(eq(marketPrices.id, id)).returning({ id: marketPrices.id });
    if (!row) throw notFound();
    await audit(db, { actorId: uid(req), action: 'price.deleted', targetType: 'market_price', targetId: id });
    return { ok: true };
  });

  /* ---------------- Listings ---------------- */
  app.get('/market/listings', { preHandler: requireAuth('self:read') }, async (req) => {
    const q = z.object({ province: z.enum(PROVINCE_CODES).optional(), q: z.string().trim().max(80).optional() }).parse(req.query);
    const conds: SQL[] = [eq(listings.status, 'active'), gt(listings.expiresAt, new Date())];
    if (q.province) conds.push(eq(listings.provinceCode, q.province));
    if (q.q) conds.push(ilike(listings.title, `%${q.q}%`));
    const rows = await db.select({ l: listings, sellerName: users.displayName, sellerPhone: users.phone })
      .from(listings).innerJoin(users, eq(users.id, listings.sellerId)).where(and(...conds)).orderBy(desc(listings.createdAt)).limit(100);
    // A seller's phone is shown only if they chose to show it.
    return { listings: rows.map(({ l, sellerName, sellerPhone }) => ({ ...presentListing(l), sellerName, sellerPhone: l.showPhone ? sellerPhone : null, mine: l.sellerId === uid(req) })) };
  });
  app.get('/market/listings/mine', { preHandler: requireAuth('self:read') }, async (req) => ({
    listings: (await db.select().from(listings).where(eq(listings.sellerId, uid(req))).orderBy(desc(listings.createdAt))).map(presentListing),
  }));
  app.post('/market/listings', { preHandler: requireAuth('self:write'), config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (req, reply) => {
    const { price, ...body } = listingBody.parse(req.body);
    const sellerId = uid(req);
    const [{ n }] = await db.select({ n: sql<string>`count(*)` }).from(listings).where(and(eq(listings.sellerId, sellerId), gte(listings.createdAt, new Date(Date.now() - 86_400_000))));
    if (Number(n) >= LISTINGS_PER_DAY) throw tooMany('listing_daily_limit');
    let province = body.provinceCode;
    if (!province) province = ((await db.select({ p: farmerProfiles.provinceCode }).from(farmerProfiles).where(eq(farmerProfiles.userId, sellerId)).limit(1))[0]?.p ?? undefined) as typeof province;
    if (!province) throw badRequest('location_required');
    const [l] = await db.insert(listings).values({
      ...body, provinceCode: province, sellerId, priceMinor: price != null ? toMinor(price, body.currency) : null,
      status: 'pending', expiresAt: new Date(Date.now() + LISTING_DAYS * 86_400_000),
    }).returning();
    reply.code(201);
    return { listing: presentListing(l) };
  });
  app.patch('/market/listings/:id', { preHandler: requireAuth('self:write') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { status } = z.object({ status: z.enum(['sold', 'removed']) }).parse(req.body);
    const [l] = await db.update(listings).set({ status, updatedAt: new Date() }).where(and(eq(listings.id, id), eq(listings.sellerId, uid(req)))).returning();
    if (!l) throw notFound();
    return { listing: presentListing(l) };
  });
  app.post('/market/listings/:id/report', { preHandler: requireAuth('self:write') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const body = z.object({ reason: z.enum(['fraud', 'wrong_price', 'prohibited', 'duplicate', 'other']), details: z.string().trim().max(1000).nullish() }).parse(req.body);
    const [l] = await db.select().from(listings).where(eq(listings.id, id)).limit(1);
    if (!l || l.status !== 'active') throw notFound();
    if (l.sellerId === uid(req)) throw forbidden('cannot_report_own');
    const inserted = await db.insert(listingReports).values({ listingId: id, reporterId: uid(req), ...body }).onConflictDoNothing().returning();
    if (!inserted.length) throw new AppError(409, 'already_reported');
    const count = l.reportCount + 1;
    // Several independent reports pull the listing out of view until a moderator looks at it.
    await db.update(listings).set({ reportCount: count, ...(count >= REPORTS_TO_HIDE ? { status: 'pending' as const } : {}), updatedAt: new Date() }).where(eq(listings.id, id));
    reply.code(201);
    return { ok: true, hidden: count >= REPORTS_TO_HIDE };
  });

  /* ---------------- Moderation ---------------- */
  const moderate = requireAuth('content:moderate');
  app.get('/admin/market/listings', { preHandler: moderate }, async (req) => {
    const { status } = z.object({ status: z.enum(['pending', 'active', 'rejected', 'sold', 'removed']).default('pending') }).parse(req.query);
    const rows = await db.select({ l: listings, sellerName: users.displayName }).from(listings).innerJoin(users, eq(users.id, listings.sellerId))
      .where(eq(listings.status, status)).orderBy(desc(listings.reportCount), desc(listings.createdAt)).limit(200);
    const reports = await db.select().from(listingReports).where(eq(listingReports.resolved, false));
    return { listings: rows.map(({ l, sellerName }) => ({ ...presentListing(l), sellerName, reports: reports.filter((r) => r.listingId === l.id).map((r) => ({ reason: r.reason, details: r.details })) })) };
  });
  app.post('/admin/market/listings/:id/moderate', { preHandler: moderate }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { decision, note } = z.object({ decision: z.enum(['approve', 'reject']), note: z.string().trim().max(500).nullish() }).parse(req.body);
    if (decision === 'reject' && !note) throw badRequest('note_required', 'Explain the rejection to the seller');
    const [l] = await db.update(listings).set({ status: decision === 'approve' ? 'active' : 'rejected', moderatedBy: uid(req), moderationNote: note ?? null, updatedAt: new Date() })
      .where(eq(listings.id, id)).returning();
    if (!l) throw notFound();
    await db.update(listingReports).set({ resolved: true }).where(eq(listingReports.listingId, id));
    await audit(db, { actorId: uid(req), action: `listing.${decision === 'approve' ? 'approved' : 'rejected'}`, targetType: 'listing', targetId: id, metadata: { note } });
    await notify(db, l.sellerId, 'market', 'listing_moderated', decision === 'approve' ? 'notif.listingApproved' : 'notif.listingRejected', { title: l.title, note: note ?? '' }, '/market?tab=mine');
    return { listing: presentListing(l) };
  });
}
