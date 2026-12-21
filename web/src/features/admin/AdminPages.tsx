import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { BarChart3, BellRing, CloudRain, BookOpenText, Building2, Handshake, BookOpen, CheckCircle2, ChevronRight, History, KeyRound, Landmark, MessagesSquare, Pencil, Plus, Siren, Sparkles, Store, Tag, Trash2, UsersRound, XCircle } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, IconTile, Segmented, Skeleton, type Tone } from '../../components/ui/primitives';
import { ConfirmDialog, EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { NumberInput, SelectInput, Sheet, TextInput, inputCls, num, todayIso } from '../../components/ui/form';
import { PhotoPicker } from '../../components/ui/PhotoPicker';
import { CoverField, PdfField } from '../../components/ui/PdfField';
import { DOC_CATS, subcategoriesFor } from '../../data/knowledge';
import { useI18n } from '../../i18n/I18nProvider';
import { EXPERTISE, isListed } from '../../data/officers';
import type { MessageKey } from '../../i18n/km';
import { api, cloudMode, type AdminStats, type DocCategory, type MarketPrice, type ReviewStatus } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { useApi } from '../../lib/useApi';
import { formatLongDate } from '../../lib/format';
import { PROVINCES } from '../../data/provinces';
import { useMoneyFmt } from '../market/LiveMarket';

/** Small edit + delete buttons for an admin list item. */
export function EditDelete({ onEdit, onDelete }: { onEdit?: () => void; onDelete: () => void }) {
  const { t } = useI18n();
  return (
    <>
      {onEdit && <Button variant="secondary" className="h-11 text-sm" onClick={onEdit}><Pencil size={16} aria-hidden />{t('adm.edit')}</Button>}
      <Button variant="ghost" className="h-11 text-sm text-alert-700" onClick={onDelete}><Trash2 size={16} aria-hidden />{t('form.delete')}</Button>
    </>
  );
}

export const err = (m: string | null) => m && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{m}</p>;
export function Guard({ perm, children }: { perm: string; children: ReactNode }) {
  const auth = useAuth();
  if (auth.status !== 'signedIn' || !auth.can(perm)) return <Navigate to="/more" replace />;
  return <>{children}</>;
}

export function AdminHubPage() {
  const { t } = useI18n();
  const auth = useAuth();
  const items = [
    { to: '/admin/library', key: 'adm.library', icon: <BookOpen size={22} />, perm: 'knowledge:manage' },
    { to: '/admin/officers', key: 'adm.officers', icon: <Landmark size={22} />, perm: 'directory:verify' },
    { to: '/admin/market', key: 'adm.moderation', icon: <Store size={22} />, perm: 'content:moderate' },
    { to: '/admin/prices', key: 'adm.prices', icon: <Tag size={22} />, perm: 'knowledge:manage' },
    { to: '/admin/users', key: 'admin.title', icon: <UsersRound size={22} />, perm: 'users:read' },
    ...(cloudMode ? [{ to: '/admin/accounts', key: 'adm.accounts', icon: <KeyRound size={22} />, perm: 'users:manage' }] : []),
    ...(cloudMode ? [{ to: '/admin/disasters', key: 'dis.adminTitle', icon: <CloudRain size={22} />, perm: 'knowledge:manage' }] : []),
    ...(cloudMode ? [{ to: '/admin/stats', key: 'stats.title', icon: <BarChart3 size={22} />, perm: 'knowledge:manage' }] : []),
    ...(cloudMode ? [{ to: '/admin/alerts', key: 'adm.alerts', icon: <BellRing size={22} />, perm: 'knowledge:manage' }] : []),
    ...(cloudMode ? [{ to: '/admin/opportunities', key: 'opp.title', icon: <Handshake size={22} />, perm: 'knowledge:manage' }] : []),
    ...(cloudMode ? [{ to: '/admin/ai-files', key: 'aif.title', icon: <Sparkles size={22} />, perm: 'knowledge:manage' }] : []),
    ...(cloudMode ? [{ to: '/knowledge', key: 'know.title', icon: <BookOpenText size={22} />, perm: 'knowledge:manage' }] : []),
    ...(cloudMode ? [{ to: '/admin/coops', key: 'adm.coops', icon: <Building2 size={22} />, perm: 'knowledge:manage' }] : []),
    ...(cloudMode ? [{ to: '/admin/community', key: 'adm.community', icon: <MessagesSquare size={22} />, perm: 'content:moderate' }] : []),
    ...(cloudMode ? [{ to: '/admin/audit', key: 'adm.audit', icon: <History size={22} />, perm: 'audit:read' }] : []),
    ...(cloudMode && auth.me?.user.role === 'super_admin' ? [{ to: '/admin/ai', key: 'admin.ai', icon: <Sparkles size={22} />, perm: 'users:manage' }] : []),
  ].filter((i) => auth.can(i.perm));
  const stats = useApi(() => api.adminStats(), [], cloudMode && auth.can('users:read'));
  return (
    <Guard perm="content:moderate">
      <PageHeader back title={t('adm.title')} />
      <Page className="space-y-3 pt-5">
        {stats.data && <Dashboard s={stats.data} />}
        {items.map((i) => (
          <Link key={i.to} to={i.to}><Card className="flex items-center gap-4 p-4 transition-shadow hover:shadow-lift"><IconTile tone="green">{i.icon}</IconTile><span className="flex-1 font-bold">{t(i.key as MessageKey)}</span><ChevronRight className="text-ink-faint" aria-hidden /></Card></Link>
        ))}
        <p className="text-xs text-ink-muted">{t('adm.fourEyes')}</p>
      </Page>
    </Guard>
  );
}

/** What needs attention today: people, open cases and review queues. */
function Dashboard({ s }: { s: AdminStats }) {
  const { t, n } = useI18n();
  const tile = (label: string, value: number, to?: string, alert?: boolean) => {
    const body = (
      <Card className={clsx('p-4', alert && value > 0 && 'border-alert-100 bg-alert-50')}>
        <p className={clsx('text-2xl font-bold', alert && value > 0 ? 'text-alert-700' : 'text-ink')}>{n(value)}</p>
        <p className="text-xs text-ink-muted">{label}</p>
      </Card>
    );
    return to ? <Link key={label} to={to}>{body}</Link> : <div key={label}>{body}</div>;
  };
  return (
    <section aria-label={t('adm.dashboard')} className="space-y-3 pb-2">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tile(t('adm.st.users'), s.users.total, '/admin/users')}
        {tile(t('adm.st.newWeek'), s.users.newThisWeek)}
        {tile(t('adm.st.openCases'), s.cases.open, '/officer/cases')}
        {tile(t('adm.st.urgent'), s.cases.urgent, '/officer/cases', true)}
      </div>
      <p className="flex items-center gap-2 text-sm font-semibold text-ink-soft"><Siren size={16} aria-hidden />{t('adm.st.queues')}</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tile(t('adm.library'), s.queues.documents, '/admin/library', true)}
        {tile(t('adm.officers'), s.queues.officers, '/admin/officers', true)}
        {tile(t('adm.moderation'), s.queues.listings, '/admin/market', true)}
        {tile(t('adm.community'), s.queues.posts, '/admin/community', true)}
      </div>
      <p className="text-xs text-ink-muted">{t('adm.st.roles')}: {Object.entries(s.users.byRole).map(([r, c]) => `${t(`role.${r}` as MessageKey)} ${n(c)}`).join(' · ')} · {t('privacy.guest')} {n(s.users.guests)}</p>
    </section>
  );
}

/* ---------------- Community moderation ---------------- */
export function AdminCommunityPage() {
  const { t, lang } = useI18n();
  const list = useApi(() => api.community.queue('hidden').then((r) => r.posts), []);
  const [msg, setMsg] = useState<string | null>(null);
  const decide = async (id: string, d: 'restore' | 'remove') => {
    setMsg(null);
    try { await api.community.moderate(id, d); list.reload(); } catch (e) { setMsg(errorMessage(lang, e)); }
  };
  return (
    <Guard perm="content:moderate">
      <PageHeader back title={t('adm.community')} />
      <Page wide className="space-y-4 pt-5">
        <p className="text-sm text-ink-muted">{t('adm.communityHelp')}</p>
        {msg && <Notice tone="danger">{msg}</Notice>}
        {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-40" />}
        {list.data?.length === 0 && <Card><EmptyState title={t('adm.queueEmpty')} /></Card>}
        {list.data?.map((p) => (
          <Card key={p.id} className="space-y-2 p-4">
            <div className="flex flex-wrap items-center gap-2"><Badge tone="red">{t('adm.reports', { n: p.reports?.length ?? 0 })}</Badge><span className="text-xs text-ink-muted">{p.authorName ?? '—'} · {formatLongDate(new Date(p.createdAt), lang)}</span></div>
            <Link to={`/community/${p.id}`} className="block whitespace-pre-line hover:underline">{p.text}</Link>
            {p.reports?.map((r, i) => <p key={i} className="text-xs text-alert-700">• {t(`com.rr.${r.reason}` as MessageKey)}{r.details ? `: ${r.details}` : ''}</p>)}
            <div className="flex gap-2">
              <Button className="h-11 text-sm" onClick={() => decide(p.id, 'restore')}><CheckCircle2 size={16} aria-hidden />{t('adm.restore')}</Button>
              <Button variant="danger" className="h-11 text-sm" onClick={() => decide(p.id, 'remove')}><XCircle size={16} aria-hidden />{t('form.delete')}</Button>
            </div>
          </Card>
        ))}
      </Page>
    </Guard>
  );
}

/* ---------------- Audit trail ---------------- */
export function AdminAuditPage() {
  const { t, lang } = useI18n();
  const list = useApi(() => api.adminAudit().then((r) => r.entries), []);
  return (
    <Guard perm="audit:read">
      <PageHeader back title={t('adm.audit')} subtitle={t('adm.auditSub')} />
      <Page className="space-y-3 pt-5">
        {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-40" />}
        {list.data?.length === 0 && <Card><EmptyState title={t('adm.queueEmpty')} /></Card>}
        {list.data && list.data.length > 0 && (
          <Card className="divide-y divide-line overflow-hidden">
            {list.data.map((e) => (
              <div key={e.id} className="px-4 py-3">
                <p className="font-mono text-sm font-semibold">{e.action}</p>
                <p className="text-xs text-ink-muted">{e.actorName ?? '—'} · {new Date(e.createdAt).toLocaleString(lang === 'km' ? 'km-KH' : 'en-GB')}</p>
              </div>
            ))}
          </Card>
        )}
      </Page>
    </Guard>
  );
}

/* ---------------- AI settings (super admin, Firebase mode) ---------------- */
export function AdminAiPage() {
  const { t, lang } = useI18n();
  const auth = useAuth();
  const cfg = useApi(() => api.adminAiConfig().then((r) => r.config), []);
  const [model, setModel] = useState<string | null>(null);
  const [limit, setLimit] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (auth.me?.user.role !== 'super_admin') return <Navigate to="/admin" replace />;
  const m = model ?? cfg.data?.model ?? '';
  const l = limit ?? (cfg.data ? String(cfg.data.dailyLimit) : '');
  const save = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null);
    try {
      await api.setAdminAiConfig({ model: m.trim(), dailyLimit: Math.round(num(l)) });
      setMsg({ ok: true, text: t('admin.aiSaved') });
    } catch (x) { setMsg({ ok: false, text: errorMessage(lang, x) }); }
  };
  return (
    <>
      <PageHeader back title={t('admin.ai')} subtitle={t('admin.aiSub')} />
      <Page className="pt-5">
        {cfg.failed ? <ErrorState onRetry={cfg.reload} /> : !cfg.data ? <Skeleton className="h-48" /> : (
          <Card className="p-5">
            <form onSubmit={save} className="space-y-4">
              <TextInput label={t('admin.aiModel')} value={m} onChange={(e) => setModel(e.target.value)} required pattern="gemini-[a-z0-9.\-]+" />
              <NumberInput label={t('admin.aiLimit')} value={l} onChange={setLimit} required />
              {msg && (msg.ok ? <p role="status" className="text-sm font-semibold text-leaf-700">{msg.text}</p> : err(msg.text))}
              <Button type="submit" block>{t('form.save')}</Button>
            </form>
          </Card>
        )}
      </Page>
    </>
  );
}

/* ---------------- Library review ---------------- */
const DOC_TONE: Record<ReviewStatus, Tone> = { draft: 'gray', in_review: 'amber', approved: 'green', archived: 'gray' };
const CATS = DOC_CATS as readonly DocCategory[];

export function AdminLibraryPage() {
  const { t, lang } = useI18n();
  const myId = useAuth().me?.user.id;
  const [status, setStatus] = useState<ReviewStatus>('in_review');
  const list = useApi(() => api.admin.library(status).then((r) => r.documents), [status]);
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const emptyDoc = { titleKm: '', titleEn: '', summaryKm: '', bodyKm: '', category: 'crops' as DocCategory, publisher: '', sourceUrl: '', publishedOn: todayIso(), pdfUrl: '', subcategory: '', thumbnail: null as string | null, categoryOther: '', pdfText: null as string | null };
  const [f, setF] = useState(emptyDoc);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; title: string } | null>(null);
  const startEdit = async (id: string) => {
    setMsg(null);
    try {
      const { document: d } = await api.doc(id);
      setF({ titleKm: d.titleKm, titleEn: d.titleEn ?? '', summaryKm: d.summaryKm ?? '', bodyKm: d.bodyKm, category: d.category, publisher: d.publisher ?? '', sourceUrl: d.sourceUrl ?? '', publishedOn: d.publishedOn ?? '', pdfUrl: d.pdfUrl ?? '', subcategory: d.subcategory ?? '', thumbnail: d.thumbnail ?? null, categoryOther: d.categoryOther ?? '', pdfText: null });
      setEditing(id); setCreating(true);
    } catch (e) { setMsg(errorMessage(lang, e)); }
  };
  const act = async (id: string, a: 'submit' | 'approve' | 'archive' | 'return') => {
    setMsg(null);
    const note = a === 'return' ? (notes[id] ?? '').trim() : undefined;
    if (a === 'return' && (!note || note.length < 3)) { setMsg(t('err.validation_error')); return; }
    try { await api.admin.docAction(id, a, note); list.reload(); } catch (e) { setMsg(errorMessage(lang, e)); }
  };
  const create = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null);
    if (f.titleKm.trim().length < 2 || !f.publishedOn) { setMsg(t('adm.docRequired')); return; }
    try {
      const body = { ...f, titleEn: f.titleEn || null, summaryKm: f.summaryKm || null, sourceUrl: f.sourceUrl || null, publishedOn: f.publishedOn, publisher: f.publisher.trim() || null, pdfText: f.pdfText || undefined, pdfUrl: f.pdfUrl.trim() || null, subcategory: subcategoriesFor(f.category).length && f.subcategory ? f.subcategory : null, categoryOther: f.category === 'other' && f.categoryOther.trim() ? f.categoryOther.trim() : null };
      if (editing) await api.admin.editDoc(editing, body); else await api.admin.createDoc(body);
      setCreating(false); setEditing(null); setF(emptyDoc); setStatus('draft'); list.reload();
    } catch (er) { setMsg(errorMessage(lang, er)); }
  };
  return (
    <Guard perm="knowledge:manage">
      <PageHeader back title={t('adm.library')} actions={<Button size="icon" aria-label={t('adm.newDoc')} onClick={() => { setEditing(null); setF(emptyDoc); setCreating(true); }}><Plus size={22} aria-hidden /></Button>} />
      <Page wide className="space-y-4 pt-5">
        <Segmented<ReviewStatus> label={t('adm.library')} value={status} onChange={setStatus} options={(['draft', 'in_review', 'approved', 'archived'] as const).map((s) => ({ value: s, label: t(`adm.st.${s}` as MessageKey) }))} />
        {msg && <Notice tone="danger">{msg}</Notice>}
        {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-40" />}
        {list.data?.length === 0 && <Card><EmptyState title={t('adm.queueEmpty')} /></Card>}
        {list.data?.map((d) => (
          <Card key={d.id} className="space-y-2 p-4">
            <div className="flex flex-wrap items-center gap-2"><Badge tone={DOC_TONE[d.status]}>{t(`adm.st.${d.status}` as MessageKey)}</Badge><Badge tone="green">{t(`dc.${d.category}` as MessageKey)}</Badge></div>
            <Link to={`/library/${d.id}`} className="block font-bold hover:underline">{d.titleKm}</Link>
            <p className="text-xs text-ink-muted">{[d.publisher, formatLongDate(new Date(d.updatedAt), lang)].filter(Boolean).join(' · ')}</p>
            {d.status === 'in_review' && <TextInput label={t('adm.note')} optional value={notes[d.id] ?? ''} onChange={(e) => setNotes({ ...notes, [d.id]: e.target.value })} />}
            <div className="flex flex-wrap gap-2">
              {d.status === 'draft' && <Button variant="secondary" className="h-11 text-sm" onClick={() => act(d.id, 'submit')}>{t('adm.submit')}</Button>}
              {d.status === 'in_review' && <Button className="h-11 text-sm" disabled={d.createdBy === myId} title={d.createdBy === myId ? t('adm.fourEyes') : undefined} onClick={() => act(d.id, 'approve')}><CheckCircle2 size={16} aria-hidden />{t('adm.approve')}</Button>}
              {d.status === 'in_review' && <Button variant="secondary" className="h-11 text-sm" onClick={() => act(d.id, 'return')}>{t('adm.return')}</Button>}
              {d.status !== 'archived' && <Button variant="ghost" className="h-11 text-sm" onClick={() => act(d.id, 'archive')}>{t('adm.archive')}</Button>}
              <EditDelete onEdit={d.status !== 'archived' ? () => void startEdit(d.id) : undefined} onDelete={() => setDeleting({ id: d.id, title: d.titleKm })} />
            </div>
            {d.status === 'in_review' && d.createdBy === myId && <p className="text-xs text-ink-muted">{t('adm.fourEyes')}</p>}
          </Card>
        ))}
      </Page>
      <ConfirmDialog open={!!deleting} danger title={t('adm.deleteTitle')} body={deleting ? `${deleting.title}. ${t('adm.deleteBody')}` : ''} confirmLabel={t('form.delete')}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => { const id = deleting!.id; setDeleting(null); try { await api.admin.deleteDoc(id); list.reload(); } catch (e) { setMsg(errorMessage(lang, e)); } }} />
      <Sheet open={creating} title={editing ? t('adm.editDoc') : t('adm.newDoc')} onClose={() => { setCreating(false); setEditing(null); }}>
        <form onSubmit={create} className="space-y-4" noValidate>
          {editing && <p className="rounded-xl bg-harvest-50 px-3 py-2 text-sm text-harvest-700">{t('adm.editReview')}</p>}
          <TextInput label={t('adm.titleKm')} value={f.titleKm} onChange={(e) => setF({ ...f, titleKm: e.target.value })} />
          <SelectInput label={t('fin.category')} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as DocCategory, subcategory: '' })} options={CATS.map((c) => ({ value: c, label: t(`dc.${c}` as MessageKey) }))} />
          {f.category === 'other' && <TextInput label={t('common.otherSpecify')} maxLength={80} value={f.categoryOther} onChange={(e) => setF({ ...f, categoryOther: e.target.value })} />}
          {subcategoriesFor(f.category).length > 0 && (
            <SelectInput label={t('lib.subcategory')} optional value={f.subcategory} onChange={(e) => setF({ ...f, subcategory: e.target.value })}
              options={[{ value: '', label: '—' }, ...subcategoriesFor(f.category).flatMap((g) => g.items.map((it) => ({ value: it.id, label: `${lang === 'km' ? g.group.km : g.group.en} › ${lang === 'km' ? it.km : it.en}` })))]} />
          )}
          <TextInput label={t('adm.publishedOn')} type="date" value={f.publishedOn} onChange={(e) => setF({ ...f, publishedOn: e.target.value })} />
          {cloudMode && <PdfField value={f.pdfUrl} onChange={(v) => setF((p) => ({ ...p, pdfUrl: v }))}
            onFile={(file) => { if (file.size > 80 * 1024 * 1024) return; /* very large PDFs: choose a cover picture instead */ void import('../../lib/pdf').then(({ pdfCoverAndText }) => pdfCoverAndText(file)).then(({ thumbnail, text }) => setF((p) => ({ ...p, thumbnail, pdfText: text }))).catch(() => undefined); }} />}
          {cloudMode && <CoverField value={f.thumbnail} onChange={(v) => setF((p) => ({ ...p, thumbnail: v }))} pdfUrl={f.pdfUrl} />}
          <details className="rounded-2xl border border-line bg-white px-4 py-2" open={!!(f.titleEn || f.summaryKm || f.bodyKm || f.publisher || f.sourceUrl)}>
            <summary className="min-h-[44px] cursor-pointer py-2 font-semibold text-ink-soft">{t('adm.moreOptional')}</summary>
            <div className="space-y-4 pb-3 pt-2">
              <TextInput label={t('adm.titleEn')} optional value={f.titleEn} onChange={(e) => setF({ ...f, titleEn: e.target.value })} />
              <TextInput label={t('adm.summaryKm')} optional value={f.summaryKm} onChange={(e) => setF({ ...f, summaryKm: e.target.value })} />
              <div><label htmlFor="bodyKm" className="mb-1.5 block text-sm font-semibold text-ink-soft">{t('adm.bodyKm')} <span className="font-normal text-ink-faint">({t('onb.optional')})</span></label>
                <textarea id="bodyKm" rows={6} className={clsx(inputCls, 'h-auto py-3')} value={f.bodyKm} onChange={(e) => setF({ ...f, bodyKm: e.target.value })} /></div>
              <TextInput label={t('lib.publisher')} optional value={f.publisher} placeholder="MAFF, CARDI, FAO…" onChange={(e) => setF({ ...f, publisher: e.target.value })} />
              <TextInput label={t('adm.sourceUrl')} optional type="url" value={f.sourceUrl} onChange={(e) => setF({ ...f, sourceUrl: e.target.value })} />
            </div>
          </details>
          {err(msg)}
          <Button type="submit" size="lg" block>{t('form.save')}</Button>
        </form>
      </Sheet>
    </Guard>
  );
}

/* ---------------- Officer verification ---------------- */

export function AdminOfficersPage() {
  const { t, lang } = useI18n();
  const myId = useAuth().me?.user.id;
  const [status, setStatus] = useState<'pending' | 'verified' | 'rejected'>('pending');
  const list = useApi(() => api.admin.officers(status).then((r) => r.officers), [status]);
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const emptyOfficer = { name: '', title: '', organization: '', provinceCode: 'PP', district: '', phone: '', email: '', verificationSource: '', accountPhone: '', officeAddress: '', communes: '', workingHours: '', expertise: [] as string[], expertiseOther: '', otherOn: false, photo: null as string | null };
  const [f, setF] = useState(emptyOfficer);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; title: string } | null>(null);
  const create = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null);
    const { accountPhone, expertiseOther, otherOn, ...rest } = f;
    const typed = otherOn ? expertiseOther.split(/[,،\n]/).map((x) => x.trim()).filter((x) => x.length >= 2) : [];
    const body = { ...rest, expertise: [...new Set([...f.expertise, ...typed])], district: f.district || null, phone: f.phone || null, email: f.email || null,
      officeAddress: f.officeAddress || null, workingHours: f.workingHours || null,
      communes: f.communes.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean),
      // When editing, an empty account field keeps the current link.
      ...(editing && !accountPhone ? {} : { accountPhone: accountPhone || null }) };
    try {
      if (editing) await api.admin.editOfficer(editing, body); else await api.admin.createOfficer(body);
      setCreating(false); setEditing(null); setF(emptyOfficer); setStatus('pending'); list.reload();
    } catch (er) { setMsg(errorMessage(lang, er)); }
  };
  return (
    <Guard perm="directory:verify">
      <PageHeader back title={t('adm.officers')} actions={<Button size="icon" aria-label={t('adm.newOfficer')} onClick={() => { setEditing(null); setF(emptyOfficer); setCreating(true); }}><Plus size={22} aria-hidden /></Button>} />
      <Page wide className="space-y-4 pt-5">
        <Segmented label={t('adm.officers')} value={status} onChange={setStatus} options={(['pending', 'verified', 'rejected'] as const).map((s) => ({ value: s, label: t(`adm.st.${s}` as MessageKey) }))} />
        {msg && <Notice tone="danger">{msg}</Notice>}
        {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-40" />}
        {list.data?.length === 0 && <Card><EmptyState title={t('adm.queueEmpty')} /></Card>}
        {list.data?.map((o) => {
          const prov = PROVINCES.find((p) => p.code === o.provinceCode);
          return (
            <Card key={o.id} className="space-y-2 p-4">
              <p className="font-bold">{o.name}</p>
              <p className="text-sm text-ink-muted">{o.title} · {o.organization}</p>
              <p className="text-sm text-ink-muted">{prov ? (lang === 'km' ? prov.km : prov.en) : o.provinceCode}{o.district ? `, ${o.district}` : ''}{o.phone ? ` · ${o.phone}` : ''}</p>
              <p className="rounded-xl bg-cream px-3 py-2 text-xs text-ink-soft">{t('adm.verificationSource')}: {o.verificationSource}</p>
              <div className="flex flex-wrap gap-2">
                <EditDelete
                  onEdit={() => { setF({ name: o.name, title: o.title, organization: o.organization, provinceCode: o.provinceCode, district: o.district ?? '', phone: o.phone ?? '', email: o.email ?? '', verificationSource: o.verificationSource ?? '', accountPhone: '', officeAddress: o.officeAddress ?? '', communes: (o.communes ?? []).join(', '), workingHours: o.workingHours ?? '', expertise: (o.expertise ?? []).filter(isListed), expertiseOther: (o.expertise ?? []).filter((x) => !isListed(x)).join(', '), otherOn: (o.expertise ?? []).some((x) => !isListed(x)), photo: o.photo ?? null }); setEditing(o.id); setCreating(true); }}
                  onDelete={() => setDeleting({ id: o.id, title: o.name })} />
              </div>
              {o.status === 'pending' && (
                <div className="flex flex-wrap gap-2">
                  <Button className="h-11 text-sm" disabled={o.createdBy === myId} onClick={async () => { try { await api.admin.verifyOfficer(o.id); list.reload(); } catch (e) { setMsg(errorMessage(lang, e)); } }}><CheckCircle2 size={16} aria-hidden />{t('adm.verify')}</Button>
                  <Button variant="secondary" className="h-11 text-sm" onClick={async () => { await api.admin.rejectOfficer(o.id, 'Could not confirm'); list.reload(); }}><XCircle size={16} aria-hidden />{t('adm.reject')}</Button>
                </div>
              )}
              {o.status === 'pending' && o.createdBy === myId && <p className="text-xs text-ink-muted">{t('adm.fourEyes')}</p>}
            </Card>
          );
        })}
      </Page>
      <ConfirmDialog open={!!deleting} danger title={t('adm.deleteTitle')} body={deleting ? `${deleting.title}. ${t('adm.deleteBody')}` : ''} confirmLabel={t('form.delete')}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => { const id = deleting!.id; setDeleting(null); try { await api.admin.deleteOfficer(id); list.reload(); } catch (e) { setMsg(errorMessage(lang, e)); } }} />
      <Sheet open={creating} title={editing ? t('adm.editOfficer') : t('adm.newOfficer')} onClose={() => { setCreating(false); setEditing(null); }}>
        <form onSubmit={create} className="space-y-4" noValidate>
          {editing && <p className="rounded-xl bg-harvest-50 px-3 py-2 text-sm text-harvest-700">{t('adm.editVerify')}</p>}
          <TextInput label={t('adm.name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <TextInput label={t('adm.role')} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <TextInput label={t('adm.org')} value={f.organization} onChange={(e) => setF({ ...f, organization: e.target.value })} />
          <SelectInput label={t('onb.province')} value={f.provinceCode} onChange={(e) => setF({ ...f, provinceCode: e.target.value })} options={PROVINCES.map((p) => ({ value: p.code, label: lang === 'km' ? p.km : p.en }))} />
          <TextInput label={t('onb.district')} optional value={f.district} onChange={(e) => setF({ ...f, district: e.target.value })} />
          {cloudMode && <TextInput label={t('off.communes')} optional help={t('coop.productsHelp')} value={f.communes} onChange={(e) => setF({ ...f, communes: e.target.value })} />}
          <TextInput label={t('adm.phone')} optional type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          <TextInput label={t('off.office')} optional value={f.officeAddress} onChange={(e) => setF({ ...f, officeAddress: e.target.value })} />
          {cloudMode && <TextInput label={t('off.hours')} optional placeholder={t('off.hoursPh')} value={f.workingHours} onChange={(e) => setF({ ...f, workingHours: e.target.value })} />}
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-ink-soft">{t('off.expertise')}</legend>
            <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
              {EXPERTISE.map((x) => (
                <label key={x} className="flex min-h-[48px] cursor-pointer items-center gap-3 px-4 py-2 hover:bg-cream">
                  <input type="checkbox" className="h-5 w-5 accent-leaf-700" checked={f.expertise.includes(x)} onChange={() => setF({ ...f, expertise: f.expertise.includes(x) ? f.expertise.filter((y) => y !== x) : [...f.expertise, x] })} />
                  <span>{t(`off.ex.${x}` as MessageKey)}</span>
                </label>
              ))}
              <label className="flex min-h-[48px] cursor-pointer items-center gap-3 px-4 py-2 hover:bg-cream">
                <input type="checkbox" className="h-5 w-5 accent-leaf-700" checked={f.otherOn} onChange={() => setF({ ...f, otherOn: !f.otherOn })} />
                <span>{t('coop.type.other')}</span>
              </label>
              {f.otherOn && (
                <div className="px-4 py-3">
                  <input aria-label={t('common.otherSpecify')} placeholder={t('common.otherSpecify')} value={f.expertiseOther} maxLength={180} autoFocus
                    onChange={(e) => setF({ ...f, expertiseOther: e.target.value })} className={inputCls} />
                  <p className="mt-1 text-xs text-ink-muted">{t('off.otherHelp')}</p>
                </div>
              )}
            </div>
          </fieldset>
          {cloudMode && <PhotoPicker label={t('off.photo')} value={f.photo} onChange={(v) => setF({ ...f, photo: v })} max={400} />}
          <TextInput label="Email" optional type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          <TextInput label={t('adm.accountPhone')} optional help={t('adm.accountPhoneHelp')} type="tel" value={f.accountPhone} onChange={(e) => setF({ ...f, accountPhone: e.target.value })} />
          <TextInput label={t('adm.verificationSource')} help={t('adm.verificationHelp')} value={f.verificationSource} onChange={(e) => setF({ ...f, verificationSource: e.target.value })} />
          {err(msg)}
          <Button type="submit" size="lg" block>{t('form.save')}</Button>
        </form>
      </Sheet>
    </Guard>
  );
}

/* ---------------- Market moderation ---------------- */
export function AdminMarketPage() {
  const { t, n, lang } = useI18n();
  const money = useMoneyFmt();
  const list = useApi(() => api.admin.listings('pending').then((r) => r.listings), []);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const decide = async (id: string, d: 'approve' | 'reject') => {
    setMsg(null);
    try { await api.admin.moderate(id, d, notes[id]); list.reload(); } catch (e) { setMsg(errorMessage(lang, e)); }
  };
  return (
    <Guard perm="content:moderate">
      <PageHeader back title={t('adm.moderation')} />
      <Page wide className="space-y-4 pt-5">
        {msg && <Notice tone="danger">{msg}</Notice>}
        {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-40" />}
        {list.data?.length === 0 && <Card><EmptyState title={t('adm.queueEmpty')} /></Card>}
        {list.data?.map((l) => (
          <Card key={l.id} className="space-y-2 p-4">
            <div className="flex flex-wrap items-center gap-2"><p className="font-bold">{l.title}</p>{(l.reports?.length ?? 0) > 0 && <Badge tone="red">{t('adm.reports', { n: l.reports!.length })}</Badge>}</div>
            <p className="text-sm text-ink-muted">{n(l.quantity)} {t(`mk.u.${l.unit}` as MessageKey)}{l.price != null ? ` · ${money(l.price, l.currency)}` : ''} · {l.sellerName ?? '—'}</p>
            {l.description && <p className="text-sm text-ink-soft">{l.description}</p>}
            {l.reports?.map((r, i) => <p key={i} className="text-xs text-alert-700">• {t(`mk.rr.${r.reason}` as MessageKey)}{r.details ? `: ${r.details}` : ''}</p>)}
            <TextInput label={t('adm.note')} optional value={notes[l.id] ?? ''} onChange={(e) => setNotes({ ...notes, [l.id]: e.target.value })} />
            <div className="flex gap-2">
              <Button className="h-11 text-sm" onClick={() => decide(l.id, 'approve')}><CheckCircle2 size={16} aria-hidden />{t('adm.approve')}</Button>
              <Button variant="danger" className="h-11 text-sm" onClick={() => decide(l.id, 'reject')}><XCircle size={16} aria-hidden />{t('adm.reject')}</Button>
            </div>
          </Card>
        ))}
      </Page>
    </Guard>
  );
}

export function AdminPricesPage() {
  const { t, lang } = useI18n();
  const money = useMoneyFmt();
  const emptyPrice = { product: '', productKm: '', productEn: '', market: '', provinceCode: '', unit: 'kg', price: '', currency: 'KHR', observedOn: todayIso(), source: '', sourceKind: 'market_survey', sourceUrl: '', category: 'crops' };
  const [f, setF] = useState(emptyPrice);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<MarketPrice | null>(null);
  const list = useApi(() => api.admin.prices().then((r) => r.prices), []);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null);
    const body = { ...f, price: num(f.price), provinceCode: f.provinceCode || null, productEn: f.productEn || null, sourceUrl: f.sourceUrl || null, category: f.category || null };
    try {
      if (editing) await api.admin.editPrice(editing, body); else await api.admin.addPrice(body);
      setMsg({ ok: true, text: `${f.productKm} ✓` }); setF(editing ? emptyPrice : { ...f, price: '' }); setEditing(null); list.reload();
    } catch (er) { setMsg({ ok: false, text: errorMessage(lang, er) }); }
  };
  const edit = (p: MarketPrice) => {
    setF({ product: p.product, productKm: p.productKm, productEn: p.productEn ?? '', market: p.market, provinceCode: p.provinceCode ?? '', unit: p.unit, price: String(p.price), currency: p.currency, observedOn: p.observedOn, source: p.source, sourceKind: p.sourceKind, sourceUrl: p.sourceUrl ?? '', category: p.category ?? '' });
    setEditing(p.id); setMsg(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  return (
    <Guard perm="knowledge:manage">
      <PageHeader back title={t('adm.prices')} />
      <Page className="pt-5">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Card className="space-y-4 p-5">
            <TextInput label={t('adm.productKm')} value={f.productKm} onChange={(e) => setF({ ...f, productKm: e.target.value })} />
            <SelectInput label={t('mk.category')} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} options={DOC_CATS.map((c) => ({ value: c, label: t(`dc.${c}` as MessageKey) }))} />
            <TextInput label={t('mk.market')} optional value={f.market} onChange={(e) => setF({ ...f, market: e.target.value })} />
            <SelectInput label={t('onb.province')} optional value={f.provinceCode} onChange={(e) => setF({ ...f, provinceCode: e.target.value })} options={[{ value: '', label: '—' }, ...PROVINCES.map((p) => ({ value: p.code, label: lang === 'km' ? p.km : p.en }))]} />
            <div className="grid grid-cols-3 gap-3">
              <NumberInput label={t('adm.price')} value={f.price} onChange={(v) => setF({ ...f, price: v })} />
              <SelectInput label={t('mk.unit')} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} options={(['kg', 'tonne', 'head'] as const).map((u) => ({ value: u, label: t(`mk.u.${u}` as MessageKey) }))} />
              <SelectInput label={t('fin.currency')} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} options={[{ value: 'KHR', label: '៛' }, { value: 'USD', label: '$' }]} />
            </div>
            <TextInput label={t('mk.observed')} type="date" value={f.observedOn} max={todayIso()} onChange={(e) => setF({ ...f, observedOn: e.target.value })} />
            <TextInput label={t('adm.source')} optional value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} />
            <SelectInput label={t('adm.sourceKind')} value={f.sourceKind} onChange={(e) => setF({ ...f, sourceKind: e.target.value })} options={(['official', 'market_survey', 'other'] as const).map((k) => ({ value: k, label: t(`mk.src.${k}` as MessageKey) }))} />
            <TextInput label={t('adm.sourceUrl')} optional type="url" value={f.sourceUrl} onChange={(e) => setF({ ...f, sourceUrl: e.target.value })} />
          </Card>
          {msg && <Notice tone={msg.ok ? 'info' : 'danger'}>{msg.text}</Notice>}
          <div className="flex gap-2">
            <Button type="submit" size="lg" block>{editing ? t('adm.saveChanges') : t('form.save')}</Button>
            {editing && <Button variant="secondary" size="lg" onClick={() => { setEditing(null); setF(emptyPrice); }}>{t('common.cancel')}</Button>}
          </div>
        </form>
        <h2 className="mb-3 mt-8 text-lg font-bold">{t('adm.priceList')}</h2>
        {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-32" />}
        {list.data?.length === 0 && <Card><EmptyState title={t('adm.queueEmpty')} /></Card>}
        <div className="space-y-3">
          {list.data?.map((p) => (
            <Card key={p.id} className={clsx('space-y-1 p-4', editing === p.id && 'ring-2 ring-leaf-500')}>
              <p className="font-bold">{lang === 'km' ? p.productKm : p.productEn ?? p.productKm} · {money(p.price, p.currency)}/{t(`mk.u.${p.unit}` as MessageKey)}</p>
              <p className="text-sm text-ink-muted">{p.market} · {formatLongDate(new Date(`${p.observedOn}T00:00:00`), lang)} · {p.source}</p>
              <div className="flex flex-wrap gap-2 pt-1"><EditDelete onEdit={() => edit(p)} onDelete={() => setDeleting(p)} /></div>
            </Card>
          ))}
        </div>
        <ConfirmDialog open={!!deleting} danger title={t('adm.deleteTitle')} body={deleting ? `${deleting.productKm} · ${deleting.market}. ${t('adm.deleteBody')}` : ''} confirmLabel={t('form.delete')}
          onCancel={() => setDeleting(null)}
          onConfirm={async () => { const id = deleting!.id; setDeleting(null); try { await api.admin.deletePrice(id); list.reload(); } catch (e) { setMsg({ ok: false, text: errorMessage(lang, e) }); } }} />
      </Page>
    </Guard>
  );
}
