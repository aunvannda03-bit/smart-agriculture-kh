import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, Camera, FlaskConical, Layers, LogIn, Plus, Trash2 } from 'lucide-react';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, Skeleton, type Tone } from '../../components/ui/primitives';
import { ConfirmDialog, EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { NumberInput, SelectInput, Sheet, TextInput, numOrNull, todayIso } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, apiEnabled, type EcMethod, type SoilTest } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { formatLongDate } from '../../lib/format';

/** pH scale bar 4–9 with the reading marked; colour runs acid (amber) → neutral (green) → alkaline (blue). */
function PhBar({ ph }: { ph: number }) {
  const pct = Math.min(100, Math.max(0, ((ph - 4) / 5) * 100));
  return (
    <div className="relative mt-2 h-3 rounded-full" style={{ background: 'linear-gradient(90deg,#E0A526 0%,#E0A526 22%,#5DBB87 45%,#5DBB87 66%,#2B84C6 100%)' }} aria-hidden>
      <span className="absolute -top-1 h-5 w-1.5 -translate-x-1/2 rounded-full bg-ink ring-2 ring-white" style={{ left: `${pct}%` }} />
    </div>
  );
}

const phTone = (c: string | null): Tone => (!c ? 'gray' : c.includes('acid') ? (c.startsWith('slightly') ? 'green' : 'amber') : c === 'neutral' ? 'green' : 'blue');
const ecTone = (c: string | null): Tone => (c === 'saline' ? 'red' : c === 'slightly_elevated' ? 'amber' : 'green');

function TestCard({ test, onDelete }: { test: SoilTest; onDelete: () => void }) {
  const { t, n, lang } = useI18n();
  const it = test.interpretation;
  const row = (label: string, value: string | null) => value && <div className="flex justify-between gap-3 py-1.5 text-sm"><span className="text-ink-muted">{label}</span><span className="text-right font-semibold">{value}</span></div>;
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-bold">{formatLongDate(new Date(`${test.sampledOn}T00:00:00`), lang)}</p>
          {test.lab && <p className="text-sm text-ink-muted">{test.lab}</p>}
        </div>
        <button type="button" aria-label={t('form.delete')} onClick={onDelete} className="flex h-11 w-11 items-center justify-center rounded-xl text-ink-faint hover:bg-alert-50 hover:text-alert-500"><Trash2 size={18} aria-hidden /></button>
      </div>
      {test.ph != null && (
        <div className="mt-3 rounded-2xl bg-cream p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-ink-muted">pH{test.phMethod ? ` (${test.phMethod})` : ''}</p>
            {it.phClass && <Badge tone={phTone(it.phClass)}>{t(`soil.ph.${it.phClass}` as MessageKey)}</Badge>}
          </div>
          <p className="text-3xl font-bold">{n(test.ph, 2)}</p>
          <PhBar ph={test.ph} />
          {it.lowNutrientAvailability && <p className="mt-3 text-sm text-harvest-700">{t('soil.lowAvail')}</p>}
        </div>
      )}
      {test.ecDsM != null && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl bg-cream p-4">
          <div><p className="text-sm text-ink-muted">EC</p><p className="text-xl font-bold">{n(test.ecDsM, 2)} dS/m</p></div>
          {it.ecClass ? <Badge tone={ecTone(it.ecClass)}>{t(`soil.ec.${it.ecClass}` as MessageKey)}</Badge> : null}
        </div>
      )}
      {it.ecNotClassified && <p className="mt-2 text-xs text-ink-muted">{t('soil.ecNotClassified', { m: test.ecMethod ? t(`soil.ecm.${test.ecMethod}` as MessageKey) : '—' })}</p>}
      <div className="mt-3 divide-y divide-line">
        {row(t('soil.n'), test.nitrogen)}{row(t('soil.p'), test.phosphorus)}{row(t('soil.k'), test.potassium)}
        {row(t('soil.om'), test.organicMatterPct != null ? `${n(test.organicMatterPct, 2)} %` : null)}{row(t('soil.texture'), test.texture)}
      </div>
      {(test.nitrogen || test.phosphorus || test.potassium || test.organicMatterPct != null) && <p className="mt-3 text-xs text-ink-muted">{t('soil.npkNote')}</p>}
    </Card>
  );
}

export function SoilPage() {
  const { t, lang } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  const live = auth.status === 'signedIn';
  const [tests, setTests] = useState<SoilTest[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [toDelete, setToDelete] = useState<string | null>(null);
  const load = useCallback(() => { if (!live) return; setFailed(false); api.soilTests().then((r) => setTests(r.tests)).catch(() => setFailed(true)); }, [live]);
  useEffect(load, [load]);

  // form
  const [date, setDate] = useState(todayIso()); const [lab, setLab] = useState(''); const [ph, setPh] = useState(''); const [phMethod, setPhMethod] = useState('');
  const [ec, setEc] = useState(''); const [ecMethod, setEcMethod] = useState<EcMethod>('other');
  const [nN, setN] = useState(''); const [p, setP] = useState(''); const [k, setK] = useState(''); const [om, setOm] = useState(''); const [texture, setTexture] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await api.addSoilTest({ sampledOn: date, lab: lab || null, ph: numOrNull(ph), phMethod: phMethod || null, ecDsM: numOrNull(ec), ecMethod: ec ? ecMethod : null,
        nitrogen: nN || null, phosphorus: p || null, potassium: k || null, organicMatterPct: numOrNull(om), texture: texture || null });
      setTests((x) => [r.test, ...(x ?? [])]); setAdding(false);
      setPh(''); setPhMethod(''); setEc(''); setN(''); setP(''); setK(''); setOm(''); setTexture('');
    } catch (er) { setError(errorMessage(lang, er)); } finally { setBusy(false); }
  };

  if (!live) {
    return (
      <>
        <PageHeader back title={t('soil.title')} />
        <Page className="pt-5"><Card><EmptyState icon={<Layers size={28} />} title={t('soil.title')} body={t('cal.signIn')}
          action={apiEnabled ? <Button onClick={() => { auth.exitDemo(); navigate('/welcome'); }}><LogIn size={18} aria-hidden />{t('privacy.signIn')}</Button> : undefined} /></Card></Page>
      </>
    );
  }

  return (
    <>
      <PageHeader back title={t('soil.title')} actions={<Button size="icon" aria-label={t('soil.add')} onClick={() => setAdding(true)}><Plus size={22} aria-hidden /></Button>} />
      <Page wide className="space-y-5 pt-5">
        <Notice tone="info"><span className="flex items-start gap-2"><Camera size={16} className="mt-0.5 shrink-0" aria-hidden />{t('soil.noPhoto')}</span></Notice>
        {failed && <Card><ErrorState onRetry={load} /></Card>}
        {!tests && !failed && <Skeleton className="h-48" />}
        {tests?.length === 0 && <Card><EmptyState icon={<FlaskConical size={28} />} title={t('soil.empty')} body={t('soil.emptySub')}
          action={<Button onClick={() => setAdding(true)}><Plus size={18} aria-hidden />{t('soil.add')}</Button>} /></Card>}
        {tests && tests.length > 0 && <div className="grid gap-4 md:grid-cols-2">{tests.map((x) => <TestCard key={x.id} test={x} onDelete={() => setToDelete(x.id)} />)}</div>}
        <div className="space-y-1 text-xs text-ink-faint">
          <p className="flex items-start gap-2"><BookOpen size={14} className="mt-0.5 shrink-0" aria-hidden />{t('soil.reference')}</p>
          <p className="pl-6">{t('soil.cropAdvice')}</p>
        </div>
      </Page>

      <Sheet open={adding} title={t('soil.add')} onClose={() => setAdding(false)}>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid grid-cols-2 gap-3">
            <TextInput label={t('soil.sampled')} type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} />
            <TextInput label={t('soil.lab')} optional value={lab} maxLength={120} onChange={(e) => setLab(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <NumberInput label={t('soil.ph')} optional value={ph} onChange={setPh} placeholder="6.2" />
            <TextInput label={t('soil.phMethod')} optional value={phMethod} maxLength={40} placeholder="water 1:1" onChange={(e) => setPhMethod(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <NumberInput label={t('soil.ec')} optional value={ec} onChange={setEc} />
            <SelectInput label={t('soil.ecMethod')} value={ecMethod} onChange={(e) => setEcMethod(e.target.value as EcMethod)}
              options={(['saturated_paste', '1:5', '1:2.5', 'other'] as const).map((m) => ({ value: m, label: t(`soil.ecm.${m}` as MessageKey) }))} />
          </div>
          <TextInput label={t('soil.n')} optional help={t('soil.asLab')} value={nN} maxLength={60} placeholder="0.08 %" onChange={(e) => setN(e.target.value)} />
          <TextInput label={t('soil.p')} optional value={p} maxLength={60} placeholder="6 mg/kg (Olsen)" onChange={(e) => setP(e.target.value)} />
          <TextInput label={t('soil.k')} optional value={k} maxLength={60} placeholder="0.12 cmol/kg" onChange={(e) => setK(e.target.value)} />
          <div className="grid grid-cols-2 gap-3">
            <NumberInput label={t('soil.om')} optional value={om} onChange={setOm} />
            <TextInput label={t('soil.texture')} optional value={texture} maxLength={60} onChange={(e) => setTexture(e.target.value)} />
          </div>
          {error && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{error}</p>}
          <Button type="submit" size="lg" block disabled={busy}>{busy ? t('common.loading') : t('form.save')}</Button>
        </form>
      </Sheet>
      <ConfirmDialog open={!!toDelete} danger title={t('rec.deleteConfirm')} body={t('rec.deleteBody')} confirmLabel={t('form.delete')} onCancel={() => setToDelete(null)}
        onConfirm={async () => { const id = toDelete!; setToDelete(null); await api.deleteSoilTest(id).catch(() => undefined); load(); }} />
    </>
  );
}
