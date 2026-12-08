import { afterEach, describe, expect, it } from 'vitest';
import { CachedWeather, fieldAdvice, OpenMeteoProvider, parseOpenMeteo, type WeatherData, type WeatherProvider } from '../src/lib/weather';
import { ecClass, interpretSoil, phClass } from '../src/lib/soil';
import { nextOccurrence } from '../src/modules/me/routes';
import { createTestApp, signIn, type Session, type TestCtx } from './helpers';

/** A response shaped like Open-Meteo's documented JSON: 7 past + 7 forecast days, hourly series. */
function fixture(opts: { pastRain?: number; nextRain?: number[]; rainProbNow?: number; wind?: number; max?: number } = {}) {
  const days: string[] = [];
  for (let i = -7; i < 7; i++) {
    const d = new Date(Date.UTC(2026, 11, 8 + i));
    days.push(d.toISOString().slice(0, 10));
  }
  const hours: string[] = [];
  for (const d of days) for (let h = 0; h < 24; h++) hours.push(`${d}T${String(h).padStart(2, '0')}:00`);
  const nextRain = opts.nextRain ?? [0, 0, 2, 0, 0, 0, 0];
  return {
    latitude: 10.99, longitude: 104.79, timezone: 'Asia/Phnom_Penh',
    current: { time: '2026-12-08T09:45', interval: 900, temperature_2m: 29.4, relative_humidity_2m: 64, apparent_temperature: 32.1, precipitation: 0, weather_code: 1, wind_speed_10m: opts.wind ?? 8.3 },
    hourly: {
      time: hours,
      temperature_2m: hours.map((_, i) => 24 + (i % 24) / 3),
      precipitation_probability: hours.map((t) => (t.startsWith('2026-12-08T1') ? opts.rainProbNow ?? 10 : 5)),
      precipitation: hours.map(() => 0),
    },
    daily: {
      time: days,
      weather_code: days.map(() => 2),
      temperature_2m_max: days.map(() => opts.max ?? 32),
      temperature_2m_min: days.map(() => 23),
      precipitation_sum: days.map((_, i) => (i < 7 ? (opts.pastRain ?? 14) / 7 : nextRain[i - 7])),
      precipitation_probability_max: days.map(() => 20),
      wind_speed_10m_max: days.map(() => 14),
    },
  };
}

describe('Open-Meteo adapter', () => {
  it('builds the documented request with Cambodia time zone, and switches host when a key is set', () => {
    const free = new URL(new OpenMeteoProvider(fetch as never).buildUrl(10.99, 104.785));
    expect(free.host).toBe('api.open-meteo.com');
    expect(free.searchParams.get('timezone')).toBe('Asia/Phnom_Penh');
    expect(free.searchParams.get('past_days')).toBe('7');
    expect(free.searchParams.get('daily')).toContain('precipitation_probability_max');
    expect(free.searchParams.get('apikey')).toBeNull();
    const paid = new URL(new OpenMeteoProvider(fetch as never, 'KEY').buildUrl(10.99, 104.785));
    expect(paid.host).toBe('customer-api.open-meteo.com');
    expect(paid.searchParams.get('apikey')).toBe('KEY');
    expect(new URL(new OpenMeteoProvider(fetch as never, undefined, 'Asia/Phnom_Penh', 'http://meteo.internal:8080').buildUrl(11, 104)).host).toBe('meteo.internal:8080');
  });

  it('parses current, next 24 hours, 7 days and past-week rainfall', () => {
    const w = parseOpenMeteo(fixture({ pastRain: 14 }), new Date('2026-12-08T02:50:00Z'));
    expect(w.current).toMatchObject({ tempC: 29.4, feelsC: 32.1, humidity: 64, windKmh: 8.3 });
    expect(w.hourly).toHaveLength(24);
    expect(w.hourly[0].time).toBe('2026-12-08T09:00');
    expect(w.daily).toHaveLength(7);
    expect(w.daily[0].date).toBe('2026-12-08');
    expect(w.past7dRainMm).toBe(14);
    expect(w.source).toBe('Open-Meteo');
  });

  it('rejects malformed responses instead of guessing', () => {
    expect(() => parseOpenMeteo({ current: {} }, new Date())).toThrow();
  });

  it('caches per location for 30 minutes', async () => {
    let calls = 0;
    let now = 0;
    const inner: WeatherProvider = { name: 'x', forecast: async () => { calls++; return parseOpenMeteo(fixture(), new Date()); } };
    const cached = new CachedWeather(inner, 30 * 60_000, () => now);
    await cached.forecast(11.001, 104.9); await cached.forecast(11.004, 104.9);
    expect(calls).toBe(1);
    now = 31 * 60_000;
    await cached.forecast(11.0, 104.9);
    expect(calls).toBe(2);
  });
});

describe('field guidance from the forecast', () => {
  const w = (o: Parameters<typeof fixture>[0]) => parseOpenMeteo(fixture(o), new Date());
  it('says nothing special on a calm, normal day', () => expect(fieldAdvice(w({}))).toEqual([]));
  it('warns against spraying before rain or in wind', () => {
    expect(fieldAdvice(w({ rainProbNow: 80 }))).toContain('rain_no_spray');
    expect(fieldAdvice(w({ wind: 22 }))).toContain('wind_no_spray');
  });
  it('flags heat, heavy rain and dry spells', () => {
    expect(fieldAdvice(w({ max: 37 }))).toContain('heat');
    expect(fieldAdvice(w({ nextRain: [0, 0, 65, 0, 0, 0, 0] }))).toContain('heavy_rain');
    expect(fieldAdvice(w({ pastRain: 1, nextRain: [0, 0, 0, 1, 0, 0, 0] }))).toContain('dry_spell');
  });
});

describe('soil interpretation', () => {
  it('uses the standard pH classes', () => {
    expect(phClass(4.2)).toBe('extremely_acid');
    expect(phClass(4.8)).toBe('very_strongly_acid');
    expect(phClass(5.3)).toBe('strongly_acid');
    expect(phClass(5.8)).toBe('moderately_acid');
    expect(phClass(6.3)).toBe('slightly_acid');
    expect(phClass(7.0)).toBe('neutral');
    expect(phClass(7.6)).toBe('slightly_alkaline');
    expect(phClass(8.2)).toBe('moderately_alkaline');
    expect(phClass(8.8)).toBe('strongly_alkaline');
    expect(phClass(9.5)).toBe('very_strongly_alkaline');
    expect(phClass(null)).toBeNull();
  });
  it('classifies salinity only for saturated-paste EC', () => {
    expect(ecClass(1.2, 'saturated_paste')).toBe('non_saline');
    expect(ecClass(3, 'saturated_paste')).toBe('slightly_elevated');
    expect(ecClass(6, 'saturated_paste')).toBe('saline');
    expect(ecClass(6, '1:5')).toBeNull();
    expect(interpretSoil({ ph: 5.2, ecDsM: 0.8, ecMethod: '1:5' })).toMatchObject({ lowNutrientAvailability: true, ecNotClassified: true });
  });
});

describe('repeating tasks', () => {
  it('computes the next date across month and year ends', () => {
    expect(nextOccurrence('2026-12-31', 'daily')).toBe('2027-01-01');
    expect(nextOccurrence('2026-02-25', 'weekly')).toBe('2026-03-04');
  });
});

/* ---------------- API ---------------- */
let ctx: TestCtx;
afterEach(async () => { await ctx?.close(); });
const call = (s: Session, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, payload?: unknown) =>
  ctx.app.inject({ method, url: `/api/v1/me${path}`, headers: s.auth, ...(payload !== undefined ? { payload: payload as object } : {}) });
const onboard = (s: Session, provinceCode = 'TKO') => call(s, 'POST', '/onboarding', { displayName: 'Dara', provinceCode, acceptTerms: true, aiPersonalization: false });

describe('weather API', () => {
  const recording = () => {
    const seen: [number, number][] = [];
    const p: WeatherProvider = { name: 'Open-Meteo', forecast: async (lat, lng) => { seen.push([lat, lng]); return parseOpenMeteo(fixture(), new Date()) as WeatherData; } };
    return { p, seen };
  };

  it('says clearly when no provider is configured', async () => {
    ctx = await createTestApp();
    const s = await signIn(ctx, '012345678');
    await onboard(s);
    const r = await call(s, 'GET', '/weather');
    expect(r.statusCode).toBe(503);
    expect(r.json().error).toBe('weather_not_configured');
  });

  it('uses the province town without GPS, and the farm GPS only with location consent', async () => {
    const { p, seen } = recording();
    ctx = await createTestApp({ weather: p });
    const s = await signIn(ctx, '012345678');
    await onboard(s, 'TKO');
    const byProvince = (await call(s, 'GET', '/weather')).json();
    expect(byProvince.location.basis).toBe('province');
    expect(seen[0]).toEqual([10.99, 104.785]);
    expect(byProvince).toHaveProperty('fetchedAt');
    expect(byProvince.source).toBe('Open-Meteo');
    await call(s, 'POST', '/consents', { type: 'location', granted: true });
    await call(s, 'PUT', '/profile', { provinceCode: 'TKO', latitude: 11.1, longitude: 104.7 });
    expect((await call(s, 'GET', '/weather')).json().location.basis).toBe('farm_gps');
    expect(seen[1]).toEqual([11.1, 104.7]);
  });

  it('reports a provider outage instead of showing stale or invented data', async () => {
    ctx = await createTestApp({ weather: { name: 'x', forecast: async () => { throw new Error('timeout'); } } });
    const s = await signIn(ctx, '012345678');
    await onboard(s);
    const r = await call(s, 'GET', '/weather');
    expect(r.statusCode).toBe(502);
    expect(r.json().error).toBe('weather_unavailable');
  });

  it('asks for a province first', async () => {
    ctx = await createTestApp({ weather: recording().p });
    const s = await signIn(ctx, '012345678');
    expect((await call(s, 'GET', '/weather')).json().error).toBe('location_required');
  });
});

describe('tasks, water and soil API', () => {
  it('schedules the next copy when a repeating task is completed', async () => {
    ctx = await createTestApp();
    const s = await signIn(ctx, '012345678');
    expect((await call(s, 'POST', '/tasks', { title: 'Feed chickens', recurrence: 'daily' })).statusCode).toBe(400); // needs a date
    const t = (await call(s, 'POST', '/tasks', { title: 'Feed chickens', recurrence: 'daily', dueDate: '2026-12-08', dueTime: '07:00', category: 'livestock' })).json().task;
    const done = (await call(s, 'PATCH', `/tasks/${t.id}`, { done: true })).json();
    expect(done.next).toMatchObject({ title: 'Feed chickens', dueDate: '2026-12-09', recurrence: 'daily', done: false });
    expect(done.task.recurrence).toBe('none');
    const range = (await call(s, 'GET', '/tasks?from=2026-12-09&to=2026-12-09')).json().tasks;
    expect(range).toHaveLength(1);
  });

  it('estimates irrigation volume only from a pump with a known flow', async () => {
    ctx = await createTestApp();
    const s = await signIn(ctx, '012345678');
    const pump = (await call(s, 'POST', '/irrigation-equipment', { type: 'pump', name: 'Diesel pump', flowM3PerHour: 25, power: 'diesel 7 HP' })).json().equipment;
    const pond = (await call(s, 'POST', '/water-sources', { type: 'pond', name: 'Pond 1', capacityM3: 800 })).json().source;
    const est = (await call(s, 'POST', '/irrigation-logs', { irrigatedOn: '2026-12-07', equipmentId: pump.id, sourceId: pond.id, hours: 3 })).json().log;
    expect(est).toMatchObject({ volumeM3: 75, volumeEstimated: true });
    const noFlow = (await call(s, 'POST', '/irrigation-logs', { irrigatedOn: '2026-12-07', hours: 2 })).json().log;
    expect(noFlow).toMatchObject({ volumeM3: null, volumeEstimated: false });
    const list = (await call(s, 'GET', '/irrigation-logs')).json();
    expect(list.last30Days).toMatchObject({ volumeM3: 75, hours: 5, count: 2 });
  });

  it("rejects links to another farmer's pump", async () => {
    ctx = await createTestApp();
    const a = await signIn(ctx, '012345678');
    const b = await signIn(ctx, '097 123 4567');
    const pumpB = (await call(b, 'POST', '/irrigation-equipment', { type: 'pump', name: 'B pump', flowM3PerHour: 10 })).json().equipment;
    expect((await call(a, 'POST', '/irrigation-logs', { irrigatedOn: '2026-12-07', equipmentId: pumpB.id, hours: 1 })).json().error).toBe('invalid_reference');
  });

  it('stores soil results as reported and adds the standard interpretation', async () => {
    ctx = await createTestApp();
    const s = await signIn(ctx, '012345678');
    const r = await call(s, 'POST', '/soil-tests', { sampledOn: '2026-11-20', lab: 'CARDI', ph: 5.2, phMethod: 'water 1:1', ecDsM: 0.4, ecMethod: '1:5', nitrogen: '0.08 %', phosphorus: '6 mg/kg (Olsen)', potassium: '0.12 cmol/kg', organicMatterPct: 1.1, texture: 'sandy loam' });
    expect(r.statusCode).toBe(201);
    expect(r.json().test).toMatchObject({ phosphorus: '6 mg/kg (Olsen)', interpretation: { phClass: 'strongly_acid', lowNutrientAvailability: true, ecClass: null, ecNotClassified: true } });
    expect((await call(s, 'POST', '/soil-tests', { sampledOn: '2026-11-20', ph: 15 })).statusCode).toBe(400);
  });
});
