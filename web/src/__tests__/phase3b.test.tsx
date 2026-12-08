import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nProvider';
import { AuthProvider } from '../lib/auth';
import { AppStateProvider } from '../lib/AppState';
import type { Me } from '../lib/api';
import { AppRoutes } from '../App';
import { monthCells } from '../features/calendar/CalendarPage';
import { condition, seasonKey } from '../features/weather/weather';

const me: Me = {
  user: { id: 'u1', phone: '+85512345678', email: null, displayName: 'Dara', lang: 'en', role: 'farmer', isDemo: false, createdAt: '' },
  profile: { provinceCode: 'TKO', district: null, commune: null, village: null, landAreaHa: 1, soilType: null, waterSources: [], farmingTypes: [], latitude: null, longitude: null },
  consents: { terms_privacy: { granted: true, version: 'v', at: '2026-12-01T00:00:00Z' }, ai_personalization: null, location: null },
  permissions: ['self:read', 'self:write'],
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
const today = new Date().toLocaleDateString('en-CA');
const weather = {
  source: 'Open-Meteo', sourceUrl: 'https://open-meteo.com/', fetchedAt: new Date().toISOString(),
  current: { time: `${today}T09:45`, tempC: 29.4, feelsC: 32.1, humidity: 64, precipMm: 0, windKmh: 21, code: 61 },
  hourly: Array.from({ length: 24 }, (_, i) => ({ time: `${today}T${String(i).padStart(2, '0')}:00`, tempC: 27, rainProb: 70, precipMm: 0 })),
  daily: Array.from({ length: 7 }, (_, i) => ({ date: today, code: 61, maxC: 32, minC: 23, rainMm: 4 + i, rainProb: 70, windMaxKmh: 20 })),
  past7dRainMm: 12.5, location: { basis: 'province', provinceCode: 'TKO' }, advice: ['rain_no_spray', 'wind_no_spray'],
};

function renderAt(path: string, routes: Record<string, (b: any) => [number, unknown] | unknown>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url.replace(/^.*\/api\/v1/, '').split('?')[0]}`;
    const h = routes[key];
    if (!h) return json({ error: 'not_found' }, 404);
    const out = h(init?.body ? JSON.parse(init.body as string) : undefined);
    return Array.isArray(out) && typeof out[0] === 'number' ? json(out[1], out[0]) : json(out);
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<I18nProvider initialLang="en"><AuthProvider initial={{ status: 'signedIn', me }}><AppStateProvider>
    <MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter></AppStateProvider></AuthProvider></I18nProvider>);
  return fetchMock;
}
afterEach(() => vi.unstubAllGlobals());

describe('weather', () => {
  it('shows no numbers at all when the provider is not connected', async () => {
    renderAt('/', { 'GET /me/tasks': () => ({ tasks: [] }), 'GET /me/weather': () => [503, { error: 'weather_not_configured' }] });
    expect(await screen.findByText('Weather forecast not connected')).toBeInTheDocument();
    expect(screen.queryByText(/°/)).not.toBeInTheDocument();
  });

  it('shows the live forecast with its source, location basis and guidance', async () => {
    renderAt('/', { 'GET /me/tasks': () => ({ tasks: [] }), 'GET /me/weather': () => weather });
    expect(await screen.findByText('29°')).toBeInTheDocument();
    expect(screen.getByText(/Source: Open-Meteo/)).toBeInTheDocument();
    expect(screen.getByText(/Location: Takeo \(provincial town\)/)).toBeInTheDocument();
    expect(screen.getByText(/postpone spraying/)).toBeInTheDocument();
    expect(screen.getByText(/the spray can drift/)).toBeInTheDocument();
  });

  it('maps weather codes and Cambodian seasons', () => {
    expect(condition(0).key).toBe('wxc.clear');
    expect(condition(63).key).toBe('wxc.rain');
    expect(condition(95).key).toBe('wxc.storm');
    expect(seasonKey(new Date(2026, 6, 1))).toBe('season.wet');
    expect(seasonKey(new Date(2026, 11, 8))).toBe('season.dry');
  });
});

describe('calendar and reminders', () => {
  it('builds month grids that start on the right weekday', () => {
    const dec = monthCells(2026, 11); // 1 Dec 2026 is a Tuesday
    expect(dec.slice(0, 3)).toEqual([null, null, '2026-12-01']);
    expect(dec.filter(Boolean)).toHaveLength(31);
    expect(dec.length % 7).toBe(0);
  });

  it('reminds about overdue tasks on Home', async () => {
    renderAt('/', {
      'GET /me/tasks': () => ({ tasks: [{ id: 't1', title: 'Spray check', category: 'crop', dueDate: '2026-01-02', dueTime: null, recurrence: 'none', cropCycleId: null, done: false }] }),
      'GET /me/weather': () => [503, { error: 'weather_not_configured' }],
    });
    expect(await screen.findByText('1 task(s) overdue from earlier days')).toBeInTheDocument();
  });

  it('adds a repeating task and shows the next copy after completing it', async () => {
    let tasks: any[] = [];
    renderAt('/calendar', {
      'GET /me/tasks': () => ({ tasks }),
      'GET /me/crop-cycles': () => ({ cycles: [] }),
      'POST /me/tasks': (b) => { const t = { id: 't1', cropCycleId: null, done: false, ...b }; tasks = [t]; return { task: t }; },
      'PATCH /me/tasks/t1': () => { const next = { ...tasks[0], id: 't2', dueDate: '2099-01-01' }; tasks = [{ ...tasks[0], done: true, recurrence: 'none' }, next]; return { task: tasks[0], next }; },
    });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Add task' }))[0]);
    const d = screen.getByRole('dialog');
    fireEvent.change(within(d).getByLabelText('Task'), { target: { value: 'Feed chickens' } });
    fireEvent.change(within(d).getByLabelText('Repeat'), { target: { value: 'daily' } });
    expect(within(d).getByText(/the next one is created automatically/)).toBeInTheDocument();
    fireEvent.click(within(d).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Feed chickens')).toBeInTheDocument();
    expect(screen.getByText('Every day')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /Feed chickens/ }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /Feed chickens/ })).toHaveAttribute('aria-checked', 'true'));
  });
});

describe('soil', () => {
  it('shows the pH class and leaves N-P-K uninterpreted', async () => {
    renderAt('/soil', {
      'GET /me/tasks': () => ({ tasks: [] }),
      'GET /me/soil-tests': () => ({ tests: [{ id: 's1', sampledOn: '2026-11-20', lab: 'CARDI', ph: 5.2, phMethod: 'water 1:1', ecDsM: 0.4, ecMethod: '1:5', nitrogen: '0.08 %', phosphorus: '6 mg/kg (Olsen)', potassium: null, organicMatterPct: 1.1, texture: 'sandy loam', notes: null,
        interpretation: { phClass: 'strongly_acid', lowNutrientAvailability: true, ecClass: null, ecNotClassified: true } }] }),
    });
    expect(await screen.findByText('Strongly acid')).toBeInTheDocument();
    expect(screen.getByText(/calcium, magnesium and phosphorus are generally less available/)).toBeInTheDocument();
    expect(screen.getByText(/cannot be compared with the standard classes/)).toBeInTheDocument();
    expect(screen.getByText('6 mg/kg (Olsen)')).toBeInTheDocument();
    expect(screen.getByText(/A photo cannot measure soil chemistry/)).toBeInTheDocument();
  });
});
