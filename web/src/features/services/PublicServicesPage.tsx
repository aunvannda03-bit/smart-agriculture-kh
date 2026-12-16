// Public services (entered by admins): name, category, fee in riel, how long it takes and how long it
// stays valid. Farmers search by name, filter by category, and page through 10/20/30/50 at a time.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Banknote, CalendarCheck, Clock3, Filter, Landmark, Loader2, Pencil, Plus, ScrollText, Search, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Button, Card, Skeleton } from '../../components/ui/primitives';
import { ConfirmDialog, EmptyState, ErrorState } from '../../components/ui/states';
import { Sheet, TextInput, inputCls } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import { api, type PublicService } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { useApi, useDebounced } from '../../lib/useApi';
import { readStore, writeStore } from '../../lib/storage';
import { searchItems } from '../../shared/search';
import { Pager } from '../library/LibraryPages';

const PER_PAGE = [10, 20, 30, 50];

export function PublicServicesPage() {
  const { t, n } = useI18n();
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
  const shown = useMemo(() => {
    const rows = (list.data ?? []).filter((s) => !cat || s.category === cat);
    return searchItems(rows, q, (s) => [s.name, s.category, s.office ?? '', s.note ?? ''].join(' ')).map((x) => x.item);
  }, [list.data, cat, q]);
  useEffect(() => setPage(1), [cat, q, perPage]);
  const pages = Math.max(1, Math.ceil(shown.length / perPage));
  const current = Math.min(page, pages);

  if (!live) return <><PageHeader back title={t('svc.title')} /><Page className="pt-5"><Card><EmptyState icon={<ScrollText size={28} />} title={t('svc.title')} body={t('common.signInToUse')} /></Card></Page></>;
  return (
    <>
      <PageHeader back title={t('svc.title')} subtitle={t('svc.subtitle')}
        actions={admin ? <Button size="icon" aria-label={t('svc.add')} onClick={() => setEditing('new')}><Plus size={22} aria-hidden /></Button> : undefined} />
      <Page className="space-y-4 pb-10 pt-4">
        <div ref={top} className="flex scroll-mt-24 gap-2">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">{t('svc.search')}</span>
            <Search size={20} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint" aria-hidden />
            <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t('svc.search')} className={clsx(inputCls, 'pl-11')} />
          </label>
          <label className="flex h-12 shrink-0 items-center gap-1 rounded-2xl border border-line bg-white pl-3 pr-2 text-sm font-semibold text-leaf-800">
            <Filter size={16} aria-hidden /><span className="sr-only">{t('svc.category')}</span>
            <select value={cat} onChange={(e) => setCat(e.target.value)} className="max-w-[8rem] truncate bg-transparent focus:outline-none focus-visible:ring-0">
              <option value="">{t('svc.allCategories')}</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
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
      {admin && editing && <ServiceSheet service={editing === 'new' ? null : editing} categories={categories} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
      <ConfirmDialog open={!!deleting} danger title={t('adm.deleteTitle')} body={t('adm.deleteBody')} confirmLabel={t('form.delete')}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => { const id = deleting!.id; setDeleting(null); await api.publicServices.remove(id).catch(() => undefined); list.reload(); }} />
    </>
  );
}

function ServiceSheet({ service, categories, onClose, onSaved }: { service: PublicService | null; categories: string[]; onClose: () => void; onSaved: () => void }) {
  const { t, lang } = useI18n();
  const [f, setF] = useState({
    name: service?.name ?? '', category: service?.category ?? '', fee: service?.feeRiel != null ? String(service.feeRiel) : '', feeText: service?.feeText ?? '',
    duration: service?.duration ?? '', validity: service?.validity ?? '', office: service?.office ?? '', note: service?.note ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null);
    const fee = f.fee.replace(/[,\s៛]/g, '');
    if (f.name.trim().length < 2 || !f.category.trim()) { setMsg(t('svc.required')); return; }
    if (fee && !Number.isFinite(Number(fee))) { setMsg(t('svc.badFee')); return; }
    setBusy(true);
    try {
      const body = { name: f.name.trim(), category: f.category.trim(), feeRiel: fee ? Number(fee) : null, feeText: f.feeText.trim() || null, duration: f.duration.trim() || null,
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
          <TextInput label={t('svc.category')} value={f.category} maxLength={80} list="svc-cats" onChange={(e) => setF({ ...f, category: e.target.value })} />
          <datalist id="svc-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </div>
        <TextInput label={t('svc.feeRiel')} optional inputMode="numeric" value={f.fee} onChange={(e) => setF({ ...f, fee: e.target.value })} />
        <TextInput label={t('svc.feeText')} optional value={f.feeText} maxLength={120} onChange={(e) => setF({ ...f, feeText: e.target.value })} />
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
