import type { Role } from '../db/schema';

/**
 * Role-based access control. Permissions are granted per role; route handlers ask for a permission,
 * never for a role name, so roles can evolve without touching routes.
 */
export const PERMISSIONS = [
  'self:read', 'self:write',            // own account, profile, consents, tasks, uploads
  'users:read', 'users:manage',          // list users, change roles, suspend
  'audit:read',
  'content:moderate',                    // community & marketplace moderation (Phase 5)
  'directory:verify',                    // approve officer directory entries (Phase 3)
  'knowledge:manage',                    // library and RAG sources (Phase 3/4)
  'cases:respond',                       // officers answer farmer cases (Phase 3)
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_RANK: Record<Role, number> = { farmer: 0, officer: 1, moderator: 2, admin: 3, super_admin: 4 };

const SELF: Permission[] = ['self:read', 'self:write'];
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  farmer: SELF,
  officer: [...SELF, 'cases:respond'],
  moderator: [...SELF, 'content:moderate'],
  admin: [...SELF, 'users:read', 'users:manage', 'audit:read', 'content:moderate', 'directory:verify', 'knowledge:manage', 'cases:respond'],
  super_admin: PERMISSIONS,
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/**
 * May `actor` change `target`'s role to `next`?
 * - Never your own role (prevents self-escalation and accidental lock-out).
 * - Non-super-admins may only manage users strictly below them, and only assign roles strictly below them.
 */
export function canChangeRole(actor: { id: string; role: Role }, target: { id: string; role: Role }, next: Role): boolean {
  if (!can(actor.role, 'users:manage')) return false;
  if (actor.id === target.id) return false;
  if (actor.role === 'super_admin') return true;
  const rank = ROLE_RANK[actor.role];
  return ROLE_RANK[target.role] < rank && ROLE_RANK[next] < rank;
}

/** Same rule for suspending/reactivating accounts. */
export function canManageUser(actor: { id: string; role: Role }, target: { id: string; role: Role }): boolean {
  if (!can(actor.role, 'users:manage') || actor.id === target.id) return false;
  return actor.role === 'super_admin' || ROLE_RANK[target.role] < ROLE_RANK[actor.role];
}
