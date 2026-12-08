import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { BookOpen, CheckCircle2, ChevronRight, Landmark, Plus, Sparkles, Store, Tag, UsersRound, XCircle } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, IconTile, Segmented, Skeleton, type Tone } from '../../components/ui/primitives';
import { EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { NumberInput, SelectInput, Sheet, TextInput, inputCls, num, todayIso } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, cloudMode, type DocCategory, type ReviewStatus } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { useApi } from '../../lib/useApi';
import { formatLongDate } from '../../lib/format';
import { PROVINCES } from '../../data/provinces';
import { useMoneyFmt } from '../market/LiveMarket';

const err = (m: string | null) => m && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{m}</p>;
function Guard({ perm, children }: { perm: string; children: ReactNode }) {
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
    ...(cloudMode && auth.me?.user.role === 'super_admin' ? [{ to: '/admin/ai', key: 'admin.ai', icon: <Sparkles size={22} />, perm: 'users:manage' }] : []),
  ].filter((i) => auth.can(i.perm));
  return (
    <Guard perm="content:moderate">
      <PageHeader back title={t('adm.title')} />
      <Page className="space-y-3 pt-5">
        {items.map((i) => (
          <Link key={i.to} to={i.to}><Card className="flex items-center gap-4 p-4 transition-shadow hover:shadow-lift"><IconTile tone="green">{i.icon}</IconTile><span className="flex-1 font-bold">{t(i.key as MessageKey)}</span><ChevronRight className="text-ink-faint" aria-hidden /></Card></Link>
        ))}
        <p className="text-xs text-ink-muted">{t('adm.fourEyes')}</p>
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
const CATS: DocCategory[] = ['crops', 'livestock', 'diseases', 'pests', 'soil', 'fertilizer', 'pesticide_safety', 'organic', 'aquaculture', 'post_harvest', 'water', 'other'];

export function AdminLibraryPage() {
  const { t, lang } = useI18n();
  const myId = useAuth().me?.user.id;
  const [status, setStatus] = useState<ReviewStatus>('in_review');
  const list = useApi(() => api.admin.library(status).then((r) => r.documents), [status]);
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [f, setF] = useState({ titleKm: '', titleEn: '', summaryKm: '', bodyKm: '', category: 'crops' as DocCategory, publisher: '', sourceUrl: '', publishedOn: '' });
  const act = async (id: string, a: 'submit' | 'approve' | 'archive' | 'return') => {
    setMsg(null);
    const note = a === 'return' ? (notes[id] ?? '').trim() : undefined;
    if (a === 'return' && (!note || note.length < 3)) { setMsg(t('err.validation_error')); return; }
    try { await api.admin.docAction(id, a, note); list.reload(); } catch (e) { setMsg(errorMessage(lang, e)); }
  };
  const create = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null);
    try {
      await api.admin.createDoc({ ...f, titleEn: f.titleEn || null, summaryKm: f.summaryKm || null, sourceUrl: f.sourceUrl || null, publishedOn: f.publishedOn || null });
      setCreating(false); setStatus('draft'); list.reload();
    } catch (er) { setMsg(errorMessage(lang, er)); }
  };
  return (
    <Guard perm="knowledge:manage">
      <PageHeader back title={t('adm.library')} actions={<Button size="icon" aria-label={t('adm.newDoc')} onClick={() => setCreating(true)}><Plus size={22} aria-hidden /></Button>} />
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
            <p className="text-xs text-ink-muted">{d.publisher} · {formatLongDate(new Date(d.updatedAt), lang)}</p>
            {d.status === 'in_review' && <TextInput label={t('adm.note')} optional value={notes[d.id] ?? ''} onChange={(e) => setNotes({ ...notes, [d.id]: e.target.value })} />}
            <div className="flex flex-wrap gap-2">
              {d.status === 'draft' && <Button variant="secondary" className="h-11 text-sm" onClick={() => act(d.id, 'submit')}>{t('adm.submit')}</Button>}
              {d.status === 'in_review' && <Button className="h-11 text-sm" disabled={d.createdBy === myId} title={d.createdBy === myId ? t('adm.fourEyes') : undefined} onClick={() => act(d.id, 'approve')}><CheckCircle2 size={16} aria-hidden />{t('adm.approve')}</Button>}
              {d.status === 'in_review' && <Button variant="secondary" className="h-11 text-sm" onClick={() => act(d.id, 'return')}>{t('adm.return')}</Button>}
              {d.status !== 'archived' && <Button variant="ghost" className="h-11 text-sm" onClick={() => act(d.id, 'archive')}>{t('adm.archive')}</Button>}
            </div>
            {d.status === 'in_review' && d.createdBy === myId && <p className="text-xs text-ink-muted">{t('adm.fourEyes')}</p>}
          </Card>
        ))}
      </Page>
      <Sheet open={creating} title={t('adm.newDoc')} onClose={() => setCreating(false)}>
        <form onSubmit={create} className="space-y-4" noValidate>
          <TextInput label={t('adm.titleKm')} value={f.titleKm} onChange={(e) => setF({ ...f, titleKm: e.target.value })} />
          <TextInput label={t('adm.titleEn')} optional value={f.titleEn} onChange={(e) => setF({ ...f, titleEn: e.target.value })} />
          <SelectInput label={t('fin.category')} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as DocCategory })} options={CATS.map((c) => ({ value: c, label: t(`dc.${c}` as MessageKey) }))} />
          <TextInput label={t('adm.summaryKm')} optional value={f.summaryKm} onChange={(e) => setF({ ...f, summaryKm: e.target.value })} />
          <div><label htmlFor="bodyKm" className="mb-1.5 block text-sm font-semibold text-ink-soft">{t('adm.bodyKm')}</label>
            <textarea id="bodyKm" rows={8} className={clsx(inputCls, 'h-auto py-3')} value={f.bodyKm} onChange={(e) => setF({ ...f, bodyKm: e.target.value })} /></div>
          <TextInput label={t('lib.publisher')} value={f.publisher} placeholder="MAFF, CARDI, FAO…" onChange={(e) => setF({ ...f, publisher: e.target.value })} />
          <TextInput label={t('adm.sourceUrl')} optional type="url" value={f.sourceUrl} onChange={(e) => setF({ ...f, sourceUrl: e.target.value })} />
          <TextInput label={t('adm.publishedOn')} optional type="date" value={f.publishedOn} onChange={(e) => setF({ ...f, publishedOn: e.target.value })} />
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
  const [f, setF] = useState({ name: '', title: '', organization: '', provinceCode: 'PP', district: '', phone: '', email: '', verificationSource: '', accountPhone: '' });
  const create = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null);
    try { await api.admin.createOfficer({ ...f, district: f.district || null, phone: f.phone || null, email: f.email || null, accountPhone: f.accountPhone || null }); setCreating(false); setStatus('pending'); list.reload(); }
    catch (er) { setMsg(errorMessage(lang, er)); }
  };
  return (
    <Guard perm="directory:verify">
      <PageHeader back title={t('adm.officers')} actions={<Button size="icon" aria-label={t('adm.newOfficer')} onClick={() => setCreating(true)}><Plus size={22} aria-hidden /></Button>} />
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
      <Sheet open={creating} title={t('adm.newOfficer')} onClose={() => setCreating(false)}>
        <form onSubmit={create} className="space-y-4" noValidate>
          <TextInput label={t('adm.name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <TextInput label={t('adm.role')} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <TextInput label={t('adm.org')} value={f.organization} onChange={(e) => setF({ ...f, organization: e.target.value })} />
          <SelectInput label={t('onb.province')} value={f.provinceCode} onChange={(e) => setF({ ...f, provinceCode: e.target.value })} options={PROVINCES.map((p) => ({ value: p.code, label: lang === 'km' ? p.km : p.en }))} />
          <TextInput label={t('onb.district')} optional value={f.district} onChange={(e) => setF({ ...f, district: e.target.value })} />
          <TextInput label={t('adm.phone')} optional type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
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
  const [f, setF] = useState({ product: '', productKm: '', productEn: '', market: '', provinceCode: '', unit: 'kg', price: '', currency: 'KHR', observedOn: todayIso(), source: '', sourceKind: 'market_survey', sourceUrl: '' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null);
    try {
      await api.admin.addPrice({ ...f, price: num(f.price), provinceCode: f.provinceCode || null, productEn: f.productEn || null, sourceUrl: f.sourceUrl || null });
      setMsg({ ok: true, text: `${f.productKm} ✓` }); setF({ ...f, price: '' });
    } catch (er) { setMsg({ ok: false, text: errorMessage(lang, er) }); }
  };
  return (
    <Guard perm="knowledge:manage">
      <PageHeader back title={t('adm.prices')} />
      <Page className="pt-5">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Card className="space-y-4 p-5">
            <div className="grid grid-cols-2 gap-3">
              <TextInput label={t('adm.productKey')} value={f.product} placeholder="paddy_phka_rumduol" onChange={(e) => setF({ ...f, product: e.target.value })} />
              <TextInput label={t('adm.productKm')} value={f.productKm} onChange={(e) => setF({ ...f, productKm: e.target.value })} />
            </div>
            <TextInput label={t('mk.market')} value={f.market} onChange={(e) => setF({ ...f, market: e.target.value })} />
            <SelectInput label={t('onb.province')} optional value={f.provinceCode} onChange={(e) => setF({ ...f, provinceCode: e.target.value })} options={[{ value: '', label: '—' }, ...PROVINCES.map((p) => ({ value: p.code, label: lang === 'km' ? p.km : p.en }))]} />
            <div className="grid grid-cols-3 gap-3">
              <NumberInput label={t('adm.price')} value={f.price} onChange={(v) => setF({ ...f, price: v })} />
              <SelectInput label={t('mk.unit')} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} options={(['kg', 'tonne', 'head'] as const).map((u) => ({ value: u, label: t(`mk.u.${u}` as MessageKey) }))} />
              <SelectInput label={t('fin.currency')} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} options={[{ value: 'KHR', label: '៛' }, { value: 'USD', label: '$' }]} />
            </div>
            <TextInput label={t('mk.observed')} type="date" value={f.observedOn} max={todayIso()} onChange={(e) => setF({ ...f, observedOn: e.target.value })} />
            <TextInput label={t('adm.source')} value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} />
            <SelectInput label={t('adm.sourceKind')} value={f.sourceKind} onChange={(e) => setF({ ...f, sourceKind: e.target.value })} options={(['official', 'market_survey', 'other'] as const).map((k) => ({ value: k, label: t(`mk.src.${k}` as MessageKey) }))} />
            <TextInput label={t('adm.sourceUrl')} optional type="url" value={f.sourceUrl} onChange={(e) => setF({ ...f, sourceUrl: e.target.value })} />
          </Card>
          {msg && <Notice tone={msg.ok ? 'info' : 'danger'}>{msg.text}</Notice>}
          <Button type="submit" size="lg" block>{t('form.save')}</Button>
        </form>
      </Page>
    </Guard>
  );
}
