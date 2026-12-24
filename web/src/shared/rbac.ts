// Same roles and permissions as the server (server/src/lib/rbac.ts). In Firebase mode the Firestore
// security rules (firebase/firestore.rules) enforce them; this copy drives the app's screens.
import type { Role } from '../lib/api';

export const PERMISSIONS = [
  'self:read', 'self:write', 'users:read', 'users:manage', 'audit:read',
  'content:moderate', 'directory:verify', 'knowledge:manage', 'cases:respond',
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
export const can = (role: Role, p: Permission) => ROLE_PERMISSIONS[role].includes(p);

export function canChangeRole(actor: { id: string; role: Role }, target: { id: string; role: Role }, next: Role): boolean {
  if (!can(actor.role, 'users:manage') || actor.id === target.id) return false;
  if (actor.role === 'super_admin') return true;
  const rank = ROLE_RANK[actor.role];
  return ROLE_RANK[target.role] < rank && ROLE_RANK[next] < rank;
}
