// Opportunities and support: credit, aid programmes, scholarships, training, buyers, development projects.
// Admins publish them (AdminOpportunitiesPage); farmers see those for their province or the whole country.
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { readerLink } from '../library/PdfReaderPage';
import { Banknote, CalendarClock, ExternalLink, FileText, BriefcaseBusiness, MapPin, Handshake, HeartHandshake, Landmark, LogIn, Phone, Plus, School, Store } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, IconTile, Skeleton, Toggle, type Tone } from '../../components/ui/primitives';
import { ConfirmDialog, EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { SelectInput, Sheet, TextInput, inputCls, todayIso } from '../../components/ui/form';
import { PhotoPicker } from '../../components/ui/PhotoPicker';
import { PdfField } from '../../components/ui/PdfField';
import { Chip } from '../../components/ui/primitives';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, apiEnabled, type Opportunity, type OpportunityType } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { useApi } from '../../lib/useApi';
import { formatLongDate } from '../../lib/format';
import { PROVINCES } from '../../data/provinces';
import { provinceName } from '../coops/CoopPages';
import { EditDelete, Guard, err } from '../admin/AdminPages';

export const OPP_TYPES: { id: OpportunityType; icon: JSX.Element; tone: Tone }[] = [
  { id: 'credit', icon: <Banknote size={24} />, tone: 'green' },
  { id: 'aid', icon: <HeartHandshake size={24} />, tone: 'red' },
  // Stored as 'scholarship' (older records); shown as job opportunities in agriculture.
  { id: 'scholarship', icon: <BriefcaseBusiness size={24} />, tone: 'blue' },
  { id: 'training', icon: <School size={24} />, tone: 'amber' },
  { id: 'market', icon: <Store size={24} />, tone: 'brown' },
  { id: 'project', icon: <Landmark size={24} />, tone: 'green' },
];

function SignInFirst() {
  const { t } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  return (
    <>
      <PageHeader back title={t('opp.title')} />
      <Page className="pt-5"><Card><EmptyState icon={<Handshake size={28} />} title={t('opp.title')} body={t('common.signInToUse')}
        action={apiEnabled ? <Button onClick={() => { auth.exitDemo(); navigate('/welcome'); }}><LogIn size={18} aria-hidden />{t('privacy.signIn')}</Button> : undefined} /></Card></Page>
    </>
  );
}

function OppCard({ o }: { o: Opportunity }) {
  const { t, lang } = useI18n();
  const look = OPP_TYPES.find((x) => x.id === o.type)!;
  return (
    <Link to={`/opportunities/${o.id}`} className="block">
      <Card className="flex gap-4 p-4 transition-shadow hover:shadow-lift">
        <IconTile tone={look.tone}>{look.icon}</IconTile>
        <div className="min-w-0 flex-1 space-y-1">
          <Badge tone={look.tone}>{t(`opp.t.${o.type}` as MessageKey)}</Badge>
          <p className="font-bold leading-snug">{o.title}</p>
          <p className="text-sm text-ink-muted">{o.organization}</p>
          <p className="text-xs text-ink-muted">{o.provinces.length ? o.provinces.map((c) => provinceName(c, lang)).join(', ') : t('alert.allProvinces')}{o.deadline ? ` · ${t('opp.deadline', { d: formatLongDate(new Date(`${o.deadline}T00:00:00`), lang) })}` : ''}</p>
        </div>
      </Card>
    </Link>
  );
}

export function OpportunitiesPage() {
  const { t } = useI18n();
  const live = useAuth().status === 'signedIn';
  const [type, setType] = useState<OpportunityType | ''>('');
  const [all, setAll] = useState(false);
  const [province, setProvince] = useState('');
  const { lang } = useI18n();
  const list = useApi(() => api.opportunities.list(type || undefined, all).then((r) => r.opportunities), [type, all], live);
  // All provinces: choose one of the provinces that have postings.
  const withPosts = useMemo(() => PROVINCES.filter((p) => (list.data ?? []).some((o) => o.provinces.includes(p.code))), [list.data]);
  const rows = (list.data ?? []).filter((o) => !all || !province || o.provinces.includes(province));
  if (!live) return <SignInFirst />;
  return (
    <>
      <PageHeader back title={t('opp.title')} subtitle={t('opp.subtitle')} />
      <Page className="space-y-4 pt-5">
        <div className="grid grid-cols-3 gap-2">
          {OPP_TYPES.map((x) => (
            <button key={x.id} type="button" aria-pressed={type === x.id} onClick={() => setType(type === x.id ? '' : x.id)}
              className={clsx('flex flex-col items-center gap-1.5 rounded-2xl border-2 bg-white p-2 text-center transition-colors', type === x.id ? 'border-leaf-600' : 'border-line')}>
              <IconTile tone={x.tone} size="sm">{x.icon}</IconTile>
              <span className="text-xs font-semibold leading-snug">{t(`opp.t.${x.id}` as MessageKey)}</span>
            </button>
          ))}
        </div>
        {type && <p className="text-sm text-ink-muted">{t(`opp.d.${type}` as MessageKey)}</p>}
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 shadow-card">
          <span className="text-sm font-semibold">{t('opp.allProvinces')}</span>
          <Toggle checked={all} onChange={(v) => { setAll(v); setProvince(''); }} label={t('opp.allProvinces')} />
        </div>
        {all && withPosts.length > 0 && (
          <label className="flex h-12 items-center gap-2 rounded-2xl border border-line bg-white px-3 text-sm font-semibold text-leaf-800">
            <MapPin size={16} aria-hidden /><span className="text-ink-muted">{t('mk.region')}</span>
            <select value={province} onChange={(e) => setProvince(e.target.value)} className="min-w-0 flex-1 truncate bg-transparent focus:outline-none focus-visible:ring-0">
              <option value="">{t('mk.allProvinces')}</option>
              {withPosts.map((p) => <option key={p.code} value={p.code}>{lang === 'km' ? p.km : p.en}</option>)}
            </select>
          </label>
        )}
        {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-40" />}
        {list.data && rows.length === 0 && <Card><EmptyState icon={<Handshake size={28} />} title={t('opp.none')} body={t('opp.noneSub')} /></Card>}
        <div className="space-y-3">{rows.map((o) => <OppCard key={o.id} o={o} />)}</div>
      </Page>
    </>
  );
}

export function OpportunityPage() {
  const { id = '' } = useParams();
  const { t, lang } = useI18n();
  const live = useAuth().status === 'signedIn';
  const data = useApi(() => api.opportunities.get(id).then((r) => r.opportunity), [id], live);
  if (!live) return <SignInFirst />;
  const o = data.data;
  return (
    <>
      <PageHeader back title={t('opp.title')} />
      <Page className="space-y-4 pb-10 pt-5">
        {data.failed && <Card><ErrorState onRetry={data.reload} /></Card>}
        {!o && !data.failed && <Skeleton className="h-60" />}
        {o && (
          <>
            {o.photo && <img src={o.photo} alt="" className="max-h-64 w-full rounded-3xl object-cover" />}
            <Badge tone={OPP_TYPES.find((x) => x.id === o.type)!.tone}>{t(`opp.t.${o.type}` as MessageKey)}</Badge>
            <h2 className="text-2xl font-bold leading-snug">{o.title}</h2>
            <p className="font-semibold text-ink-soft">{o.organization}</p>
            <Card className="divide-y divide-line text-sm">
              <div className="flex justify-between gap-3 px-4 py-2.5"><span className="text-ink-muted">{t('alert.provinces')}</span><span className="text-right font-semibold">{o.provinces.length ? o.provinces.map((c) => provinceName(c, lang)).join(', ') : t('alert.allProvinces')}</span></div>
              {o.deadline && <div className="flex justify-between gap-3 px-4 py-2.5"><span className="flex items-center gap-1 text-ink-muted"><CalendarClock size={16} aria-hidden />{t('opp.deadlineLabel')}</span><span className="font-semibold">{formatLongDate(new Date(`${o.deadline}T00:00:00`), lang)}</span></div>}
            </Card>
            <div className="space-y-3 text-[1.02rem] leading-8 text-ink-soft">{o.description.split(/\n{2,}/).map((p, i) => <p key={i} className="whitespace-pre-line">{p}</p>)}</div>
            <div className="flex flex-wrap gap-2">
              {o.contactPhone && <a href={`tel:${o.contactPhone.replace(/\s/g, '')}`} className="inline-flex h-12 items-center gap-2 rounded-2xl bg-leaf-700 px-4 font-semibold text-white"><Phone size={18} aria-hidden />{o.contactName ? `${o.contactName} · ` : ''}{o.contactPhone}</a>}
              {o.link && <a href={o.link} target="_blank" rel="noreferrer noopener" className="inline-flex h-12 items-center gap-2 rounded-2xl bg-leaf-50 px-4 font-semibold text-leaf-800"><ExternalLink size={18} aria-hidden />{t('opp.moreInfo')}</a>}
              {o.pdfUrl && <Link to={readerLink(o.pdfUrl, o.title)} className="inline-flex h-12 items-center gap-2 rounded-2xl bg-leaf-50 px-4 font-semibold text-leaf-800"><FileText size={18} aria-hidden />{t('lib.openPdf')}</Link>}
            </div>
            <Notice tone="info">{t('opp.checkNote')}</Notice>
          </>
        )}
      </Page>
    </>
  );
}

/* ---------------- Admin ---------------- */
const emptyOpp = { type: 'credit' as OpportunityType, title: '', organization: '', description: '', provinces: [] as string[], deadline: '', contactName: '', contactPhone: '', link: '', photo: null as string | null, pdfUrl: '' };

export function AdminOpportunitiesPage() {
  const { t, lang } = useI18n();
  const list = useApi(() => api.opportunities.adminList().then((r) => r.opportunities), []);
  const [f, setF] = useState(emptyOpp);
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<Opportunity | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const startEdit = async (o: Opportunity) => {
    setMsg(null);
    try {
      const full = (await api.opportunities.get(o.id)).opportunity;
      setF({ type: full.type, title: full.title, organization: full.organization, description: full.description, provinces: full.provinces, deadline: full.deadline ?? '', contactName: full.contactName ?? '', contactPhone: full.contactPhone ?? '', link: full.link ?? '', photo: full.photo ?? null, pdfUrl: full.pdfUrl ?? '' });
      setEditing(o.id); setOpen(true);
    } catch (e) { setMsg(errorMessage(lang, e)); }
  };
  const save = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null); setBusy(true);
    const body = { ...f, deadline: f.deadline || null, contactName: f.contactName || null, contactPhone: f.contactPhone || null, link: f.link.trim() || null, pdfUrl: f.pdfUrl.trim() || null };
    try {
      if (editing) await api.opportunities.edit(editing, body); else await api.opportunities.create(body);
      setOpen(false); setEditing(null); setF(emptyOpp); list.reload();
    } catch (er) { setMsg(errorMessage(lang, er)); } finally { setBusy(false); }
  };
  return (
    <Guard perm="knowledge:manage">
      <PageHeader back title={t('opp.title')} actions={<Button size="icon" aria-label={t('opp.new')} onClick={() => { setEditing(null); setF(emptyOpp); setOpen(true); }}><Plus size={22} aria-hidden /></Button>} />
      <Page wide className="space-y-4 pt-5">
        {msg && !open && <Notice tone="danger">{msg}</Notice>}
        {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-40" />}
        {list.data?.length === 0 && <Card><EmptyState title={t('adm.queueEmpty')} /></Card>}
        {list.data?.map((o) => (
          <Card key={o.id} className={clsx('space-y-2 p-4', o.status !== 'active' && 'opacity-60')}>
            <Badge tone="green">{t(`opp.t.${o.type}` as MessageKey)}</Badge>
            <Link to={`/opportunities/${o.id}`} className="block font-bold hover:underline">{o.title}</Link>
            <p className="text-sm text-ink-muted">{o.organization}{o.deadline ? ` · ${t('opp.deadline', { d: formatLongDate(new Date(`${o.deadline}T00:00:00`), lang) })}` : ''}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" className="h-11 text-sm" onClick={async () => { await api.opportunities.edit(o.id, { status: o.status === 'active' ? 'archived' : 'active' }); list.reload(); }}>{o.status === 'active' ? t('adm.archive') : t('adm.restore')}</Button>
              <EditDelete onEdit={() => void startEdit(o)} onDelete={() => setDeleting(o)} />
            </div>
          </Card>
        ))}
      </Page>
      <Sheet open={open} title={editing ? t('opp.edit') : t('opp.new')} onClose={() => { setOpen(false); setEditing(null); }}>
        <form onSubmit={save} className="space-y-4" noValidate>
          <SelectInput label={t('alert.kind')} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as OpportunityType })} options={OPP_TYPES.map((x) => ({ value: x.id, label: t(`opp.t.${x.id}` as MessageKey) }))} />
          <TextInput label={t('adm.alertTitle')} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <TextInput label={t('adm.org')} value={f.organization} onChange={(e) => setF({ ...f, organization: e.target.value })} />
          <div>
            <label htmlFor="opp-desc" className="mb-1.5 block text-sm font-semibold text-ink-soft">{t('opp.description')}</label>
            <textarea id="opp-desc" rows={6} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={clsx(inputCls, 'h-auto py-3')} />
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-ink-soft">{t('alert.provinces')}</legend>
            <div className="flex flex-wrap gap-2">
              <Chip selected={f.provinces.length === 0} onClick={() => setF({ ...f, provinces: [] })}>{t('alert.allProvinces')}</Chip>
              {PROVINCES.map((p) => <Chip key={p.code} selected={f.provinces.includes(p.code)} onClick={() => setF({ ...f, provinces: f.provinces.includes(p.code) ? f.provinces.filter((x) => x !== p.code) : [...f.provinces, p.code] })}>{lang === 'km' ? p.km : p.en}</Chip>)}
            </div>
          </fieldset>
          <TextInput label={t('opp.deadlineLabel')} optional type="date" min={todayIso()} value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <TextInput label={t('coop.contactName')} optional value={f.contactName} onChange={(e) => setF({ ...f, contactName: e.target.value })} />
            <TextInput label={t('adm.phone')} optional type="tel" value={f.contactPhone} onChange={(e) => setF({ ...f, contactPhone: e.target.value })} />
          </div>
          <TextInput label={t('opp.link')} optional type="url" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} />
          <PhotoPicker label={t('coop.photo')} value={f.photo} onChange={(v) => setF({ ...f, photo: v })} max={900} />
          <PdfField value={f.pdfUrl} onChange={(v) => setF({ ...f, pdfUrl: v })} />
          {err(msg)}
          <Button type="submit" size="lg" block disabled={busy || f.title.trim().length < 2}>{t('adm.publish')}</Button>
        </form>
      </Sheet>
      <ConfirmDialog open={!!deleting} danger title={t('adm.deleteTitle')} body={deleting ? `${deleting.title}. ${t('adm.deleteBody')}` : ''} confirmLabel={t('form.delete')}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => { const id = deleting!.id; setDeleting(null); try { await api.opportunities.remove(id); list.reload(); } catch (e) { setMsg(errorMessage(lang, e)); } }} />
    </Guard>
  );
}
