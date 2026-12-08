import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDownLeft, ArrowUpRight, Download, LogIn, Plus, Trash2, Wallet } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Button, Card, IconTile, Segmented, Skeleton } from '../../components/ui/primitives';
import { ConfirmDialog, EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { NumberInput, SelectInput, Sheet, TextInput, downloadBlob, num, todayIso } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, apiEnabled, type CropCycle, type Currency, type FinanceSummary, type Transaction, type TxCategory } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { formatLongDate } from '../../lib/format';

export const EXPENSE_CATS: TxCategory[] = ['seed', 'fertilizer', 'pesticide', 'labor', 'machinery', 'feed', 'veterinary', 'irrigation', 'transport', 'land', 'equipment', 'other_expense'];
export const INCOME_CATS: TxCategory[] = ['harvest_sale', 'livestock_sale', 'other_income'];
type Range = 'month' | 'year' | 'all';

function rangeQuery(r: Range): string {
  const d = new Date();
  const pad = (x: number) => String(x).padStart(2, '0');
  if (r === 'month') return `?from=${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
  if (r === 'year') return `?from=${d.getFullYear()}-01-01`;
  return '';
}

export function useMoney() {
  const { n } = useI18n();
  return (v: number, c: Currency) => (c === 'USD' ? `$${n(v, 2, 2)}` : `${n(v, 0)} ៛`);
}

function AddEntrySheet({ open, onClose, onSaved, cycles }: { open: boolean; onClose: () => void; onSaved: () => void; cycles: CropCycle[] }) {
  const { t, lang } = useI18n();
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [category, setCategory] = useState<TxCategory>('seed');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<Currency>('KHR');
  const [date, setDate] = useState(todayIso());
  const [cycle, setCycle] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const switchKind = (k: 'expense' | 'income') => { setKind(k); setCategory(k === 'expense' ? 'seed' : 'harvest_sale'); };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!(num(amount) > 0)) { setError(t('err.validation_error')); return; }
    setBusy(true); setError(null);
    try {
      await api.addTransaction({ kind, category, amount: num(amount), currency, occurredOn: date, cropCycleId: cycle || null, note: note.trim() || null });
      // Clear per-entry fields so the next entry is never silently linked to the previous crop.
      setAmount(''); setNote(''); setCycle('');
      onSaved();
      onClose();
    } catch (err) { setError(errorMessage(lang, err)); } finally { setBusy(false); }
  };

  return (
    <Sheet open={open} title={t('fin.add')} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Segmented<'expense' | 'income'> label={`${t('fin.kind.expense')} / ${t('fin.kind.income')}`} value={kind} onChange={switchKind}
          options={[{ value: 'expense', label: t('fin.kind.expense') }, { value: 'income', label: t('fin.kind.income') }]} />
        <SelectInput label={t('fin.category')} value={category} onChange={(e) => setCategory(e.target.value as TxCategory)}
          options={(kind === 'expense' ? EXPENSE_CATS : INCOME_CATS).map((c) => ({ value: c, label: t(`cat.${c}` as MessageKey) }))} />
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <NumberInput label={t('fin.amount')} value={amount} onChange={setAmount} placeholder={currency === 'KHR' ? '300000' : '12.50'} />
          <SelectInput label={t('fin.currency')} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}
            options={[{ value: 'KHR', label: '៛ KHR' }, { value: 'USD', label: '$ USD' }]} />
        </div>
        <TextInput label={t('form.date')} type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} />
        {cycles.length > 0 && (
          <SelectInput label={t('fin.linkCrop')} optional value={cycle} onChange={(e) => setCycle(e.target.value)}
            options={[{ value: '', label: t('fin.none') }, ...cycles.map((c) => ({ value: c.id, label: [c.crop, c.variety].filter(Boolean).join(' · ') }))]} />
        )}
        <TextInput label={t('form.notes')} optional value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        {error && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{error}</p>}
        <Button type="submit" size="lg" block disabled={busy}>{busy ? t('common.loading') : t('form.save')}</Button>
      </form>
    </Sheet>
  );
}

export function FinancePage() {
  const { t, lang } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  const money = useMoney();
  const [range, setRange] = useState<Range>('year');
  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [rows, setRows] = useState<Transaction[] | null>(null);
  const [cycles, setCycles] = useState<CropCycle[]>([]);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [toDelete, setToDelete] = useState<Transaction | null>(null);
  const live = auth.status === 'signedIn';

  const load = useCallback(() => {
    if (!live) return;
    setFailed(false);
    const q = rangeQuery(range);
    Promise.all([api.financeSummary(q), api.transactions(q), api.cycles()])
      .then(([s, tx, c]) => { setSummary(s); setRows(tx.transactions); setCycles(c.cycles); })
      .catch(() => setFailed(true));
  }, [live, range]);
  useEffect(load, [load]);

  const expenseByCat = useMemo(() => {
    const list = (summary?.byCategory ?? []).filter((r) => r.kind === 'expense' && r.currency === 'KHR').sort((a, b) => b.total - a.total);
    const max = Math.max(1, ...list.map((r) => r.total));
    return list.map((r) => ({ ...r, pct: (r.total / max) * 100 }));
  }, [summary]);

  if (!live) {
    return (
      <>
        <PageHeader back title={t('mod.finance')} />
        <Page className="space-y-4 pt-5">
          <Card><EmptyState icon={<Wallet size={28} />} title={t('mod.finance')} body={t('fin.signIn')}
            action={apiEnabled ? <Button onClick={() => { auth.exitDemo(); navigate('/welcome'); }}><LogIn size={18} aria-hidden />{t('privacy.signIn')}</Button> : undefined} /></Card>
          <Notice tone="info">{t('calc.profitNote')}</Notice>
        </Page>
      </>
    );
  }

  const currencies = Object.entries(summary?.totals ?? {}) as [Currency, { income: number; expense: number; profit: number }][];
  return (
    <>
      <PageHeader back title={t('mod.finance')} actions={<Button size="icon" aria-label={t('fin.add')} onClick={() => setAdding(true)}><Plus size={22} aria-hidden /></Button>} />
      <Page wide className="space-y-5 pt-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="sm:w-96"><Segmented<Range> label={t('mod.finance')} value={range} onChange={setRange}
            options={[{ value: 'month', label: t('fin.range.month') }, { value: 'year', label: t('fin.range.year') }, { value: 'all', label: t('fin.range.all') }]} /></div>
          <Button variant="secondary" disabled={!rows?.length} onClick={async () => downloadBlob(await api.financeCsv(rangeQuery(range)), `farm-finance-${todayIso()}.csv`)}>
            <Download size={18} aria-hidden />{t('fin.export')}
          </Button>
        </div>

        {failed && <Card><ErrorState onRetry={load} /></Card>}
        {!summary && !failed && <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}</div>}

        {summary && currencies.length === 0 && (
          <Card><EmptyState icon={<Wallet size={28} />} title={t('fin.empty')} body={t('fin.emptySub')}
            action={<Button onClick={() => setAdding(true)}><Plus size={18} aria-hidden />{t('fin.add')}</Button>} /></Card>
        )}

        {currencies.map(([cur, tot]) => (
          <div key={cur} className="grid gap-3 sm:grid-cols-3">
            {/* Plain div, not Card: Card's bg-white would override the coloured background. */}
            <div className={clsx('rounded-3xl p-5 text-white shadow-card sm:order-3', tot.profit >= 0 ? 'bg-leaf-800' : 'bg-alert-500')}>
              <p className="text-sm text-white/80">{tot.profit >= 0 ? t('fin.profit') : t('fin.loss')} · {cur}</p>
              <p className="mt-1 text-3xl font-bold">{money(Math.abs(tot.profit), cur)}</p>
            </div>
            <Card className="flex items-center gap-4 p-5 sm:order-1">
              <IconTile tone="green"><ArrowDownLeft size={22} /></IconTile>
              <div><p className="text-sm text-ink-muted">{t('fin.income')}</p><p className="text-xl font-bold">{money(tot.income, cur)}</p></div>
            </Card>
            <Card className="flex items-center gap-4 p-5 sm:order-2">
              <IconTile tone="red"><ArrowUpRight size={22} /></IconTile>
              <div><p className="text-sm text-ink-muted">{t('fin.expense')}</p><p className="text-xl font-bold">{money(tot.expense, cur)}</p></div>
            </Card>
          </div>
        ))}
        {currencies.length > 1 && <p className="text-xs text-ink-muted">{t('fin.noConvert')}</p>}

        {rows && rows.length > 0 && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
            {expenseByCat.length > 0 && (
              <section className="min-w-0 lg:col-span-2" aria-labelledby="bycat">
                <h2 id="bycat" className="mb-3 text-lg font-bold">{t('fin.byCategory')}</h2>
                <Card className="space-y-3 p-5">
                  {expenseByCat.map((r) => (
                    <div key={r.category}>
                      <div className="mb-1 flex justify-between gap-2 text-sm"><span className="min-w-0 truncate font-semibold">{t(`cat.${r.category}` as MessageKey)}</span><span className="whitespace-nowrap text-ink-muted">{money(r.total, 'KHR')}</span></div>
                      <div className="h-2.5 overflow-hidden rounded-full bg-cream-100"><div className="h-full rounded-full bg-harvest-500" style={{ width: `${r.pct}%` }} /></div>
                    </div>
                  ))}
                </Card>
              </section>
            )}
            <section className={clsx('min-w-0', expenseByCat.length ? 'lg:col-span-3' : 'lg:col-span-5')} aria-labelledby="entries">
              <h2 id="entries" className="mb-3 text-lg font-bold">{t('fin.entries')}</h2>
              <Card className="divide-y divide-line">
                {rows.map((r) => {
                  const cycle = cycles.find((c) => c.id === r.cropCycleId);
                  return (
                    <div key={r.id} className="flex items-center gap-3 px-4 py-3">
                      <IconTile tone={r.kind === 'income' ? 'green' : 'red'} size="sm">{r.kind === 'income' ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}</IconTile>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{t(`cat.${r.category}` as MessageKey)}</p>
                        <p className="truncate text-xs text-ink-muted">{formatLongDate(new Date(`${r.occurredOn}T00:00:00`), lang)}{cycle ? ` · ${cycle.crop}` : ''}{r.note ? ` · ${r.note}` : ''}</p>
                      </div>
                      <p className={clsx('whitespace-nowrap font-bold', r.kind === 'income' ? 'text-leaf-700' : 'text-ink')}>{r.kind === 'income' ? '+' : '−'}{money(r.amount, r.currency)}</p>
                      <button type="button" onClick={() => setToDelete(r)} aria-label={`${t('form.delete')}: ${t(`cat.${r.category}` as MessageKey)}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-ink-faint hover:bg-alert-50 hover:text-alert-500">
                        <Trash2 size={18} aria-hidden />
                      </button>
                    </div>
                  );
                })}
              </Card>
            </section>
          </div>
        )}
      </Page>
      <AddEntrySheet open={adding} onClose={() => setAdding(false)} onSaved={load} cycles={cycles} />
      <ConfirmDialog open={!!toDelete} danger title={t('rec.deleteConfirm')} body={t('rec.deleteBody')} confirmLabel={t('form.delete')}
        onCancel={() => setToDelete(null)}
        onConfirm={async () => { const r = toDelete!; setToDelete(null); await api.deleteTransaction(r.id).catch(() => undefined); load(); }} />
    </>
  );
}
