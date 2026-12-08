import { and, asc, desc, eq, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { animalEvents, animalGroups, auditLogs, bookmarks, caseMessages, cases, consents, listings, notifications, notificationPrefs, cropCycles, farmerProfiles, farmTasks, irrigationEquipment, irrigationLogs, plots, sessions, soilTests, transactions, uploads, users, waterSources, type ConsentType } from '../../db/schema';
import type { Db } from '../../db/client';
import { badRequest, forbidden, normalizeCambodianPhone, notFound } from '../../lib/core';
import { ROLE_PERMISSIONS } from '../../lib/rbac';
import { audit, newStorageKey, sniffImage } from '../../lib/services';
import { CONSENT_VERSION, PROVINCE_CODES } from '../../data/provinces';
import { REFRESH_COOKIE } from '../../plugins/auth';
import type { AppDeps } from '../../app';

const text = (max: number) => z.string().trim().min(1).max(max);
const FARMING_TYPES = ['rice', 'vegetables', 'fruit', 'cash_crops', 'cattle', 'pigs', 'poultry', 'fish', 'shrimp', 'other'] as const;
const WATER_SOURCES = ['rain', 'canal', 'pond', 'well', 'river', 'reservoir', 'other'] as const;

const profileFields = {
  provinceCode: z.enum(PROVINCE_CODES),
  district: text(80).nullish(),
  commune: text(80).nullish(),
  village: text(80).nullish(),
  landAreaHa: z.number().min(0).max(100_000).nullish(),
  soilType: text(60).nullish(),
  waterSources: z.array(z.enum(WATER_SOURCES)).max(WATER_SOURCES.length).optional(),
  farmingTypes: z.array(z.enum(FARMING_TYPES)).max(FARMING_TYPES.length).optional(),
};
const profileBody = z.object({
  ...profileFields,
  latitude: z.number().min(9).max(15).nullish(),   // Cambodia's bounding box, roughly
  longitude: z.number().min(102).max(108).nullish(),
});
const onboardingBody = z.object({
  displayName: text(80),
  lang: z.enum(['km', 'en']).default('km'),
  ...profileFields,
  acceptTerms: z.literal(true),
  aiPersonalization: z.boolean(),
});
const accountBody = z.object({ displayName: text(80).optional(), lang: z.enum(['km', 'en']).optional() });
const consentBody = z.object({ type: z.enum(['terms_privacy', 'ai_personalization', 'location']), granted: z.boolean() });
const taskBody = z.object({
  title: text(120),
  category: z.enum(['crop', 'livestock', 'water', 'fish', 'custom']).default('custom'),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  dueTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullish(),
  recurrence: z.enum(['none', 'daily', 'weekly']).default('none'),
  cropCycleId: z.string().uuid().nullish(),
  notes: z.string().trim().max(1000).nullish(),
  done: z.boolean().optional(),
}).refine((t) => t.recurrence === 'none' || !!t.dueDate, { message: 'A repeating task needs a date', path: ['dueDate'] });

/** Next date for a repeating task (calendar arithmetic on YYYY-MM-DD, timezone-free). */
export function nextOccurrence(date: string, recurrence: 'daily' | 'weekly'): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + (recurrence === 'daily' ? 1 : 7));
  return d.toISOString().slice(0, 10);
}
const idParam = z.object({ id: z.string().uuid() });

export async function currentConsents(db: Db, userId: string) {
  const rows = await db.select().from(consents).where(eq(consents.userId, userId)).orderBy(desc(consents.createdAt));
  const out: Record<ConsentType, { granted: boolean; version: string; at: Date } | null> = { terms_privacy: null, ai_personalization: null, location: null };
  for (const r of rows) if (!out[r.type]) out[r.type] = { granted: r.granted, version: r.version, at: r.createdAt };
  return out;
}

export async function meRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db, requireAuth, storage, tokens } = deps;
  const read = requireAuth('self:read');
  const write = requireAuth('self:write');

  async function loadMe(userId: string) {
    const [user] = await db.select({
      id: users.id, phone: users.phone, email: users.email, displayName: users.displayName, lang: users.lang,
      role: users.role, isDemo: users.isDemo, createdAt: users.createdAt,
    }).from(users).where(eq(users.id, userId)).limit(1);
    const [profile] = await db.select().from(farmerProfiles).where(eq(farmerProfiles.userId, userId)).limit(1);
    return { user, profile: profile ?? null, consents: await currentConsents(db, userId), permissions: ROLE_PERMISSIONS[user.role] };
  }

  app.get('/', { preHandler: read }, async (req) => loadMe(req.auth!.userId));

  app.patch('/', { preHandler: write }, async (req) => {
    const body = accountBody.parse(req.body);
    await db.update(users).set({ ...body, updatedAt: new Date() }).where(eq(users.id, req.auth!.userId));
    return loadMe(req.auth!.userId);
  });

  /* First-run setup: name, location, consents — in one transaction */
  app.post('/onboarding', { preHandler: write }, async (req) => {
    const { displayName, lang, acceptTerms: _t, aiPersonalization, ...profile } = onboardingBody.parse(req.body);
    const userId = req.auth!.userId;
    await db.transaction(async (tx) => {
      await tx.update(users).set({ displayName, lang, updatedAt: new Date() }).where(eq(users.id, userId));
      await tx.insert(farmerProfiles).values({ userId, ...profile, waterSources: profile.waterSources ?? [], farmingTypes: profile.farmingTypes ?? [] })
        .onConflictDoUpdate({ target: farmerProfiles.userId, set: { ...profile, updatedAt: new Date() } });
      await tx.insert(consents).values([
        { userId, type: 'terms_privacy', granted: true, version: CONSENT_VERSION },
        { userId, type: 'ai_personalization', granted: aiPersonalization, version: CONSENT_VERSION },
      ]);
    });
    return loadMe(userId);
  });

  app.put('/profile', { preHandler: write }, async (req) => {
    const body = profileBody.parse(req.body);
    const userId = req.auth!.userId;
    if (body.latitude != null || body.longitude != null) {
      const c = await currentConsents(db, userId);
      if (!c.location?.granted) throw forbidden('location_consent_required');
    }
    await db.insert(farmerProfiles).values({ userId, ...body, waterSources: body.waterSources ?? [], farmingTypes: body.farmingTypes ?? [] })
      .onConflictDoUpdate({ target: farmerProfiles.userId, set: { ...body, updatedAt: new Date() } });
    return loadMe(userId);
  });

  app.post('/consents', { preHandler: write }, async (req) => {
    const { type, granted } = consentBody.parse(req.body);
    const userId = req.auth!.userId;
    if (type === 'terms_privacy' && !granted) throw badRequest('terms_required', 'To withdraw from the terms, delete your account');
    await db.insert(consents).values({ userId, type, granted, version: CONSENT_VERSION });
    // Withdrawing location consent erases the stored coordinates immediately.
    if (type === 'location' && !granted) await db.update(farmerProfiles).set({ latitude: null, longitude: null }).where(eq(farmerProfiles.userId, userId));
    return { consents: await currentConsents(db, userId) };
  });

  /* ---------------- Tasks ---------------- */
  app.get('/tasks', { preHandler: read }, async (req) => {
    const q = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(req.query);
    const conds = [eq(farmTasks.userId, req.auth!.userId)];
    if (q.from) conds.push(gte(farmTasks.dueDate, q.from));
    if (q.to) conds.push(lte(farmTasks.dueDate, q.to));
    return { tasks: await db.select().from(farmTasks).where(and(...conds)).orderBy(asc(farmTasks.dueDate), asc(farmTasks.dueTime), asc(farmTasks.createdAt)) };
  });

  app.post('/tasks', { preHandler: write }, async (req, reply) => {
    const body = taskBody.parse(req.body);
    if (body.cropCycleId) {
      const [c] = await db.select({ id: cropCycles.id }).from(cropCycles).where(and(eq(cropCycles.id, body.cropCycleId), eq(cropCycles.userId, req.auth!.userId))).limit(1);
      if (!c) throw badRequest('invalid_reference');
    }
    const [task] = await db.insert(farmTasks).values({ ...body, userId: req.auth!.userId }).returning();
    reply.code(201);
    return { task };
  });

  app.patch('/tasks/:id', { preHandler: write }, async (req) => {
    const { id } = idParam.parse(req.params);
    const body = taskBody.innerType().partial().parse(req.body);
    // Ownership is part of the WHERE clause: another user's task is indistinguishable from a missing one.
    const [before] = await db.select().from(farmTasks).where(and(eq(farmTasks.id, id), eq(farmTasks.userId, req.auth!.userId))).limit(1);
    if (!before) throw notFound();
    const [task] = await db.update(farmTasks).set({ ...body, updatedAt: new Date() }).where(eq(farmTasks.id, id)).returning();
    // Completing a repeating task schedules the next one; the completed one stays as history.
    let next = null;
    if (body.done === true && !before.done && task.recurrence !== 'none' && task.dueDate) {
      [next] = await db.insert(farmTasks).values({
        userId: task.userId, title: task.title, category: task.category, dueTime: task.dueTime, recurrence: task.recurrence,
        cropCycleId: task.cropCycleId, notes: task.notes, dueDate: nextOccurrence(task.dueDate, task.recurrence),
      }).returning();
      await db.update(farmTasks).set({ recurrence: 'none' }).where(eq(farmTasks.id, id)); // only the newest copy repeats
      task.recurrence = 'none';
    }
    return { task, next };
  });

  app.delete('/tasks/:id', { preHandler: write }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [task] = await db.delete(farmTasks).where(and(eq(farmTasks.id, id), eq(farmTasks.userId, req.auth!.userId))).returning({ id: farmTasks.id });
    if (!task) throw notFound();
    return { ok: true };
  });

  /* ---------------- Uploads (photos for scanner/chat) ---------------- */
  app.post('/uploads', { preHandler: write }, async (req, reply) => {
    const file = await req.file();
    if (!file) throw badRequest('file_required');
    const purpose = z.enum(['scan', 'chat', 'profile']).parse((file.fields.purpose as { value?: string } | undefined)?.value ?? 'scan');
    const buf = await file.toBuffer(); // throws 413 above UPLOAD_MAX_MB
    const kind = sniffImage(buf);
    if (!kind) throw badRequest('unsupported_image', 'Upload a JPEG, PNG or WebP photo');
    const key = newStorageKey(req.auth!.userId, kind.ext);
    await storage.put(key, buf);
    const [row] = await db.insert(uploads).values({ userId: req.auth!.userId, storageKey: key, mimeType: kind.mime, sizeBytes: buf.length, purpose })
      .returning({ id: uploads.id, mimeType: uploads.mimeType, sizeBytes: uploads.sizeBytes, purpose: uploads.purpose, createdAt: uploads.createdAt });
    reply.code(201);
    return { upload: row };
  });

  app.get('/uploads/:id', { preHandler: read }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const [row] = await db.select().from(uploads).where(and(eq(uploads.id, id), eq(uploads.userId, req.auth!.userId))).limit(1);
    if (!row) throw notFound();
    reply.header('Content-Type', row.mimeType).header('Cache-Control', 'private, max-age=3600').header('X-Content-Type-Options', 'nosniff');
    return reply.send(await storage.get(row.storageKey));
  });

  app.delete('/uploads/:id', { preHandler: write }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [row] = await db.delete(uploads).where(and(eq(uploads.id, id), eq(uploads.userId, req.auth!.userId))).returning();
    if (!row) throw notFound();
    await storage.remove(row.storageKey);
    return { ok: true };
  });

  /* ---------------- Privacy: export and delete ---------------- */
  app.get('/export', { preHandler: read }, async (req, reply) => {
    const userId = req.auth!.userId;
    const me = await loadMe(userId);
    const data = {
      exportedAt: new Date().toISOString(),
      notice: 'All personal data Smart Agriculture holds about you. Photos are listed by ID; download them from the app.',
      account: me.user,
      profile: me.profile,
      consentHistory: await db.select({ type: consents.type, granted: consents.granted, version: consents.version, at: consents.createdAt })
        .from(consents).where(eq(consents.userId, userId)).orderBy(asc(consents.createdAt)),
      tasks: await db.select().from(farmTasks).where(eq(farmTasks.userId, userId)),
      plots: await db.select().from(plots).where(eq(plots.userId, userId)),
      cropCycles: await db.select().from(cropCycles).where(eq(cropCycles.userId, userId)),
      animalGroups: await db.select().from(animalGroups).where(eq(animalGroups.userId, userId)),
      animalEvents: await db.select().from(animalEvents).where(eq(animalEvents.userId, userId)),
      waterSources: await db.select().from(waterSources).where(eq(waterSources.userId, userId)),
      irrigationEquipment: await db.select().from(irrigationEquipment).where(eq(irrigationEquipment.userId, userId)),
      irrigationLogs: await db.select().from(irrigationLogs).where(eq(irrigationLogs.userId, userId)),
      soilTests: await db.select().from(soilTests).where(eq(soilTests.userId, userId)),
      bookmarks: await db.select().from(bookmarks).where(eq(bookmarks.userId, userId)),
      cases: await db.select().from(cases).where(eq(cases.farmerId, userId)),
      caseMessagesWritten: await db.select().from(caseMessages).where(eq(caseMessages.authorId, userId)),
      listings: await db.select().from(listings).where(eq(listings.sellerId, userId)),
      notifications: await db.select().from(notifications).where(eq(notifications.userId, userId)),
      notificationPrefs: await db.select().from(notificationPrefs).where(eq(notificationPrefs.userId, userId)),
      transactions: (await db.select().from(transactions).where(eq(transactions.userId, userId)))
        .map(({ amountMinor, ...t }) => ({ ...t, amount: t.currency === 'USD' ? amountMinor / 100 : amountMinor })),
      uploads: await db.select({ id: uploads.id, mimeType: uploads.mimeType, sizeBytes: uploads.sizeBytes, purpose: uploads.purpose, createdAt: uploads.createdAt })
        .from(uploads).where(eq(uploads.userId, userId)),
      sessions: await db.select({ createdAt: sessions.createdAt, expiresAt: sessions.expiresAt, revokedAt: sessions.revokedAt, userAgent: sessions.userAgent })
        .from(sessions).where(eq(sessions.userId, userId)),
      activity: await db.select({ action: auditLogs.action, at: auditLogs.createdAt }).from(auditLogs).where(eq(auditLogs.actorId, userId)),
    };
    await audit(db, { actorId: userId, action: 'user.data_exported', targetType: 'user', targetId: userId });
    reply.header('Content-Disposition', `attachment; filename="smart-agriculture-data-${new Date().toISOString().slice(0, 10)}.json"`);
    return data;
  });

  app.delete('/', { preHandler: write }, async (req, reply) => {
    // Confirm by typing the phone number or email the account signs in with.
    const { confirm } = z.object({ confirm: z.string().trim().min(3).max(254) }).parse(req.body);
    const userId = req.auth!.userId;
    const { phone, email } = req.auth!;
    const ok = (phone && normalizeCambodianPhone(confirm) === phone) || (email && confirm.toLowerCase() === email);
    if (!ok) throw badRequest('confirmation_mismatch', 'Type your phone number or email to confirm');
    const files = await db.select({ key: uploads.storageKey }).from(uploads).where(eq(uploads.userId, userId));
    await db.delete(users).where(eq(users.id, userId)); // cascades to profile, consents, tasks, uploads, sessions
    await Promise.all(files.map((f) => storage.remove(f.key)));
    // No personal data in the audit entry: only that a self-deletion happened.
    await audit(db, { actorId: null, action: 'user.self_deleted', targetType: 'user', targetId: userId });
    reply.clearCookie(REFRESH_COOKIE, tokens.refreshCookieOptions());
    return { ok: true };
  });
}
