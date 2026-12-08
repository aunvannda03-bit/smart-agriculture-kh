import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, ChevronRight, CloudRain, Megaphone, Moon } from 'lucide-react';
import { usePendingDisasters } from '../disasters/DisasterPages';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Button, Card, Segmented, Skeleton, Toggle } from '../../components/ui/primitives';
import { EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { SelectInput, Sheet, TextInput, inputCls, todayIso } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, cloudMode, type FarmAlert, type NotificationPrefs } from '../../lib/api';
import { AlertCard } from '../alerts/AlertsPage';
import { errorMessage, useAuth } from '../../lib/auth';
import { useApi } from '../../lib/useApi';
import { formatLongDate } from '../../lib/format';
import { readStore, writeStore } from '../../lib/storage';

/** Notices and alerts already seen on the bell page, so the badge counts only new ones. */
const seenAlerts = {
  get: () => new Set(readStore<string[]>('seenAlerts', [])),
  mark: (ids: string[]) => writeStore('seenAlerts', [...new Set([...readStore<string[]>('seenAlerts', []), ...ids])].slice(-300)),
};

/** Unread count for the bell on Home: personal notifications plus notices not seen yet. Polls every 2 minutes. */
export function useUnreadCount() {
  const auth = useAuth();
  const live = auth.status === 'signedIn';
  const reviewer = live && cloudMode && auth.can('knowledge:manage');
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!live) return;
    let alive = true;
    const load = () => Promise.all([
      api.notifications().then((r) => r.unread).catch(() => 0),
      cloudMode ? api.alerts.list().then((r) => { const seen = seenAlerts.get(); return r.alerts.filter((a) => !seen.has(a.id)).length; }).catch(() => 0) : Promise.resolve(0),
      // Admins: disaster reports waiting for a check.
      reviewer ? api.disasters.adminList('pending').then((r) => r.reports.length).catch(() => 0) : Promise.resolve(0),
    ]).then(([a, b, c]) => alive && setN(a + b + c));
    load();
    const id = setInterval(load, 120_000);
    return () => { alive = false; clearInterval(id); };
  }, [live, reviewer]);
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
  const auth = useAuth();
  const list = useApi(() => api.notifications(), [], live);
  const notices = useApi(() => api.alerts.list().then((r) => r.alerts), [], live && cloudMode);
  const canSend = live && cloudMode && auth.can('knowledge:manage');
  const [sending, setSending] = useState(false);
  useEffect(() => { if (notices.data) seenAlerts.mark(notices.data.map((a) => a.id)); }, [notices.data]);
  const pendingReports = usePendingDisasters(canSend);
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
        {canSend && (
          <Button size="lg" block onClick={() => setSending(true)}><Megaphone size={20} aria-hidden />{t('notif.broadcast')}</Button>
        )}
        {pendingReports > 0 && (
          <Link to="/admin/disasters" className="flex min-h-[56px] items-center gap-3 rounded-2xl border-2 border-harvest-100 bg-harvest-50 px-4 py-3 font-semibold text-harvest-700">
            <CloudRain size={22} aria-hidden /><span className="flex-1">{t('dis.pendingNotice', { n: pendingReports })}</span><ChevronRight size={18} aria-hidden />
          </Link>
        )}
        {notices.data && notices.data.length > 0 && (
          <section className="space-y-3" aria-labelledby="nn">
            <h2 id="nn" className="text-lg font-bold">{t('notif.notices')}</h2>
            {notices.data.map((a) => <AlertCard key={a.id} a={a} clamp />)}
          </section>
        )}
        {live && (
          <section className="space-y-3">
            {notices.data && notices.data.length > 0 && <h2 className="text-lg font-bold">{t('notif.mine')}</h2>}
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
      {canSend && <BroadcastSheet open={sending} onClose={() => setSending(false)} onSent={notices.reload} />}
    </>
  );
}

const DURATIONS = [1, 3, 7, 14, 30] as const;
const plusDays = (iso: string, days: number) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Admin: a notice to every user, shown on everyone's bell page until the chosen day ends. */
function BroadcastSheet({ open, onClose, onSent }: { open: boolean; onClose: () => void; onSent: () => void }) {
  const { t, n, lang } = useI18n();
  const [f, setF] = useState({ title: '', body: '', severity: 'info' as FarmAlert['severity'], days: '3', until: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const today = todayIso();
  // "N days" counts today as the first day.
  const until = f.days === 'custom' ? f.until : plusDays(today, Number(f.days) - 1);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null);
    if (!until || until < today) { setMsg(t('notif.badUntil')); return; }
    setBusy(true);
    try {
      await api.alerts.create({ title: f.title.trim(), body: f.body.trim(), kind: 'announcement', severity: f.severity, provinces: [], validUntil: until });
      setF({ title: '', body: '', severity: 'info', days: '3', until: '' }); onSent(); onClose();
    } catch (er) { setMsg(errorMessage(lang, er)); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} title={t('notif.broadcast')} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <p className="text-sm text-ink-muted">{t('notif.broadcastHelp')}</p>
        <TextInput label={t('adm.alertTitle')} value={f.title} maxLength={160} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <div>
          <label htmlFor="bc-body" className="mb-1.5 block text-sm font-semibold text-ink-soft">{t('notif.message')}</label>
          <textarea id="bc-body" rows={5} maxLength={4000} className={clsx(inputCls, 'h-auto py-3')} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        </div>
        <Segmented label={t('alert.severity')} value={f.severity} onChange={(v) => setF({ ...f, severity: v })}
          options={(['info', 'warning', 'danger'] as const).map((v) => ({ value: v, label: t(`alert.sev.${v}` as MessageKey) }))} />
        <SelectInput label={t('notif.duration')} value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })}
          options={[...DURATIONS.map((d) => ({ value: String(d), label: t('notif.days', { n: d }) })), { value: 'custom', label: t('notif.pickDate') }]} />
        {f.days === 'custom' && <TextInput label={t('notif.until')} type="date" min={today} value={f.until} onChange={(e) => setF({ ...f, until: e.target.value })} />}
        {until && until >= today && <p className="text-sm text-ink-muted">{t('alert.until', { d: formatLongDate(new Date(`${until}T00:00:00`), lang) })}{f.days !== 'custom' && ` · ${t('notif.days', { n: n(Number(f.days)) })}`}</p>}
        {msg && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{msg}</p>}
        <Button type="submit" size="lg" block disabled={busy || f.title.trim().length < 3 || f.body.trim().length < 5}><Megaphone size={18} aria-hidden />{t('notif.send')}</Button>
      </form>
    </Sheet>
  );
}
