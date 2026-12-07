import { and, count, desc, eq, ilike, isNull, or, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { auditLogs, farmerProfiles, roleEnum, sessions, users } from '../../db/schema';
import { forbidden, maskEmail, maskPhone, notFound } from '../../lib/core';
import { canChangeRole, canManageUser } from '../../lib/rbac';
import { audit } from '../../lib/services';
import type { AppDeps } from '../../app';

const listQuery = z.object({
  q: z.string().trim().max(60).optional(),
  role: z.enum(roleEnum.enumValues).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});
const idParam = z.object({ id: z.string().uuid() });

export async function adminRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db, requireAuth } = deps;

  async function getTarget(id: string) {
    const [u] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!u) throw notFound();
    return u;
  }

  app.get('/users', { preHandler: requireAuth('users:read') }, async (req) => {
    const { q, role, limit, offset } = listQuery.parse(req.query);
    const conds: SQL[] = [];
    if (role) conds.push(eq(users.role, role));
    if (q) {
      const digits = q.replace(/\D/g, '');
      const byName = ilike(users.displayName, `%${q}%`);
      const byEmail = ilike(users.email, `%${q.toLowerCase()}%`);
      conds.push(digits.length >= 3 ? or(byName, byEmail, ilike(users.phone, `%${digits}%`))! : or(byName, byEmail)!);
    }
    const where = conds.length ? and(...conds) : undefined;
    const rows = await db.select({
      id: users.id, phone: users.phone, email: users.email, displayName: users.displayName, role: users.role, status: users.status,
      isDemo: users.isDemo, createdAt: users.createdAt, lastLoginAt: users.lastLoginAt, provinceCode: farmerProfiles.provinceCode,
    }).from(users).leftJoin(farmerProfiles, eq(farmerProfiles.userId, users.id)).where(where)
      .orderBy(desc(users.createdAt)).limit(limit).offset(offset);
    const [{ total }] = await db.select({ total: count() }).from(users).where(where);
    // Phone numbers are masked in lists; admins don't need full numbers to manage roles.
    return { total, users: rows.map((r) => ({ ...r, phone: r.phone ? maskPhone(r.phone) : null, email: r.email ? maskEmail(r.email) : null })) };
  });

  app.patch('/users/:id/role', { preHandler: requireAuth('users:manage') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { role } = z.object({ role: z.enum(roleEnum.enumValues) }).parse(req.body);
    const actor = { id: req.auth!.userId, role: req.auth!.role };
    const target = await getTarget(id);
    if (!canChangeRole(actor, target, role)) throw forbidden('role_change_not_allowed');
    await db.update(users).set({ role, updatedAt: new Date() }).where(eq(users.id, id));
    await audit(db, { actorId: actor.id, action: 'user.role_changed', targetType: 'user', targetId: id, metadata: { from: target.role, to: role } });
    return { id, role };
  });

  app.patch('/users/:id/status', { preHandler: requireAuth('users:manage') }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { status, reason } = z.object({ status: z.enum(['active', 'suspended']), reason: z.string().trim().min(3).max(300) }).parse(req.body);
    const actor = { id: req.auth!.userId, role: req.auth!.role };
    const target = await getTarget(id);
    if (!canManageUser(actor, target)) throw forbidden('user_change_not_allowed');
    await db.update(users).set({ status, updatedAt: new Date() }).where(eq(users.id, id));
    if (status === 'suspended') {
      await db.update(sessions).set({ revokedAt: new Date() }).where(and(eq(sessions.userId, id), isNull(sessions.revokedAt)));
    }
    await audit(db, { actorId: actor.id, action: `user.${status === 'suspended' ? 'suspended' : 'reactivated'}`, targetType: 'user', targetId: id, metadata: { reason } });
    return { id, status };
  });

  app.get('/audit-logs', { preHandler: requireAuth('audit:read') }, async (req) => {
    const { limit, offset } = listQuery.parse(req.query);
    const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(limit).offset(offset);
    return { logs: rows };
  });
}
