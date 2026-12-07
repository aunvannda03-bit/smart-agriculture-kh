import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Search, UsersRound } from 'lucide-react';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Card, DemoBadge, Skeleton } from '../../components/ui/primitives';
import { EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, type AdminUser, type Role } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { PROVINCES } from '../../data/provinces';

const ROLES: Role[] = ['farmer', 'officer', 'moderator', 'admin', 'super_admin'];
const RANK: Record<Role, number> = { farmer: 0, officer: 1, moderator: 2, admin: 3, super_admin: 4 };

/** Minimal user & role management (Phase 2). The full admin dashboard arrives in Phase 5. The server enforces every rule. */
export function AdminUsersPage() {
  const { t, lang, n } = useI18n();
  const auth = useAuth();
  const [q, setQ] = useState('');
  const [data, setData] = useState<{ total: number; users: AdminUser[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback((query: string) => {
    setFailed(false);
    api.adminUsers(query).then(setData).catch(() => setFailed(true));
  }, []);
  useEffect(() => {
    const id = setTimeout(() => load(q), 250);
    return () => clearTimeout(id);
  }, [q, load]);

  if (auth.status !== 'signedIn' || !auth.can('users:read')) return <Navigate to="/more" replace />;
  const myRole = auth.me!.user.role;
  const myId = auth.me!.user.id;
  const assignable = (target: AdminUser) => (r: Role) => myRole === 'super_admin' || (RANK[r] < RANK[myRole] && RANK[target.role] < RANK[myRole]);

  const changeRole = async (u: AdminUser, role: Role) => {
    setNotice(null);
    try {
      await api.setRole(u.id, role);
      setData((d) => d && { ...d, users: d.users.map((x) => (x.id === u.id ? { ...x, role } : x)) });
      setNotice({ ok: true, text: `${t('admin.roleChanged')}: ${u.displayName ?? u.phone} → ${t(`role.${role}` as MessageKey)}` });
    } catch (err) {
      setNotice({ ok: false, text: errorMessage(lang, err) });
    }
  };

  return (
    <>
      <PageHeader back title={t('admin.title')} subtitle={data ? t('admin.total', { n: data.total }) : undefined} />
      <Page wide className="space-y-4 pt-5">
        <p className="text-sm text-ink-muted">{t('admin.desc')}</p>
        <div className="relative">
          <Search size={20} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-faint" aria-hidden />
          <label htmlFor="user-search" className="sr-only">{t('admin.search')}</label>
          <input id="user-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('admin.search')} className="h-12 w-full rounded-2xl border border-line bg-white pl-12 pr-4 text-base focus:border-leaf-500 focus:outline-none" />
        </div>
        {notice && <Notice tone={notice.ok ? 'info' : 'danger'}>{notice.text}</Notice>}
        {failed && <Card><ErrorState onRetry={() => load(q)} /></Card>}
        {!data && !failed && <Card className="space-y-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14" />)}</Card>}
        {data && data.users.length === 0 && <Card><EmptyState icon={<UsersRound size={28} />} title={t('officers.noMatch')} /></Card>}
        {data && data.users.length > 0 && (
          <Card className="divide-y divide-line">
            {data.users.map((u) => {
              const prov = PROVINCES.find((p) => p.code === u.provinceCode);
              const isMe = u.id === myId;
              const allowed = assignable(u);
              return (
                <div key={u.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                      {u.displayName ?? '—'}
                      {isMe && <Badge tone="green">{t('admin.you')}</Badge>}
                      {u.isDemo && <DemoBadge />}
                      {u.status === 'suspended' && <Badge tone="red">{t('admin.suspended')}</Badge>}
                    </p>
                    <p className="text-sm text-ink-muted">{u.phone ?? u.email ?? '—'}{prov ? ` · ${lang === 'km' ? prov.km : prov.en}` : ''}</p>
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <span className="sr-only">{t('admin.role')}: {u.displayName}</span>
                    <select
                      value={u.role}
                      disabled={isMe || (myRole !== 'super_admin' && RANK[u.role] >= RANK[myRole])}
                      onChange={(e) => changeRole(u, e.target.value as Role)}
                      className="h-11 min-w-[190px] rounded-xl border border-line bg-white px-3 font-semibold disabled:bg-cream-100 disabled:text-ink-muted"
                    >
                      {ROLES.map((r) => <option key={r} value={r} disabled={r !== u.role && !allowed(r)}>{t(`role.${r}` as MessageKey)}</option>)}
                    </select>
                  </label>
                </div>
              );
            })}
          </Card>
        )}
        <p className="text-xs text-ink-faint">{n(data?.users.length ?? 0)} / {n(data?.total ?? 0)}</p>
      </Page>
    </>
  );
}
