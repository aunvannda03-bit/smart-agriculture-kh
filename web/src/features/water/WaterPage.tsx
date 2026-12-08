import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Droplets, LogIn, Plus, Trash2, Umbrella, Waves, Wrench } from 'lucide-react';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, IconTile, Skeleton } from '../../components/ui/primitives';
import { ConfirmDialog, EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { NumberInput, SelectInput, Sheet, TextInput, numOrNull, todayIso } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, apiEnabled, type CropCycle, type Equipment, type EquipmentType, type IrrigationLog, type WaterSource, type WaterSourceType } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { formatLongDate } from '../../lib/format';
import { useLiveWeather } from '../weather/weather';

const SOURCE_TYPES: WaterSourceType[] = ['pond', 'well', 'canal', 'reservoir', 'river', 'rain_tank', 'other'];
const EQUIP_TYPES: EquipmentType[] = ['pump', 'drip', 'sprinkler', 'hose', 'other'];
const err = (m: string | null) => m && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{m}</p>;

interface Data { sources: WaterSource[]; equipment: Equipment[]; logs: IrrigationLog[]; last30: { volumeM3: number; hours: number; count: number }; cycles: CropCycle[] }

function Section({ title, action, children }: { title: string; action: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-3">
      <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-bold">{title}</h2>{action}</div>
      {children}
    </section>
  );
}

export function WaterPage() {
  const { t, n, lang } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  const live = auth.status === 'signedIn';
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [sheet, setSheet] = useState<'source' | 'equipment' | 'log' | null>(null);
  const [toDelete, setToDelete] = useState<{ kind: 'source' | 'equipment' | 'log'; id: string } | null>(null);

  const load = useCallback(() => {
    if (!live) return;
    setFailed(false);
    Promise.all([api.waterSources(), api.equipment(), api.irrigationLogs(), api.cycles()])
      .then(([s, e, l, c]) => setData({ sources: s.sources, equipment: e.equipment, logs: l.logs, last30: l.last30Days, cycles: c.cycles }))
      .catch(() => setFailed(true));
  }, [live]);
  useEffect(load, [load]);

  if (!live) {
    return (
      <>
        <PageHeader back title={t('water.title')} />
        <Page className="pt-5"><Card><EmptyState icon={<Droplets size={28} />} title={t('water.title')} body={t('cal.signIn')}
          action={apiEnabled ? <Button onClick={() => { auth.exitDemo(); navigate('/welcome'); }}><LogIn size={18} aria-hidden />{t('privacy.signIn')}</Button> : undefined} /></Card></Page>
      </>
    );
  }

  return (
    <>
      <PageHeader back title={t('water.title')} />
      <Page wide className="space-y-6 pt-5">
        <RainSummary />
        {failed && <Card><ErrorState onRetry={load} /></Card>}
        {!data && !failed && <Skeleton className="h-40" />}
        {data && (
          <>
            <Card className="flex items-center gap-4 p-5">
              <IconTile tone="blue" size="lg"><Droplets size={26} /></IconTile>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-ink-muted">{t('water.log')} · {t('water.last30')}</p>
                <p className="text-2xl font-bold">{n(data.last30.volumeM3)} m³</p>
                <p className="text-sm text-ink-muted">{t('water.timesHours', { n: data.last30.count, h: data.last30.hours })}</p>
              </div>
              <Button onClick={() => setSheet('log')}><Plus size={18} aria-hidden /><span className="hidden sm:inline">{t('water.addLog')}</span></Button>
            </Card>

            <div className="grid gap-6 lg:grid-cols-2">
              <Section title={t('water.log')} action={<Button variant="secondary" aria-label={t('water.addLog')} onClick={() => setSheet('log')}><Plus size={18} aria-hidden /></Button>}>
                <Card className="divide-y divide-line">
                  {data.logs.length === 0 && <EmptyState title={t('water.empty')} />}
                  {data.logs.map((l) => {
                    const src = data.sources.find((s) => s.id === l.sourceId);
                    const crop = data.cycles.find((c) => c.id === l.cropCycleId);
                    return (
                      <div key={l.id} className="flex items-center gap-3 px-4 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold">{l.volumeM3 != null ? `${n(l.volumeM3)} m³` : l.hours != null ? `${n(l.hours)} h` : '—'}
                            {l.volumeEstimated && <Badge tone="amber" className="ml-2">{t('water.estimated')}</Badge>}</p>
                          <p className="truncate text-xs text-ink-muted">{formatLongDate(new Date(`${l.irrigatedOn}T00:00:00`), lang)}{crop ? ` · ${crop.crop}` : ''}{src ? ` · ${src.name}` : ''}</p>
                        </div>
                        <button type="button" aria-label={t('form.delete')} onClick={() => setToDelete({ kind: 'log', id: l.id })} className="flex h-11 w-11 items-center justify-center rounded-xl text-ink-faint hover:bg-alert-50 hover:text-alert-500"><Trash2 size={18} aria-hidden /></button>
                      </div>
                    );
                  })}
                </Card>
                {data.logs.some((l) => l.volumeEstimated) && <p className="text-xs text-ink-muted">{t('water.estimateNote')}</p>}
              </Section>

              <div className="min-w-0 space-y-6">
                <Section title={t('water.sources')} action={<Button variant="secondary" aria-label={t('water.addSource')} onClick={() => setSheet('source')}><Plus size={18} aria-hidden /></Button>}>
                  <Card className="divide-y divide-line">
                    {data.sources.length === 0 && <EmptyState title={t('water.empty')} />}
                    {data.sources.map((s) => (
                      <div key={s.id} className="flex items-center gap-3 px-4 py-3">
                        <IconTile tone="blue" size="sm"><Waves size={20} /></IconTile>
                        <div className="min-w-0 flex-1"><p className="font-semibold">{s.name}</p><p className="text-xs text-ink-muted">{t(`ws.${s.type}` as MessageKey)}{s.capacityM3 != null ? ` · ~${n(s.capacityM3)} m³` : ''}</p></div>
                        <button type="button" aria-label={`${t('form.delete')}: ${s.name}`} onClick={() => setToDelete({ kind: 'source', id: s.id })} className="flex h-11 w-11 items-center justify-center rounded-xl text-ink-faint hover:bg-alert-50 hover:text-alert-500"><Trash2 size={18} aria-hidden /></button>
                      </div>
                    ))}
                  </Card>
                </Section>
                <Section title={t('water.equipment')} action={<Button variant="secondary" aria-label={t('water.addEquipment')} onClick={() => setSheet('equipment')}><Plus size={18} aria-hidden /></Button>}>
                  <Card className="divide-y divide-line">
                    {data.equipment.length === 0 && <EmptyState title={t('water.empty')} />}
                    {data.equipment.map((e) => (
                      <div key={e.id} className="flex items-center gap-3 px-4 py-3">
                        <IconTile tone="gray" size="sm"><Wrench size={20} /></IconTile>
                        <div className="min-w-0 flex-1"><p className="font-semibold">{e.name}</p><p className="text-xs text-ink-muted">{t(`eq.${e.type}` as MessageKey)}{e.flowM3PerHour != null ? ` · ${n(e.flowM3PerHour)} m³/h` : ''}{e.power ? ` · ${e.power}` : ''}</p></div>
                        <button type="button" aria-label={`${t('form.delete')}: ${e.name}`} onClick={() => setToDelete({ kind: 'equipment', id: e.id })} className="flex h-11 w-11 items-center justify-center rounded-xl text-ink-faint hover:bg-alert-50 hover:text-alert-500"><Trash2 size={18} aria-hidden /></button>
                      </div>
                    ))}
                  </Card>
                </Section>
              </div>
            </div>
            <p className="text-xs text-ink-faint">{t('water.iot')}</p>
          </>
        )}
      </Page>

      {data && <>
        <SourceSheet open={sheet === 'source'} onClose={() => setSheet(null)} onSaved={load} />
        <EquipmentSheet open={sheet === 'equipment'} onClose={() => setSheet(null)} onSaved={load} />
        <LogSheet open={sheet === 'log'} data={data} onClose={() => setSheet(null)} onSaved={load} />
      </>}
      <ConfirmDialog open={!!toDelete} danger title={t('rec.deleteConfirm')} body={t('rec.deleteBody')} confirmLabel={t('form.delete')} onCancel={() => setToDelete(null)}
        onConfirm={async () => {
          const d = toDelete!; setToDelete(null);
          await (d.kind === 'source' ? api.deleteWaterSource(d.id) : d.kind === 'equipment' ? api.deleteEquipment(d.id) : api.deleteIrrigationLog(d.id)).catch(() => undefined);
          load();
        }} />
    </>
  );
}

/** Rainfall from the live forecast; shown only when a provider is connected. */
function RainSummary() {
  const { t, n } = useI18n();
  const { state } = useLiveWeather();
  if (state.status !== 'ok') return null;
  const next = Math.round(state.data.daily.reduce((s, d) => s + (d.rainMm ?? 0), 0) * 10) / 10;
  return (
    <div className="grid grid-cols-2 gap-3">
      <Card className="flex items-center gap-3 p-4"><Umbrella size={22} className="text-sky-500" aria-hidden /><div><p className="text-xs text-ink-muted">{t('wx.rain7past')}</p><p className="text-lg font-bold">{state.data.past7dRainMm != null ? `${n(state.data.past7dRainMm)} mm` : '—'}</p></div></Card>
      <Card className="flex items-center gap-3 p-4"><Umbrella size={22} className="text-sky-500" aria-hidden /><div><p className="text-xs text-ink-muted">{t('wx.rain7next')}</p><p className="text-lg font-bold">{n(next)} mm</p></div></Card>
      <p className="col-span-2 text-xs text-ink-muted">{t('wx.source', { s: state.data.source })}</p>
    </div>
  );
}

function SourceSheet({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { t, lang } = useI18n();
  const [type, setType] = useState<WaterSourceType>('pond'); const [name, setName] = useState(''); const [cap, setCap] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!name.trim()) { setError(t('err.validation_error')); return; }
    setBusy(true); setError(null);
    try { await api.addWaterSource({ type, name: name.trim(), capacityM3: numOrNull(cap) }); onSaved(); onClose(); setName(''); setCap(''); }
    catch (er) { setError(errorMessage(lang, er)); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} title={t('water.addSource')} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <SelectInput label={t('water.type')} value={type} onChange={(e) => setType(e.target.value as WaterSourceType)} options={SOURCE_TYPES.map((x) => ({ value: x, label: t(`ws.${x}` as MessageKey) }))} />
        <TextInput label={t('water.name')} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        <NumberInput label={t('water.capacity')} optional value={cap} onChange={setCap} />
        {err(error)}
        <Button type="submit" size="lg" block disabled={busy}>{t('form.save')}</Button>
      </form>
    </Sheet>
  );
}

function EquipmentSheet({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { t, lang } = useI18n();
  const [type, setType] = useState<EquipmentType>('pump'); const [name, setName] = useState(''); const [flow, setFlow] = useState(''); const [power, setPower] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!name.trim()) { setError(t('err.validation_error')); return; }
    setBusy(true); setError(null);
    try { await api.addEquipment({ type, name: name.trim(), flowM3PerHour: numOrNull(flow), power: power.trim() || null }); onSaved(); onClose(); setName(''); setFlow(''); setPower(''); }
    catch (er) { setError(errorMessage(lang, er)); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} title={t('water.addEquipment')} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <SelectInput label={t('water.type')} value={type} onChange={(e) => setType(e.target.value as EquipmentType)} options={EQUIP_TYPES.map((x) => ({ value: x, label: t(`eq.${x}` as MessageKey) }))} />
        <TextInput label={t('water.name')} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        <NumberInput label={t('water.flow')} optional help={t('water.flowHelp')} value={flow} onChange={setFlow} />
        <TextInput label={t('water.power')} optional help={t('water.powerHelp')} value={power} maxLength={80} onChange={(e) => setPower(e.target.value)} />
        {err(error)}
        <Button type="submit" size="lg" block disabled={busy}>{t('form.save')}</Button>
      </form>
    </Sheet>
  );
}

function LogSheet({ open, data, onClose, onSaved }: { open: boolean; data: Data; onClose: () => void; onSaved: () => void }) {
  const { t, lang } = useI18n();
  const [date, setDate] = useState(todayIso()); const [hours, setHours] = useState(''); const [volume, setVolume] = useState('');
  const [source, setSource] = useState(''); const [pump, setPump] = useState(''); const [crop, setCrop] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!hours && !volume) { setError(t('err.validation_error')); return; }
    setBusy(true); setError(null);
    try {
      await api.addIrrigationLog({ irrigatedOn: date, hours: numOrNull(hours), volumeM3: numOrNull(volume), sourceId: source || null, equipmentId: pump || null, cropCycleId: crop || null });
      onSaved(); onClose(); setHours(''); setVolume(''); setCrop('');
    } catch (er) { setError(errorMessage(lang, er)); } finally { setBusy(false); }
  };
  const none = { value: '', label: t('water.none') };
  return (
    <Sheet open={open} title={t('water.addLog')} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <TextInput label={t('form.date')} type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} />
        {data.cycles.length > 0 && <SelectInput label={t('water.forCrop')} optional value={crop} onChange={(e) => setCrop(e.target.value)} options={[none, ...data.cycles.map((c) => ({ value: c.id, label: c.crop }))]} />}
        {data.sources.length > 0 && <SelectInput label={t('water.source')} optional value={source} onChange={(e) => setSource(e.target.value)} options={[none, ...data.sources.map((s) => ({ value: s.id, label: s.name }))]} />}
        {data.equipment.length > 0 && <SelectInput label={t('water.pump')} optional value={pump} onChange={(e) => setPump(e.target.value)} options={[none, ...data.equipment.map((s) => ({ value: s.id, label: s.name }))]} />}
        <NumberInput label={t('water.hours')} optional value={hours} onChange={setHours} />
        <NumberInput label={t('water.volume')} optional help={t('water.volumeHelp')} value={volume} onChange={setVolume} />
        <Notice tone="info">{t('water.estimateNote')}</Notice>
        {err(error)}
        <Button type="submit" size="lg" block disabled={busy}>{t('form.save')}</Button>
      </form>
    </Sheet>
  );
}
