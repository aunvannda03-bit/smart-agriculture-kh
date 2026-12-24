import { and, asc, desc, eq, inArray, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { caseMessages, cases, caseTypeEnum, farmerProfiles, officers, uploads, users } from '../../db/schema';
import type { Db } from '../../db/client';
import { AppError, badRequest, forbidden, normalizeCambodianPhone, notFound, tooMany } from '../../lib/core';
import { can } from '../../lib/rbac';
import { audit } from '../../lib/services';
import { PROVINCE_CODES } from '../../data/provinces';
import { notify } from './library';
import type { AppDeps } from '../../app';

const idParam = z.object({ id: z.string().uuid() });
const optText = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));

const officerBody = z.object({
  name: z.string().trim().min(2).max(120),
  title: z.string().trim().min(2).max(120),
  organization: z.string().trim().min(2).max(160),
  provinceCode: z.enum(PROVINCE_CODES),
  district: optText(80), commune: optText(80),
  expertise: z.array(z.enum(['crops', 'livestock', 'veterinary', 'aquaculture', 'irrigation', 'soil', 'plant_protection', 'extension'])).max(8).default([]),
  phone: optText(30), email: z.string().email().max(160).nullish(), officeAddress: optText(300),
  verificationSource: z.string().trim().min(5).max(300),
  userId: z.string().uuid().nullish(),
  /** Phone the officer signs in with; links the entry to their app account so they receive cases. */
  accountPhone: z.string().max(30).nullish(),
});
const publicCols = {
  id: officers.id, name: officers.name, title: officers.title, organization: officers.organization, provinceCode: officers.provinceCode,
  district: officers.district, commune: officers.commune, expertise: officers.expertise, phone: officers.phone, email: officers.email,
  officeAddress: officers.officeAddress, verifiedAt: officers.verifiedAt,
};

/** Provinces an officer account answers for: those of its verified directory entries. */
async function officerProvinces(db: Db, userId: string): Promise<{ ids: string[]; provinces: string[] }> {
  const rows = await db.select({ id: officers.id, p: officers.provinceCode }).from(officers).where(and(eq(officers.userId, userId), eq(officers.status, 'verified')));
  return { ids: rows.map((r) => r.id), provinces: [...new Set(rows.map((r) => r.p))] };
}

/** Turns `accountPhone` into a linked `userId`; the account must already exist (the officer signed in once). */
async function resolveAccount<T extends { accountPhone?: string | null; userId?: string | null }>(db: Db, body: T): Promise<Omit<T, 'accountPhone'>> {
  const { accountPhone, ...rest } = body;
  if (!accountPhone) return rest;
  const phone = normalizeCambodianPhone(accountPhone);
  if (!phone) throw badRequest('invalid_phone');
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.phone, phone)).limit(1);
  if (!u) throw badRequest('account_not_found', 'Ask the officer to sign in to the app once first');
  return { ...rest, userId: u.id };
}

export async function officerRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db, requireAuth } = deps;
  const uid = (r: { auth: { userId: string } | null }) => r.auth!.userId;

  /* ---------------- Directory: verified entries only ---------------- */
  app.get('/officers', { preHandler: requireAuth('self:read') }, async (req) => {
    const { province } = z.object({ province: z.enum(PROVINCE_CODES).optional() }).parse(req.query);
    const conds: SQL[] = [eq(officers.status, 'verified')];
    if (province) conds.push(eq(officers.provinceCode, province));
    const rows = await db.select(publicCols).from(officers).where(and(...conds)).orderBy(asc(officers.provinceCode), asc(officers.name));
    return { officers: rows };
  });

  /* ---------------- Directory administration (four-eyes) ---------------- */
  const verify = requireAuth('directory:verify');
  app.get('/admin/officers', { preHandler: verify }, async (req) => {
    const { status } = z.object({ status: z.enum(['pending', 'verified', 'rejected']).optional() }).parse(req.query);
    return { officers: await db.select().from(officers).where(status ? eq(officers.status, status) : undefined).orderBy(desc(officers.updatedAt)).limit(300) };
  });
  app.post('/admin/officers', { preHandler: verify }, async (req, reply) => {
    const [o] = await db.insert(officers).values({ ...(await resolveAccount(db, officerBody.parse(req.body))), createdBy: uid(req), status: 'pending' }).returning();
    await audit(db, { actorId: uid(req), action: 'officer.created', targetType: 'officer', targetId: o.id });
    reply.code(201);
    return { officer: o };
  });
  app.patch('/admin/officers/:id', { preHandler: verify }, async (req) => {
    const { id } = idParam.parse(req.params);
    // Edits (e.g. a new phone number) must be verified again before they are shown.
    const [o] = await db.update(officers).set({ ...(await resolveAccount(db, officerBody.partial().parse(req.body))), status: 'pending', verifiedBy: null, verifiedAt: null, createdBy: uid(req), updatedAt: new Date() })
      .where(eq(officers.id, id)).returning();
    if (!o) throw notFound();
    await audit(db, { actorId: uid(req), action: 'officer.edited', targetType: 'officer', targetId: id });
    return { officer: o };
  });
  app.delete('/admin/officers/:id', { preHandler: verify }, async (req) => {
    const { id } = idParam.parse(req.params);
    await db.update(cases).set({ officerId: null }).where(eq(cases.officerId, id));
    const [o] = await db.delete(officers).where(eq(officers.id, id)).returning({ id: officers.id, name: officers.name });
    if (!o) throw notFound();
    await audit(db, { actorId: uid(req), action: 'officer.deleted', targetType: 'officer', targetId: id, metadata: { name: o.name } });
    return { ok: true };
  });
  app.post('/admin/officers/:id/verify', { preHandler: verify }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [o] = await db.select().from(officers).where(eq(officers.id, id)).limit(1);
    if (!o) throw notFound();
    if (o.status !== 'pending') throw new AppError(409, 'invalid_transition');
    if (o.createdBy === uid(req)) throw forbidden('verifier_must_differ');
    const [v] = await db.update(officers).set({ status: 'verified', verifiedBy: uid(req), verifiedAt: new Date(), updatedAt: new Date() }).where(eq(officers.id, id)).returning();
    await audit(db, { actorId: uid(req), action: 'officer.verified', targetType: 'officer', targetId: id });
    return { officer: v };
  });
  app.post('/admin/officers/:id/reject', { preHandler: verify }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { reason } = z.object({ reason: z.string().trim().min(3).max(300) }).parse(req.body);
    const [o] = await db.update(officers).set({ status: 'rejected', updatedAt: new Date() }).where(eq(officers.id, id)).returning();
    if (!o) throw notFound();
    await audit(db, { actorId: uid(req), action: 'officer.rejected', targetType: 'officer', targetId: id, metadata: { reason } });
    return { officer: o };
  });

  /* ---------------- Farmer cases ---------------- */
  const caseBody = z.object({
    type: z.enum(caseTypeEnum.enumValues),
    title: z.string().trim().min(3).max(140),
    description: z.string().trim().min(10).max(4000),
    provinceCode: z.enum(PROVINCE_CODES).optional(),
    officerId: z.string().uuid().nullish(),
    uploadIds: z.array(z.string().uuid()).max(6).default([]),
  });

  /** Who may see a case: the farmer, an officer covering its province, or staff who respond to cases nationally. */
  async function access(caseId: string, req: { auth: { userId: string; role: Parameters<typeof can>[0] } | null }) {
    const [c] = await db.select().from(cases).where(eq(cases.id, caseId)).limit(1);
    if (!c) throw notFound();
    if (c.farmerId === req.auth!.userId) return { c, as: 'farmer' as const };
    if (can(req.auth!.role, 'cases:respond')) {
      if (can(req.auth!.role, 'users:manage')) return { c, as: 'officer' as const }; // admins see all
      const { provinces } = await officerProvinces(db, req.auth!.userId);
      if (provinces.includes(c.provinceCode)) return { c, as: 'officer' as const };
    }
    throw notFound();
  }

  app.post('/cases', { preHandler: requireAuth('self:write'), config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (req, reply) => {
    const body = caseBody.parse(req.body);
    const farmerId = uid(req);
    const recent = await db.select({ id: cases.id }).from(cases).where(and(eq(cases.farmerId, farmerId), eq(cases.status, 'open')));
    if (recent.length >= 10) throw tooMany('too_many_open_cases');
    let province = body.provinceCode;
    if (!province) {
      const [p] = await db.select({ p: farmerProfiles.provinceCode }).from(farmerProfiles).where(eq(farmerProfiles.userId, farmerId)).limit(1);
      province = (p?.p ?? undefined) as typeof province;
    }
    if (!province) throw badRequest('location_required');
    if (body.uploadIds.length) {
      const own = await db.select({ id: uploads.id }).from(uploads).where(and(eq(uploads.userId, farmerId), inArray(uploads.id, body.uploadIds)));
      if (own.length !== body.uploadIds.length) throw badRequest('invalid_reference');
    }
    if (body.officerId) {
      const [o] = await db.select().from(officers).where(and(eq(officers.id, body.officerId), eq(officers.status, 'verified'))).limit(1);
      if (!o) throw badRequest('invalid_reference');
    }
    const urgent = ['outbreak', 'poisoning', 'mass_deaths'].includes(body.type);
    const [c] = await db.insert(cases).values({ ...body, provinceCode: province, farmerId, urgent }).returning();
    // Tell every linked officer in the province.
    const covering = await db.select({ userId: officers.userId }).from(officers).where(and(eq(officers.provinceCode, province), eq(officers.status, 'verified')));
    for (const o of covering) if (o.userId) await notify(db, o.userId, 'cases', 'case_new', 'notif.caseNew', { title: c.title }, `/officer/cases/${c.id}`);
    reply.code(201);
    return { case: c };
  });

  app.get('/cases', { preHandler: requireAuth('self:read') }, async (req) => ({
    cases: await db.select().from(cases).where(eq(cases.farmerId, uid(req))).orderBy(desc(cases.updatedAt)),
  }));

  app.get('/cases/:id', { preHandler: requireAuth('self:read') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { c, as } = await access(id, req);
    const messages = await db.select({ id: caseMessages.id, authorRole: caseMessages.authorRole, body: caseMessages.body, createdAt: caseMessages.createdAt })
      .from(caseMessages).where(eq(caseMessages.caseId, id)).orderBy(asc(caseMessages.createdAt));
    // Officers see the farmer's name and phone so they can call; farmers see officer replies.
    const farmer = as === 'officer' ? (await db.select({ name: users.displayName, phone: users.phone }).from(users).where(eq(users.id, c.farmerId)).limit(1))[0] : undefined;
    return { case: c, messages, viewerRole: as, farmer };
  });

  app.post('/cases/:id/messages', { preHandler: requireAuth('self:write') }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const { body } = z.object({ body: z.string().trim().min(1).max(4000) }).parse(req.body);
    const { c, as } = await access(id, req);
    if (c.status === 'closed') throw new AppError(409, 'case_closed');
    const [m] = await db.insert(caseMessages).values({ caseId: id, authorId: uid(req), authorRole: as, body }).returning();
    await db.update(cases).set({ updatedAt: new Date(), ...(as === 'officer' && c.status === 'open' ? { status: 'in_progress' as const } : {}) }).where(eq(cases.id, id));
    if (as === 'officer') await notify(db, c.farmerId, 'cases', 'case_reply', 'notif.caseReply', { title: c.title }, `/cases/${id}`);
    reply.code(201);
    return { message: m };
  });

  app.patch('/cases/:id/status', { preHandler: requireAuth('self:write') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { status } = z.object({ status: z.enum(['open', 'in_progress', 'resolved', 'closed']) }).parse(req.body);
    const { c, as } = await access(id, req);
    // Farmers may only close their own case; officers set any status.
    if (as === 'farmer' && status !== 'closed') throw forbidden();
    const [u] = await db.update(cases).set({ status, updatedAt: new Date() }).where(eq(cases.id, id)).returning();
    if (as === 'officer') await notify(db, c.farmerId, 'cases', 'case_status', 'notif.caseStatus', { title: c.title, status }, `/cases/${id}`);
    return { case: u };
  });

  /* Officer inbox: cases in the provinces the officer covers */
  app.get('/officer/cases', { preHandler: requireAuth('cases:respond') }, async (req) => {
    const { status } = z.object({ status: z.enum(['open', 'in_progress', 'resolved', 'closed']).optional() }).parse(req.query);
    const conds: SQL[] = [];
    if (status) conds.push(eq(cases.status, status));
    if (!can(req.auth!.role, 'users:manage')) {
      const { provinces } = await officerProvinces(db, uid(req));
      if (!provinces.length) return { cases: [], provinces: [] };
      conds.push(inArray(cases.provinceCode, provinces));
    }
    const rows = await db.select().from(cases).where(conds.length ? and(...conds) : undefined).orderBy(desc(cases.urgent), desc(cases.updatedAt)).limit(200);
    return { cases: rows };
  });
}
