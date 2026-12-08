import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, Moon } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Button, Card, Skeleton, Toggle } from '../../components/ui/primitives';
import { EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { TextInput } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, type NotificationPrefs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useApi } from '../../lib/useApi';
import { formatLongDate } from '../../lib/format';
import { readStore, writeStore } from '../../lib/storage';

/** Unread count for the bell on Home. Polls gently (every 2 minutes) while the app is open. */
export function useUnreadCount() {
  const live = useAuth().status === 'signedIn';
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!live) return;
    let alive = true;
    const load = () => api.notifications().then((r) => alive && setN(r.unread)).catch(() => undefined);
    load();
    const id = setInterval(load, 120_000);
    return () => { alive = false; clearInterval(id); };
  }, [live]);
  return n;
}

/** Device-side preferences that decide what Home shows (works in demo mode too). */
export const localPrefs = {
  get: () => readStore<{ tasks: boolean; weather: boolean }>('homePrefs', { tasks: true, weather: true }),
  set: (p: { tasks: boolean; weather: boolean }) => writeStore('homePrefs', p),
};

export function NotificationsPage() {
  const { t, lang } = useI18n();
  const live = useAuth().status === 'signedIn';
  const list = useApi(() => api.notifications(), [], live);
  const prefsQ = useApi(() => api.notificationPrefs().then((r) => r.prefs), [], live);
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [local, setLocal] = useState(localPrefs.get());
  useEffect(() => { if (prefsQ.data) setPrefs(prefsQ.data); }, [prefsQ.data]);

  const update = (patch: Partial<NotificationPrefs>) => {
    if (patch.tasks !== undefined || patch.weather !== undefined) {
      const next = { ...local, ...('tasks' in patch ? { tasks: patch.tasks! } : {}), ...('weather' in patch ? { weather: patch.weather! } : {}) };
      setLocal(next); localPrefs.set(next);
    }
    if (!live) return;
    setPrefs((p) => (p ? { ...p, ...patch } : p));
    api.setNotificationPrefs(patch).catch(prefsQ.reload);
  };
  const p = prefs ?? { tasks: local.tasks, weather: local.weather, cases: true, market: true, quietStart: '21:00', quietEnd: '05:30' };

  return (
    <>
      <PageHeader back title={t('notif.title')} actions={live && list.data?.unread ? <Button variant="ghost" size="icon" aria-label={t('notif.markAll')} onClick={async () => { await api.markRead(); list.reload(); }}><CheckCheck size={20} aria-hidden /></Button> : undefined} />
      <Page className="space-y-6 pt-5">
        {live && (
          <section className="space-y-3">
            {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
            {!list.data && !list.failed && <Skeleton className="h-32" />}
            {list.data?.notifications.length === 0 && <Card><EmptyState icon={<Bell size={28} />} title={t('notif.empty')} /></Card>}
            {list.data && list.data.notifications.length > 0 && (
              <Card className="divide-y divide-line overflow-hidden">
                {list.data.notifications.map((n) => {
                  const text = t(n.titleKey as MessageKey, n.params);
                  const inner = (
                    <div className={clsx('flex items-start gap-3 px-4 py-3', !n.readAt && 'bg-leaf-50')}>
                      <span className={clsx('mt-2 h-2 w-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-leaf-600')} aria-hidden />
                      <div className="min-w-0 flex-1"><p className={clsx(!n.readAt && 'font-semibold')}>{text}</p><p className="text-xs text-ink-muted">{formatLongDate(new Date(n.createdAt), lang)}</p></div>
                    </div>
                  );
                  return n.link ? <Link key={n.id} to={n.link} onClick={() => !n.readAt && api.markRead([n.id])}>{inner}</Link> : <div key={n.id}>{inner}</div>;
                })}
              </Card>
            )}
          </section>
        )}
        <section className="space-y-3" aria-labelledby="np">
          <h2 id="np" className="text-lg font-bold">{t('notif.prefs')}</h2>
          <Card className="divide-y divide-line">
            {(['tasks', 'weather', ...(live ? ['cases', 'market'] : [])] as const).map((k) => (
              <div key={k} className="flex items-center justify-between gap-3 p-4">
                <span className="font-semibold">{t(`notif.p.${k}` as MessageKey)}</span>
                <Toggle checked={(p as unknown as Record<string, boolean>)[k]} onChange={(v) => update({ [k]: v } as Partial<NotificationPrefs>)} label={t(`notif.p.${k}` as MessageKey)} />
              </div>
            ))}
          </Card>
          {live && (
            <Card className="space-y-3 p-4">
              <p className="flex items-center gap-2 font-semibold"><Moon size={18} aria-hidden />{t('notif.quiet')}</p>
              <div className="grid grid-cols-2 gap-3">
                <TextInput label={t('notif.quietFrom')} type="time" value={p.quietStart ?? ''} onChange={(e) => update({ quietStart: e.target.value || null })} />
                <TextInput label={t('notif.quietTo')} type="time" value={p.quietEnd ?? ''} onChange={(e) => update({ quietEnd: e.target.value || null })} />
              </div>
            </Card>
          )}
          <Notice tone="integration">{t('notif.pushNote')}</Notice>
        </section>
      </Page>
    </>
  );
}
