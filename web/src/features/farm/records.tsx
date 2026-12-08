import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Bird, ChevronRight, Fish, Plus, Siren, Sprout, Trash2, Wheat } from 'lucide-react';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, IconTile, ProgressBar, Skeleton, type Tone } from '../../components/ui/primitives';
import { ConfirmDialog, EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { NumberInput, SelectInput, Sheet, TextInput, num, numOrNull, todayIso } from '../../components/ui/form';
import { CowIcon } from '../../components/ui/icons';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, type AnimalEvent, type AnimalGroup, type CropCycle, type CycleStatus, type EventType, type Species } from '../../lib/api';
import { errorMessage } from '../../lib/auth';
import { formatLongDate } from '../../lib/format';

const dayMs = 86_400_000;
const parseDay = (d: string) => new Date(`${d}T00:00:00`).getTime();
const statusTone: Record<CycleStatus, Tone> = { planned: 'blue', growing: 'green', harvested: 'amber', failed: 'red' };
const errorBox = (msg: string | null) => msg && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{msg}</p>;

function useLoad<T>(fn: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(() => { setFailed(false); fn().then(setData).catch(() => setFailed(true)); }, [fn]);
  useEffect(reload, [reload]);
  return { data, setData, failed, reload };
}

/* ================= Crops ================= */
const CROP_SUGGESTIONS: Record<'km' | 'en', string[]> = {
  km: ['ស្រូវ', 'ពោត', 'ដំឡូងមី', 'សណ្ដែកបាយ', 'ត្រសក់', 'ត្រប់', 'ម្ទេស', 'ស្ពៃ', 'ស្វាយ', 'ចេក', 'ស្វាយចន្ទី'],
  en: ['Rice', 'Maize', 'Cassava', 'Mung bean', 'Cucumber', 'Eggplant', 'Chilli', 'Cabbage', 'Mango', 'Banana', 'Cashew'],
};

function AddCropSheet({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (c: CropCycle) => void }) {
  const { t, lang } = useI18n();
  const [crop, setCrop] = useState(''); const [variety, setVariety] = useState(''); const [area, setArea] = useState('');
  const [planted, setPlanted] = useState(todayIso()); const [harvest, setHarvest] = useState(''); const [status, setStatus] = useState<CycleStatus>('growing');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!crop.trim()) { setError(t('err.validation_error')); return; }
    setBusy(true); setError(null);
    try {
      const r = await api.addCycle({ crop: crop.trim(), variety: variety.trim() || null, areaHa: numOrNull(area), plantedOn: planted || null, expectedHarvestOn: harvest || null, status });
      onSaved(r.cycle); onClose(); setCrop(''); setVariety(''); setArea(''); setHarvest('');
    } catch (err) { setError(errorMessage(lang, err)); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} title={t('rec.addCrop')} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <TextInput label={t('rec.crop')} help={t('rec.cropHelp')} value={crop} maxLength={60} list="crop-suggestions" onChange={(e) => setCrop(e.target.value)} />
        <datalist id="crop-suggestions">{CROP_SUGGESTIONS[lang].map((c) => <option key={c} value={c} />)}</datalist>
        <TextInput label={t('rec.variety')} optional value={variety} maxLength={80} onChange={(e) => setVariety(e.target.value)} />
        <NumberInput label={t('rec.area')} optional value={area} onChange={setArea} placeholder="1.2" />
        <SelectInput label={t('rec.status')} value={status} onChange={(e) => setStatus(e.target.value as CycleStatus)}
          options={(['planned', 'growing'] as const).map((s) => ({ value: s, label: t(`rec.status.${s}`) }))} />
        <div className="grid grid-cols-2 gap-3">
          <TextInput label={t('rec.planted')} type="date" value={planted} onChange={(e) => setPlanted(e.target.value)} />
          <TextInput label={t('rec.expectedHarvest')} optional type="date" value={harvest} min={planted} onChange={(e) => setHarvest(e.target.value)} />
        </div>
        {errorBox(error)}
        <Button type="submit" size="lg" block disabled={busy}>{busy ? t('common.loading') : t('form.save')}</Button>
      </form>
    </Sheet>
  );
}

function HarvestSheet({ cycle, onClose, onSaved }: { cycle: CropCycle | null; onClose: () => void; onSaved: (c: CropCycle) => void }) {
  const { t, lang } = useI18n();
  const [kg, setKg] = useState(''); const [date, setDate] = useState(todayIso()); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await api.updateCycle(cycle!.id, { status: 'harvested', harvestedOn: date, yieldKg: numOrNull(kg) });
      onSaved(r.cycle); onClose(); setKg('');
    } catch (err) { setError(errorMessage(lang, err)); } finally { setBusy(false); }
  };
  return (
    <Sheet open={!!cycle} title={`${t('rec.recordHarvest')} · ${cycle?.crop ?? ''}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <NumberInput label={t('rec.yieldKg')} value={kg} onChange={setKg} placeholder="4200" />
        <TextInput label={t('form.date')} type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} />
        {errorBox(error)}
        <Button type="submit" size="lg" block disabled={busy}><Wheat size={20} aria-hidden />{t('form.save')}</Button>
      </form>
    </Sheet>
  );
}

function CycleCard({ c, onHarvest, onDelete }: { c: CropCycle; onHarvest: () => void; onDelete: () => void }) {
  const { t, n } = useI18n();
  const now = Date.now();
  const total = c.plantedOn && c.expectedHarvestOn ? (parseDay(c.expectedHarvestOn) - parseDay(c.plantedOn)) / dayMs : 0;
  const done = c.plantedOn ? Math.max(0, Math.floor((now - parseDay(c.plantedOn)) / dayMs)) : 0;
  const left = c.expectedHarvestOn ? Math.ceil((parseDay(c.expectedHarvestOn) - now) / dayMs) : null;
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-start gap-3">
        <IconTile tone={c.status === 'failed' ? 'red' : 'green'}><Sprout size={24} /></IconTile>
        <div className="min-w-0 flex-1">
          <p className="font-bold leading-snug">{c.crop}{c.variety ? ` · ${c.variety}` : ''}</p>
          <p className="text-sm text-ink-muted">{[c.areaHa != null && `${n(c.areaHa)} ${t('common.hectare')}`, c.plantedOn && c.status === 'growing' && t('common.day', { n: done })].filter(Boolean).join(' · ')}</p>
        </div>
        <Badge tone={statusTone[c.status]}>{t(`rec.status.${c.status}`)}</Badge>
      </div>
      {c.status === 'growing' && total > 0 && (
        <div>
          <ProgressBar value={(done / total) * 100} label={c.crop} />
          <p className="mt-1.5 text-xs text-ink-muted">{left! > 0 ? t('rec.daysLeft', { n: left! }) : t('rec.harvestDue')}</p>
        </div>
      )}
      {c.status === 'harvested' && c.yieldKg != null && <p className="text-sm font-semibold text-harvest-700">{t('rec.harvestedKg', { n: c.yieldKg })}</p>}
      <div className="flex gap-2">
        {(c.status === 'growing' || c.status === 'planned') && <Button variant="secondary" className="flex-1" onClick={onHarvest}><Wheat size={18} aria-hidden />{t('rec.recordHarvest')}</Button>}
        <Button variant="ghost" size="icon" aria-label={`${t('form.delete')}: ${c.crop}`} onClick={onDelete}><Trash2 size={18} aria-hidden /></Button>
      </div>
    </Card>
  );
}

export function CropRecords() {
  const { t } = useI18n();
  const fetcher = useCallback(() => api.cycles().then((r) => r.cycles), []);
  const { data, setData, failed, reload } = useLoad(fetcher);
  const [adding, setAdding] = useState(false);
  const [harvesting, setHarvesting] = useState<CropCycle | null>(null);
  const [deleting, setDeleting] = useState<CropCycle | null>(null);
  const replace = (c: CropCycle) => setData((d) => (d ? d.map((x) => (x.id === c.id ? c : x)) : d));

  return (
    <section className="space-y-4">
      <div className="flex justify-end"><Button onClick={() => setAdding(true)}><Plus size={18} aria-hidden />{t('rec.addCrop')}</Button></div>
      {failed && <Card><ErrorState onRetry={reload} /></Card>}
      {!data && !failed && <div className="grid gap-3 sm:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-36" />)}</div>}
      {data?.length === 0 && <Card><EmptyState icon={<Sprout size={28} />} title={t('rec.noCrops')} body={t('rec.noCropsSub')} /></Card>}
      {data && data.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((c) => <CycleCard key={c.id} c={c} onHarvest={() => setHarvesting(c)} onDelete={() => setDeleting(c)} />)}
        </div>
      )}
      <AddCropSheet open={adding} onClose={() => setAdding(false)} onSaved={(c) => setData((d) => [c, ...(d ?? [])])} />
      <HarvestSheet cycle={harvesting} onClose={() => setHarvesting(null)} onSaved={replace} />
      <ConfirmDialog open={!!deleting} danger title={t('rec.deleteConfirm')} body={t('rec.deleteBody')} confirmLabel={t('form.delete')} onCancel={() => setDeleting(null)}
        onConfirm={async () => { const c = deleting!; setDeleting(null); await api.deleteCycle(c.id).catch(() => undefined); reload(); }} />
    </section>
  );
}

/* ================= Livestock ================= */
const SPECIES: Species[] = ['chicken', 'duck', 'goose', 'pig', 'cattle', 'buffalo', 'goat', 'sheep', 'fish', 'shrimp', 'other'];
export const speciesIcon = (s: Species) => (s === 'fish' || s === 'shrimp' ? <Fish size={24} /> : ['chicken', 'duck', 'goose'].includes(s) ? <Bird size={24} /> : <CowIcon size={24} />);
const speciesTone = (s: Species): Tone => (s === 'fish' || s === 'shrimp' ? 'blue' : ['chicken', 'duck', 'goose'].includes(s) ? 'amber' : 'brown');

function AddGroupSheet({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (g: AnimalGroup) => void }) {
  const { t, lang } = useI18n();
  const [species, setSpecies] = useState<Species>('chicken'); const [name, setName] = useState(''); const [breed, setBreed] = useState('');
  const [count, setCount] = useState(''); const [pond, setPond] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const aqua = species === 'fish' || species === 'shrimp';
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !(num(count) >= 0)) { setError(t('err.validation_error')); return; }
    setBusy(true); setError(null);
    try {
      const r = await api.addGroup({ species, name: name.trim(), breed: breed.trim() || null, headCount: Math.round(num(count)), pondAreaM2: aqua ? numOrNull(pond) : null, startedOn: todayIso() });
      onSaved(r.group); onClose(); setName(''); setBreed(''); setCount(''); setPond('');
    } catch (err) { setError(errorMessage(lang, err)); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} title={t('rec.addGroup')} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <SelectInput label={t('rec.species')} value={species} onChange={(e) => setSpecies(e.target.value as Species)} options={SPECIES.map((s) => ({ value: s, label: t(`species.${s}` as MessageKey) }))} />
        <TextInput label={t('rec.groupName')} help={t('rec.groupNameHelp')} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        <TextInput label={t('rec.breed')} optional value={breed} maxLength={80} onChange={(e) => setBreed(e.target.value)} />
        <NumberInput label={t('rec.headCount')} value={count} onChange={(v) => setCount(v.replace('.', ''))} inputMode="numeric" placeholder="45" />
        {aqua && <NumberInput label={t('rec.pondArea')} optional value={pond} onChange={setPond} placeholder="400" />}
        {errorBox(error)}
        <Button type="submit" size="lg" block disabled={busy}>{busy ? t('common.loading') : t('form.save')}</Button>
      </form>
    </Sheet>
  );
}

export function LivestockRecords() {
  const { t, n } = useI18n();
  const fetcher = useCallback(() => api.groups().then((r) => r.groups), []);
  const { data, setData, failed, reload } = useLoad(fetcher);
  const [adding, setAdding] = useState(false);
  return (
    <section className="space-y-4">
      <div className="flex justify-end"><Button onClick={() => setAdding(true)}><Plus size={18} aria-hidden />{t('rec.addGroup')}</Button></div>
      {failed && <Card><ErrorState onRetry={reload} /></Card>}
      {!data && !failed && <div className="grid gap-3 sm:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-20" />)}</div>}
      {data?.length === 0 && <Card><EmptyState icon={<CowIcon size={28} />} title={t('rec.noGroups')} body={t('rec.noGroupsSub')} /></Card>}
      {data && data.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((g) => (
            <Link key={g.id} to={`/farm/animals/${g.id}`}>
              <Card className="flex items-center gap-3 p-4 transition-shadow hover:shadow-lift">
                <IconTile tone={speciesTone(g.species)}>{speciesIcon(g.species)}</IconTile>
                <div className="min-w-0 flex-1">
                  <p className="font-bold leading-snug">{g.name}</p>
                  <p className="text-sm text-ink-muted">{t(`species.${g.species}` as MessageKey)} · {n(g.headCount)} {t('common.heads')}</p>
                </div>
                <ChevronRight className="text-ink-faint" aria-hidden />
              </Card>
            </Link>
          ))}
        </div>
      )}
      <AddGroupSheet open={adding} onClose={() => setAdding(false)} onSaved={(g) => setData((d) => [...(d ?? []), g])} />
    </section>
  );
}

/* ================= Animal group detail ================= */
const EVENT_TYPES: EventType[] = ['vaccination', 'treatment', 'illness', 'mortality', 'birth', 'purchase', 'sale', 'weight', 'feed', 'water_quality', 'note'];
const COUNTED: EventType[] = ['mortality', 'birth', 'purchase', 'sale', 'vaccination', 'treatment', 'illness'];
const REQUIRES_COUNT: EventType[] = ['mortality', 'birth', 'purchase', 'sale'];
const eventTone: Partial<Record<EventType, Tone>> = { mortality: 'red', illness: 'red', vaccination: 'green', treatment: 'blue', birth: 'green', sale: 'amber', purchase: 'amber' };

export function AnimalGroupPage() {
  const { id = '' } = useParams();
  const { t, n, lang } = useI18n();
  const [group, setGroup] = useState<AnimalGroup | null>(null);
  const [events, setEvents] = useState<AnimalEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [type, setType] = useState<EventType>('vaccination');
  const [date, setDate] = useState(todayIso());
  const [count, setCount] = useState(''); const [qty, setQty] = useState(''); const [details, setDetails] = useState('');
  const [adding, setAdding] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<AnimalEvent | null>(null);

  const load = useCallback(() => {
    setFailed(false);
    Promise.all([api.groups(), api.events(id)])
      .then(([g, e]) => { setGroup(g.groups.find((x) => x.id === id) ?? null); setEvents(e.events); })
      .catch(() => setFailed(true));
  }, [id]);
  useEffect(load, [load]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (REQUIRES_COUNT.includes(type) && !(num(count) > 0)) { setError(t('err.validation_error')); return; }
    setBusy(true); setError(null);
    try {
      const r = await api.addEvent(id, { type, eventDate: date, count: numOrNull(count), quantity: numOrNull(qty), details: details.trim() || null });
      setGroup(r.group); setEvents((ev) => [r.event, ...(ev ?? [])]);
      setAdding(false); setCount(''); setQty(''); setDetails('');
    } catch (err) { setError(errorMessage(lang, err)); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader back title={group?.name ?? t('farm.livestock')} subtitle={group ? `${t(`species.${group.species}` as MessageKey)}${group.breed ? ` · ${group.breed}` : ''}` : undefined}
        actions={<Button size="icon" aria-label={t('rec.addEvent')} onClick={() => setAdding(true)}><Plus size={22} aria-hidden /></Button>} />
      <Page className="space-y-5 pt-5">
        {failed && <Card><ErrorState onRetry={load} /></Card>}
        {group && (
          <Card className="flex items-center gap-4 p-5">
            <IconTile tone={speciesTone(group.species)} size="lg">{speciesIcon(group.species)}</IconTile>
            <div className="flex-1">
              <p className="text-3xl font-bold">{n(group.headCount)}</p>
              <p className="text-sm text-ink-muted">{t('rec.headCount')}{group.pondAreaM2 ? ` · ${n(group.pondAreaM2)} m²` : ''}</p>
            </div>
          </Card>
        )}
        <Link to="/report" className="flex min-h-[52px] items-center gap-3 rounded-2xl border border-alert-100 bg-alert-50 px-4 text-sm font-semibold text-alert-700">
          <Siren size={20} aria-hidden />{t('rec.deathsWarn')}<ChevronRight size={18} className="ml-auto" aria-hidden />
        </Link>
        <section aria-labelledby="hist">
          <h2 id="hist" className="mb-3 text-lg font-bold">{t('rec.history')}</h2>
          {!events && !failed && <Skeleton className="h-40" />}
          {events?.length === 0 && <Card><EmptyState title={t('rec.noEvents')} action={<Button onClick={() => setAdding(true)}><Plus size={18} aria-hidden />{t('rec.addEvent')}</Button>} /></Card>}
          {events && events.length > 0 && (
            <Card className="divide-y divide-line">
              {events.map((e) => (
                <div key={e.id} className="flex items-start gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={eventTone[e.type] ?? 'gray'}>{t(`ev.${e.type}` as MessageKey)}</Badge>
                      {e.countChange !== 0 && <span className={e.countChange > 0 ? 'text-sm font-bold text-leaf-700' : 'text-sm font-bold text-alert-500'}>{e.countChange > 0 ? '+' : '−'}{t('rec.countChange', { n: Math.abs(e.countChange) })}</span>}
                      {e.countChange === 0 && e.count != null && <span className="text-sm text-ink-muted">{t('rec.countChange', { n: e.count })}</span>}
                      {e.quantity != null && <span className="text-sm text-ink-muted">{n(e.quantity)} kg</span>}
                    </div>
                    {e.details && <p className="mt-1 text-sm text-ink-soft">{e.details}</p>}
                    <p className="mt-0.5 text-xs text-ink-faint">{formatLongDate(new Date(`${e.eventDate}T00:00:00`), lang)}</p>
                  </div>
                  <button type="button" onClick={() => setDeleting(e)} aria-label={`${t('form.delete')}: ${t(`ev.${e.type}` as MessageKey)}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-ink-faint hover:bg-alert-50 hover:text-alert-500"><Trash2 size={18} aria-hidden /></button>
                </div>
              ))}
            </Card>
          )}
        </section>
      </Page>

      <Sheet open={adding} title={t('rec.addEvent')} onClose={() => setAdding(false)}>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <SelectInput label={t('rec.eventType')} value={type} onChange={(e) => setType(e.target.value as EventType)} options={EVENT_TYPES.map((x) => ({ value: x, label: t(`ev.${x}` as MessageKey) }))} />
          <TextInput label={t('form.date')} type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} />
          {COUNTED.includes(type) && <NumberInput label={t('rec.count')} optional={!REQUIRES_COUNT.includes(type)} value={count} onChange={(v) => setCount(v.replace('.', ''))} inputMode="numeric" />}
          {(type === 'weight' || type === 'feed') && <NumberInput label={t('rec.quantityKg')} value={qty} onChange={setQty} />}
          <TextInput label={t('rec.details')} optional help={t('rec.detailsHelp')} value={details} maxLength={2000} onChange={(e) => setDetails(e.target.value)} />
          {(type === 'treatment' || type === 'vaccination' || type === 'illness') && <Notice tone="info">{t('rec.vetNote')}</Notice>}
          {type === 'mortality' && <Link to="/report" className="flex items-center gap-2 text-sm font-semibold text-alert-700"><Siren size={18} aria-hidden />{t('rec.deathsWarn')}</Link>}
          {errorBox(error)}
          <Button type="submit" size="lg" block disabled={busy}>{busy ? t('common.loading') : t('form.save')}</Button>
        </form>
      </Sheet>
      <ConfirmDialog open={!!deleting} danger title={t('rec.deleteConfirm')} body={t('rec.deleteBody')} confirmLabel={t('form.delete')} onCancel={() => setDeleting(null)}
        onConfirm={async () => { const e = deleting!; setDeleting(null); await api.deleteEvent(e.id).catch(() => undefined); load(); }} />
    </>
  );
}
