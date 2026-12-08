import { and, asc, desc, eq, gte, lte, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import {
  animalEventTypeEnum, animalEvents, animalGroups, cropCycles, plots, speciesEnum, transactions, txCategoryEnum,
} from '../../db/schema';
import type { Db } from '../../db/client';
import { badRequest, notFound } from '../../lib/core';
import type { AppDeps } from '../../app';

const text = (max: number) => z.string().trim().min(1).max(max);
const optText = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const idParam = z.object({ id: z.string().uuid() });
const area = z.number().min(0).max(100_000).nullish();

/* ---------------- Validation schemas ---------------- */
const plotBody = z.object({ name: text(80), areaHa: area, soilType: optText(60), notes: optText(1000) });
const cycleBody = z.object({
  plotId: z.string().uuid().nullish(),
  crop: text(60),
  variety: optText(80),
  areaHa: area,
  status: z.enum(['planned', 'growing', 'harvested', 'failed']).default('growing'),
  plantedOn: isoDate.nullish(),
  expectedHarvestOn: isoDate.nullish(),
  harvestedOn: isoDate.nullish(),
  yieldKg: z.number().min(0).max(100_000_000).nullish(),
  notes: optText(2000),
}).refine((c) => !c.plantedOn || !c.expectedHarvestOn || c.expectedHarvestOn >= c.plantedOn, { message: 'Harvest date is before planting', path: ['expectedHarvestOn'] });
const groupBody = z.object({
  species: z.enum(speciesEnum.enumValues),
  name: text(80),
  breed: optText(80),
  headCount: z.number().int().min(0).max(10_000_000),
  pondAreaM2: z.number().min(0).max(10_000_000).nullish(),
  startedOn: isoDate.nullish(),
  active: z.boolean().optional(),
  notes: optText(2000),
});
const eventBody = z.object({
  type: z.enum(animalEventTypeEnum.enumValues),
  eventDate: isoDate,
  count: z.number().int().min(1).max(10_000_000).nullish(),
  quantity: z.number().min(0).max(10_000_000).nullish(),
  details: optText(2000),
});
const INCOME = ['harvest_sale', 'livestock_sale', 'other_income'] as const;
const txBody = z.object({
  kind: z.enum(['income', 'expense']),
  category: z.enum(txCategoryEnum.enumValues),
  amount: z.number().positive().max(10_000_000_000), // in riel or dollars as typed by the farmer
  currency: z.enum(['KHR', 'USD']).default('KHR'),
  occurredOn: isoDate,
  cropCycleId: z.string().uuid().nullish(),
  animalGroupId: z.string().uuid().nullish(),
  note: optText(500),
}).refine((t) => (t.kind === 'income') === (INCOME as readonly string[]).includes(t.category), { message: 'Category does not match income/expense', path: ['category'] });
const rangeQuery = z.object({ from: isoDate.optional(), to: isoDate.optional(), cropCycleId: z.string().uuid().optional() });

/** Events that change the number of animals in a group. */
export const COUNT_EFFECT: Partial<Record<(typeof animalEventTypeEnum.enumValues)[number], 1 | -1>> = {
  birth: 1, purchase: 1, mortality: -1, sale: -1,
};

/** Riel are whole numbers; dollars are stored as cents. */
export const toMinor = (amount: number, currency: 'KHR' | 'USD') => (currency === 'USD' ? Math.round(amount * 100) : Math.round(amount));
export const fromMinor = (minor: number, currency: 'KHR' | 'USD') => (currency === 'USD' ? minor / 100 : minor);

/** Protects spreadsheet users from formula injection and escapes CSV syntax. */
export function csvCell(v: unknown): string {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function assertOwned(db: Db, table: typeof plots | typeof cropCycles | typeof animalGroups, id: string | null | undefined, userId: string) {
  if (!id) return;
  const [row] = await db.select({ id: table.id }).from(table).where(and(eq(table.id, id), eq(table.userId, userId))).limit(1);
  if (!row) throw badRequest('invalid_reference', 'Linked record not found');
}

export async function farmRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db, requireAuth } = deps;
  const read = requireAuth('self:read');
  const write = requireAuth('self:write');
  const uid = (req: { auth: { userId: string } | null }) => req.auth!.userId;

  /* ---------------- Plots ---------------- */
  app.get('/plots', { preHandler: read }, async (req) => ({ plots: await db.select().from(plots).where(eq(plots.userId, uid(req))).orderBy(asc(plots.name)) }));
  app.post('/plots', { preHandler: write }, async (req, reply) => {
    const [plot] = await db.insert(plots).values({ ...plotBody.parse(req.body), userId: uid(req) }).returning();
    reply.code(201);
    return { plot };
  });
  app.patch('/plots/:id', { preHandler: write }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [plot] = await db.update(plots).set({ ...plotBody.partial().parse(req.body), updatedAt: new Date() }).where(and(eq(plots.id, id), eq(plots.userId, uid(req)))).returning();
    if (!plot) throw notFound();
    return { plot };
  });
  app.delete('/plots/:id', { preHandler: write }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [row] = await db.delete(plots).where(and(eq(plots.id, id), eq(plots.userId, uid(req)))).returning({ id: plots.id });
    if (!row) throw notFound();
    return { ok: true };
  });

  /* ---------------- Crop cycles ---------------- */
  app.get('/crop-cycles', { preHandler: read }, async (req) => ({
    cycles: await db.select().from(cropCycles).where(eq(cropCycles.userId, uid(req)))
      .orderBy(sql`case ${cropCycles.status} when 'growing' then 0 when 'planned' then 1 else 2 end`, desc(cropCycles.plantedOn)),
  }));
  app.post('/crop-cycles', { preHandler: write }, async (req, reply) => {
    const body = cycleBody.parse(req.body);
    await assertOwned(db, plots, body.plotId, uid(req));
    const [cycle] = await db.insert(cropCycles).values({ ...body, userId: uid(req) }).returning();
    reply.code(201);
    return { cycle };
  });
  app.patch('/crop-cycles/:id', { preHandler: write }, async (req) => {
    const { id } = idParam.parse(req.params);
    const body = cycleBody.innerType().partial().parse(req.body);
    await assertOwned(db, plots, body.plotId, uid(req));
    if (body.status === 'harvested' && !body.harvestedOn) body.harvestedOn = new Date().toISOString().slice(0, 10);
    const [cycle] = await db.update(cropCycles).set({ ...body, updatedAt: new Date() }).where(and(eq(cropCycles.id, id), eq(cropCycles.userId, uid(req)))).returning();
    if (!cycle) throw notFound();
    return { cycle };
  });
  app.delete('/crop-cycles/:id', { preHandler: write }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [row] = await db.delete(cropCycles).where(and(eq(cropCycles.id, id), eq(cropCycles.userId, uid(req)))).returning({ id: cropCycles.id });
    if (!row) throw notFound();
    return { ok: true };
  });

  /* ---------------- Animal groups & events ---------------- */
  app.get('/animal-groups', { preHandler: read }, async (req) => ({
    groups: await db.select().from(animalGroups).where(eq(animalGroups.userId, uid(req))).orderBy(desc(animalGroups.active), asc(animalGroups.name)),
  }));
  app.post('/animal-groups', { preHandler: write }, async (req, reply) => {
    const [group] = await db.insert(animalGroups).values({ ...groupBody.parse(req.body), userId: uid(req) }).returning();
    reply.code(201);
    return { group };
  });
  app.patch('/animal-groups/:id', { preHandler: write }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [group] = await db.update(animalGroups).set({ ...groupBody.partial().parse(req.body), updatedAt: new Date() })
      .where(and(eq(animalGroups.id, id), eq(animalGroups.userId, uid(req)))).returning();
    if (!group) throw notFound();
    return { group };
  });
  app.delete('/animal-groups/:id', { preHandler: write }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [row] = await db.delete(animalGroups).where(and(eq(animalGroups.id, id), eq(animalGroups.userId, uid(req)))).returning({ id: animalGroups.id });
    if (!row) throw notFound();
    return { ok: true };
  });

  app.get('/animal-groups/:id/events', { preHandler: read }, async (req) => {
    const { id } = idParam.parse(req.params);
    await assertOwned(db, animalGroups, id, uid(req)).catch(() => { throw notFound(); });
    return { events: await db.select().from(animalEvents).where(and(eq(animalEvents.groupId, id), eq(animalEvents.userId, uid(req)))).orderBy(desc(animalEvents.eventDate), desc(animalEvents.createdAt)) };
  });

  /** Records an event; births/purchases add to the head count, deaths/sales subtract — atomically. */
  app.post('/animal-groups/:id/events', { preHandler: write }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const body = eventBody.parse(req.body);
    const effect = COUNT_EFFECT[body.type] ?? 0;
    if (effect !== 0 && !body.count) throw badRequest('count_required', 'Enter how many animals');
    const change = effect * (body.count ?? 0);
    const result = await db.transaction(async (tx) => {
      const [group] = await tx.select().from(animalGroups).where(and(eq(animalGroups.id, id), eq(animalGroups.userId, uid(req)))).limit(1);
      if (!group) throw notFound();
      if (group.headCount + change < 0) throw badRequest('count_exceeds_group', `The group has ${group.headCount}`);
      const [event] = await tx.insert(animalEvents).values({ ...body, groupId: id, userId: uid(req), countChange: change }).returning();
      const [updated] = change
        ? await tx.update(animalGroups).set({ headCount: group.headCount + change, updatedAt: new Date() }).where(eq(animalGroups.id, id)).returning()
        : [group];
      return { event, group: updated };
    });
    reply.code(201);
    return result;
  });

  /** Deleting an event reverses its effect on the head count. */
  app.delete('/animal-events/:id', { preHandler: write }, async (req) => {
    const { id } = idParam.parse(req.params);
    return db.transaction(async (tx) => {
      const [event] = await tx.delete(animalEvents).where(and(eq(animalEvents.id, id), eq(animalEvents.userId, uid(req)))).returning();
      if (!event) throw notFound();
      if (event.countChange) {
        const [g] = await tx.select().from(animalGroups).where(eq(animalGroups.id, event.groupId)).limit(1);
        if (g.headCount - event.countChange < 0) throw badRequest('count_exceeds_group');
        await tx.update(animalGroups).set({ headCount: g.headCount - event.countChange, updatedAt: new Date() }).where(eq(animalGroups.id, g.id));
      }
      return { ok: true };
    });
  });

  /* ---------------- Finance ---------------- */
  const txFilter = (userId: string, q: z.infer<typeof rangeQuery>): SQL => {
    const conds: SQL[] = [eq(transactions.userId, userId)];
    if (q.from) conds.push(gte(transactions.occurredOn, q.from));
    if (q.to) conds.push(lte(transactions.occurredOn, q.to));
    if (q.cropCycleId) conds.push(eq(transactions.cropCycleId, q.cropCycleId));
    return and(...conds)!;
  };
  const present = (t: typeof transactions.$inferSelect) => {
    const { amountMinor, ...rest } = t;
    return { ...rest, amount: fromMinor(amountMinor, t.currency) };
  };

  app.get('/transactions', { preHandler: read }, async (req) => {
    const q = rangeQuery.parse(req.query);
    const rows = await db.select().from(transactions).where(txFilter(uid(req), q)).orderBy(desc(transactions.occurredOn), desc(transactions.createdAt)).limit(500);
    return { transactions: rows.map(present) };
  });
  app.post('/transactions', { preHandler: write }, async (req, reply) => {
    const { amount, ...body } = txBody.parse(req.body);
    await assertOwned(db, cropCycles, body.cropCycleId, uid(req));
    await assertOwned(db, animalGroups, body.animalGroupId, uid(req));
    const [row] = await db.insert(transactions).values({ ...body, amountMinor: toMinor(amount, body.currency), userId: uid(req) }).returning();
    reply.code(201);
    return { transaction: present(row) };
  });
  app.delete('/transactions/:id', { preHandler: write }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [row] = await db.delete(transactions).where(and(eq(transactions.id, id), eq(transactions.userId, uid(req)))).returning({ id: transactions.id });
    if (!row) throw notFound();
    return { ok: true };
  });

  /** Totals per currency (never converted), by category and by crop cycle. */
  app.get('/finance/summary', { preHandler: read }, async (req) => {
    const q = rangeQuery.parse(req.query);
    const where = txFilter(uid(req), q);
    const byCategory = await db.select({
      currency: transactions.currency, kind: transactions.kind, category: transactions.category,
      total: sql<string>`sum(${transactions.amountMinor})`, count: sql<string>`count(*)`,
    }).from(transactions).where(where).groupBy(transactions.currency, transactions.kind, transactions.category);
    const byCycle = await db.select({
      cropCycleId: transactions.cropCycleId, currency: transactions.currency, kind: transactions.kind, total: sql<string>`sum(${transactions.amountMinor})`,
    }).from(transactions).where(and(where, sql`${transactions.cropCycleId} is not null`)).groupBy(transactions.cropCycleId, transactions.currency, transactions.kind);

    const totals: Record<string, { income: number; expense: number; profit: number }> = {};
    for (const r of byCategory) {
      const t = (totals[r.currency] ??= { income: 0, expense: 0, profit: 0 });
      t[r.kind] += fromMinor(Number(r.total), r.currency);
    }
    for (const [cur, t] of Object.entries(totals)) t.profit = cur === 'USD' ? Math.round((t.income - t.expense) * 100) / 100 : t.income - t.expense;
    return {
      range: { from: q.from ?? null, to: q.to ?? null },
      totals,
      byCategory: byCategory.map((r) => ({ currency: r.currency, kind: r.kind, category: r.category, total: fromMinor(Number(r.total), r.currency), count: Number(r.count) })),
      byCycle: byCycle.map((r) => ({ cropCycleId: r.cropCycleId, currency: r.currency, kind: r.kind, total: fromMinor(Number(r.total), r.currency) })),
    };
  });

  app.get('/finance/export.csv', { preHandler: read }, async (req, reply) => {
    const q = rangeQuery.parse(req.query);
    const rows = await db.select({
      t: transactions, crop: cropCycles.crop, group: animalGroups.name,
    }).from(transactions)
      .leftJoin(cropCycles, eq(cropCycles.id, transactions.cropCycleId))
      .leftJoin(animalGroups, eq(animalGroups.id, transactions.animalGroupId))
      .where(txFilter(uid(req), q)).orderBy(asc(transactions.occurredOn));
    const header = ['date', 'type', 'category', 'amount', 'currency', 'crop_cycle', 'animal_group', 'note'];
    const lines = rows.map(({ t, crop, group }) =>
      [t.occurredOn, t.kind, t.category, fromMinor(t.amountMinor, t.currency), t.currency, crop, group, t.note].map(csvCell).join(','));
    reply.header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="farm-finance-${new Date().toISOString().slice(0, 10)}.csv"`);
    return '﻿' + [header.join(','), ...lines].join('\r\n') + '\r\n'; // BOM so Excel reads Khmer correctly
  });
}
