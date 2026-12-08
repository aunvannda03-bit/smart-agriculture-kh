import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, LogIn, Plus, Repeat, Sprout, Wheat } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, Skeleton } from '../../components/ui/primitives';
import { EmptyState, ErrorState } from '../../components/ui/states';
import { SelectInput, Sheet, TextInput, todayIso } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, apiEnabled, type ApiTask, type CropCycle, type Recurrence } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { formatLongDate, toKhmerDigits } from '../../lib/format';
import { useAppState, fromApi } from '../../lib/AppState';
import { TaskRow } from '../farm/widgets';
import { seasonKey } from '../weather/weather';

const KM_MONTHS = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];
const KM_DOW = ['អា', 'ច', 'អ', 'ព', 'ព្រ', 'សុ', 'ស'];
const EN_DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Month grid starting on Sunday, padded with blanks. */
export function monthCells(year: number, month: number): (string | null)[] {
  const first = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = Array(first).fill(null);
  for (let d = 1; d <= days; d++) cells.push(iso(year, month, d));
  while (cells.length % 7) cells.push(null);
  return cells;
}

function AddTaskSheet({ open, date, cycles, onClose, onSaved }: { open: boolean; date: string; cycles: CropCycle[]; onClose: () => void; onSaved: (t: ApiTask) => void }) {
  const { t, lang } = useI18n();
  const [title, setTitle] = useState(''); const [day, setDay] = useState(date); const [time, setTime] = useState('');
  const [category, setCategory] = useState<ApiTask['category']>('crop'); const [repeat, setRepeat] = useState<Recurrence>('none'); const [cycle, setCycle] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) setDay(date); }, [open, date]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setError(t('err.validation_error')); return; }
    setBusy(true); setError(null);
    try {
      const r = await api.addTask({ title: title.trim(), dueDate: day, dueTime: time || null, category, recurrence: repeat, cropCycleId: cycle || null });
      onSaved(r.task); onClose(); setTitle(''); setTime(''); setRepeat('none'); setCycle('');
    } catch (err) { setError(errorMessage(lang, err)); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} title={t('cal.addTask')} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <TextInput label={t('cal.title_field')} value={title} maxLength={120} placeholder={t('farm.taskPlaceholder')} onChange={(e) => setTitle(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <TextInput label={t('form.date')} type="date" value={day} onChange={(e) => setDay(e.target.value)} />
          <TextInput label={t('cal.time')} optional type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        <SelectInput label={t('cal.category')} value={category} onChange={(e) => setCategory(e.target.value as ApiTask['category'])}
          options={(['crop', 'livestock', 'water', 'fish', 'custom'] as const).map((c) => ({ value: c, label: t(`cal.cat.${c}` as MessageKey) }))} />
        <SelectInput label={t('cal.repeat')} help={repeat !== 'none' ? t('cal.repeatHelp') : undefined} value={repeat} onChange={(e) => setRepeat(e.target.value as Recurrence)}
          options={(['none', 'daily', 'weekly'] as const).map((r) => ({ value: r, label: t(`cal.repeat.${r}` as MessageKey) }))} />
        {cycles.length > 0 && <SelectInput label={t('fin.linkCrop')} optional value={cycle} onChange={(e) => setCycle(e.target.value)}
          options={[{ value: '', label: t('fin.none') }, ...cycles.map((c) => ({ value: c.id, label: [c.crop, c.variety].filter(Boolean).join(' · ') }))]} />}
        {error && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{error}</p>}
        <Button type="submit" size="lg" block disabled={busy}>{busy ? t('common.loading') : t('form.save')}</Button>
      </form>
    </Sheet>
  );
}

export function CalendarPage() {
  const { t, lang } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  const { reloadTasks } = useAppState();
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [selected, setSelected] = useState(todayIso());
  const [tasks, setTasks] = useState<ApiTask[] | null>(null);
  const [cycles, setCycles] = useState<CropCycle[]>([]);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const live = auth.status === 'signedIn';

  const cells = useMemo(() => monthCells(ym.y, ym.m), [ym]);
  const load = useCallback(() => {
    if (!live) return;
    setFailed(false);
    const from = iso(ym.y, ym.m, 1), to = iso(ym.y, ym.m, new Date(ym.y, ym.m + 1, 0).getDate());
    Promise.all([api.tasks(`?from=${from}&to=${to}`), api.cycles()])
      .then(([tk, c]) => { setTasks(tk.tasks); setCycles(c.cycles); })
      .catch(() => setFailed(true));
  }, [live, ym]);
  useEffect(load, [load]);

  if (!live) {
    return (
      <>
        <PageHeader back title={t('cal.title')} />
        <Page className="pt-5"><Card><EmptyState icon={<Sprout size={28} />} title={t('cal.title')} body={t('cal.signIn')}
          action={apiEnabled ? <Button onClick={() => { auth.exitDemo(); navigate('/welcome'); }}><LogIn size={18} aria-hidden />{t('privacy.signIn')}</Button> : undefined} /></Card></Page>
      </>
    );
  }

  const byDay = new Map<string, { tasks: number; done: number; milestone: boolean }>();
  for (const tk of tasks ?? []) if (tk.dueDate) { const e = byDay.get(tk.dueDate) ?? { tasks: 0, done: 0, milestone: false }; e.tasks++; if (tk.done) e.done++; byDay.set(tk.dueDate, e); }
  for (const c of cycles) for (const d of [c.plantedOn, c.expectedHarvestOn]) if (d) { const e = byDay.get(d) ?? { tasks: 0, done: 0, milestone: false }; e.milestone = true; byDay.set(d, e); }
  const dayTasks = (tasks ?? []).filter((x) => x.dueDate === selected);
  const milestones = cycles.flatMap((c) => [
    ...(c.plantedOn === selected ? [{ key: `p${c.id}`, icon: <Sprout size={18} aria-hidden />, text: t('cal.planted', { c: c.crop }) }] : []),
    ...(c.expectedHarvestOn === selected ? [{ key: `h${c.id}`, icon: <Wheat size={18} aria-hidden />, text: t('cal.harvest', { c: c.crop }) }] : []),
  ]);
  const shift = (d: number) => setYm(({ y, m }) => { const nm = m + d; return { y: y + Math.floor(nm / 12), m: ((nm % 12) + 12) % 12 }; });
  const monthLabel = lang === 'km' ? `ខែ${KM_MONTHS[ym.m]} ${toKhmerDigits(String(ym.y))}` : new Date(ym.y, ym.m, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const today = todayIso();

  return (
    <>
      <PageHeader back title={t('cal.title')} subtitle={t(seasonKey(new Date(ym.y, ym.m, 15)))} actions={<Button size="icon" aria-label={t('cal.addTask')} onClick={() => setAdding(true)}><Plus size={22} aria-hidden /></Button>} />
      <Page wide className="pt-5">
        <div className="grid gap-5 lg:grid-cols-5">
          <Card className="min-w-0 p-3 sm:p-5 lg:col-span-3">
            <div className="mb-3 flex items-center justify-between gap-2">
              <Button variant="ghost" size="icon" aria-label={t('cal.prev')} onClick={() => shift(-1)}><ChevronLeft size={22} aria-hidden /></Button>
              <h2 className="text-lg font-bold" aria-live="polite">{monthLabel}</h2>
              <Button variant="ghost" size="icon" aria-label={t('cal.next')} onClick={() => shift(1)}><ChevronRight size={22} aria-hidden /></Button>
            </div>
            {failed && <ErrorState onRetry={load} />}
            {!tasks && !failed && <Skeleton className="h-72" />}
            {tasks && (
              <div role="grid" aria-label={monthLabel} className="grid grid-cols-7 gap-1 text-center">
                {(lang === 'km' ? KM_DOW : EN_DOW).map((d) => <div key={d} role="columnheader" className="py-1 text-xs font-semibold text-ink-faint">{d}</div>)}
                {cells.map((d, i) => {
                  if (!d) return <div key={`b${i}`} />;
                  const info = byDay.get(d);
                  const isSel = d === selected, isToday = d === today;
                  const overdue = info && d < today && info.done < info.tasks;
                  return (
                    <button key={d} type="button" role="gridcell" aria-selected={isSel} onClick={() => setSelected(d)}
                      aria-label={`${formatLongDate(new Date(`${d}T00:00:00`), lang)}${info?.tasks ? ` · ${info.tasks}` : ''}`}
                      className={clsx('flex aspect-square min-h-[44px] flex-col items-center justify-center rounded-xl text-sm transition-colors',
                        isSel ? 'bg-leaf-700 font-bold text-white' : isToday ? 'bg-leaf-50 font-bold text-leaf-800 ring-1 ring-leaf-300' : 'hover:bg-cream-100')}>
                      <span>{lang === 'km' ? toKhmerDigits(String(Number(d.slice(8)))) : Number(d.slice(8))}</span>
                      <span className="mt-0.5 flex h-1.5 gap-0.5" aria-hidden>
                        {info?.tasks ? <span className={clsx('h-1.5 w-1.5 rounded-full', overdue ? 'bg-alert-500' : isSel ? 'bg-white' : 'bg-leaf-500')} /> : null}
                        {info?.milestone ? <span className={clsx('h-1.5 w-1.5 rounded-full', isSel ? 'bg-harvest-100' : 'bg-harvest-500')} /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>
          <section className="min-w-0 space-y-3 lg:col-span-2" aria-labelledby="dayh">
            <h2 id="dayh" className="text-lg font-bold">{formatLongDate(new Date(`${selected}T00:00:00`), lang)}</h2>
            {milestones.map((m) => <div key={m.key} className="flex items-center gap-2 rounded-2xl bg-harvest-50 px-4 py-3 text-sm font-semibold text-harvest-700">{m.icon}{m.text}</div>)}
            <Card>
              {dayTasks.length === 0
                ? <EmptyState title={t('cal.noTasksDay')} action={<Button variant="secondary" onClick={() => setAdding(true)}><Plus size={18} aria-hidden />{t('cal.addTask')}</Button>} />
                : <ul className="divide-y divide-line">{dayTasks.map((tk) => (
                    <TaskRow key={tk.id} task={fromApi(tk)} onToggled={load}
                      extra={tk.recurrence !== 'none' ? <Badge tone="blue" className="mt-1"><Repeat size={12} aria-hidden />{t(`cal.repeat.${tk.recurrence}` as MessageKey)}</Badge> : undefined} />
                  ))}</ul>}
            </Card>
          </section>
        </div>
      </Page>
      <AddTaskSheet open={adding} date={selected} cycles={cycles} onClose={() => setAdding(false)} onSaved={() => { load(); reloadTasks(); }} />
    </>
  );
}
