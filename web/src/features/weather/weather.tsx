import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSun, Droplets, Loader2, LocateFixed, MapPin, PlugZap, RefreshCw, Sun, Thermometer, Umbrella, Wind } from 'lucide-react';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Button, Card, Skeleton } from '../../components/ui/primitives';
import { Notice } from '../../components/ui/states';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, ApiError, type Weather } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { currentPosition, inCambodia } from '../../lib/geo';
import { formatTime } from '../../lib/format';
import { PROVINCES } from '../../data/provinces';
import { nearestProvince } from '../../data/provinceCentres';

/** WMO weather codes (as used by Open-Meteo) grouped into a few farmer-friendly conditions. */
export function condition(code: number | null): { key: MessageKey; Icon: typeof Sun } {
  if (code == null) return { key: 'wxc.cloudy', Icon: Cloud };
  if (code === 0) return { key: 'wxc.clear', Icon: Sun };
  if (code <= 2) return { key: 'wxc.partly', Icon: CloudSun };
  if (code === 3) return { key: 'wxc.cloudy', Icon: Cloud };
  if (code === 45 || code === 48) return { key: 'wxc.fog', Icon: CloudFog };
  if (code >= 51 && code <= 57) return { key: 'wxc.drizzle', Icon: CloudDrizzle };
  if ((code >= 61 && code <= 67) || (code >= 71 && code <= 77)) return { key: 'wxc.rain', Icon: CloudRain };
  if (code >= 80 && code <= 86) return { key: 'wxc.showers', Icon: CloudRain };
  if (code >= 95) return { key: 'wxc.storm', Icon: CloudLightning };
  return { key: 'wxc.cloudy', Icon: Cloud };
}

/** Cambodia's wet season runs roughly May–October; dry season November–April. */
export const seasonKey = (d = new Date()): MessageKey => (d.getMonth() >= 4 && d.getMonth() <= 9 ? 'season.wet' : 'season.dry');

type State = { status: 'loading' } | { status: 'ok'; data: Weather } | { status: 'off' } | { status: 'error' } | { status: 'needProvince' };

// One forecast request is shared by the Home card and the rain alert (kept for 10 minutes).
let shared: { at: number; p: Promise<Weather> } | null = null;
/** Forget the kept forecast (the place changed), so every card asks again for the new place. */
export function forgetWeather() { shared = null; }
function fetchWeather(force: boolean): Promise<Weather> {
  if (force || !shared || Date.now() - shared.at > 10 * 60_000) {
    const p = api.weather();
    shared = { at: Date.now(), p };
    p.catch(() => { if (shared?.p === p) shared = null; });
  }
  return shared.p;
}

export function useLiveWeather() {
  const [state, setState] = useState<State>({ status: 'loading' });
  const first = useRef(true);
  const load = useCallback(() => {
    setState({ status: 'loading' });
    const force = !first.current;
    first.current = false;
    fetchWeather(force)
      // Never render a forecast we can't fully read: a malformed answer counts as "unavailable".
      .then((data) => setState(data && data.current && typeof data.current.tempC === 'number' && Array.isArray(data.daily) && Array.isArray(data.hourly) && Array.isArray(data.advice)
        ? { status: 'ok', data } : { status: 'error' }))
      .catch((e) => setState(e instanceof ApiError && e.code === 'weather_not_configured' ? { status: 'off' }
        : e instanceof ApiError && e.code === 'location_required' ? { status: 'needProvince' } : { status: 'error' }));
  }, []);
  useEffect(load, [load]);
  return { state, reload: load };
}

function Provenance({ w }: { w: Weather }) {
  const { t, lang } = useI18n();
  const prov = PROVINCES.find((p) => p.code === w.location.provinceCode);
  const near = w.location.lat != null && w.location.lng != null ? PROVINCES.find((p) => p.code === nearestProvince(w.location.lat!, w.location.lng!)) : null;
  const at = new Date(w.fetchedAt);
  const hhmm = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  return (
    <div className="space-y-0.5 border-t border-line bg-cream px-4 py-2.5 text-xs text-ink-muted">
      <p className="flex items-center gap-1"><MapPin size={12} aria-hidden />
        {w.location.basis === 'farm_gps' ? t('wx.basis.current', { p: near ? (lang === 'km' ? near.km : near.en) : '—', c: w.location.lat != null && w.location.lng != null ? `${w.location.lat.toFixed(4)}, ${w.location.lng.toFixed(4)}` : '' })
          : t('wx.basis.province', { p: prov ? (lang === 'km' ? prov.km : prov.en) : '—' })}
      </p>
      <p>{t('wx.updated', { t: formatTime(hhmm, lang) })}</p>
    </div>
  );
}

function NotConnected({ status, onRetry }: { status: 'off' | 'error' | 'needProvince'; onRetry: () => void }) {
  const { t } = useI18n();
  if (status === 'needProvince') return <Card className="p-5"><p className="font-semibold">{t('wx.needProvince')}</p><Link to="/farm/edit" className="mt-3 inline-flex min-h-[44px] items-center rounded-xl bg-leaf-50 px-3 font-semibold text-leaf-800">{t('farm.editProfile')}</Link></Card>;
  return (
    <Card className="p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-cream-100 text-ink-muted"><PlugZap size={24} aria-hidden /></span>
        <div className="min-w-0">
          <p className="font-bold">{status === 'off' ? t('wx.notConnectedTitle') : t('wx.unavailableTitle')}</p>
          <p className="mt-1 text-sm text-ink-muted">{status === 'off' ? t('wx.notConnectedBody') : t('wx.unavailableBody')}</p>
          {status === 'error' && <Button variant="secondary" className="mt-3" onClick={onRetry}><RefreshCw size={18} aria-hidden />{t('common.retry')}</Button>}
        </div>
      </div>
    </Card>
  );
}

/** Home card for signed-in farmers: real data or an honest empty state, never invented figures. */
export function LiveWeatherCard() {
  const { t, n } = useI18n();
  const { state, reload } = useLiveWeather();
  if (state.status === 'loading') return <Skeleton className="h-64 rounded-3xl" />;
  if (state.status !== 'ok') return <NotConnected status={state.status} onRetry={reload} />;
  const w = state.data;
  const { key, Icon } = condition(w.current.code);
  const today = w.daily[0];
  return (
    <Card className="overflow-hidden">
      <Link to="/weather" className="block bg-gradient-to-br from-sky-500 to-sky-700 p-5 text-white">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-white/85">{t('home.weather')} · {t(seasonKey())}</p>
            <p className="mt-1 text-5xl font-bold leading-none tracking-tight">{n(Math.round(w.current.tempC))}°</p>
            <p className="mt-2 text-sm text-white/90">{t(key)}{w.current.feelsC != null ? ` · ${t('weather.feels', { t: Math.round(w.current.feelsC) })}` : ''}</p>
          </div>
          <Icon size={56} className="shrink-0 text-harvest-100" aria-hidden />
        </div>
      </Link>
      <div className="grid grid-cols-3 divide-x divide-line border-b border-line">
        {[
          { icon: <Droplets size={18} />, label: t('weather.humidity'), value: w.current.humidity != null ? `${n(w.current.humidity)}%` : '—' },
          { icon: <Umbrella size={18} />, label: t('weather.rain'), value: today?.rainProb != null ? `${n(today.rainProb)}%` : '—' },
          { icon: <Wind size={18} />, label: t('weather.wind'), value: w.current.windKmh != null ? `${n(Math.round(w.current.windKmh))} km/h` : '—' },
        ].map((s) => (
          <div key={s.label} className="flex flex-col items-center gap-0.5 px-2 py-3 text-center">
            <span className="text-sky-500" aria-hidden>{s.icon}</span>
            <span className="text-base font-bold">{s.value}</span>
            <span className="text-xs text-ink-muted">{s.label}</span>
          </div>
        ))}
      </div>
      <div className="p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">{t('wx.adviceTitle')}</p>
        <ul className="mt-1 space-y-1 text-sm text-ink-soft">
          {w.advice.length === 0 ? <li>{t('wx.advice.none')}</li> : w.advice.map((a) => <li key={a}>• {t(`wx.advice.${a}` as MessageKey)}</li>)}
        </ul>
      </div>
      <Provenance w={w} />
    </Card>
  );
}

export const weekday = (iso: string, lang: 'km' | 'en') => {
  const d = new Date(`${iso}T00:00:00`);
  return lang === 'km' ? ['អាទិត្យ', 'ច័ន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'][d.getDay()] : d.toLocaleDateString('en-GB', { weekday: 'long' });
};

/** "Share my current location": the forecast then comes for the exact place, not the province centre. */
function ShareLocationCard({ gps, onChanged }: { gps: boolean; onChanged: () => void }) {
  const { t, lang } = useI18n();
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const share = async () => {
    setBusy(true); setMsg(null);
    try {
      const p = await currentPosition().catch(() => { throw new Error(t('dis.gpsFailed')); });
      if (!inCambodia(p.lat, p.lng)) throw new Error(t('dis.gpsOutside'));
      await api.setConsent('location', true);
      await api.setLocation(Math.min(15, Math.max(9, p.lat)), Math.min(108, Math.max(102, p.lng)));
      await auth.reloadMe();
      forgetWeather(); onChanged();
    } catch (e) { setMsg(e instanceof Error && !(e instanceof ApiError) ? e.message : errorMessage(lang, e)); } finally { setBusy(false); }
  };
  const stop = async () => {
    setBusy(true);
    try { await api.setLocation(null, null); await auth.reloadMe(); forgetWeather(); onChanged(); } catch (e) { setMsg(errorMessage(lang, e)); } finally { setBusy(false); }
  };
  return (
    <Card className="space-y-2 p-4">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-sky-50 text-sky-700"><LocateFixed size={22} aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <p className="font-bold">{gps ? t('wx.gpsOn') : t('wx.shareTitle')}</p>
          <p className="text-sm text-ink-muted">{gps ? t('wx.gpsOnSub') : t('wx.shareSub')}</p>
        </div>
      </div>
      <div className="flex gap-2">
        <Button className="flex-1" variant={gps ? 'secondary' : 'primary'} onClick={share} disabled={busy}>
          {busy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <LocateFixed size={18} aria-hidden />}{gps ? t('wx.updateLocation') : t('wx.shareLocation')}
        </Button>
        {gps && <Button variant="ghost" onClick={stop} disabled={busy}>{t('wx.stopLocation')}</Button>}
      </div>
      {msg && <p role="alert" className="text-sm font-semibold text-alert-700">{msg}</p>}
    </Card>
  );
}

export function LiveWeatherPage() {
  const { t, n, lang } = useI18n();
  const { state, reload } = useLiveWeather();
  const [version, setVersion] = useState(0);
  // Ask again for the place now in use (current location, or back to the chosen province).
  const refresh = () => { forgetWeather(); reload(); setVersion((v) => v + 1); };
  return (
    <>
      <PageHeader back title={t('wx.title')} actions={<Button variant="ghost" size="icon" aria-label={t('common.retry')} onClick={refresh}><RefreshCw size={20} aria-hidden /></Button>} />
      <Page className="space-y-5 pt-5">
        <LiveWeatherCard key={version} />
        {state.status === 'ok' && <ShareLocationCard gps={state.data.location.basis === 'farm_gps'} onChanged={refresh} />}
        {state.status === 'ok' && (
          <>
            <section aria-labelledby="h24">
              <h2 id="h24" className="mb-3 text-lg font-bold">{t('wx.next24')}</h2>
              <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 scrollbar-none">
                {state.data.hourly.filter((_, i) => i % 3 === 0).map((h) => (
                  <Card key={h.time} className="flex min-w-[76px] flex-col items-center gap-1 p-3">
                    <span className="text-xs text-ink-muted">{formatTime(h.time.slice(11, 16), lang)}</span>
                    <span className="text-lg font-bold">{n(Math.round(h.tempC))}°</span>
                    <span className="text-xs text-sky-500">{h.rainProb != null ? `${n(h.rainProb)}%` : '—'}</span>
                  </Card>
                ))}
              </div>
            </section>
            <section aria-labelledby="d7">
              <h2 id="d7" className="mb-3 text-lg font-bold">{t('wx.next7')}</h2>
              <Card className="divide-y divide-line">
                {state.data.daily.map((d) => {
                  const c = condition(d.code);
                  return (
                    <div key={d.date} className="flex items-center gap-3 px-4 py-3">
                      <span className="w-24 shrink-0 text-sm font-semibold">{weekday(d.date, lang)}</span>
                      <c.Icon size={22} className="text-sky-500" aria-label={t(c.key)} />
                      <span className="flex-1 text-sm text-ink-muted">{t(c.key)}</span>
                      <span className="flex items-center gap-1 text-sm text-sky-700"><Umbrella size={14} aria-hidden />{d.rainMm != null ? `${n(d.rainMm)} mm` : '—'}</span>
                      <span className="w-20 text-right text-sm font-semibold"><Thermometer size={14} className="mr-0.5 inline text-ink-faint" aria-hidden />{n(Math.round(d.minC))}–{n(Math.round(d.maxC))}°</span>
                    </div>
                  );
                })}
              </Card>
            </section>
            <div className="grid grid-cols-2 gap-3">
              <Card className="p-4"><p className="text-xs text-ink-muted">{t('wx.rain7past')}</p><p className="text-xl font-bold">{state.data.past7dRainMm != null ? `${n(state.data.past7dRainMm)} mm` : '—'}</p></Card>
              <Card className="p-4"><p className="text-xs text-ink-muted">{t('wx.rain7next')}</p><p className="text-xl font-bold">{n(Math.round(state.data.daily.reduce((s, d) => s + (d.rainMm ?? 0), 0) * 10) / 10)} mm</p></Card>
            </div>
            <Notice tone="info">{t('wx.adviceNote')}</Notice>
          </>
        )}
      </Page>
    </>
  );
}

/** Weather route: live for signed-in farmers, the labelled demo page otherwise. */
export function useWeatherIsLive() {
  return useAuth().status === 'signedIn';
}
