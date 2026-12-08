import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChevronRight, Inbox, LogIn, MessagesSquare, Phone, Plus, SendHorizonal, Siren } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, Skeleton, type Tone } from '../../components/ui/primitives';
import { EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { SelectInput, TextInput, inputCls } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, apiEnabled, type CaseStatus, type CaseType, type FarmCase } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { useApi } from '../../lib/useApi';
import { formatLongDate } from '../../lib/format';
import { PROVINCES } from '../../data/provinces';

const TYPES: CaseType[] = ['crop_problem', 'animal_health', 'outbreak', 'poisoning', 'mass_deaths', 'other'];
const STATUS_TONE: Record<CaseStatus, Tone> = { open: 'amber', in_progress: 'blue', resolved: 'green', closed: 'gray' };

function SignInFirst({ titleKey }: { titleKey: MessageKey }) {
  const { t } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  return (
    <>
      <PageHeader back title={t(titleKey)} />
      <Page className="pt-5"><Card><EmptyState icon={<MessagesSquare size={28} />} title={t(titleKey)} body={t('common.signInToUse')}
        action={apiEnabled ? <Button onClick={() => { auth.exitDemo(); navigate('/welcome'); }}><LogIn size={18} aria-hidden />{t('privacy.signIn')}</Button> : undefined} /></Card></Page>
    </>
  );
}

function CaseRow({ c, to }: { c: FarmCase; to: string }) {
  const { t, lang } = useI18n();
  return (
    <Link to={to} className="flex items-center gap-3 px-4 py-3 hover:bg-cream">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-semibold">{c.title}{c.urgent && <Badge tone="red"><Siren size={12} aria-hidden />{t('case.urgent')}</Badge>}</p>
        <p className="truncate text-xs text-ink-muted">{t(`case.t.${c.type}` as MessageKey)} · {formatLongDate(new Date(c.updatedAt), lang)}</p>
      </div>
      <Badge tone={STATUS_TONE[c.status]}>{t(`case.status.${c.status}` as MessageKey)}</Badge>
      <ChevronRight size={18} className="text-ink-faint" aria-hidden />
    </Link>
  );
}

export function CasesPage() {
  const { t } = useI18n();
  const live = useAuth().status === 'signedIn';
  const list = useApi(() => api.cases().then((r) => r.cases), [], live);
  if (!live) return <SignInFirst titleKey="case.title" />;
  return (
    <>
      <PageHeader back title={t('case.title')} actions={<Link to="/cases/new" aria-label={t('case.new')} className="flex h-12 w-12 items-center justify-center rounded-2xl bg-leaf-700 text-white"><Plus size={22} aria-hidden /></Link>} />
      <Page className="space-y-4 pt-5">
        {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-40" />}
        {list.data?.length === 0 && <Card><EmptyState icon={<MessagesSquare size={28} />} title={t('case.empty')} body={t('case.emptySub')}
          action={<Link to="/cases/new" className="inline-flex h-12 items-center gap-2 rounded-2xl bg-leaf-700 px-5 font-semibold text-white"><Plus size={18} aria-hidden />{t('case.new')}</Link>} /></Card>}
        {list.data && list.data.length > 0 && <Card className="divide-y divide-line overflow-hidden">{list.data.map((c) => <CaseRow key={c.id} c={c} to={`/cases/${c.id}`} />)}</Card>}
      </Page>
    </>
  );
}

export function NewCasePage() {
  const { t, lang } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [type, setType] = useState<CaseType>((params.get('type') as CaseType) || 'crop_problem');
  const [title, setTitle] = useState(params.get('title') ?? ''); const [desc, setDesc] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  if (auth.status !== 'signedIn') return <SignInFirst titleKey="case.new" />;
  const officerId = params.get('officer');
  const prov = PROVINCES.find((p) => p.code === auth.me?.profile?.provinceCode);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 3 || desc.trim().length < 10) { setError(t('err.validation_error')); return; }
    setBusy(true); setError(null);
    try { const r = await api.createCase({ type, title: title.trim(), description: desc.trim(), officerId }); navigate(`/cases/${r.case.id}`, { replace: true }); }
    catch (er) { setError(errorMessage(lang, er)); setBusy(false); }
  };
  return (
    <>
      <PageHeader back title={t('case.new')} />
      <Page className="pt-5">
        <form onSubmit={submit} className="space-y-4" noValidate>
          {['outbreak', 'poisoning', 'mass_deaths'].includes(type) && (
            <a href="tel:119" className="flex min-h-[56px] items-center gap-3 rounded-2xl bg-alert-500 px-4 font-bold text-white"><Phone size={20} aria-hidden />{t('report.humanEmergency')}</a>
          )}
          <Card className="space-y-4 p-5">
            <SelectInput label={t('case.type')} value={type} onChange={(e) => setType(e.target.value as CaseType)} options={TYPES.map((x) => ({ value: x, label: t(`case.t.${x}` as MessageKey) }))} />
            <TextInput label={t('case.subject')} value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} />
            <div>
              <label htmlFor="case-desc" className="mb-1.5 block text-sm font-semibold text-ink-soft">{t('case.describe')}</label>
              <textarea id="case-desc" rows={6} value={desc} maxLength={4000} onChange={(e) => setDesc(e.target.value)} className={clsx(inputCls, 'h-auto py-3')} />
              <p className="mt-1 text-xs text-ink-muted">{t('case.describeHelp')}</p>
            </div>
          </Card>
          {officerId ? <p className="text-sm text-ink-muted">{t('case.toOfficer')}</p> : prov && <p className="text-sm text-ink-muted">{t('case.province', { p: lang === 'km' ? prov.km : prov.en })}</p>}
          {error && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{error}</p>}
          <Button type="submit" size="lg" block disabled={busy}><SendHorizonal size={20} aria-hidden />{busy ? t('common.loading') : t('case.send')}</Button>
        </form>
      </Page>
    </>
  );
}

export function CaseDetailPage() {
  const { id = '' } = useParams();
  const { t, lang } = useI18n();
  const live = useAuth().status === 'signedIn';
  const detail = useApi(() => api.caseDetail(id), [id], live);
  const [reply, setReply] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  if (!live) return <SignInFirst titleKey="case.title" />;
  const d = detail.data;
  const send = async (e: FormEvent) => {
    e.preventDefault(); if (!reply.trim()) return;
    setBusy(true); setError(null);
    try { await api.caseMessage(id, reply.trim()); setReply(''); detail.reload(); } catch (er) { setError(errorMessage(lang, er)); } finally { setBusy(false); }
  };
  const setStatus = async (s: CaseStatus) => { await api.caseStatus(id, s).catch(() => undefined); detail.reload(); };
  return (
    <>
      <PageHeader back title={d?.case.title ?? t('case.title')} subtitle={d ? t(`case.t.${d.case.type}` as MessageKey) : undefined} />
      <Page className="space-y-4 pt-5 pb-8">
        {detail.failed && <Card><ErrorState onRetry={detail.reload} /></Card>}
        {!d && !detail.failed && <Skeleton className="h-64" />}
        {d && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={STATUS_TONE[d.case.status]}>{t(`case.status.${d.case.status}` as MessageKey)}</Badge>
              {d.case.urgent && <Badge tone="red"><Siren size={12} aria-hidden />{t('case.urgent')}</Badge>}
            </div>
            {d.viewerRole === 'officer' && d.farmer && (
              <Card className="flex items-center gap-3 p-4">
                <div className="flex-1"><p className="text-xs text-ink-muted">{t('case.farmer')}</p><p className="font-semibold">{d.farmer.name ?? '—'}</p></div>
                {d.farmer.phone && <a href={`tel:${d.farmer.phone}`} className="inline-flex h-12 items-center gap-2 rounded-2xl bg-leaf-700 px-4 font-semibold text-white"><Phone size={18} aria-hidden />{d.farmer.phone}</a>}
              </Card>
            )}
            <Card className="p-4">
              <p className="whitespace-pre-line text-ink-soft">{d.case.description}</p>
              <p className="mt-2 text-xs text-ink-faint">{formatLongDate(new Date(d.case.createdAt), lang)}</p>
            </Card>
            {d.viewerRole === 'farmer' && d.messages.length === 0 && <Notice tone="info">{t('case.noOfficerYet')}</Notice>}
            <ol className="space-y-3" aria-live="polite">
              {d.messages.map((m) => {
                const mineSide = m.authorRole === d.viewerRole;
                return (
                  <li key={m.id} className={clsx('flex', mineSide ? 'justify-end' : 'justify-start')}>
                    <div className={clsx('max-w-[85%] rounded-3xl px-4 py-3', mineSide ? 'rounded-tr-md bg-leaf-700 text-white' : 'rounded-tl-md border border-line bg-white')}>
                      <p className={clsx('text-xs font-semibold', mineSide ? 'text-leaf-100' : 'text-leaf-700')}>{mineSide ? t('case.you') : t(m.authorRole === 'officer' ? 'case.officer' : 'case.farmer')}</p>
                      <p className="whitespace-pre-line">{m.body}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
            {d.case.status !== 'closed' && (
              <form onSubmit={send} className="flex items-end gap-2">
                <label htmlFor="reply" className="sr-only">{t('case.reply')}</label>
                <textarea id="reply" rows={2} value={reply} maxLength={4000} onChange={(e) => setReply(e.target.value)} placeholder={t('case.reply')} className={clsx(inputCls, 'h-auto flex-1 py-3')} />
                <Button type="submit" size="icon" aria-label={t('ai.send')} disabled={busy || !reply.trim()}><SendHorizonal size={20} aria-hidden /></Button>
              </form>
            )}
            {error && <p role="alert" className="text-sm font-semibold text-alert-700">{error}</p>}
            {d.viewerRole === 'officer'
              ? <SelectInput label={t('case.setStatus')} value={d.case.status} onChange={(e) => setStatus(e.target.value as CaseStatus)}
                  options={(['open', 'in_progress', 'resolved', 'closed'] as const).map((s) => ({ value: s, label: t(`case.status.${s}` as MessageKey) }))} />
              : d.case.status !== 'closed' && <Button variant="ghost" onClick={() => setStatus('closed')}>{t('case.close')}</Button>}
          </>
        )}
      </Page>
    </>
  );
}

export function OfficerInboxPage() {
  const { t } = useI18n();
  const auth = useAuth();
  const allowed = auth.status === 'signedIn' && auth.can('cases:respond');
  const list = useApi(() => api.officerCases().then((r) => r.cases), [], allowed);
  if (!allowed) return <SignInFirst titleKey="case.inbox" />;
  return (
    <>
      <PageHeader back title={t('case.inbox')} />
      <Page className="space-y-4 pt-5">
        {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-40" />}
        {list.data?.length === 0 && <Card><EmptyState icon={<Inbox size={28} />} title={t('case.inboxEmpty')} /></Card>}
        {list.data && list.data.length > 0 && <Card className="divide-y divide-line overflow-hidden">{list.data.map((c) => <CaseRow key={c.id} c={c} to={`/cases/${c.id}`} />)}</Card>}
      </Page>
    </>
  );
}
