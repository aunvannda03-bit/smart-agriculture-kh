// Public services (entered by admins): name, category, fee in riel, how long it takes and how long it
// stays valid. Farmers search by name, filter by category, and page through 10/20/30/50 at a time.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Banknote, CalendarCheck, Clock3, Filter, Landmark, Loader2, Pencil, Plus, ScrollText, Search, Trash2, Beef, ChevronRight, Droplets, Fish, Scale, ShieldCheck, Sprout, Trees } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Button, Card, Skeleton } from '../../components/ui/primitives';
import { ConfirmDialog, EmptyState, ErrorState } from '../../components/ui/states';
import { SelectInput, Sheet, TextInput, inputCls } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import { api, type PublicService } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { useApi, useDebounced } from '../../lib/useApi';
import { readStore, writeStore } from '../../lib/storage';
import { searchItems } from '../../shared/search';
import { Pager } from '../library/LibraryPages';

const PER_PAGE = [10, 20, 30, 50];

/** The offices whose services are listed: shown first as cards; a service's category is one of them. */
export const SERVICE_DEPARTMENTS = [
  { name: 'រដ្ឋបាលព្រៃឈើ', en: 'Forestry Administration', icon: Trees, tone: 'bg-leaf-100 text-leaf-800' },
  { name: 'រដ្ឋបាលជលផល', en: 'Fisheries Administration', icon: Fish, tone: 'bg-sky-100 text-sky-800' },
  { name: 'នាយកដ្ឋានផលិតកម្មសត្វ និងបសុព្យាបាល', en: 'Department of Animal Production and Veterinary', icon: Beef, tone: 'bg-harvest-100 text-harvest-700' },
  { name: 'នាយកដ្ឋាននីតិកម្មកសិកម្ម', en: 'Department of Agricultural Legislation', icon: Scale, tone: 'bg-alert-50 text-alert-700' },
  { name: 'នាយកដ្ឋានកសិកម្ម', en: 'Department of Agriculture', icon: Sprout, tone: 'bg-leaf-100 text-leaf-800' },
  { name: 'អគ្គនាយកដ្ឋានកៅស៊ូ (IRCC)', en: 'General Directorate of Rubber (IRCC)', icon: Droplets, tone: 'bg-cream-200 text-soil-700' },
  { name: 'សមត្ថកិច្ចគ្រប់គ្រងសាយតេសកម្ពុជា', en: 'Cambodian Phytosanitary Authority', icon: ShieldCheck, tone: 'bg-sky-100 text-sky-800' },
] as const;
const OTHER = '__other';

export function PublicServicesPage() {
  const [params, setParams] = useSearchParams();
  const dept = params.get('c');
  const { t, n, lang } = useI18n();
  const auth = useAuth();
  const live = auth.status === 'signedIn';
  const admin = live && auth.can('knowledge:manage');
  const list = useApi(() => api.publicServices.list().then((r) => r.services), [], live);
  const [typed, setTyped] = useState('');
  const q = useDebounced(typed.trim());
  const [cat, setCat] = useState('');
  const [perPage, setPerPage] = useState<number>(() => readStore('svcPerPage', 10));
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<PublicService | 'new' | null>(null);
  const [deleting, setDeleting] = useState<PublicService | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const categories = useMemo(() => [...new Set((list.data ?? []).map((s) => s.category))].sort((a, b) => a.localeCompare(b, 'km')), [list.data]);
  const known = SERVICE_DEPARTMENTS.map((d) => d.name as string);
  const inDept = (s: PublicService) => (dept === OTHER ? !known.includes(s.category) : s.category === dept);
  const shown = useMemo(() => {
    const rows = (list.data ?? []).filter((s) => (!dept || inDept(s)) && (!cat || s.category === cat));
    return searchItems(rows, q, (s) => [s.name, s.category, s.office ?? '', s.note ?? ''].join(' ')).map((x) => x.item);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data, cat, q, dept]);
  useEffect(() => setPage(1), [cat, q, perPage, dept]);
  const others = (list.data ?? []).filter((s) => !known.includes(s.category));
  const pages = Math.max(1, Math.ceil(shown.length / perPage));
  const current = Math.min(page, pages);

  if (!live) return <><PageHeader back title={t('svc.title')} /><Page className="pt-5"><Card><EmptyState icon={<ScrollText size={28} />} title={t('svc.title')} body={t('common.signInToUse')} /></Card></Page></>;
  // First the offices as cards; a card opens its services.
  if (!dept) return (
    <>
      <PageHeader back title={t('svc.title')} subtitle={t('svc.pickDept')}
        actions={admin ? <Button size="icon" aria-label={t('svc.add')} onClick={() => setEditing('new')}><Plus size={22} aria-hidden /></Button> : undefined} />
      <Page className="space-y-3 pb-10 pt-4">
        {list.failed && <Card><ErrorState error={list.error} onRetry={list.reload} /></Card>}
        {[...SERVICE_DEPARTMENTS.map((d) => ({ key: d.name as string, name: lang === 'en' ? d.en : d.name, Icon: d.icon, tone: d.tone as string, count: (list.data ?? []).filter((s) => s.category === d.name).length })),
          ...(others.length ? [{ key: OTHER, name: t('svc.otherDept'), Icon: Landmark, tone: 'bg-cream-200 text-ink-soft', count: others.length }] : [])].map((d) => (
          <button key={d.key} type="button" onClick={() => setParams({ c: d.key })} className="flex w-full items-center gap-4 rounded-3xl bg-white p-4 text-left shadow-card transition-shadow hover:shadow-lift">
            <span className={clsx('flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl', d.tone)}><d.Icon size={28} aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-bold leading-normal">{d.name}</span>
              <span className="block text-sm text-ink-muted">{list.data ? t('svc.count', { n: n(d.count) }) : '…'}</span>
            </span>
            <ChevronRight size={20} className="shrink-0 text-leaf-700" aria-hidden />
          </button>
        ))}
      </Page>
      {admin && editing && <ServiceSheet service={editing === 'new' ? null : editing} categories={categories} defaultCategory="" onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
    </>
  );
  const deptName = dept === OTHER ? t('svc.otherDept') : (lang === 'en' ? SERVICE_DEPARTMENTS.find((d) => d.name === dept)?.en : undefined) ?? dept;
  return (
    <>
      <PageHeader back title={deptName} subtitle={t('svc.title')}
        actions={admin ? <Button size="icon" aria-label={t('svc.add')} onClick={() => setEditing('new')}><Plus size={22} aria-hidden /></Button> : undefined} />
      <Page className="space-y-4 pb-10 pt-4">
        <div ref={top} className="flex scroll-mt-24 gap-2">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">{t('svc.search')}</span>
            <Search size={20} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint" aria-hidden />
            <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t('svc.search')} className={clsx(inputCls, 'pl-11')} />
          </label>
          {dept === OTHER && categories.filter((c) => !known.includes(c)).length > 1 && (
            <label className="flex h-12 shrink-0 items-center gap-1 rounded-2xl border border-line bg-white pl-3 pr-2 text-sm font-semibold text-leaf-800">
              <Filter size={16} aria-hidden /><span className="sr-only">{t('svc.category')}</span>
              <select value={cat} onChange={(e) => setCat(e.target.value)} className="max-w-[8rem] truncate bg-transparent focus:outline-none focus-visible:ring-0">
                <option value="">{t('svc.allCategories')}</option>
                {categories.filter((c) => !known.includes(c)).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          )}
        </div>
        {list.failed && <Card><ErrorState error={list.error} onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <div className="space-y-3"><Skeleton className="h-32" /><Skeleton className="h-32" /></div>}
        {list.data && shown.length === 0 && (
          <Card><EmptyState icon={<ScrollText size={28} />} title={q || cat ? t('com.searchNone') : t('svc.empty')}
            action={admin && !q && !cat ? <Button onClick={() => setEditing('new')}><Plus size={18} aria-hidden />{t('svc.add')}</Button> : undefined} /></Card>
        )}
        <div className="space-y-3">
          {shown.slice((current - 1) * perPage, current * perPage).map((s) => (
            <Card key={s.id} className="space-y-3 p-4">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-sky-50 text-sky-700"><Landmark size={22} aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <span className="inline-block rounded-full bg-leaf-50 px-2.5 py-0.5 text-xs font-semibold text-leaf-800">{s.category}</span>
                  <p className="mt-1 font-bold leading-snug">{s.name}</p>
                  {s.office && <p className="text-sm text-ink-muted">{s.office}</p>}
                </div>
                {admin && (
                  <div className="flex shrink-0 flex-col">
                    <button type="button" aria-label={t('adm.edit')} onClick={() => setEditing(s)} className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-soft hover:bg-cream-100"><Pencil size={18} aria-hidden /></button>
                    <button type="button" aria-label={t('form.delete')} onClick={() => setDeleting(s)} className="flex h-10 w-10 items-center justify-center rounded-xl text-alert-700 hover:bg-alert-50"><Trash2 size={18} aria-hidden /></button>
                  </div>
                )}
              </div>
              <dl className="grid grid-cols-3 gap-2 text-sm">
                <div className="rounded-xl bg-cream-100 px-2.5 py-2"><dt className="flex items-center gap-1 text-xs text-ink-muted"><Banknote size={13} aria-hidden />{t('svc.fee')}</dt>
                  <dd className="font-bold text-leaf-800">{s.feeRiel != null ? `${n(s.feeRiel)} ៛` : s.feeText ?? '—'}</dd></div>
                <div className="rounded-xl bg-cream-100 px-2.5 py-2"><dt className="flex items-center gap-1 text-xs text-ink-muted"><Clock3 size={13} aria-hidden />{t('svc.duration')}</dt>
                  <dd className="font-semibold">{s.duration ?? '—'}</dd></div>
                <div className="rounded-xl bg-cream-100 px-2.5 py-2"><dt className="flex items-center gap-1 text-xs text-ink-muted"><CalendarCheck size={13} aria-hidden />{t('svc.validity')}</dt>
                  <dd className="font-semibold">{s.validity ?? '—'}</dd></div>
              </dl>
              {s.feeRiel != null && s.feeText && <p className="text-xs text-ink-muted">{s.feeText}</p>}
              {s.note && <p className="whitespace-pre-line text-sm text-ink-soft">{s.note}</p>}
            </Card>
          ))}
        </div>
        {shown.length > 0 && (
          <>
            <label className="flex h-11 w-fit items-center gap-2 rounded-2xl border border-line bg-white pl-3 pr-2 text-sm">
              <Filter size={16} className="text-leaf-700" aria-hidden /><span className="text-ink-muted">{t('kl.perPage')}</span>
              <select value={perPage} onChange={(e) => { const v = Number(e.target.value); setPerPage(v); writeStore('svcPerPage', v); }} className="bg-transparent font-bold text-leaf-800 focus:outline-none focus-visible:ring-0">
                {PER_PAGE.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
            <Pager page={current} pages={pages} total={shown.length} onPage={(p) => { setPage(p); top.current?.scrollIntoView({ behavior: 'smooth' }); }} />
          </>
        )}
      </Page>
      {admin && editing && <ServiceSheet service={editing === 'new' ? null : editing} categories={categories} defaultCategory={dept === OTHER ? '' : dept} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
      <ConfirmDialog open={!!deleting} danger title={t('adm.deleteTitle')} body={t('adm.deleteBody')} confirmLabel={t('form.delete')}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => { const id = deleting!.id; setDeleting(null); await api.publicServices.remove(id).catch(() => undefined); list.reload(); }} />
    </>
  );
}

function ServiceSheet({ service, categories, defaultCategory, onClose, onSaved }: { service: PublicService | null; categories: string[]; defaultCategory: string; onClose: () => void; onSaved: () => void }) {
  const { t, lang } = useI18n();
  const [f, setF] = useState({
    name: service?.name ?? '', category: service?.category ?? (defaultCategory || SERVICE_DEPARTMENTS[0].name), fee: service?.feeRiel != null ? (service.feeText ? `${service.feeRiel} ៛ – ${service.feeText}` : String(service.feeRiel)) : service?.feeText ?? '',
    duration: service?.duration ?? '', validity: service?.validity ?? '', office: service?.office ?? '', note: service?.note ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null);
    // The fee is a number of riel ("50000", "៥០ ០០០ ៛") or words ("ឥតគិតថ្លៃ", "1% នៃតម្លៃ"): both are fine.
    const feeRaw = f.fee.trim();
    const digits = feeRaw.replace(/[០-៩]/g, (d) => String(d.charCodeAt(0) - 0x17e0)).replace(/[,\s៛]|រៀល/g, '');
    const feeNum = /^\d+(\.\d+)?$/.test(digits) ? Number(digits) : null;
    if (f.name.trim().length < 2 || !f.category.trim()) { setMsg(t('svc.required')); return; }
    setBusy(true);
    try {
      const body = { name: f.name.trim(), category: f.category.trim(), feeRiel: feeNum, feeText: feeNum == null && feeRaw ? feeRaw.slice(0, 120) : null, duration: f.duration.trim() || null,
        validity: f.validity.trim() || null, office: f.office.trim() || null, note: f.note.trim() || null };
      if (service) await api.publicServices.update(service.id, body); else await api.publicServices.create(body);
      onSaved();
    } catch (er) { setMsg(errorMessage(lang, er)); } finally { setBusy(false); }
  };
  return (
    <Sheet open title={service ? t('svc.edit') : t('svc.add')} onClose={onClose}>
      <form onSubmit={save} className="space-y-4" noValidate>
        <TextInput label={t('svc.name')} value={f.name} maxLength={200} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <div>
          <SelectInput label={t('svc.dept')} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}
            options={[...SERVICE_DEPARTMENTS.map((d) => ({ value: d.name as string, label: d.name as string })), ...categories.filter((c) => !SERVICE_DEPARTMENTS.some((d) => d.name === c)).map((c) => ({ value: c, label: c }))]} />
        </div>
        <TextInput label={t('svc.fee')} optional help={t('svc.feeHint')} value={f.fee} maxLength={120} onChange={(e) => setF({ ...f, fee: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <TextInput label={t('svc.duration')} optional value={f.duration} maxLength={120} placeholder={t('svc.durationPh')} onChange={(e) => setF({ ...f, duration: e.target.value })} />
          <TextInput label={t('svc.validity')} optional value={f.validity} maxLength={120} placeholder={t('svc.validityPh')} onChange={(e) => setF({ ...f, validity: e.target.value })} />
        </div>
        <TextInput label={t('svc.office')} optional value={f.office} maxLength={200} onChange={(e) => setF({ ...f, office: e.target.value })} />
        <div>
          <label htmlFor="svc-note" className="mb-1.5 block text-sm font-semibold text-ink-soft">{t('svc.note')} <span className="font-normal text-ink-faint">({t('onb.optional')})</span></label>
          <textarea id="svc-note" rows={3} maxLength={1000} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} className={clsx(inputCls, 'h-auto py-3')} />
        </div>
        {msg && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{msg}</p>}
        <Button type="submit" size="lg" block disabled={busy}>{busy && <Loader2 size={18} className="animate-spin" aria-hidden />}{t('form.save')}</Button>
      </form>
    </Sheet>
  );
}
