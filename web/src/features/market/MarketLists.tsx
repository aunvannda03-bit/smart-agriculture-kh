// Market prices (search, area, category, pages) and market opportunities: wholesalers, buyers,
// exporters and processors by province, entered by admins.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import clsx from 'clsx';
import { Building2, Filter, Loader2, MapPin, Pencil, Phone, Plus, Search, Tag, Trash2 } from 'lucide-react';
import { Badge, Button, Card, Skeleton } from '../../components/ui/primitives';
import { ConfirmDialog, EmptyState, ErrorState } from '../../components/ui/states';
import { SelectInput, Sheet, TextInput, inputCls } from '../../components/ui/form';
import { PhotoPicker } from '../../components/ui/PhotoPicker';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, type DocCategory, type MarketContact, type MarketPrice } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { useApi, useDebounced } from '../../lib/useApi';
import { readStore, writeStore } from '../../lib/storage';
import { formatLongDate } from '../../lib/format';
import { PROVINCES } from '../../data/provinces';
import { DOC_CATS } from '../../data/knowledge';
import { searchItems } from '../../shared/search';
import { Pager } from '../library/LibraryPages';

const PER_PAGE = [10, 20, 30, 50];
const provinceName = (code: string | null, lang: string) => { const p = PROVINCES.find((x) => x.code === code); return p ? (lang === 'km' ? p.km : p.en) : ''; };

/** Search box, area and category filters (one row on wide screens). */
function Filters({ q, setQ, province, setProvince, cat, setCat, placeholder, cats }: {
  q: string; setQ: (v: string) => void; province: string; setProvince: (v: string) => void; cat: string; setCat: (v: string) => void; placeholder: string; cats: string[];
}) {
  const { t, lang } = useI18n();
  const sel = 'flex h-12 min-w-0 flex-1 items-center gap-1 rounded-2xl border border-line bg-white pl-3 pr-2 text-sm font-semibold text-leaf-800';
  return (
    <div className="space-y-2">
      <label className="relative block">
        <span className="sr-only">{placeholder}</span>
        <Search size={20} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint" aria-hidden />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className={clsx(inputCls, 'pl-11')} />
      </label>
      <div className="flex gap-2">
        <label className={sel}>
          <MapPin size={16} className="shrink-0" aria-hidden /><span className="sr-only">{t('mk.region')}</span>
          <select value={province} onChange={(e) => setProvince(e.target.value)} className="min-w-0 flex-1 truncate bg-transparent focus:outline-none focus-visible:ring-0">
            <option value="">{t('mk.allProvinces')}</option>
            {PROVINCES.map((p) => <option key={p.code} value={p.code}>{lang === 'km' ? p.km : p.en}</option>)}
          </select>
        </label>
        <label className={sel}>
          <Filter size={16} className="shrink-0" aria-hidden /><span className="sr-only">{t('mk.category')}</span>
          <select value={cat} onChange={(e) => setCat(e.target.value)} className="min-w-0 flex-1 truncate bg-transparent focus:outline-none focus-visible:ring-0">
            <option value="">{t('mk.allCats')}</option>
            {cats.map((c) => <option key={c} value={c}>{t(`dc.${c}` as MessageKey)}</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}

function usePaging<T>(rows: T[], key: string, deps: unknown[]) {
  const [perPage, setPerPage] = useState<number>(() => readStore(key, 10));
  const [page, setPage] = useState(1);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setPage(1), [perPage, ...deps]);
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const current = Math.min(page, pages);
  return { slice: rows.slice((current - 1) * perPage, current * perPage), perPage, setPerPage: (v: number) => { setPerPage(v); writeStore(key, v); }, current, pages, setPage };
}
function PagingBar({ total, p, onTop }: { total: number; p: ReturnType<typeof usePaging<unknown>>; onTop: () => void }) {
  const { t, n } = useI18n();
  if (!total) return null;
  return (
    <>
      <label className="flex h-11 w-fit items-center gap-2 rounded-2xl border border-line bg-white pl-3 pr-2 text-sm">
        <Filter size={16} className="text-leaf-700" aria-hidden /><span className="text-ink-muted">{t('kl.perPage')}</span>
        <select value={p.perPage} onChange={(e) => p.setPerPage(Number(e.target.value))} className="bg-transparent font-bold text-leaf-800 focus:outline-none focus-visible:ring-0">
          {PER_PAGE.map((v) => <option key={v} value={v}>{n(v)}</option>)}
        </select>
      </label>
      <Pager page={p.current} pages={p.pages} total={total} onPage={(x) => { p.setPage(x); onTop(); }} />
    </>
  );
}

export function PriceList({ money }: { money: (v: number, c: MarketPrice['currency']) => string }) {
  const { t, lang } = useI18n();
  const prices = useApi(() => api.prices().then((r) => r.prices), []);
  const [typed, setTyped] = useState('');
  const q = useDebounced(typed.trim());
  const [province, setProvince] = useState('');
  const [cat, setCat] = useState('');
  const top = useRef<HTMLDivElement>(null);
  const cats = useMemo(() => DOC_CATS.filter((c) => (prices.data ?? []).some((p) => p.category === c)), [prices.data]);
  const shown = useMemo(() => {
    const rows = (prices.data ?? []).filter((p) => (!province || p.provinceCode === province) && (!cat || p.category === cat))
      .sort((a, b) => b.observedOn.localeCompare(a.observedOn));
    return searchItems(rows, q, (p) => `${p.productKm} ${p.productEn ?? ''} ${p.market} ${provinceName(p.provinceCode, 'km')}`).map((x) => x.item);
  }, [prices.data, province, cat, q]);
  const paging = usePaging(shown, 'pricePerPage', [province, cat, q]);
  return (
    <div ref={top} className="scroll-mt-24 space-y-3">
      <Filters q={typed} setQ={setTyped} province={province} setProvince={setProvince} cat={cat} setCat={setCat} placeholder={t('mk.search')} cats={cats.length ? cats : [...DOC_CATS]} />
      {prices.failed && <Card><ErrorState error={prices.error} onRetry={prices.reload} /></Card>}
      {!prices.data && !prices.failed && <Skeleton className="h-48" />}
      {prices.data && shown.length === 0 && <Card><EmptyState icon={<Tag size={28} />} title={q || province || cat ? t('com.searchNone') : t('mk.noPrices')} body={q || province || cat ? undefined : t('mk.noPricesSub')} /></Card>}
      {paging.slice.length > 0 && (
        <Card className="divide-y divide-line">
          {paging.slice.map((p) => (
            <div key={p.id} className="flex items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{lang === 'en' && p.productEn ? p.productEn : p.productKm}</p>
                <p className="text-xs text-ink-muted">{[p.market, provinceName(p.provinceCode, lang)].filter(Boolean).join(' · ')}{(p.market || p.provinceCode) ? ' · ' : ''}{formatLongDate(new Date(`${p.observedOn}T00:00:00`), lang)}</p>
                {p.source && <p className="text-xs text-ink-muted">{t('common.source')}: {p.sourceUrl ? <a className="underline" href={p.sourceUrl} target="_blank" rel="noreferrer noopener">{p.source}</a> : p.source}</p>}
              </div>
              <div className="text-right">
                <p className="text-lg font-bold">{money(p.price, p.currency)}</p>
                <p className="text-xs text-ink-muted">/{t(`mk.u.${p.unit}` as MessageKey)}</p>
                <div className="mt-1 flex flex-col items-end gap-1">
                  {p.category && <Badge tone="green">{t(`dc.${p.category}` as MessageKey)}</Badge>}
                  <Badge tone={p.sourceKind === 'official' ? 'green' : 'gray'}>{t(`mk.src.${p.sourceKind}` as MessageKey)}</Badge>
                </div>
              </div>
            </div>
          ))}
        </Card>
      )}
      <PagingBar total={shown.length} p={paging as never} onTop={() => top.current?.scrollIntoView({ behavior: 'smooth' })} />
    </div>
  );
}

const KINDS = ['wholesaler', 'buyer', 'exporter', 'processor', 'collector', 'other'] as const;
export function MarketContacts() {
  const { t, lang } = useI18n();
  const auth = useAuth();
  const admin = auth.status === 'signedIn' && auth.can('knowledge:manage');
  const list = useApi(() => api.marketContacts.list().then((r) => r.contacts), []);
  const [typed, setTyped] = useState('');
  const q = useDebounced(typed.trim());
  const [province, setProvince] = useState('');
  const [cat, setCat] = useState('');
  const [editing, setEditing] = useState<MarketContact | 'new' | null>(null);
  const [deleting, setDeleting] = useState<MarketContact | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => {
    const rows = (list.data ?? []).filter((c) => (!province || c.provinceCode === province) && (!cat || c.category === cat));
    return searchItems(rows, q, (c) => `${c.name} ${c.products ?? ''} ${c.address ?? ''} ${c.note ?? ''} ${provinceName(c.provinceCode, 'km')}`).map((x) => x.item);
  }, [list.data, province, cat, q]);
  const paging = usePaging(shown, 'contactsPerPage', [province, cat, q]);
  return (
    <div ref={top} className="scroll-mt-24 space-y-3">
      {admin && <Button block variant="secondary" onClick={() => setEditing('new')}><Plus size={18} aria-hidden />{t('mk.oppAdd')}</Button>}
      <Filters q={typed} setQ={setTyped} province={province} setProvince={setProvince} cat={cat} setCat={setCat} placeholder={t('mk.oppSearch')} cats={[...DOC_CATS]} />
      {list.failed && <Card><ErrorState error={list.error} onRetry={list.reload} /></Card>}
      {!list.data && !list.failed && <Skeleton className="h-48" />}
      {list.data && shown.length === 0 && <Card><EmptyState icon={<Building2 size={28} />} title={q || province || cat ? t('com.searchNone') : t('mk.oppEmpty')} /></Card>}
      <div className="space-y-3">
        {paging.slice.map((c) => (
          <Card key={c.id} className="space-y-2 p-4">
            <div className="flex items-start gap-3">
              {c.photo ? <img src={c.photo} alt="" className="h-16 w-16 shrink-0 rounded-2xl object-cover" /> : <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-harvest-50 text-harvest-700"><Building2 size={28} aria-hidden /></span>}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap gap-1">
                  <Badge tone="amber">{t(`mk.k.${c.kind}` as MessageKey)}</Badge>
                  {c.category && <Badge tone="green">{t(`dc.${c.category}` as MessageKey)}</Badge>}
                </div>
                <p className="mt-1 font-bold leading-snug">{c.name}</p>
                {c.provinceCode && <p className="flex items-center gap-1 text-xs text-ink-muted"><MapPin size={12} aria-hidden />{provinceName(c.provinceCode, lang)}{c.address ? ` · ${c.address}` : ''}</p>}
              </div>
              {admin && (
                <div className="flex shrink-0 flex-col">
                  <button type="button" aria-label={t('adm.edit')} onClick={() => setEditing(c)} className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-soft hover:bg-cream-100"><Pencil size={18} aria-hidden /></button>
                  <button type="button" aria-label={t('form.delete')} onClick={() => setDeleting(c)} className="flex h-10 w-10 items-center justify-center rounded-xl text-alert-700 hover:bg-alert-50"><Trash2 size={18} aria-hidden /></button>
                </div>
              )}
            </div>
            {c.products && <p className="text-sm"><span className="font-semibold text-ink-soft">{t('mk.products')}: </span>{c.products}</p>}
            {c.note && <p className="whitespace-pre-line text-sm text-ink-soft">{c.note}</p>}
            <div className="flex flex-wrap gap-2">
              {c.phone && <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-leaf-700 px-4 text-sm font-semibold text-white"><Phone size={16} aria-hidden />{c.contactName ? `${c.contactName} · ` : ''}{c.phone}</a>}
              {c.link && <a href={c.link} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-[44px] items-center rounded-xl border border-line px-4 text-sm font-semibold text-leaf-800">{t('opp.link')}</a>}
            </div>
          </Card>
        ))}
      </div>
      <PagingBar total={shown.length} p={paging as never} onTop={() => top.current?.scrollIntoView({ behavior: 'smooth' })} />
      {admin && editing && <ContactSheet c={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
      <ConfirmDialog open={!!deleting} danger title={t('adm.deleteTitle')} body={t('adm.deleteBody')} confirmLabel={t('form.delete')} onCancel={() => setDeleting(null)}
        onConfirm={async () => { const id = deleting!.id; setDeleting(null); await api.marketContacts.remove(id).catch(() => undefined); list.reload(); }} />
    </div>
  );
}

function ContactSheet({ c, onClose, onSaved }: { c: MarketContact | null; onClose: () => void; onSaved: () => void }) {
  const { t, lang } = useI18n();
  const [f, setF] = useState({ name: c?.name ?? '', kind: c?.kind ?? 'wholesaler', category: (c?.category ?? '') as DocCategory | '', products: c?.products ?? '', provinceCode: c?.provinceCode ?? '',
    address: c?.address ?? '', contactName: c?.contactName ?? '', phone: c?.phone ?? '', link: c?.link ?? '', note: c?.note ?? '', photo: c?.photo ?? null as string | null });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null); setBusy(true);
    const body = { ...f, category: f.category || null, provinceCode: f.provinceCode || null };
    try { if (c) await api.marketContacts.update(c.id, body); else await api.marketContacts.create(body); onSaved(); }
    catch (er) { setMsg(errorMessage(lang, er)); } finally { setBusy(false); }
  };
  return (
    <Sheet open title={c ? t('mk.oppEdit') : t('mk.oppAdd')} onClose={onClose}>
      <form onSubmit={save} className="space-y-4" noValidate>
        <TextInput label={t('mk.oppName')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <SelectInput label={t('mk.oppKind')} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as MarketContact['kind'] })} options={KINDS.map((k) => ({ value: k, label: t(`mk.k.${k}` as MessageKey) }))} />
          <SelectInput label={t('mk.category')} optional value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as DocCategory | '' })} options={[{ value: '', label: '—' }, ...DOC_CATS.map((x) => ({ value: x, label: t(`dc.${x}` as MessageKey) }))]} />
        </div>
        <TextInput label={t('mk.products')} optional value={f.products} onChange={(e) => setF({ ...f, products: e.target.value })} />
        <SelectInput label={t('onb.province')} optional value={f.provinceCode} onChange={(e) => setF({ ...f, provinceCode: e.target.value })} options={[{ value: '', label: '—' }, ...PROVINCES.map((p) => ({ value: p.code, label: lang === 'km' ? p.km : p.en }))]} />
        <TextInput label={t('mk.address')} optional value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <TextInput label={t('coop.contactName')} optional value={f.contactName} onChange={(e) => setF({ ...f, contactName: e.target.value })} />
          <TextInput label={t('adm.phone')} optional type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </div>
        <TextInput label={t('opp.link')} optional type="url" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} />
        <div>
          <label htmlFor="mc-note" className="mb-1.5 block text-sm font-semibold text-ink-soft">{t('mk.note')} <span className="font-normal text-ink-faint">({t('onb.optional')})</span></label>
          <textarea id="mc-note" rows={4} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} className={clsx(inputCls, 'h-auto py-3')} />
        </div>
        <PhotoPicker label={t('coop.photo')} value={f.photo} onChange={(v) => setF({ ...f, photo: v })} max={600} />
        {msg && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{msg}</p>}
        <Button type="submit" size="lg" block disabled={busy || f.name.trim().length < 2}>{busy && <Loader2 size={18} className="animate-spin" aria-hidden />}{t('form.save')}</Button>
      </form>
    </Sheet>
  );
}
