import type { ReactNode } from 'react';
import clsx from 'clsx';
import { Link } from 'react-router-dom';
import { Bird, Check, ClipboardList, CloudSun, Droplets, Fish, Sprout, Sun, Trash2, Wind } from 'lucide-react';
import { Badge, Card, DemoBadge, IconTile, ProgressBar, Skeleton, type Tone } from '../../components/ui/primitives';
import { EmptyState, ErrorState } from '../../components/ui/states';
import { CowIcon, RiceIcon } from '../../components/ui/icons';
import { useI18n } from '../../i18n/I18nProvider';
import { useAppState } from '../../lib/AppState';
import { formatTime } from '../../lib/format';
import { demoWeather, type CropStatus, type DemoAnimal, type DemoCrop, type FarmTask } from '../../data/demo';

export const statusTone: Record<CropStatus, Tone> = { good: 'green', watch: 'amber', alert: 'red' };

/* ---------- Weather ---------- */
export function WeatherCard({ compact }: { compact?: boolean }) {
  const { t, n, lang } = useI18n();
  const w = demoWeather;
  return (
    <Card className="overflow-hidden">
      <Link to="/weather" className="block bg-gradient-to-br from-sky-500 to-sky-700 p-5 text-white">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-white/85">{t('home.weather')}</p>
            <p className="mt-1 text-5xl font-bold leading-none tracking-tight">{n(w.tempC)}°</p>
            <p className="mt-2 text-sm text-white/90">{t(w.adviceKey)} · {t('weather.feels', { t: w.feelsC })}</p>
          </div>
          <div className="flex flex-col items-end gap-3">
            <span className="rounded-full bg-white/90 px-2 py-0.5"><DemoBadge className="border-0 bg-transparent px-0 py-0" /></span>
            <Sun size={52} className="text-harvest-100" aria-hidden />
          </div>
        </div>
      </Link>
      <div className="grid grid-cols-3 divide-x divide-line border-b border-line">
        {[
          { icon: <Droplets size={18} />, label: t('weather.humidity'), value: `${n(w.humidity)}%` },
          { icon: <CloudSun size={18} />, label: t('weather.rain'), value: `${n(w.rainChance)}%` },
          { icon: <Wind size={18} />, label: t('weather.wind'), value: `${n(w.windKmh)} km/h` },
        ].map((s) => (
          <div key={s.label} className="flex flex-col items-center gap-0.5 px-2 py-3 text-center">
            <span className="text-sky-500" aria-hidden>{s.icon}</span>
            <span className="text-base font-bold">{s.value}</span>
            <span className="text-xs text-ink-muted">{s.label}</span>
          </div>
        ))}
      </div>
      {!compact && (
        <div className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">{t('weather.advice')}</p>
          <p className="mt-1 text-sm text-ink-soft">{w.advice[lang]}</p>
        </div>
      )}
      <p className="border-t border-line bg-cream px-4 py-2.5 text-xs text-ink-muted">{t('weather.notConnected')}</p>
    </Card>
  );
}

/* ---------- Tasks ---------- */
const taskIcon: Record<FarmTask['category'], { icon: JSX.Element; tone: Tone }> = {
  water: { icon: <Droplets size={20} />, tone: 'blue' },
  livestock: { icon: <Bird size={20} />, tone: 'amber' },
  crop: { icon: <Sprout size={20} />, tone: 'green' },
  fish: { icon: <Fish size={20} />, tone: 'blue' },
  custom: { icon: <ClipboardList size={20} />, tone: 'gray' },
};

export function TaskRow({ task, removable, onToggled, extra }: { task: FarmTask; removable?: boolean; onToggled?: () => void; extra?: ReactNode }) {
  const { t, lang } = useI18n();
  const { toggleTask, removeTask } = useAppState();
  const label = task.labelKey ? t(task.labelKey) : task.label ?? '';
  const ic = taskIcon[task.category];
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <IconTile tone={ic.tone} size="sm">{ic.icon}</IconTile>
      <div className="min-w-0 flex-1">
        <p className={clsx('font-medium', task.done ? 'text-ink-faint line-through' : 'text-ink')}>{label}</p>
        {task.time && <p className="text-xs text-ink-muted">{formatTime(task.time, lang)}</p>}
        {extra}
      </div>
      {removable && (
        <button type="button" onClick={() => removeTask(task.id)} aria-label={`${t('farm.deleteTask')}: ${label}`} className="flex h-11 w-11 items-center justify-center rounded-xl text-ink-faint hover:bg-alert-50 hover:text-alert-500">
          <Trash2 size={18} aria-hidden />
        </button>
      )}
      <button
        type="button"
        role="checkbox"
        aria-checked={task.done}
        aria-label={`${task.done ? t('task.markUndone') : t('task.markDone')}: ${label}`}
        onClick={async () => { await toggleTask(task.id); onToggled?.(); }}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
      >
        <span className={clsx('flex h-8 w-8 items-center justify-center rounded-full border-2 transition-colors', task.done ? 'border-leaf-600 bg-leaf-600 text-white' : 'border-line bg-white text-transparent hover:border-leaf-400')}>
          <Check size={18} strokeWidth={3} aria-hidden />
        </span>
      </button>
    </li>
  );
}

export function TasksCard({ limit }: { limit?: number }) {
  const { t, n } = useI18n();
  const { tasks: all, tasksLoading, tasksError, reloadTasks } = useAppState();
  // Today's list: tasks due today, plus undated ones (demo tasks and quick notes).
  const today = new Date().toLocaleDateString('en-CA');
  const tasks = all.filter((x) => !x.date || x.date === today);
  const done = tasks.filter((x) => x.done).length;
  const shown = limit ? tasks.slice(0, limit) : tasks;
  if (tasksError) return <Card><ErrorState onRetry={reloadTasks} /></Card>;
  if (tasksLoading && tasks.length === 0) return <Card className="space-y-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</Card>;
  if (tasks.length === 0) return <Card><EmptyState icon={<Check size={28} />} title={t('farm.noTasks')} body={t('farm.noTasksSub')} /></Card>;
  return (
    <Card>
      <div className="flex items-center gap-3 px-4 pt-4">
        <div className="flex-1"><ProgressBar value={tasks.length ? (done / tasks.length) * 100 : 0} label={t('home.tasksToday')} /></div>
        <span className="text-sm font-semibold text-leaf-700">{t('home.tasksDone', { done: n(done), total: n(tasks.length) })}</span>
      </div>
      {tasks.length > 0 && done === tasks.length && <p className="mx-4 mt-3 rounded-xl bg-leaf-50 px-3 py-2 text-sm font-medium text-leaf-800">{t('home.allDone')}</p>}
      <ul className="divide-y divide-line">{shown.map((task) => <TaskRow key={task.id} task={task} />)}</ul>
    </Card>
  );
}

/* ---------- Crop & animal status ---------- */
export function CropCard({ crop }: { crop: DemoCrop }) {
  const { t, n } = useI18n();
  const pct = crop.cycleDays ? (crop.daysSincePlanting / crop.cycleDays) * 100 : 0;
  return (
    <Card className="flex min-w-[280px] flex-col gap-3 p-4">
      <div className="flex items-center gap-3">
        <IconTile tone={crop.tone}>{crop.id === 'c1' ? <RiceIcon size={24} /> : <Sprout size={24} />}</IconTile>
        <div className="min-w-0 flex-1">
          <p className="font-bold leading-snug">{t(crop.nameKey)}</p>
          <p className="text-sm text-ink-muted">{t(crop.stageKey)}</p>
        </div>
        <Badge tone={statusTone[crop.status]}>{t(`status.${crop.status}`)}</Badge>
      </div>
      {crop.cycleDays > 0 ? (
        <div>
          <div className="mb-1.5 flex justify-between text-xs text-ink-muted">
            <span>{t('common.day', { n: crop.daysSincePlanting })}</span>
            <span>{n(crop.areaHa)} {t('common.hectare')}</span>
          </div>
          <ProgressBar value={pct} tone={crop.tone} label={t(crop.nameKey)} />
        </div>
      ) : (
        <p className="text-xs text-ink-muted">{n(crop.areaHa)} {t('common.hectare')}</p>
      )}
    </Card>
  );
}

const animalIcon = { chicken: <Bird size={24} />, cattle: <CowIcon size={24} />, fish: <Fish size={24} /> };

export function AnimalCard({ animal }: { animal: DemoAnimal }) {
  const { t, n } = useI18n();
  return (
    <Card className="flex min-w-[240px] items-center gap-3 p-4">
      <IconTile tone={animal.kind === 'fish' ? 'blue' : animal.kind === 'cattle' ? 'brown' : 'amber'}>{animalIcon[animal.kind]}</IconTile>
      <div className="min-w-0 flex-1">
        <p className="font-bold leading-snug">{t(animal.nameKey)}</p>
        <p className="text-sm text-ink-muted">{n(animal.count)} {t(animal.unit === 'heads' ? 'common.heads' : 'common.ponds')}</p>
      </div>
      <Badge tone={statusTone[animal.status]}>{t(`status.${animal.status}`)}</Badge>
    </Card>
  );
}
