import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Flag, Phone, Plus, ShieldAlert, Store, Tag } from 'lucide-react';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, Segmented, Skeleton, Toggle, type Tone } from '../../components/ui/primitives';
import { EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { NumberInput, SelectInput, Sheet, TextInput, num, numOrNull } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, type Currency, type Listing, type ListingStatus } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { useApi } from '../../lib/useApi';
import { formatLongDate } from '../../lib/format';
import { PROVINCES } from '../../data/provinces';

type Tab = 'prices' | 'listings' | 'mine';
const UNITS = ['kg', 'tonne', 'head', 'piece', 'bunch', 'sack'] as const;
const STATUS_TONE: Record<ListingStatus, Tone> = { pending: 'amber', active: 'green', rejected: 'red', sold: 'gray', removed: 'gray' };

export function useMoneyFmt() {
  const { n } = useI18n();
  return (v: number, c: Currency) => (c === 'USD' ? `$${n(v, 2, 2)}` : `${n(v, 0)} ៛`);
}

function ListingCard({ l, onReport, onStatus }: { l: Listing; onReport?: () => void; onStatus?: (s: 'sold' | 'removed') => void }) {
  const { t, n, lang } = useI18n();
  const money = useMoneyFmt();
  const prov = PROVINCES.find((p) => p.code === l.provinceCode);
  const unit = t(`mk.u.${l.unit}` as MessageKey);
  return (
    <Card className="flex flex-col gap-2 p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="font-bold leading-snug">{l.title}</p>
        {onStatus && <Badge tone={STATUS_TONE[l.status]}>{t(`mk.st.${l.status}` as MessageKey)}</Badge>}
      </div>
      <p className="text-sm text-ink-muted">{n(l.quantity)} {unit} · {prov ? (lang === 'km' ? prov.km : prov.en) : ''}{l.district ? `, ${l.district}` : ''}</p>
      {l.price != null && <p className="text-xl font-bold text-leaf-800">{money(l.price, l.currency)} <span className="text-sm font-normal text-ink-muted">{t('mk.per', { u: unit })}</span></p>}
      {l.description && <p className="text-sm text-ink-soft">{l.description}</p>}
      {l.status === 'rejected' && l.moderationNote && <Notice tone="danger">{l.moderationNote}</Notice>}
      <p className="text-xs text-ink-faint">{l.sellerName ? `${l.sellerName} · ` : ''}{formatLongDate(new Date(l.createdAt), lang)}</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {onReport && (l.sellerPhone
          ? <a href={`tel:${l.sellerPhone}`} className="inline-flex h-11 items-center gap-2 rounded-2xl bg-leaf-700 px-4 text-sm font-semibold text-white"><Phone size={16} aria-hidden />{t('mk.callSeller')}</a>
          : <span className="text-xs text-ink-muted">{t('mk.noPhone')}</span>)}
        {onReport && !l.mine && <Button variant="ghost" className="h-11 text-sm" onClick={onReport}><Flag size={16} aria-hidden />{t('mk.report')}</Button>}
        {onStatus && (l.status === 'active' || l.status === 'pending') && <>
          <Button variant="secondary" className="h-11 text-sm" onClick={() => onStatus('sold')}>{t('mk.markSold')}</Button>
          <Button variant="ghost" className="h-11 text-sm" onClick={() => onStatus('removed')}>{t('mk.remove')}</Button>
        </>}
      </div>
    </Card>
  );
}

function SellSheet({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { t, lang } = useI18n();
  const [title, setTitle] = useState(''); const [qty, setQty] = useState(''); const [unit, setUnit] = useState<(typeof UNITS)[number]>('kg');
  const [price, setPrice] = useState(''); const [currency, setCurrency] = useState<Currency>('KHR'); const [desc, setDesc] = useState(''); const [showPhone, setShowPhone] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 3 || !(num(qty) > 0)) { setError(t('err.validation_error')); return; }
    setBusy(true); setError(null);
    try {
      await api.createListing({ title: title.trim(), quantity: num(qty), unit, price: numOrNull(price), currency, description: desc.trim() || null, showPhone });
      onSaved(); onClose(); setTitle(''); setQty(''); setPrice(''); setDesc('');
    } catch (er) { setError(errorMessage(lang, er)); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} title={t('mk.sell')} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <TextInput label={t('mk.product')} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <NumberInput label={t('mk.quantity')} value={qty} onChange={setQty} />
          <SelectInput label={t('mk.unit')} value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)} options={UNITS.map((u) => ({ value: u, label: t(`mk.u.${u}` as MessageKey) }))} />
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <NumberInput label={t('mk.askPrice')} optional value={price} onChange={setPrice} />
          <SelectInput label={t('fin.currency')} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)} options={[{ value: 'KHR', label: '៛ KHR' }, { value: 'USD', label: '$ USD' }]} />
        </div>
        <TextInput label={t('mk.describe')} optional value={desc} maxLength={2000} onChange={(e) => setDesc(e.target.value)} />
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-white p-4">
          <span className="text-sm font-semibold">{t('mk.showPhone')}</span>
          <Toggle checked={showPhone} onChange={setShowPhone} label={t('mk.showPhone')} />
        </div>
        <Notice tone="info">{t('mk.reviewNote')}</Notice>
        {error && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{error}</p>}
        <Button type="submit" size="lg" block disabled={busy}>{busy ? t('common.loading') : t('form.save')}</Button>
      </form>
    </Sheet>
  );
}

/** Market for signed-in users: sourced prices, moderated listings, own listings. */
export function LiveMarketPage() {
  const { t, lang } = useI18n();
  const auth = useAuth();
  const money = useMoneyFmt();
  const [params, setParams] = useSearchParams();
  const tab = (['prices', 'listings', 'mine'].includes(params.get('tab') ?? '') ? params.get('tab') : 'prices') as Tab;
  const province = auth.me?.profile?.provinceCode ?? undefined;
  const prices = useApi(() => api.prices(province).then((r) => r.prices), [province], tab === 'prices');
  const listings = useApi(() => api.listings().then((r) => r.listings), [], tab === 'listings');
  const mine = useApi(() => api.myListings().then((r) => r.listings), [], tab === 'mine');
  const [selling, setSelling] = useState(false);
  const [reporting, setReporting] = useState<Listing | null>(null);
  const [reason, setReason] = useState('fraud');
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <>
      <PageHeader back title={t('market.title')} actions={<Button size="icon" aria-label={t('mk.sell')} onClick={() => setSelling(true)}><Plus size={22} aria-hidden /></Button>} />
      <Page wide className="space-y-4 pt-5">
        <Segmented<Tab> label={t('market.title')} value={tab} onChange={(v) => setParams({ tab: v }, { replace: true })}
          options={[{ value: 'prices', label: t('mk.prices') }, { value: 'listings', label: t('mk.listings') }, { value: 'mine', label: t('mk.mine') }]} />
        {notice && <Notice tone="info">{notice}</Notice>}

        {tab === 'prices' && (<>
          {prices.failed && <Card><ErrorState onRetry={prices.reload} /></Card>}
          {!prices.data && !prices.failed && <Skeleton className="h-48" />}
          {prices.data?.length === 0 && <Card><EmptyState icon={<Tag size={28} />} title={t('mk.noPrices')} body={t('mk.noPricesSub')} /></Card>}
          {prices.data && prices.data.length > 0 && (
            <Card className="divide-y divide-line">
              {prices.data.map((p) => (
                <div key={p.id} className="flex items-start gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{lang === 'en' && p.productEn ? p.productEn : p.productKm}</p>
                    <p className="text-xs text-ink-muted">{t('mk.market')}: {p.market} · {t('mk.observed')}: {formatLongDate(new Date(`${p.observedOn}T00:00:00`), lang)}</p>
                    <p className="text-xs text-ink-muted">{t('common.source')}: {p.sourceUrl ? <a className="underline" href={p.sourceUrl} target="_blank" rel="noreferrer noopener">{p.source}</a> : p.source}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-lg font-bold">{money(p.price, p.currency)}</p>
                    <p className="text-xs text-ink-muted">/{t(`mk.u.${p.unit}` as MessageKey)}</p>
                    <Badge tone={p.sourceKind === 'official' ? 'green' : 'gray'} className="mt-1">{t(`mk.src.${p.sourceKind}` as MessageKey)}</Badge>
                  </div>
                </div>
              ))}
            </Card>
          )}
        </>)}

        {tab === 'listings' && (<>
          <Notice tone="warning"><span className="flex items-start gap-2"><ShieldAlert size={16} className="mt-0.5 shrink-0" aria-hidden />{t('mk.safety')}</span></Notice>
          {listings.failed && <Card><ErrorState onRetry={listings.reload} /></Card>}
          {!listings.data && !listings.failed && <Skeleton className="h-48" />}
          {listings.data?.length === 0 && <Card><EmptyState icon={<Store size={28} />} title={t('mk.noListings')} /></Card>}
          {listings.data && listings.data.length > 0 && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{listings.data.map((l) => <ListingCard key={l.id} l={l} onReport={() => setReporting(l)} />)}</div>}
        </>)}

        {tab === 'mine' && (<>
          {mine.failed && <Card><ErrorState onRetry={mine.reload} /></Card>}
          {!mine.data && !mine.failed && <Skeleton className="h-48" />}
          {mine.data?.length === 0 && <Card><EmptyState icon={<Store size={28} />} title={t('mk.noListings')} action={<Button onClick={() => setSelling(true)}><Plus size={18} aria-hidden />{t('mk.sell')}</Button>} /></Card>}
          {mine.data && mine.data.length > 0 && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{mine.data.map((l) => <ListingCard key={l.id} l={l} onStatus={async (s) => { await api.setListingStatus(l.id, s).catch(() => undefined); mine.reload(); }} />)}</div>}
        </>)}
      </Page>

      <SellSheet open={selling} onClose={() => setSelling(false)} onSaved={() => { setParams({ tab: 'mine' }, { replace: true }); mine.reload(); }} />
      <Sheet open={!!reporting} title={`${t('mk.report')}: ${reporting?.title ?? ''}`} onClose={() => setReporting(null)}>
        <div className="space-y-4">
          <SelectInput label={t('mk.reason')} value={reason} onChange={(e) => setReason(e.target.value)}
            options={(['fraud', 'wrong_price', 'prohibited', 'duplicate', 'other'] as const).map((r) => ({ value: r, label: t(`mk.rr.${r}` as MessageKey) }))} />
          <Button size="lg" block onClick={async () => {
            const l = reporting!; setReporting(null);
            try { await api.reportListing(l.id, reason); setNotice(t('mk.reported')); listings.reload(); } catch (er) { setNotice(errorMessage(lang, er)); }
          }}><Flag size={18} aria-hidden />{t('mk.report')}</Button>
        </div>
      </Sheet>
    </>
  );
}
