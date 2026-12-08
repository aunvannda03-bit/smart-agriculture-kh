import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Camera, CheckCircle2, ImagePlus, Landmark, Lightbulb, Loader2, PlugZap, RotateCcw, ScanSearch, Siren, Sparkles, Trash2 } from 'lucide-react';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Button, Card, Chip, IconTile, type Tone } from '../../components/ui/primitives';
import { AnimalCareIcon, PlantDoctorIcon } from '../../components/ui/icons';
import { Notice } from '../../components/ui/states';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, cloudMode } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { AiError, askGemini, photoForAi } from '../../lib/ai/gemini';
import { systemPrompt } from '../../lib/ai/prompt';

type Mode = 'crop' | 'animal' | 'identify';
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
  const [file, setFile] = useState<Blob | null>(null);
  const [ai, setAi] = useState<{ state: 'busy' } | { state: 'done'; text: string } | { state: 'error'; message: string } | null>(null);
  const [params, setParams] = useSearchParams();
  const initial = (params.get('mode') as Mode) || 'crop';
  const [mode, setMode] = useState<Mode>(MODES.some((m) => m.id === initial) ? initial : 'crop');
  const [photo, setPhoto] = useState<string | null>(null);
  const [subject, setSubject] = useState<MessageKey | null>(null);
  const [stage, setStage] = useState<MessageKey | null>(null);
  const [symptoms, setSymptoms] = useState<MessageKey[]>([]);
  const [duration, setDuration] = useState<MessageKey | null>(null);
  const [error, setError] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);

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
    setAi({ state: 'busy' });
    try {
      const start = await api.aiStart();
      const details = [
        subject && `${mode === 'animal' ? 'Animal' : 'Crop'}: ${t(subject)}`,
        stage && `Growth stage: ${t(stage)}`,
        symptoms.length > 0 && `Signs seen: ${symptoms.map((k) => t(k)).join(', ')}`,
        duration && `For: ${t(duration)}`,
      ].filter(Boolean).join('\n');
      const text = await askGemini(start.models, systemPrompt(lang, mode, start.context, new Date().toISOString().slice(0, 10)),
        [{ role: 'user', text: details || 'Please look at this photo.' }], await photoForAi(image));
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
                  <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                    <Link to="/officers" className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-leaf-700 px-5 font-semibold text-white hover:bg-leaf-800"><Landmark size={20} aria-hidden />{t('scan.contactOfficer')}</Link>
                    <Button variant="secondary" className="flex-1" onClick={reset}><RotateCcw size={20} aria-hidden />{t('scan.again')}</Button>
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
