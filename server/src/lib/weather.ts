// Weather: a provider interface, an Open-Meteo adapter, a small cache, and rule-based field guidance.
// Nothing here is ever invented: with no provider configured the API answers 503 and the app says so.

export interface WeatherData {
  source: string;            // shown to the farmer, e.g. "Open-Meteo"
  sourceUrl: string;
  fetchedAt: string;         // ISO time the provider was called
  timezone: string;
  current: { time: string; tempC: number; feelsC: number | null; humidity: number | null; precipMm: number | null; windKmh: number | null; code: number | null };
  hourly: { time: string; tempC: number; rainProb: number | null; precipMm: number | null }[]; // next 24 h
  daily: { date: string; code: number | null; maxC: number; minC: number; rainMm: number | null; rainProb: number | null; windMaxKmh: number | null }[]; // today + 6
  past7dRainMm: number | null;
}

export interface WeatherProvider {
  readonly name: string;
  forecast(lat: number, lng: number): Promise<WeatherData>;
}

type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/**
 * Open-Meteo (https://open-meteo.com). Free for non-commercial use; commercial deployments need an API key,
 * which switches to the customer host. Parameter names per https://open-meteo.com/en/docs.
 */
export class OpenMeteoProvider implements WeatherProvider {
  readonly name = 'Open-Meteo';
  constructor(private fetchImpl: FetchLike = fetch as unknown as FetchLike, private apiKey?: string, private timezone = 'Asia/Phnom_Penh', private baseUrl?: string) {}

  buildUrl(lat: number, lng: number): string {
    // baseUrl: a self-hosted Open-Meteo instance (https://github.com/open-meteo/open-meteo).
    const host = this.baseUrl ?? (this.apiKey ? 'https://customer-api.open-meteo.com' : 'https://api.open-meteo.com');
    const p = new URLSearchParams({
      latitude: lat.toFixed(3),
      longitude: lng.toFixed(3),
      current: 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m',
      hourly: 'temperature_2m,precipitation_probability,precipitation',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max',
      past_days: '7',
      forecast_days: '7',
      timezone: this.timezone,
      wind_speed_unit: 'kmh',
    });
    if (this.apiKey) p.set('apikey', this.apiKey);
    return `${host}/v1/forecast?${p.toString()}`;
  }

  async forecast(lat: number, lng: number): Promise<WeatherData> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await this.fetchImpl(this.buildUrl(lat, lng), { signal: ctrl.signal });
      if (!res.ok) throw new Error(`open-meteo ${res.status}`);
      return parseOpenMeteo(await res.json(), new Date());
    } finally {
      clearTimeout(timer);
    }
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function parseOpenMeteo(raw: any, now: Date): WeatherData {
  const c = raw?.current, h = raw?.hourly, d = raw?.daily;
  if (!c || !h?.time || !d?.time) throw new Error('unexpected weather response');
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

  // Daily arrays hold 7 past days then 7 forecast days. Split on the local date of `current.time`.
  const today = String(c.time).slice(0, 10);
  const dailyRows = (d.time as string[]).map((date, i) => ({
    date, code: num(d.weather_code?.[i]), maxC: d.temperature_2m_max?.[i], minC: d.temperature_2m_min?.[i],
    rainMm: num(d.precipitation_sum?.[i]), rainProb: num(d.precipitation_probability_max?.[i]), windMaxKmh: num(d.wind_speed_10m_max?.[i]),
  }));
  const past = dailyRows.filter((r) => r.date < today);
  const pastRain = past.map((r) => r.rainMm).filter((v): v is number => v != null);

  const startIdx = Math.max(0, (h.time as string[]).findIndex((t) => t >= String(c.time).slice(0, 13)));
  const hourly = (h.time as string[]).slice(startIdx, startIdx + 24).map((time, k) => ({
    time, tempC: h.temperature_2m?.[startIdx + k], rainProb: num(h.precipitation_probability?.[startIdx + k]), precipMm: num(h.precipitation?.[startIdx + k]),
  }));

  return {
    source: 'Open-Meteo',
    sourceUrl: 'https://open-meteo.com/',
    fetchedAt: now.toISOString(),
    timezone: raw.timezone ?? 'Asia/Phnom_Penh',
    current: {
      time: c.time, tempC: c.temperature_2m, feelsC: num(c.apparent_temperature), humidity: num(c.relative_humidity_2m),
      precipMm: num(c.precipitation), windKmh: num(c.wind_speed_10m), code: num(c.weather_code),
    },
    hourly,
    daily: dailyRows.filter((r) => r.date >= today).slice(0, 7),
    past7dRainMm: pastRain.length ? Math.round(pastRain.reduce((a, b) => a + b, 0) * 10) / 10 : null,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** In-memory cache keyed by ~1 km grid cell. One process is enough for now; use Redis when running several. */
export class CachedWeather implements WeatherProvider {
  private cache = new Map<string, { at: number; data: WeatherData }>();
  constructor(private inner: WeatherProvider, private ttlMs = 30 * 60_000, private now = () => Date.now()) {}
  get name() { return this.inner.name; }
  async forecast(lat: number, lng: number): Promise<WeatherData> {
    const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < this.ttlMs) return hit.data;
    const data = await this.inner.forecast(lat, lng);
    this.cache.set(key, { at: this.now(), data });
    if (this.cache.size > 500) this.cache.delete(this.cache.keys().next().value!);
    return data;
  }
}

/**
 * General field-work guidance derived from the forecast. These are widely accepted good practices,
 * labelled in the app as general guidance — not official warnings and not crop-specific advice.
 */
export type AdviceCode = 'rain_no_spray' | 'wind_no_spray' | 'heat' | 'heavy_rain' | 'dry_spell';
export function fieldAdvice(w: WeatherData): AdviceCode[] {
  const out: AdviceCode[] = [];
  const next6 = w.hourly.slice(0, 6);
  const today = w.daily[0];
  if (next6.some((x) => (x.rainProb ?? 0) >= 60) || (today?.rainProb ?? 0) >= 70) out.push('rain_no_spray');
  if ((w.current.windKmh ?? 0) >= 15) out.push('wind_no_spray');
  if (w.daily.slice(0, 2).some((x) => x.maxC >= 35)) out.push('heat');
  if (w.daily.some((x) => (x.rainMm ?? 0) >= 50)) out.push('heavy_rain');
  const nextWeekRain = w.daily.reduce((s, x) => s + (x.rainMm ?? 0), 0);
  if (w.past7dRainMm != null && w.past7dRainMm < 5 && nextWeekRain < 5) out.push('dry_spell');
  return out;
}

/** Approximate coordinates of each provincial town, used only when the farm has no GPS location. */
export const PROVINCE_CENTROIDS: Record<string, [number, number]> = {
  PP: [11.556, 104.928], BMC: [13.585, 102.973], BTB: [13.095, 103.202], KCM: [11.993, 105.464], KCH: [12.250, 104.666],
  KSP: [11.453, 104.520], KTM: [12.711, 104.889], KPT: [10.610, 104.181], KDL: [11.483, 104.947], KEP: [10.483, 104.317],
  KKG: [11.617, 102.983], KRT: [12.488, 106.019], MDK: [12.455, 107.188], OMC: [14.182, 103.518], PLN: [12.849, 102.609],
  PSH: [10.627, 103.522], PVH: [13.808, 104.981], PVG: [11.484, 105.325], PST: [12.539, 103.919], RTK: [13.739, 106.987],
  SRP: [13.362, 103.860], STG: [13.526, 105.969], SVR: [11.088, 105.800], TKO: [10.990, 104.785], TBK: [11.906, 105.660],
};
