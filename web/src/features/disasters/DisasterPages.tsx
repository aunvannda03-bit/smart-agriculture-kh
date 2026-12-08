// Disaster reports: a farmer reports heavy rain, flood, landslide, storm or drought where they are
// (place, GPS, description, severity, photos or a video). Admins check each report: being checked,
// verified, or cannot confirm. Verified reports can be published: they appear on the map and as a
// warning for that province. Reporters follow the status in the app.
import { Suspense, lazy, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import {
  CheckCircle2, ChevronRight, Clock3, CloudRain, ExternalLink, Film, Loader2, LocateFixed, LogIn, Map as MapIcon, MapPin, Megaphone,
  Mountain, Plus, SendHorizonal, Sun, Trash2, Waves, Wind, X,
} from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, Chip, Segmented, Skeleton, type Tone } from '../../components/ui/primitives';
import { ConfirmDialog, EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { SelectInput, TextInput, inputCls } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, apiEnabled, cloudMode, type DisasterReport, type DisasterSeverity, type DisasterStatus, type DisasterType } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { useApi } from '../../lib/useApi';
import { imageToDataUrl } from '../../lib/image';
import { formatShortDate } from '../../lib/format';
import { PROVINCES } from '../../data/provinces';
import { nearestProvince } from '../../data/provinceCentres';

const DisasterMap = lazy(() => import('./DisasterMap'));

export const DISASTER_TYPES: DisasterType[] = ['heavy_rain', 'flood', 'landslide', 'storm', 'drought'];
const SEVERITIES: DisasterSeverity[] = ['low', 'medium', 'high', 'critical'];

/** Look of each type: an illustrated tile (gradient + symbol), no stock photos. */
export const TYPE_LOOK: Record<DisasterType, { Icon: typeof CloudRain; bg: string; fg: string }> = {
  heavy_rain: { Icon: CloudRain, bg: 'from-sky-100 via-sky-50 to-leaf-100', fg: 'text-sky-700' },
  flood: { Icon: Waves, bg: 'from-sky-100 via-sky-50 to-soil-50', fg: 'text-sky-800' },
  landslide: { Icon: Mountain, bg: 'from-soil-50 via-harvest-50 to-leaf-50', fg: 'text-soil-700' },
  storm: { Icon: Wind, bg: 'from-cream-200 via-sky-50 to-leaf-100', fg: 'text-ink-soft' },
  drought: { Icon: Sun, bg: 'from-harvest-100 via-harvest-50 to-soil-50', fg: 'text-harvest-700' },
};
const STATUS_TONE: Record<DisasterStatus, Tone> = { pending: 'amber', reviewing: 'amber', verified: 'red', unconfirmed: 'gray', resolved: 'green' };
const SEVERITY_TONE: Record<DisasterSeverity, Tone> = { low: 'green', medium: 'amber', high: 'red', critical: 'red' };

const placeText = (r: Pick<DisasterReport, 'provinceCode' | 'district' | 'commune' | 'village'>, lang: string) => {
  const p = PROVINCES.find((x) => x.code === r.provinceCode);
  return [r.village, r.commune, r.district, p ? (lang === 'km' ? `ខេត្ត${p.km}` : p.en) : null].filter(Boolean).join(', ');
};
function timeText(iso: string, lang: 'km' | 'en', t: (k: MessageKey) => string) {
  const d = new Date(iso);
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const same = d.toDateString() === new Date().toDateString();
  return `${same ? t('dis.today') : formatShortDate(d, lang)} ${lang === 'km' ? hhmm.replace(/\d/g, (x) => '០១២៣៤៥៦៧៨៩'[Number(x)]) : hhmm}`;
}

function TypeTile({ type, size = 'md' }: { type: DisasterType; size?: 'sm' | 'md' }) {
  const look = TYPE_LOOK[type];
  return (
    <span className={clsx('flex shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br', look.bg, look.fg, size === 'sm' ? 'h-16 w-16' : 'h-24 w-24')}>
      <look.Icon size={size === 'sm' ? 30 : 44} strokeWidth={1.8} aria-hidden />
    </span>
  );
}

function SignInFirst({ title }: { title: string }) {
  const { t } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  return (
    <>
      <PageHeader back title={title} />
      <Page className="pt-5"><Card><EmptyState icon={<CloudRain size={28} />} title={title} body={t('common.signInToUse')}
        action={apiEnabled ? <Button onClick={() => { auth.exitDemo(); navigate('/welcome'); }}><LogIn size={18} aria-hidden />{t('privacy.signIn')}</Button> : undefined} /></Card></Page>
    </>
  );
}

/* ---------------------------------------------------------------- report card */

export function DisasterCard({ r, to }: { r: DisasterReport; to?: string }) {
  const { t, lang } = useI18n();
  return (
    <Link to={to ?? `/disasters/${r.id}`} className="block">
      <Card className="flex items-center gap-3 p-3 transition-shadow hover:shadow-lift">
        {r.thumb ? <img src={r.thumb} alt="" className="h-16 w-16 shrink-0 rounded-2xl object-cover" /> : <TypeTile type={r.type} size="sm" />}
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-2">
            <p className="truncate font-bold">{t(`dis.type.${r.type}` as MessageKey)}</p>
            <Badge tone={STATUS_TONE[r.status]} className="ml-auto shrink-0">{t(`dis.st.${r.status}` as MessageKey)}</Badge>
          </div>
          <p className="flex items-center gap-1 truncate text-sm text-ink-muted"><MapPin size={14} className="shrink-0 text-leaf-600" aria-hidden /><span className="truncate">{placeText(r, lang)}</span></p>
          <p className="flex items-center gap-1 text-xs text-ink-muted"><Clock3 size={13} aria-hidden />{timeText(r.createdAt, lang, t)}</p>
        </div>
        <ChevronRight size={18} className="shrink-0 text-ink-faint" aria-hidden />
      </Card>
    </Link>
  );
}

/* ---------------------------------------------------------------- section on the urgent-report page */

/** "Report a disaster" (5 types) and a small map of published reports, shown under urgent reporting. */
export function DisasterReportSection() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const live = useAuth().status === 'signedIn';
  const [type, setType] = useState<DisasterType | null>(null);
  const published = useApi(() => api.disasters.list().then((r) => r.reports), [], live && cloudMode);
  if (!cloudMode) return null;
  return (
    <>
      <section className="space-y-3" aria-labelledby="dis-h">
        <div className="overflow-hidden rounded-3xl bg-gradient-to-r from-leaf-800 to-leaf-600 p-4 text-white shadow-lift">
          <h2 id="dis-h" className="flex items-center gap-2 text-lg font-bold"><Megaphone size={22} aria-hidden />{t('dis.title')}</h2>
          <p className="mt-1 text-sm text-white/90">{t('dis.banner')}</p>
        </div>
        <h3 className="font-bold">{t('dis.chooseType')}</h3>
        <div role="radiogroup" aria-label={t('dis.chooseType')} className="grid grid-cols-2 gap-3">
          {DISASTER_TYPES.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={type === k} onClick={() => setType(k)}
              className={clsx('relative flex items-center gap-3 rounded-3xl border-2 bg-white p-3 text-left transition-all', type === k ? 'border-leaf-600 shadow-lift' : 'border-line')}>
              <TypeTile type={k} size="sm" />
              <span className="min-w-0"><span className="block font-bold leading-snug">{t(`dis.type.${k}` as MessageKey)}</span><span className="block text-xs text-ink-muted">{t(`dis.typeHint.${k}` as MessageKey)}</span></span>
              <span className={clsx('absolute right-3 top-3 h-5 w-5 rounded-full border-2', type === k ? 'border-leaf-600 bg-leaf-600 ring-2 ring-inset ring-white' : 'border-line')} aria-hidden />
            </button>
          ))}
        </div>
        <Notice tone="info">{t('dis.why')}</Notice>
        <Button size="lg" block disabled={!type} onClick={() => type && navigate(`/disasters/new?type=${type}`)}><SendHorizonal size={20} aria-hidden />{t('dis.start')}</Button>
        {live && <Link to="/disasters?tab=mine" className="flex min-h-[44px] items-center justify-center gap-1 text-sm font-semibold text-leaf-700">{t('dis.myReports')}<ChevronRight size={16} aria-hidden /></Link>}
      </section>

      <section className="space-y-3" aria-labelledby="dis-map-h">
        <div className="flex items-center justify-between">
          <h2 id="dis-map-h" className="flex items-center gap-2 text-lg font-bold"><MapIcon size={20} className="text-leaf-700" aria-hidden />{t('dis.mapTitle')}</h2>
          <Link to="/disasters" className="flex items-center gap-1 text-sm font-semibold text-leaf-700">{t('common.seeAll')}<ChevronRight size={16} aria-hidden /></Link>
        </div>
        {live ? (
          <Suspense fallback={<Skeleton className="h-64" />}>
            <DisasterMap reports={published.data ?? []} height={260} onSelect={(id) => navigate(`/disasters?focus=${id}`)} />
          </Suspense>
        ) : <Card><EmptyState icon={<MapIcon size={28} />} title={t('dis.mapTitle')} body={t('common.signInToUse')} /></Card>}
        {published.data?.length === 0 && <p className="text-sm text-ink-muted">{t('dis.noneOnMap')}</p>}
      </section>
    </>
  );
}

/* ---------------------------------------------------------------- new report */

async function currentPosition(): Promise<{ lat: number; lng: number }> {
  if (Capacitor.isNativePlatform()) {
    const { Geolocation } = await import('@capacitor/geolocation');
    const perm = await Geolocation.checkPermissions().catch(() => null);
    if (perm?.location !== 'granted') await Geolocation.requestPermissions({ permissions: ['location'] });
    const p = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 20_000 });
    return { lat: p.coords.latitude, lng: p.coords.longitude };
  }
  return new Promise((resolve, reject) => navigator.geolocation
    ? navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }), reject, { enableHighAccuracy: true, timeout: 20_000 })
    : reject(new Error('no geolocation')));
}
const inCambodia = (lat: number, lng: number) => lat >= 9 && lat <= 15.5 && lng >= 102 && lng <= 108.5;

export function NewDisasterPage() {
  const { t, n, lang } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const initial = (DISASTER_TYPES as string[]).includes(params.get('type') ?? '') ? (params.get('type') as DisasterType) : 'flood';
  const [f, setF] = useState({
    type: initial, severity: 'medium' as DisasterSeverity, provinceCode: auth.me?.profile?.provinceCode ?? 'PP',
    district: auth.me?.profile?.district ?? '', commune: auth.me?.profile?.commune ?? '', village: auth.me?.profile?.village ?? '',
    description: '', videoUrl: '',
  });
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locErr, setLocErr] = useState<string | null>(null);
  const [photos, setPhotos] = useState<{ full: string; thumb: string }[]>([]);
  const [videoBusy, setVideoBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (auth.status !== 'signedIn') return <SignInFirst title={t('dis.new')} />;
  const hasGoogle = !!auth.me?.user.email;

  const locate = async () => {
    setLocating(true); setLocErr(null);
    try {
      const p = await currentPosition();
      if (!inCambodia(p.lat, p.lng)) { setLocErr(t('dis.gpsOutside')); return; }
      setPos(p);
      setF((x) => ({ ...x, provinceCode: nearestProvince(p.lat, p.lng) }));
    } catch { setLocErr(t('dis.gpsFailed')); } finally { setLocating(false); }
  };
  const addPhotos = async (files: FileList | null) => {
    const list = [...(files ?? [])].slice(0, 3 - photos.length);
    const made = await Promise.all(list.map(async (file) => ({ full: await imageToDataUrl(file, 1024, 0.7), thumb: await imageToDataUrl(file, 200, 0.7) })));
    setPhotos((p) => [...p, ...made.filter((x) => x.full.length <= 250_000)].slice(0, 3));
  };
  const uploadVideo = async (file: File | undefined) => {
    if (!file) return;
    setVideoBusy(true); setMsg(null);
    try {
      const { uploadVideoToDrive } = await import('../../lib/drive');
      const link = await uploadVideoToDrive(file);
      setF((x) => ({ ...x, videoUrl: link }));
    } catch (e) { if ((e as { code?: string }).code !== 'firebase_cancelled') setMsg(errorMessage(lang, e)); } finally { setVideoBusy(false); }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null);
    if (f.description.trim().length < 10) { setMsg(t('dis.describeMore')); return; }
    if (f.videoUrl.trim() && !/^https:\/\//.test(f.videoUrl.trim())) { setMsg(t('dis.badLink')); return; }
    setBusy(true);
    try {
      const r = await api.disasters.create({
        type: f.type, severity: f.severity, provinceCode: f.provinceCode, district: f.district.trim() || null, commune: f.commune.trim() || null, village: f.village.trim() || null,
        lat: pos?.lat ?? null, lng: pos?.lng ?? null, description: f.description.trim(), photos: photos.map((p) => p.full), thumb: photos[0]?.thumb ?? null,
        videoUrl: f.videoUrl.trim() || null,
      });
      navigate(`/disasters/${r.report.id}?sent=1`, { replace: true });
    } catch (er) { setMsg(errorMessage(lang, er)); setBusy(false); }
  };

  return (
    <>
      <PageHeader back title={t('dis.new')} subtitle={t('dis.banner')} />
      <Page className="space-y-4 pb-10 pt-5">
        <form onSubmit={submit} className="space-y-5" noValidate>
          <section>
            <h2 className="mb-2 font-bold">{t('dis.step1')}</h2>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t('dis.chooseType')}>
              {DISASTER_TYPES.map((k) => {
                const L = TYPE_LOOK[k];
                return (
                  <button key={k} type="button" role="radio" aria-checked={f.type === k} onClick={() => setF({ ...f, type: k })}
                    className={clsx('flex min-h-[56px] items-center gap-2 rounded-2xl border-2 bg-white px-3 text-left font-semibold', f.type === k ? 'border-leaf-600 bg-leaf-50' : 'border-line')}>
                    <L.Icon size={22} className={L.fg} aria-hidden />{t(`dis.type.${k}` as MessageKey)}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="font-bold">{t('dis.step2')}</h2>
            <Card className="space-y-2 p-3">
              <Button type="button" variant="secondary" block onClick={locate} disabled={locating}>
                {locating ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <LocateFixed size={18} aria-hidden />}{t('dis.useGps')}
              </Button>
              {pos && <p className="flex items-center gap-2 text-sm text-leaf-800"><CheckCircle2 size={16} aria-hidden />{t('dis.gpsOk', { lat: n(pos.lat, 5, 5), lng: n(pos.lng, 5, 5) })}
                <button type="button" aria-label={t('dis.gpsClear')} onClick={() => setPos(null)} className="ml-auto flex h-9 w-9 items-center justify-center rounded-full hover:bg-cream-100"><X size={16} aria-hidden /></button></p>}
              {locErr && <p role="alert" className="text-sm font-semibold text-alert-700">{locErr}</p>}
              <p className="text-xs text-ink-muted">{t('dis.gpsHelp')}</p>
            </Card>
            <SelectInput label={t('onb.province')} value={f.provinceCode} onChange={(e) => setF({ ...f, provinceCode: e.target.value })} options={PROVINCES.map((p) => ({ value: p.code, label: lang === 'km' ? p.km : p.en }))} />
            <div className="grid grid-cols-2 gap-3">
              <TextInput label={t('onb.district')} optional value={f.district} maxLength={80} onChange={(e) => setF({ ...f, district: e.target.value })} />
              <TextInput label={t('onb.commune')} optional value={f.commune} maxLength={80} onChange={(e) => setF({ ...f, commune: e.target.value })} />
            </div>
            <TextInput label={t('coop.village')} optional value={f.village} maxLength={80} onChange={(e) => setF({ ...f, village: e.target.value })} />
            <div>
              <label htmlFor="dis-desc" className="mb-1.5 block text-sm font-semibold text-ink-soft">{t('dis.describe')}</label>
              <textarea id="dis-desc" rows={5} maxLength={2000} className={clsx(inputCls, 'h-auto py-3')} placeholder={t('dis.describePh')} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
            </div>
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-ink-soft">{t('dis.severity')}</legend>
              <div className="grid grid-cols-2 gap-2">
                {SEVERITIES.map((s) => (
                  <button key={s} type="button" aria-pressed={f.severity === s} onClick={() => setF({ ...f, severity: s })}
                    className={clsx('min-h-[48px] rounded-2xl border-2 px-3 text-sm font-semibold', f.severity === s ? (s === 'low' ? 'border-leaf-600 bg-leaf-50' : s === 'medium' ? 'border-harvest-500 bg-harvest-50' : 'border-alert-500 bg-alert-50') : 'border-line bg-white')}>
                    {t(`dis.sev.${s}` as MessageKey)}
                  </button>
                ))}
              </div>
            </fieldset>
          </section>

          <section className="space-y-3">
            <h2 className="font-bold">{t('dis.step3')}</h2>
            <div className="flex flex-wrap gap-2">
              {photos.map((p, i) => (
                <div key={i} className="relative">
                  <img src={p.thumb} alt="" className="h-24 w-24 rounded-2xl object-cover" />
                  <button type="button" aria-label={t('dis.removePhoto')} onClick={() => setPhotos(photos.filter((_, j) => j !== i))} className="absolute -right-2 -top-2 flex h-8 w-8 items-center justify-center rounded-full bg-white shadow-card"><X size={16} aria-hidden /></button>
                </div>
              ))}
              {photos.length < 3 && (
                <label className="flex h-24 w-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-line bg-white text-xs font-semibold text-ink-muted">
                  <Plus size={22} aria-hidden />{t('dis.addPhoto')}
                  <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void addPhotos(e.target.files); e.target.value = ''; }} />
                </label>
              )}
            </div>
            <p className="text-xs text-ink-muted">{t('dis.photoHelp')}</p>
            <Card className="space-y-2 p-3">
              <p className="flex items-center gap-2 text-sm font-semibold text-ink-soft"><Film size={18} aria-hidden />{t('dis.video')} <span className="font-normal text-ink-faint">({t('onb.optional')})</span></p>
              {hasGoogle && (
                <label className={clsx('flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 font-semibold text-white', videoBusy && 'opacity-60')}>
                  {videoBusy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Film size={18} aria-hidden />}{videoBusy ? t('pdf.uploading') : t('dis.uploadVideo')}
                  <input type="file" accept="video/*" className="hidden" disabled={videoBusy} onChange={(e) => { void uploadVideo(e.target.files?.[0]); e.target.value = ''; }} />
                </label>
              )}
              <TextInput label={t('dis.videoLink')} type="url" inputMode="url" placeholder="https://…" value={f.videoUrl} onChange={(e) => setF({ ...f, videoUrl: e.target.value })} />
              <p className="text-xs text-ink-muted">{hasGoogle ? t('dis.videoHelp') : t('dis.videoHelpGuest')}</p>
            </Card>
          </section>

          <Notice tone="info">{t('dis.afterSend')}</Notice>
          {msg && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{msg}</p>}
          <Button type="submit" size="lg" block disabled={busy || videoBusy}>{busy ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <SendHorizonal size={20} aria-hidden />}{t('dis.send')}</Button>
        </form>
      </Page>
    </>
  );
}

/* ---------------------------------------------------------------- map and lists */

export function DisastersPage() {
  const { t } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const live = auth.status === 'signedIn';
  const tab = params.get('tab') === 'mine' ? 'mine' : 'map';
  const [type, setType] = useState<DisasterType | ''>('');
  const [selected, setSelected] = useState<string | null>(params.get('focus'));
  const list = useApi(() => api.disasters.list().then((r) => r.reports), [], live && tab === 'map');
  const mine = useApi(() => api.disasters.mine().then((r) => r.reports), [], live && tab === 'mine');
  const shown = useMemo(() => (list.data ?? []).filter((r) => !type || r.type === type), [list.data, type]);
  const sel = shown.find((r) => r.id === selected) ?? null;
  const onSelect = useCallback((id: string) => setSelected(id), []);
  if (!live) return <SignInFirst title={t('dis.mapTitle')} />;
  return (
    <>
      <PageHeader back title={t('dis.mapTitle')} subtitle={t('dis.mapSub')}
        actions={<Button size="icon" aria-label={t('dis.new')} onClick={() => navigate('/disasters/new')}><Plus size={22} aria-hidden /></Button>} />
      <Page wide className="space-y-4 pb-10 pt-5">
        <Segmented label={t('dis.mapTitle')} value={tab} onChange={(v) => setParams(v === 'mine' ? { tab: 'mine' } : {}, { replace: true })}
          options={[{ value: 'map', label: t('dis.tabMap') }, { value: 'mine', label: t('dis.myReports') }]} />
        {tab === 'map' ? (
          <>
            <div className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4" role="group" aria-label={t('dis.chooseType')}>
              <Chip selected={type === ''} onClick={() => setType('')}>{t('com.all')}</Chip>
              {DISASTER_TYPES.map((k) => { const L = TYPE_LOOK[k]; return <Chip key={k} selected={type === k} onClick={() => setType(k)}><L.Icon size={16} className="mr-1 inline" aria-hidden />{t(`dis.type.${k}` as MessageKey)}</Chip>; })}
            </div>
            {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
            <Suspense fallback={<Skeleton className="h-96" />}>
              <DisasterMap reports={shown} selectedId={selected} onSelect={onSelect} height={400} />
            </Suspense>
            {sel && <div className="-mt-1"><DisasterCard r={sel} /></div>}
            <h2 className="flex items-center gap-2 text-lg font-bold"><Megaphone size={20} className="text-leaf-700" aria-hidden />{t('dis.recent')}</h2>
            {!list.data && !list.failed && <Skeleton className="h-24" />}
            {list.data && shown.length === 0 && <Card><EmptyState icon={<MapIcon size={28} />} title={t('dis.noneOnMap')} /></Card>}
            <div className="space-y-3">{shown.slice(0, 30).map((r) => <DisasterCard key={r.id} r={r} />)}</div>
          </>
        ) : (
          <>
            {mine.failed && <Card><ErrorState onRetry={mine.reload} /></Card>}
            {!mine.data && !mine.failed && <Skeleton className="h-24" />}
            {mine.data?.length === 0 && <Card><EmptyState icon={<Megaphone size={28} />} title={t('dis.noMine')} action={<Button onClick={() => navigate('/disasters/new')}><Plus size={18} aria-hidden />{t('dis.new')}</Button>} /></Card>}
            <div className="space-y-3">{mine.data?.map((r) => <DisasterCard key={r.id} r={r} />)}</div>
          </>
        )}
      </Page>
    </>
  );
}

/* ---------------------------------------------------------------- one report (+ admin review) */

export function DisasterDetailPage() {
  const { id = '' } = useParams();
  const { t, n, lang } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const live = auth.status === 'signedIn';
  const data = useApi(() => api.disasters.get(id).then((r) => r.report), [id], live);
  const [big, setBig] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  if (!live) return <SignInFirst title={t('dis.title')} />;
  const r = data.data;
  const admin = auth.can('knowledge:manage');
  return (
    <>
      <PageHeader back title={r ? t(`dis.type.${r.type}` as MessageKey) : t('dis.title')} />
      <Page className="space-y-4 pb-10 pt-5">
        {params.get('sent') && <Notice tone="info">{t('dis.sent')}</Notice>}
        {data.failed && <Card><ErrorState onRetry={data.reload} /></Card>}
        {!r && !data.failed && <Skeleton className="h-72" />}
        {r && (
          <>
            {r.photos.length > 0 ? (
              <div className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4">
                {r.photos.map((p, i) => <button key={i} type="button" onClick={() => setBig(p)} className="shrink-0"><img src={p} alt={t('dis.photoN', { n: i + 1 })} className="h-48 w-auto rounded-2xl object-cover" /></button>)}
              </div>
            ) : <div className={clsx('flex h-32 items-center justify-center rounded-3xl bg-gradient-to-br', TYPE_LOOK[r.type].bg, TYPE_LOOK[r.type].fg)}>{(() => { const L = TYPE_LOOK[r.type]; return <L.Icon size={56} aria-hidden />; })()}</div>}
            <Card className="space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={STATUS_TONE[r.status]}>{t(`dis.st.${r.status}` as MessageKey)}</Badge>
                <Badge tone={SEVERITY_TONE[r.severity]}>{t('dis.severity')}: {t(`dis.sev.${r.severity}` as MessageKey)}</Badge>
                {r.published && <Badge tone="blue"><MapIcon size={12} aria-hidden />{t('dis.onMap')}</Badge>}
              </div>
              <p className="flex items-start gap-2"><MapPin size={18} className="mt-1 shrink-0 text-leaf-600" aria-hidden />{placeText(r, lang)}</p>
              {r.lat != null && r.lng != null && <p className="text-xs text-ink-muted">GPS {n(r.lat, 5, 5)}, {n(r.lng, 5, 5)}</p>}
              <p className="flex items-center gap-2 text-sm text-ink-muted"><Clock3 size={16} aria-hidden />{timeText(r.createdAt, lang, t)}{r.reporterName && ` · ${r.reporterName}`}</p>
              <p className="whitespace-pre-line leading-7">{r.description}</p>
              {r.videoUrl && <a href={r.videoUrl} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-[44px] items-center gap-2 font-semibold text-leaf-700"><Film size={18} aria-hidden />{t('dis.watchVideo')}<ExternalLink size={14} aria-hidden /></a>}
              {r.reviewNote && <Notice tone="info">{t('dis.adminNote')}: {r.reviewNote}</Notice>}
            </Card>
            {r.published && (
              <Suspense fallback={<Skeleton className="h-56" />}><DisasterMap reports={[r]} selectedId={r.id} height={240} /></Suspense>
            )}
            {r.mine && r.status === 'pending' && (
              <Button variant="ghost" onClick={() => setWithdrawing(true)}><Trash2 size={18} aria-hidden />{t('dis.withdraw')}</Button>
            )}
            {admin && <ReviewPanel r={r} onDone={(deleted) => (deleted ? navigate('/admin/disasters', { replace: true }) : data.reload())} />}
          </>
        )}
      </Page>
      {big && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4" onClick={() => setBig(null)}>
          <img src={big} alt="" className="max-h-full max-w-full rounded-xl" />
          <button type="button" aria-label={t('common.close')} className="absolute right-4 top-[calc(var(--sat)+16px)] flex h-12 w-12 items-center justify-center rounded-full bg-white/20 text-white"><X size={24} aria-hidden /></button>
        </div>
      )}
      <ConfirmDialog open={withdrawing} title={t('dis.withdraw')} body={t('dis.withdrawBody')} confirmLabel={t('dis.withdraw')} danger
        onCancel={() => setWithdrawing(false)} onConfirm={async () => { await api.disasters.withdraw(id).catch(() => undefined); navigate('/disasters?tab=mine', { replace: true }); }} />
    </>
  );
}

function ReviewPanel({ r, onDone }: { r: DisasterReport; onDone: (deleted?: boolean) => void }) {
  const { t, lang } = useI18n();
  const [status, setStatus] = useState<Exclude<DisasterStatus, 'pending'>>(r.status === 'pending' ? 'reviewing' : r.status);
  const [note, setNote] = useState(r.reviewNote ?? '');
  const [publish, setPublish] = useState(r.published || r.status === 'pending');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => { setStatus(r.status === 'pending' ? 'reviewing' : r.status); setNote(r.reviewNote ?? ''); }, [r.status, r.reviewNote]);
  const canPublish = status === 'verified' || status === 'resolved';
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const res = await api.disasters.review(r.id, { status, note: note.trim() || null, publish: canPublish && publish });
      setMsg({ ok: true, text: res.published ? t('dis.publishedOk') : t('dis.savedOk') }); onDone();
    } catch (e) { setMsg({ ok: false, text: errorMessage(lang, e) }); } finally { setBusy(false); }
  };
  return (
    <Card className="space-y-3 border-2 border-leaf-100 p-4">
      <h2 className="font-bold">{t('dis.review')}</h2>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t('dis.review')}>
        {(['reviewing', 'verified', 'unconfirmed', 'resolved'] as const).map((s) => (
          <button key={s} type="button" role="radio" aria-checked={status === s} onClick={() => setStatus(s)}
            className={clsx('min-h-[48px] rounded-2xl border-2 px-3 text-sm font-semibold', status === s ? 'border-leaf-600 bg-leaf-50' : 'border-line bg-white')}>{t(`dis.st.${s}` as MessageKey)}</button>
        ))}
      </div>
      {canPublish && (
        <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-2xl bg-cream-100 px-3">
          <input type="checkbox" className="h-5 w-5 accent-leaf-700" checked={publish} onChange={(e) => setPublish(e.target.checked)} />
          <span className="text-sm font-semibold">{t('dis.publish')}</span>
        </label>
      )}
      <TextInput label={t('dis.noteLabel')} optional value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={clsx('rounded-xl px-3 py-2 text-sm font-semibold', msg.ok ? 'bg-leaf-50 text-leaf-800' : 'bg-alert-50 text-alert-700')}>{msg.text}</p>}
      <div className="flex gap-2">
        <Button className="flex-1" onClick={save} disabled={busy}>{busy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <CheckCircle2 size={18} aria-hidden />}{t('form.save')}</Button>
        <Button variant="danger" onClick={() => setDeleting(true)} aria-label={t('form.delete')}><Trash2 size={18} aria-hidden /></Button>
      </div>
      <ConfirmDialog open={deleting} title={t('form.delete')} body={t('dis.deleteBody')} confirmLabel={t('form.delete')} danger
        onCancel={() => setDeleting(false)} onConfirm={async () => { await api.disasters.remove(r.id).catch(() => undefined); setDeleting(false); onDone(true); }} />
    </Card>
  );
}

/* ---------------------------------------------------------------- admin list */

export function AdminDisastersPage() {
  const { t } = useI18n();
  const auth = useAuth();
  const [status, setStatus] = useState<DisasterStatus | ''>('pending');
  const list = useApi(() => api.disasters.adminList(status).then((r) => r.reports), [status], auth.status === 'signedIn');
  if (auth.status !== 'signedIn' || !auth.can('knowledge:manage')) return <SignInFirst title={t('dis.adminTitle')} />;
  return (
    <>
      <PageHeader back title={t('dis.adminTitle')} />
      <Page className="space-y-4 pb-10 pt-5">
        <div className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4" role="group" aria-label={t('dis.review')}>
          {(['pending', 'reviewing', 'verified', 'unconfirmed', 'resolved', ''] as const).map((s) => (
            <Chip key={s || 'all'} selected={status === s} onClick={() => setStatus(s)}>{s ? t(`dis.st.${s}` as MessageKey) : t('com.all')}</Chip>
          ))}
        </div>
        {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-32" />}
        {list.data?.length === 0 && <Card><EmptyState icon={<CheckCircle2 size={28} />} title={t('dis.adminEmpty')} /></Card>}
        <div className="space-y-3">{list.data?.map((r) => <DisasterCard key={r.id} r={r} />)}</div>
      </Page>
    </>
  );
}

/** Number of reports waiting for an admin (for the bell and the admin hub). */
export function usePendingDisasters(enabled: boolean) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    api.disasters.adminList('pending').then((r) => alive && setCount(r.reports.length)).catch(() => undefined);
    return () => { alive = false; };
  }, [enabled]);
  return count;
}
