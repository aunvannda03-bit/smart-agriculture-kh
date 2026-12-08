import { and, desc, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { bookmarks, docCategoryEnum, documents, notificationPrefs, notifications } from '../../db/schema';
import type { Db } from '../../db/client';
import { AppError, badRequest, forbidden, notFound } from '../../lib/core';
import { can } from '../../lib/rbac';
import { audit } from '../../lib/services';
import type { AppDeps } from '../../app';

const idParam = z.object({ id: z.string().uuid() });
const optText = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));

/* ================= Notifications ================= */
type Pref = 'cases' | 'market';
/** Creates an in-app notification unless the user switched that kind off. */
export async function notify(db: Db, userId: string, pref: Pref | null, kind: string, titleKey: string, params: Record<string, string> = {}, link?: string) {
  if (pref) {
    const [p] = await db.select().from(notificationPrefs).where(eq(notificationPrefs.userId, userId)).limit(1);
    if (p && p[pref] === false) return;
  }
  await db.insert(notifications).values({ userId, kind, titleKey, params, link: link ?? null });
}

const prefsBody = z.object({
  tasks: z.boolean(), weather: z.boolean(), cases: z.boolean(), market: z.boolean(),
  quietStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(), quietEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
}).partial();

export async function notificationRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db, requireAuth } = deps;
  const uid = (r: { auth: { userId: string } | null }) => r.auth!.userId;
  app.get('/notifications', { preHandler: requireAuth('self:read') }, async (req) => {
    const rows = await db.select().from(notifications).where(eq(notifications.userId, uid(req))).orderBy(desc(notifications.createdAt)).limit(50);
    const [{ n }] = await db.select({ n: sql<string>`count(*)` }).from(notifications).where(and(eq(notifications.userId, uid(req)), sql`${notifications.readAt} is null`));
    return { notifications: rows, unread: Number(n) };
  });
  app.post('/notifications/read', { preHandler: requireAuth('self:write') }, async (req) => {
    const { ids } = z.object({ ids: z.array(z.string().uuid()).max(100).optional() }).parse(req.body ?? {});
    const where = ids?.length ? and(eq(notifications.userId, uid(req)), sql`${notifications.id} in ${ids}`) : eq(notifications.userId, uid(req));
    await db.update(notifications).set({ readAt: new Date() }).where(and(where, sql`${notifications.readAt} is null`));
    return { ok: true };
  });
  app.get('/notifications/prefs', { preHandler: requireAuth('self:read') }, async (req) => {
    const [p] = await db.select().from(notificationPrefs).where(eq(notificationPrefs.userId, uid(req))).limit(1);
    return { prefs: p ?? { tasks: true, weather: true, cases: true, market: true, quietStart: '21:00', quietEnd: '05:30' } };
  });
  app.put('/notifications/prefs', { preHandler: requireAuth('self:write') }, async (req) => {
    const body = prefsBody.parse(req.body);
    const [p] = await db.insert(notificationPrefs).values({ userId: uid(req), ...body }).onConflictDoUpdate({ target: notificationPrefs.userId, set: { ...body, updatedAt: new Date() } }).returning();
    return { prefs: p };
  });
}

/* ================= Library ================= */
const docBody = z.object({
  titleKm: z.string().trim().min(3).max(200), titleEn: optText(200),
  summaryKm: optText(600), summaryEn: optText(600),
  bodyKm: z.string().trim().min(20).max(50_000), bodyEn: optText(50_000),
  category: z.enum(docCategoryEnum.enumValues),
  publisher: z.string().trim().min(2).max(120),
  sourceUrl: z.string().url().max(500).nullish(),
  publishedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
});
const listQ = z.object({ category: z.enum(docCategoryEnum.enumValues).optional(), q: z.string().trim().max(80).optional() });
const summaryCols = {
  id: documents.id, titleKm: documents.titleKm, titleEn: documents.titleEn, summaryKm: documents.summaryKm, summaryEn: documents.summaryEn,
  category: documents.category, publisher: documents.publisher, sourceUrl: documents.sourceUrl, publishedOn: documents.publishedOn,
  status: documents.status, isDemo: documents.isDemo, reviewedAt: documents.reviewedAt, updatedAt: documents.updatedAt,
};

export async function libraryRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db, requireAuth } = deps;
  const uid = (r: { auth: { userId: string } | null }) => r.auth!.userId;
  const filters = (q: z.infer<typeof listQ>): SQL[] => {
    const c: SQL[] = [];
    if (q.category) c.push(eq(documents.category, q.category));
    if (q.q) c.push(or(ilike(documents.titleKm, `%${q.q}%`), ilike(documents.titleEn, `%${q.q}%`), ilike(documents.summaryKm, `%${q.q}%`), ilike(documents.summaryEn, `%${q.q}%`))!);
    return c;
  };

  /* Farmers: approved documents only */
  app.get('/library', { preHandler: requireAuth('self:read') }, async (req) => {
    const q = listQ.parse(req.query);
    return { documents: await db.select(summaryCols).from(documents).where(and(eq(documents.status, 'approved'), ...filters(q))).orderBy(desc(documents.publishedOn), desc(documents.updatedAt)).limit(100) };
  });
  app.get('/library/bookmarks', { preHandler: requireAuth('self:read') }, async (req) => ({
    documents: await db.select(summaryCols).from(bookmarks).innerJoin(documents, eq(documents.id, bookmarks.documentId))
      .where(and(eq(bookmarks.userId, uid(req)), eq(documents.status, 'approved'))).orderBy(desc(bookmarks.createdAt)),
  }));
  app.get('/library/:id', { preHandler: requireAuth('self:read') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [doc] = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
    if (!doc || (doc.status !== 'approved' && !can(req.auth!.role, 'knowledge:manage'))) throw notFound();
    const [bm] = await db.select().from(bookmarks).where(and(eq(bookmarks.userId, uid(req)), eq(bookmarks.documentId, id))).limit(1);
    return { document: doc, bookmarked: !!bm };
  });
  app.put('/library/:id/bookmark', { preHandler: requireAuth('self:write') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [doc] = await db.select({ status: documents.status }).from(documents).where(eq(documents.id, id)).limit(1);
    if (!doc || doc.status !== 'approved') throw notFound();
    await db.insert(bookmarks).values({ userId: uid(req), documentId: id }).onConflictDoNothing();
    return { bookmarked: true };
  });
  app.delete('/library/:id/bookmark', { preHandler: requireAuth('self:write') }, async (req) => {
    const { id } = idParam.parse(req.params);
    await db.delete(bookmarks).where(and(eq(bookmarks.userId, uid(req)), eq(bookmarks.documentId, id)));
    return { bookmarked: false };
  });

  /* Staff: draft → in_review → approved (by a different person) → archived */
  const manage = requireAuth('knowledge:manage');
  app.get('/admin/library', { preHandler: manage }, async (req) => {
    const q = listQ.extend({ status: z.enum(['draft', 'in_review', 'approved', 'archived']).optional() }).parse(req.query);
    const c = filters(q);
    if (q.status) c.push(eq(documents.status, q.status));
    return { documents: await db.select({ ...summaryCols, createdBy: documents.createdBy }).from(documents).where(c.length ? and(...c) : undefined).orderBy(desc(documents.updatedAt)).limit(200) };
  });
  app.post('/admin/library', { preHandler: manage }, async (req, reply) => {
    const [doc] = await db.insert(documents).values({ ...docBody.parse(req.body), createdBy: uid(req), status: 'draft' }).returning();
    await audit(db, { actorId: uid(req), action: 'document.created', targetType: 'document', targetId: doc.id });
    reply.code(201);
    return { document: doc };
  });
  app.patch('/admin/library/:id', { preHandler: manage }, async (req) => {
    const { id } = idParam.parse(req.params);
    const body = docBody.partial().parse(req.body);
    // Any edit sends the text back to draft with the editor as author: someone else must approve it again.
    const [doc] = await db.update(documents).set({ ...body, status: 'draft', createdBy: uid(req), reviewedBy: null, reviewedAt: null, updatedAt: new Date() })
      .where(and(eq(documents.id, id), sql`${documents.status} <> 'archived'`)).returning();
    if (!doc) throw notFound();
    await audit(db, { actorId: uid(req), action: 'document.edited', targetType: 'document', targetId: id });
    return { document: doc };
  });
  app.delete('/admin/library/:id', { preHandler: manage }, async (req) => {
    const { id } = idParam.parse(req.params);
    await db.delete(bookmarks).where(eq(bookmarks.documentId, id));
    const [doc] = await db.delete(documents).where(eq(documents.id, id)).returning({ id: documents.id, titleKm: documents.titleKm });
    if (!doc) throw notFound();
    await audit(db, { actorId: uid(req), action: 'document.deleted', targetType: 'document', targetId: id, metadata: { titleKm: doc.titleKm } });
    return { ok: true };
  });
  const transition = (path: string, from: string[], to: 'in_review' | 'approved' | 'archived', action: string, fourEyes = false) =>
    app.post(`/admin/library/:id/${path}`, { preHandler: manage }, async (req) => {
      const { id } = idParam.parse(req.params);
      const [doc] = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
      if (!doc) throw notFound();
      if (!from.includes(doc.status)) throw new AppError(409, 'invalid_transition', `Cannot ${path} a ${doc.status} document`);
      if (fourEyes && doc.createdBy === uid(req)) throw forbidden('reviewer_must_differ');
      const [updated] = await db.update(documents).set({ status: to, ...(to === 'approved' ? { reviewedBy: uid(req), reviewedAt: new Date() } : {}), updatedAt: new Date() }).where(eq(documents.id, id)).returning();
      await audit(db, { actorId: uid(req), action, targetType: 'document', targetId: id });
      return { document: updated };
    });
  transition('submit', ['draft'], 'in_review', 'document.submitted');
  transition('approve', ['in_review'], 'approved', 'document.approved', true);
  transition('archive', ['draft', 'in_review', 'approved'], 'archived', 'document.archived');
  app.post('/admin/library/:id/return', { preHandler: manage }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { note } = z.object({ note: z.string().trim().min(3).max(500) }).parse(req.body);
    const [doc] = await db.update(documents).set({ status: 'draft', updatedAt: new Date() }).where(and(eq(documents.id, id), eq(documents.status, 'in_review'))).returning();
    if (!doc) throw badRequest('invalid_transition');
    await audit(db, { actorId: uid(req), action: 'document.returned', targetType: 'document', targetId: id, metadata: { note } });
    return { document: doc };
  });
}
