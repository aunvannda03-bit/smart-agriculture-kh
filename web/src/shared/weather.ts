// Weather helpers shared with the server (server/src/lib/weather.ts): Open-Meteo request and parsing,
// rule-based field guidance and province centroids. Used directly by the app in Firebase mode.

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

/** Open-Meteo forecast URL (free for non-commercial use, https://open-meteo.com/en/docs). */
export function openMeteoUrl(lat: number, lng: number, timezone = 'Asia/Phnom_Penh'): string {
  const p = new URLSearchParams({
    latitude: lat.toFixed(3),
    longitude: lng.toFixed(3),
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m',
    hourly: 'temperature_2m,precipitation_probability,precipitation',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max',
    past_days: '7',
    forecast_days: '7',
    timezone,
    wind_speed_unit: 'kmh',
  });
  return `https://api.open-meteo.com/v1/forecast?${p.toString()}`;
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

/** Rain coming up, read from the forecast: within the next hours, tomorrow, and over the next 3 days. */
export interface RainOutlook {
  soon: { time: string; prob: number | null; mm: number | null } | null; // first rainy hour in the next 6 h
  today: { prob: number | null; mm: number | null } | null;              // later today (when not "soon")
  tomorrow: { date: string; prob: number | null; mm: number | null } | null;
  next3: { date: string; prob: number | null; mm: number | null }[];      // rainy days among the next 3
}
const rainyHour = (h: { rainProb: number | null; precipMm: number | null }) => (h.rainProb ?? 0) >= 60 || (h.precipMm ?? 0) >= 1;
const rainyDay = (d: { rainProb: number | null; rainMm: number | null }) => (d.rainProb ?? 0) >= 60 || (d.rainMm ?? 0) >= 3;
export function rainOutlook(w: Pick<WeatherData, 'hourly' | 'daily'>): RainOutlook {
  const s = w.hourly.slice(0, 6).find(rainyHour);
  const t0 = w.daily[0];
  const t1 = w.daily[1];
  return {
    soon: s ? { time: s.time, prob: s.rainProb, mm: s.precipMm } : null,
    today: !s && t0 && rainyDay(t0) && w.hourly.slice(0, 24).some((h) => h.time.slice(0, 10) === t0.date && rainyHour(h)) ? { prob: t0.rainProb, mm: t0.rainMm } : null,
    tomorrow: t1 && rainyDay(t1) ? { date: t1.date, prob: t1.rainProb, mm: t1.rainMm } : null,
    next3: w.daily.slice(1, 4).filter(rainyDay).map((d) => ({ date: d.date, prob: d.rainProb, mm: d.rainMm })),
  };
}

/** What the forecast means for farm work today, tomorrow and over the next days (rules, no guessing). */
export type AdviceKind = 'rain' | 'wind' | 'hot' | 'good';
export interface DayAdvice { date: string; kind: AdviceKind; maxC: number | null; rainProb: number | null }
export function dayAdvice(d: WeatherData['daily'][number]): DayAdvice {
  const kind: AdviceKind = (d.rainProb ?? 0) >= 60 || (d.rainMm ?? 0) >= 3 ? 'rain' : (d.windMaxKmh ?? 0) >= 25 ? 'wind' : (d.maxC ?? 0) >= 36 ? 'hot' : 'good';
  return { date: d.date, kind, maxC: d.maxC, rainProb: d.rainProb };
}
export function farmAdvice(w: Pick<WeatherData, 'daily'>): { today: DayAdvice | null; tomorrow: DayAdvice | null; week: DayAdvice[] } {
  const days = w.daily.map(dayAdvice);
  return { today: days[0] ?? null, tomorrow: days[1] ?? null, week: days.slice(2, 7) };
}
