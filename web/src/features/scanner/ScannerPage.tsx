import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Camera, CheckCircle2, ChevronRight, Sprout, ImagePlus, Landmark, Lightbulb, Loader2, PlugZap, RotateCcw, ScanSearch, Siren, Sparkles, Trash2 } from 'lucide-react';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Button, Card, Chip, IconTile, type Tone } from '../../components/ui/primitives';
import { AnimalCareIcon, PlantDoctorIcon } from '../../components/ui/icons';
import { Notice } from '../../components/ui/states';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, cloudMode, type SpeciesInfo } from '../../lib/api';
import { speciesNames } from '../species/SpeciesPages';
import { errorMessage, useAuth } from '../../lib/auth';
import { AiError, askGemini, photoForAi } from '../../lib/ai/gemini';
import { systemPrompt } from '../../lib/ai/prompt';
import { setSessionState, useSessionState } from '../../lib/sessionState';

type Mode = 'crop' | 'animal' | 'identify';
type ScanAi = { state: 'busy' } | { state: 'done'; text: string } | { state: 'error'; message: string };
const NO_SYMPTOMS: MessageKey[] = [];
const MODES: { id: Mode; title: MessageKey; sub: MessageKey; icon: JSX.Element; tone: Tone }[] = [
  { id: 'crop', title: 'scan.mode.crop', sub: 'scan.mode.cropSub', icon: <PlantDoctorIcon size={26} />, tone: 'green' },
  { id: 'animal', title: 'scan.mode.animal', sub: 'scan.mode.animalSub', icon: <AnimalCareIcon size={26} />, tone: 'amber' },
  { id: 'identify', title: 'scan.mode.identify', sub: 'scan.mode.identifySub', icon: <ScanSearch size={26} />, tone: 'blue' },
];

const CROPS: MessageKey[] = ['crop.rice', 'crop.cucumber', 'crop.mango'];
const STAGES: MessageKey[] = ['stage.seedling', 'stage.vegetative', 'stage.flowering', 'stage.harvest'];
const SPECIES: MessageKey[] = ['species.cattle', 'species.buffalo', 'species.pig', 'species.chicken', 'species.duck', 'species.goat', 'species.fish', 'species.shrimp'];
const CROP_SYMPTOMS: MessageKey[] = ['sym.yellow', 'sym.spots', 'sym.wilt', 'sym.holes', 'sym.insects', 'sym.rot'];
const ANIMAL_SYMPTOMS: MessageKey[] = ['sym.fever', 'sym.cough', 'sym.noEat', 'sym.diarrhea', 'sym.sores', 'sym.deaths'];
const DURATIONS: MessageKey[] = ['dur.1', 'dur.2', 'dur.3'];

/** The app's plants and animals (fetched once a session, for the scanner). */
let speciesCache: Promise<SpeciesInfo[]> | null = null;
function speciesForScan(): Promise<SpeciesInfo[]> {
  speciesCache ??= api.species.list().then((r) => r.species).catch(() => { speciesCache = null; return []; });
  return speciesCache;
}
/** Plants or animals of the app named in the AI's answer: a link to each page. */
function SpeciesMatches({ text }: { text: string }) {
  const { t } = useI18n();
  const [list, setList] = useState<SpeciesInfo[]>([]);
  useEffect(() => { void speciesForScan().then(setList); }, []);
  const lower = text.toLowerCase();
  const hits = list.filter((s) => speciesNames(s).some((nm) => nm.length >= 2 && lower.includes(nm.toLowerCase()))).slice(0, 3);
  if (!hits.length) return null;
  return (
    <div className="mt-3 space-y-2">
      <p className="text-sm font-bold text-leaf-800">{t('sp.inApp')}</p>
      {hits.map((s) => (
        <Link key={s.id} to={`/species/${s.id}`} className="flex items-center gap-3 rounded-2xl border border-leaf-200 bg-leaf-50 p-2.5">
          {s.cover ? <img src={s.cover} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" /> : <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-leaf-700 text-white"><Sprout size={24} aria-hidden /></span>}
          <span className="min-w-0 flex-1"><span className="block font-bold">{s.nameKm}</span>{s.aliases.length > 0 && <span className="block truncate text-xs text-ink-muted">{t('sp.aka')}: {s.aliases.join(', ')}</span>}</span>
          <ChevronRight size={18} className="shrink-0 text-leaf-700" aria-hidden />
        </Link>
      ))}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-ink-soft">{label}</legend>
      <div className="flex flex-wrap gap-2">{children}</div>
    </fieldset>
  );
}

export function ScannerPage() {
  const { t, n, lang } = useI18n();
  const auth = useAuth();
  const aiReady = cloudMode && auth.status === 'signedIn';
  // Kept for the session: the analysis keeps going when the farmer opens another page, and the photo
  // and answer are still here when they come back.
  const [file, setFile] = useSessionState<Blob | null>('scan.file', null);
  const [ai, setAi] = useSessionState<ScanAi | null>('scan.ai', null);
  const [params, setParams] = useSearchParams();
  const initial = (params.get('mode') as Mode) || 'crop';
  const [mode, setMode] = useSessionState<Mode>('scan.mode', MODES.some((m) => m.id === initial) ? initial : 'crop');
  const [photo, setPhotoRaw] = useSessionState<string | null>('scan.photo', null);
  const setPhoto = (url: string | null) => { if (photo && photo !== url) URL.revokeObjectURL(photo); setPhotoRaw(url); };
  const [subject, setSubject] = useSessionState<MessageKey | null>('scan.subject', null);
  const [stage, setStage] = useSessionState<MessageKey | null>('scan.stage', null);
  const [symptoms, setSymptoms] = useSessionState<MessageKey[]>('scan.symptoms', NO_SYMPTOMS);
  const [duration, setDuration] = useSessionState<MessageKey | null>('scan.duration', null);
  const [error, setError] = useState(false);
  const [submitted, setSubmitted] = useSessionState('scan.submitted', false);
  const fileRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  // A deep link (?mode=animal) chooses the mode.
  useEffect(() => { if (params.get('mode') && MODES.some((m) => m.id === params.get('mode'))) setMode(params.get('mode') as Mode); }, [params, setMode]);

  const chooseMode = (m: Mode) => {
    setMode(m); setSubject(null); setSymptoms([]); setSubmitted(false);
    setParams({ mode: m }, { replace: true });
  };
  const reset = () => { setPhoto(null); setFile(null); setAi(null); setSubject(null); setStage(null); setSymptoms([]); setDuration(null); setSubmitted(false); setError(false); };
  const toggleSym = (k: MessageKey) => setSymptoms((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));
  const analyze = () => {
    if (!photo) { setError(true); return; }
    setSubmitted(true);
    setTimeout(() => document.getElementById('scan-result')?.scrollIntoView({ behavior: 'smooth' }), 50);
    if (aiReady && file) void runAi(file);
  };

  /** Gemini looks at the photo with the details the farmer picked; the answer is a first guess, never a diagnosis. */
  const runAi = async (image: Blob) => {
    const setAi = (v: ScanAi) => setSessionState('scan.ai', v);
    setAi({ state: 'busy' });
    try {
      const start = await api.aiStart();
      const details = [
        subject && `${mode === 'animal' ? 'Animal' : 'Crop'}: ${t(subject)}`,
        stage && `Growth stage: ${t(stage)}`,
        symptoms.length > 0 && `Signs seen: ${symptoms.map((k) => t(k)).join(', ')}`,
        duration && `For: ${t(duration)}`,
      ].filter(Boolean).join('\n');
      // The plants and animals in the app, with the names farmers use locally, go with the photo.
      const known = await speciesForScan();
      const refs = known.length ? [{ kind: 'species' as const, title: 'Plants and animals in this app (Khmer name | local names | English | scientific)',
        text: known.slice(0, 400).map((s) => [s.nameKm, s.aliases.join(', '), s.nameEn, s.scientific].map((x) => x ?? '').join(' | ')).join('\n') }] : [];
      const ask = details || 'Please look at this photo.';
      const text = await askGemini(start.models, systemPrompt(lang, mode, start.context, new Date().toISOString().slice(0, 10), refs),
        [{ role: 'user', text: known.length ? `${ask}\nIf what you see is in the app's list of plants and animals, give its Khmer name and local names from that list.` : ask }], await photoForAi(image));
      setAi({ state: 'done', text });
    } catch (err) {
      const code = err instanceof AiError ? err.code : (err as { code?: string })?.code;
      const detail = (err as { detail?: string })?.detail;
      setAi({ state: 'error', message: errorMessage(lang, { code: code ?? 'ai_failed' }) + (detail ? `\n(${detail})` : '') });
    }
  };

  const symptomList = mode === 'animal' ? ANIMAL_SYMPTOMS : CROP_SYMPTOMS;

  return (
    <>
      <PageHeader title={t('scan.title')} subtitle={t('scan.subtitle')} />
      <Page wide className="pt-5">
        <div className="lg:grid lg:grid-cols-12 lg:gap-8">
          <div className="space-y-6 lg:col-span-7">
            <section aria-labelledby="mode-title">
              <h2 id="mode-title" className="mb-3 text-lg font-bold">{t('scan.choose')}</h2>
              <div role="radiogroup" className="grid grid-cols-3 gap-2 sm:gap-3">
                {MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={mode === m.id}
                    onClick={() => chooseMode(m.id)}
                    className={clsx(
                      'flex flex-col items-center gap-2 rounded-3xl border-2 bg-white p-3 text-center transition-all sm:p-4',
                      mode === m.id ? 'border-leaf-600 shadow-lift' : 'border-line hover:border-leaf-200',
                    )}
                  >
                    <IconTile tone={m.tone}>{m.icon}</IconTile>
                    <span className="text-sm font-bold leading-snug">{t(m.title)}</span>
                    <span className="hidden text-xs text-ink-muted sm:block">{t(m.sub)}</span>
                  </button>
                ))}
              </div>
            </section>

            <section aria-label={t('scan.take')}>
              {/* Camera, or a photo already on the phone (gallery). */}
              {[fileRef, galleryRef].map((ref, i) => (
                <input key={i} ref={ref} type="file" accept="image/*" {...(i === 0 ? { capture: 'environment' as const } : {})} className="hidden" onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) { setPhoto(URL.createObjectURL(f)); setFile(f); setAi(null); setError(false); setSubmitted(false); }
                  e.target.value = '';
                }} />
              ))}
              {photo ? (
                <Card className="overflow-hidden">
                  <img src={photo} alt="" className="max-h-80 w-full object-cover" />
                  <div className="flex gap-2 p-3">
                    <Button variant="secondary" block onClick={() => fileRef.current?.click()}><Camera size={20} aria-hidden />{t('photo.camera')}</Button>
                    <Button variant="secondary" block onClick={() => galleryRef.current?.click()}><ImagePlus size={20} aria-hidden />{t('photo.gallery')}</Button>
                    <Button variant="ghost" size="icon" aria-label={t('scan.remove')} onClick={() => { setPhoto(null); setFile(null); setAi(null); setSubmitted(false); }}><Trash2 size={20} aria-hidden /></Button>
                  </div>
                </Card>
              ) : (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className={clsx('flex w-full flex-col items-center justify-center gap-3 rounded-4xl border-2 border-dashed bg-white px-6 py-10 text-center transition-colors hover:bg-leaf-50', error ? 'border-alert-500' : 'border-leaf-300')}
                >
                  <span className="relative flex h-20 w-20 items-center justify-center rounded-full bg-leaf-700 text-white shadow-lift">
                    <Camera size={36} aria-hidden />
                    <span className="absolute inset-0 animate-ping rounded-full bg-leaf-500/30 [animation-duration:2.4s]" aria-hidden />
                  </span>
                  <span className="text-lg font-bold">{t('scan.take')}</span>
                  <span className="text-sm text-ink-muted">{t('scan.takeSub')}</span>
                </button>
              )}
              {!photo && (
                <button type="button" onClick={() => galleryRef.current?.click()} className="mt-3 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl border border-line bg-white font-semibold text-leaf-800 hover:bg-leaf-50">
                  <ImagePlus size={20} aria-hidden />{t('scan.fromGallery')}
                </button>
              )}
              {error && <p role="alert" className="mt-2 text-sm font-semibold text-alert-500">{t('scan.needPhoto')}</p>}
            </section>

            {mode !== 'identify' && (
              <Card className="space-y-5 p-5">
                <h2 className="text-lg font-bold">{t('scan.details')}</h2>
                <Field label={mode === 'animal' ? t('scan.species') : t('scan.cropType')}>
                  {(mode === 'animal' ? SPECIES : CROPS).map((k) => <Chip key={k} selected={subject === k} onClick={() => setSubject(subject === k ? null : k)}>{t(k)}</Chip>)}
                </Field>
                {mode === 'crop' && (
                  <Field label={t('scan.stage')}>
                    {STAGES.map((k) => <Chip key={k} selected={stage === k} onClick={() => setStage(stage === k ? null : k)}>{t(k)}</Chip>)}
                  </Field>
                )}
                <Field label={t('scan.symptoms')}>
                  {symptomList.map((k) => <Chip key={k} selected={symptoms.includes(k)} onClick={() => toggleSym(k)}>{t(k)}</Chip>)}
                </Field>
                <Field label={t('scan.duration')}>
                  {DURATIONS.map((k) => <Chip key={k} selected={duration === k} onClick={() => setDuration(duration === k ? null : k)}>{t(k)}</Chip>)}
                </Field>
                {mode === 'animal' && symptoms.includes('sym.deaths') && (
                  <Link to="/report" className="flex items-center gap-3 rounded-2xl bg-alert-500 p-4 font-bold text-white">
                    <Siren size={22} aria-hidden /> {t('scan.urgent')}
                  </Link>
                )}
              </Card>
            )}

            <Button size="lg" block onClick={analyze}><ScanSearch size={22} aria-hidden />{t('scan.analyze')}</Button>

            {submitted && (
              <section id="scan-result" aria-live="polite" className="animate-rise space-y-4">
                {!aiReady && <Notice tone="integration" title={t('scan.resultTitle')}><p>{t('scan.resultBody')}</p></Notice>}
                {ai?.state === 'busy' && (
                  <Card className="flex items-center gap-3 p-5 text-ink-muted"><Loader2 size={22} className="animate-spin text-leaf-700" aria-hidden /><span role="status">{t('scan.analyzing')}</span></Card>
                )}
                {ai?.state === 'done' && (
                  <Card className="p-5">
                    <div className="mb-3 flex items-center gap-2"><Sparkles size={20} className="text-leaf-700" aria-hidden /><h2 className="font-bold">{t('scan.aiTitle')}</h2></div>
                    <p className="whitespace-pre-wrap">{ai.text}</p>
                    <SpeciesMatches text={ai.text} />
                    <p className="mt-3 rounded-2xl bg-harvest-50 p-3 text-sm text-ink-soft">{t('scan.aiNote')}</p>
                    <Link to="/assistant" className="mt-3 inline-flex text-sm font-bold text-leaf-700 underline">{t('scan.askMore')}</Link>
                  </Card>
                )}
                {ai?.state === 'error' && <p role="alert" className="whitespace-pre-line break-words rounded-2xl bg-alert-50 p-4 text-alert-700">{ai.message}</p>}
                <Card className="p-5">
                  <h2 className="mb-3 font-bold">{t('scan.nextSteps')}</h2>
                  <ul className="space-y-3">
                    {(['scan.step1', 'scan.step2', 'scan.step3'] as MessageKey[]).map((k) => (
                      <li key={k} className="flex gap-3 text-sm text-ink-soft"><CheckCircle2 size={20} className="shrink-0 text-leaf-600" aria-hidden />{t(k)}</li>
                    ))}
                  </ul>
                  <div className="mt-5 grid grid-cols-2 gap-3">
                    <Link to="/officers" className="flex min-h-[112px] flex-col items-start justify-between gap-3 rounded-3xl bg-gradient-to-br from-leaf-600 to-leaf-800 p-4 text-white shadow-card transition-shadow hover:shadow-lift">
                      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15"><Landmark size={24} aria-hidden /></span>
                      <span><span className="block text-base font-bold leading-tight">{t('scan.contactOfficer')}</span><span className="mt-0.5 block text-xs text-white/80">{t('scan.contactOfficerSub')}</span></span>
                    </Link>
                    <button type="button" onClick={reset} className="flex min-h-[112px] flex-col items-start justify-between gap-3 rounded-3xl border-2 border-leaf-200 bg-leaf-50 p-4 text-left text-leaf-800 shadow-card transition-shadow hover:shadow-lift">
                      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-leaf-700"><RotateCcw size={24} aria-hidden /></span>
                      <span><span className="block text-base font-bold leading-tight">{t('scan.again')}</span><span className="mt-0.5 block text-xs text-leaf-700/80">{t('scan.againSub')}</span></span>
                    </button>
                  </div>
                </Card>
              </section>
            )}
          </div>

          <aside className="mt-6 lg:col-span-5 lg:mt-0">
            <Card className="p-5 lg:sticky lg:top-24">
              <div className="mb-3 flex items-center gap-2"><Lightbulb size={20} className="text-harvest-500" aria-hidden /><h2 className="font-bold">{t('scan.tipsTitle')}</h2></div>
              <ol className="space-y-3">
                {(['scan.tip1', 'scan.tip2', 'scan.tip3'] as MessageKey[]).map((k, i) => (
                  <li key={k} className="flex gap-3 text-sm text-ink-soft">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-leaf-100 text-sm font-bold text-leaf-800">{n(i + 1)}</span>{t(k)}
                  </li>
                ))}
              </ol>
              {!aiReady && (
                <div className="mt-4 flex items-start gap-2 rounded-2xl bg-cream p-3 text-xs text-ink-muted">
                  <PlugZap size={16} className="mt-0.5 shrink-0" aria-hidden />{t('scan.resultBody')}
                </div>
              )}
            </Card>
          </aside>
        </div>
      </Page>
    </>
  );
}
