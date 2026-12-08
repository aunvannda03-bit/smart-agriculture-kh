import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { cropCycles, farmerProfiles, irrigationEquipment, irrigationLogs, plots, soilTests, waterSources, waterSourceTypeEnum, equipmentTypeEnum } from '../../db/schema';
import type { Db } from '../../db/client';
import { AppError, badRequest, notFound } from '../../lib/core';
import { fieldAdvice, PROVINCE_CENTROIDS } from '../../lib/weather';
import { interpretSoil } from '../../lib/soil';
import { currentConsents } from '../me/routes';
import type { AppDeps } from '../../app';

const optText = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const idParam = z.object({ id: z.string().uuid() });
const pos = (max: number) => z.number().min(0).max(max).nullish();

const sourceBody = z.object({ type: z.enum(waterSourceTypeEnum.enumValues), name: z.string().trim().min(1).max(80), capacityM3: pos(100_000_000), notes: optText(1000) });
const equipmentBody = z.object({ type: z.enum(equipmentTypeEnum.enumValues), name: z.string().trim().min(1).max(80), flowM3PerHour: pos(100_000), power: optText(80), purchasedOn: isoDate.nullish(), notes: optText(1000) });
const logBody = z.object({
  irrigatedOn: isoDate, cropCycleId: z.string().uuid().nullish(), sourceId: z.string().uuid().nullish(), equipmentId: z.string().uuid().nullish(),
  hours: pos(240), volumeM3: pos(1_000_000), notes: optText(500),
});
const soilBody = z.object({
  sampledOn: isoDate, plotId: z.string().uuid().nullish(), cropCycleId: z.string().uuid().nullish(), lab: optText(120),
  ph: z.number().min(0).max(14).nullish(), phMethod: optText(40),
  ecDsM: z.number().min(0).max(200).nullish(), ecMethod: z.enum(['saturated_paste', '1:5', '1:2.5', 'other']).nullish(),
  nitrogen: optText(60), phosphorus: optText(60), potassium: optText(60),
  organicMatterPct: z.number().min(0).max(100).nullish(), texture: optText(60), notes: optText(2000),
});

type Owned = typeof plots | typeof cropCycles | typeof waterSources | typeof irrigationEquipment;
async function assertOwned(db: Db, table: Owned, id: string | null | undefined, userId: string) {
  if (!id) return null;
  const [row] = await db.select().from(table).where(and(eq(table.id, id), eq(table.userId, userId))).limit(1);
  if (!row) throw badRequest('invalid_reference', 'Linked record not found');
  return row;
}

export async function fieldRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db, requireAuth } = deps;
  const read = requireAuth('self:read');
  const write = requireAuth('self:write');
  const uid = (req: { auth: { userId: string } | null }) => req.auth!.userId;

  /* ---------------- Weather ---------------- */
  app.get('/weather', { preHandler: read, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    if (!deps.weather) throw new AppError(503, 'weather_not_configured', 'No weather provider is configured');
    const userId = uid(req);
    const [profile] = await db.select().from(farmerProfiles).where(eq(farmerProfiles.userId, userId)).limit(1);
    const consents = await currentConsents(db, userId);
    let lat: number, lng: number, basis: 'farm_gps' | 'province';
    if (consents.location?.granted && profile?.latitude != null && profile.longitude != null) {
      [lat, lng, basis] = [profile.latitude, profile.longitude, 'farm_gps'];
    } else if (profile?.provinceCode && PROVINCE_CENTROIDS[profile.provinceCode]) {
      [lat, lng] = PROVINCE_CENTROIDS[profile.provinceCode];
      basis = 'province';
    } else {
      throw badRequest('location_required', 'Set your province in your farm profile');
    }
    let data;
    try {
      data = await deps.weather.forecast(lat, lng);
    } catch (err) {
      req.log.warn({ err }, 'weather provider failed');
      throw new AppError(502, 'weather_unavailable', 'The weather provider did not respond');
    }
    return { ...data, location: { basis, provinceCode: profile?.provinceCode ?? null }, advice: fieldAdvice(data) };
  });

  /* ---------------- Water sources & equipment ---------------- */
  app.get('/water-sources', { preHandler: read }, async (req) => ({ sources: await db.select().from(waterSources).where(eq(waterSources.userId, uid(req))).orderBy(waterSources.name) }));
  app.post('/water-sources', { preHandler: write }, async (req, reply) => {
    const [source] = await db.insert(waterSources).values({ ...sourceBody.parse(req.body), userId: uid(req) }).returning();
    reply.code(201);
    return { source };
  });
  app.delete('/water-sources/:id', { preHandler: write }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [row] = await db.delete(waterSources).where(and(eq(waterSources.id, id), eq(waterSources.userId, uid(req)))).returning({ id: waterSources.id });
    if (!row) throw notFound();
    return { ok: true };
  });
  app.get('/irrigation-equipment', { preHandler: read }, async (req) => ({ equipment: await db.select().from(irrigationEquipment).where(eq(irrigationEquipment.userId, uid(req))).orderBy(irrigationEquipment.name) }));
  app.post('/irrigation-equipment', { preHandler: write }, async (req, reply) => {
    const [equipment] = await db.insert(irrigationEquipment).values({ ...equipmentBody.parse(req.body), userId: uid(req) }).returning();
    reply.code(201);
    return { equipment };
  });
  app.delete('/irrigation-equipment/:id', { preHandler: write }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [row] = await db.delete(irrigationEquipment).where(and(eq(irrigationEquipment.id, id), eq(irrigationEquipment.userId, uid(req)))).returning({ id: irrigationEquipment.id });
    if (!row) throw notFound();
    return { ok: true };
  });

  /* ---------------- Irrigation log ---------------- */
  app.get('/irrigation-logs', { preHandler: read }, async (req) => {
    const rows = await db.select().from(irrigationLogs).where(eq(irrigationLogs.userId, uid(req))).orderBy(desc(irrigationLogs.irrigatedOn), desc(irrigationLogs.createdAt)).limit(200);
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const [sum] = await db.select({ m3: sql<string>`coalesce(sum(${irrigationLogs.volumeM3}), 0)`, hours: sql<string>`coalesce(sum(${irrigationLogs.hours}), 0)`, n: sql<string>`count(*)` })
      .from(irrigationLogs).where(and(eq(irrigationLogs.userId, uid(req)), gte(irrigationLogs.irrigatedOn, since)));
    return { logs: rows, last30Days: { volumeM3: Number(sum.m3), hours: Number(sum.hours), count: Number(sum.n) } };
  });
  app.post('/irrigation-logs', { preHandler: write }, async (req, reply) => {
    const body = logBody.parse(req.body);
    const userId = uid(req);
    await assertOwned(db, cropCycles, body.cropCycleId, userId);
    await assertOwned(db, waterSources, body.sourceId, userId);
    const equipment = await assertOwned(db, irrigationEquipment, body.equipmentId, userId) as typeof irrigationEquipment.$inferSelect | null;
    let volumeM3 = body.volumeM3 ?? null;
    let volumeEstimated = false;
    // Estimate only when the farmer gave hours and the pump has a known flow; never guess otherwise.
    if (volumeM3 == null && body.hours != null && equipment?.flowM3PerHour) {
      volumeM3 = Math.round(body.hours * equipment.flowM3PerHour * 10) / 10;
      volumeEstimated = true;
    }
    const [log] = await db.insert(irrigationLogs).values({ ...body, volumeM3, volumeEstimated, userId }).returning();
    reply.code(201);
    return { log };
  });
  app.delete('/irrigation-logs/:id', { preHandler: write }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [row] = await db.delete(irrigationLogs).where(and(eq(irrigationLogs.id, id), eq(irrigationLogs.userId, uid(req)))).returning({ id: irrigationLogs.id });
    if (!row) throw notFound();
    return { ok: true };
  });

  /* ---------------- Soil tests ---------------- */
  const withInterpretation = (t: typeof soilTests.$inferSelect) => ({ ...t, interpretation: interpretSoil(t) });
  app.get('/soil-tests', { preHandler: read }, async (req) => ({
    tests: (await db.select().from(soilTests).where(eq(soilTests.userId, uid(req))).orderBy(desc(soilTests.sampledOn))).map(withInterpretation),
  }));
  app.post('/soil-tests', { preHandler: write }, async (req, reply) => {
    const body = soilBody.parse(req.body);
    await assertOwned(db, plots, body.plotId, uid(req));
    await assertOwned(db, cropCycles, body.cropCycleId, uid(req));
    const [test] = await db.insert(soilTests).values({ ...body, userId: uid(req) }).returning();
    reply.code(201);
    return { test: withInterpretation(test) };
  });
  app.delete('/soil-tests/:id', { preHandler: write }, async (req) => {
    const { id } = idParam.parse(req.params);
    const [row] = await db.delete(soilTests).where(and(eq(soilTests.id, id), eq(soilTests.userId, uid(req)))).returning({ id: soilTests.id });
    if (!row) throw notFound();
    return { ok: true };
  });
}
