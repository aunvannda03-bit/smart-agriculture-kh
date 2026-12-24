import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ClipboardList, Droplets, Layers, MapPin, Pencil, Plus, ShieldCheck, Sprout, Tractor, UsersRound } from 'lucide-react';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, DemoBadge, IconTile, SectionHeader, Segmented, Toggle } from '../../components/ui/primitives';
import { EmptyState, Notice } from '../../components/ui/states';
import { useI18n } from '../../i18n/I18nProvider';
import { useAppState } from '../../lib/AppState';
import { demoAnimals, demoCrops } from '../../data/demo';
import type { MessageKey } from '../../i18n/km';
import { useFarmer } from '../../lib/useFarmer';
import { AnimalCard, CropCard, TaskRow } from './widgets';
import { CropRecords, LivestockRecords } from './records';

type Tab = 'overview' | 'crops' | 'livestock' | 'tasks';
const TABS: Tab[] = ['overview', 'crops', 'livestock', 'tasks'];

function ProfileCard() {
  const { t, n } = useI18n();
  const farmer = useFarmer();
  const totalAnimals = demoAnimals.filter((a) => a.unit === 'heads').reduce((s, a) => s + a.count, 0);
  const stats = farmer.live
    ? [
        { label: t('farm.totalLand'), value: farmer.landHa != null ? `${n(farmer.landHa)} ${t('common.hectare')}` : '—' },
        { label: t('farm.whatYouFarm'), value: n(farmer.farmingTypes.length) },
      ]
    : [
        { label: t('farm.totalLand'), value: `${n(farmer.landHa ?? 0)} ${t('common.hectare')}` },
        { label: t('farm.plots'), value: n(farmer.plots ?? 0) },
        { label: t('farm.animals'), value: n(totalAnimals) },
      ];
  return (
    <Card className="overflow-hidden">
      <div className="bg-gradient-to-br from-leaf-700 to-leaf-900 p-5 text-white">
        <div className="flex items-center gap-4">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/15 text-2xl font-bold ring-2 ring-white/40">{farmer.initials}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xl font-bold">{farmer.name}</p>
            <p className="flex items-center gap-1 text-sm text-leaf-100"><MapPin size={14} aria-hidden />{[farmer.district, farmer.province].filter(Boolean).join(', ')}</p>
          </div>
          {farmer.live ? (
            <Link to="/farm/edit" aria-label={t('farm.editProfile')} className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 hover:bg-white/25"><Pencil size={20} aria-hidden /></Link>
          ) : (
            <span className="rounded-full bg-white/90 px-2 py-0.5"><DemoBadge className="border-0 bg-transparent px-0 py-0" /></span>
          )}
        </div>
      </div>
      <div className={`grid divide-x divide-line ${stats.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {stats.map((s) => (
          <div key={s.label} className="px-2 py-4 text-center">
            <p className="text-xl font-bold text-leaf-800">{s.value}</p>
            <p className="text-xs text-ink-muted">{s.label}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

function ConsentCard() {
  const { t } = useI18n();
  const { aiConsent, setAiConsent } = useAppState();
  return (
    <Card className="flex items-center gap-4 p-4">
      <IconTile tone="green"><ShieldCheck size={24} /></IconTile>
      <div className="min-w-0 flex-1">
        <p className="font-bold">{t('farm.consent')}</p>
        <p className="text-sm text-ink-muted">{aiConsent ? t('farm.consentOn') : t('farm.consentOff')}</p>
      </div>
      <Toggle checked={aiConsent} onChange={setAiConsent} label={t('farm.consent')} />
    </Card>
  );
}

function FactsCard() {
  const { t, n } = useI18n();
  const farmer = useFarmer();
  const facts = farmer.live
    ? [
        { icon: <Sprout size={20} />, label: t('farm.area'), value: farmer.landHa != null ? `${n(farmer.landHa)} ${t('common.hectare')}` : '—' },
        { icon: <MapPin size={20} />, label: t('onb.province'), value: farmer.province || '—' },
        { icon: <ClipboardList size={20} />, label: t('farm.whatYouFarm'), value: farmer.farmingTypes.map((ft) => t(`ft.${ft}` as MessageKey)).join(', ') || '—' },
      ]
    : [
        { icon: <Sprout size={20} />, label: t('farm.area'), value: `${n(farmer.landHa ?? 0)} ${t('common.hectare')}` },
        { icon: <Droplets size={20} />, label: t('farm.water'), value: t('farm.waterValue') },
        { icon: <Layers size={20} />, label: t('farm.soil'), value: t('farm.soilValue') },
      ];
  return (
    <Card className="divide-y divide-line">
      {facts.map((f) => (
        <div key={f.label} className="flex items-center gap-3 px-4 py-3">
          <span className="text-leaf-600" aria-hidden>{f.icon}</span>
          <span className="flex-1 text-sm text-ink-muted">{f.label}</span>
          <span className="text-right font-semibold">{f.value}</span>
          <Badge tone="gray" className="hidden sm:inline-flex">{t('farm.factLabel')}</Badge>
        </div>
      ))}
    </Card>
  );
}

function TasksPanel() {
  const { t } = useI18n();
  const { tasks, addTask } = useAppState();
  const [text, setText] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); addTask(text); setText(''); };
  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="flex gap-2">
        <label htmlFor="new-task" className="sr-only">{t('farm.addTask')}</label>
        <input id="new-task" value={text} maxLength={120} onChange={(e) => setText(e.target.value)} placeholder={t('farm.taskPlaceholder')} className="h-12 min-w-0 flex-1 rounded-2xl border border-line bg-white px-4 text-base placeholder:text-ink-faint focus:border-leaf-500 focus:outline-none" />
        <Button type="submit" disabled={!text.trim()} aria-label={t('farm.addTask')}><Plus size={20} aria-hidden /><span className="hidden sm:inline">{t('farm.addTask')}</span></Button>
      </form>
      <Card>
        {tasks.length === 0 ? (
          <EmptyState icon={<Tractor size={28} />} title={t('farm.noTasks')} body={t('farm.noTasksSub')} />
        ) : (
          <ul className="divide-y divide-line">{tasks.map((task) => <TaskRow key={task.id} task={task} removable />)}</ul>
        )}
      </Card>
    </div>
  );
}

export function MyFarmPage() {
  const { t } = useI18n();
  const farmer = useFarmer();
  const [params, setParams] = useSearchParams();
  const tabParam = params.get('tab') as Tab | null;
  const tab: Tab = tabParam && TABS.includes(tabParam) ? tabParam : 'overview';
  const setTab = (v: Tab) => setParams(v === 'overview' ? {} : { tab: v }, { replace: true });

  return (
    <>
      <PageHeader back backTo="/" title={t('farm.title')} />
      <Page wide className="space-y-5 pt-5">
        <Segmented<Tab>
          label={t('farm.title')}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'overview', label: t('farm.overview') },
            { value: 'crops', label: t('farm.crops') },
            { value: 'livestock', label: t('farm.livestock') },
            { value: 'tasks', label: t('farm.tasks') },
          ]}
        />

        {tab === 'overview' && (
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="space-y-5"><ProfileCard /><ConsentCard /></div>
            <div className="space-y-5">
              <section><SectionHeader title={t('farm.records')} extra={farmer.live ? undefined : <DemoBadge />} /><FactsCard /></section>
              <Notice tone="integration">{t('farm.recordsSoon')}</Notice>
            </div>
          </div>
        )}

        {tab === 'crops' && (
          <section className="space-y-4">
            {farmer.live ? <CropRecords /> : (
              <>
                <Notice tone="warning">{t('rec.signInToRecord')}</Notice>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{demoCrops.map((c) => <CropCard key={c.id} crop={c} />)}</div>
                <Notice tone="integration">{t('farm.recordsSoon')}</Notice>
              </>
            )}
          </section>
        )}

        {tab === 'livestock' && (
          <section className="space-y-4">
            {farmer.live ? <LivestockRecords /> : (
              <>
                <Notice tone="warning">{t('rec.signInToRecord')}</Notice>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{demoAnimals.map((a) => <AnimalCard key={a.id} animal={a} />)}</div>
                <Notice tone="integration" title={t('mod.herd')}>{t('farm.recordsSoon')}</Notice>
              </>
            )}
            <div className="flex items-center gap-2 text-sm text-ink-muted"><UsersRound size={16} aria-hidden />{t('mod.herd.desc')}</div>
          </section>
        )}

        {tab === 'tasks' && <TasksPanel />}
      </Page>
    </>
  );
}
