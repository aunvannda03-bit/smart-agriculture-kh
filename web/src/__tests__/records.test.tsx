import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nProvider';
import { AuthProvider } from '../lib/auth';
import { AppStateProvider } from '../lib/AppState';
import type { Me } from '../lib/api';
import { AppRoutes } from '../App';

const me: Me = {
  user: { id: 'u1', phone: null, email: 'a@gmail.com', displayName: 'Chan Sopheap', lang: 'en', role: 'farmer', isDemo: false, createdAt: '' },
  profile: { provinceCode: 'BTB', district: null, commune: null, village: null, landAreaHa: 1.2, soilType: null, waterSources: [], farmingTypes: ['rice'], latitude: null, longitude: null },
  consents: { terms_privacy: { granted: true, version: 'v', at: '2026-12-01T00:00:00Z' }, ai_personalization: null, location: null },
  permissions: ['self:read', 'self:write'],
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

function renderAt(path: string, routes: Record<string, (body: any) => unknown>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url.replace(/^.*\/api\/v1/, '').split('?')[0]}`;
    const h = routes[key];
    return h ? json(h(init?.body ? JSON.parse(init.body as string) : undefined)) : json({ error: 'not_found' }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  render(
    <I18nProvider initialLang="en"><AuthProvider initial={{ status: 'signedIn', me }}><AppStateProvider>
      <MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>
    </AppStateProvider></AuthProvider></I18nProvider>,
  );
  return fetchMock;
}
afterEach(() => vi.unstubAllGlobals());

describe('farm records and finance', () => {
  it('adds a crop and shows it in the list', async () => {
    let cycles: unknown[] = [];
    const fetchMock = renderAt('/farm?tab=crops', {
      'GET /me/tasks': () => ({ tasks: [] }),
      'GET /me/crop-cycles': () => ({ cycles }),
      'POST /me/crop-cycles': (b) => { const c = { id: 'c1', plotId: null, variety: null, harvestedOn: null, yieldKg: null, notes: null, expectedHarvestOn: null, ...b }; cycles = [c]; return { cycle: c }; },
    });
    expect(await screen.findByText('No crops recorded yet')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Add crop' })[0]);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Crop'), { target: { value: 'Rice' } });
    fireEvent.change(within(dialog).getByLabelText(/Area \(ha\)/), { target: { value: '1,2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Rice')).toBeInTheDocument();
    const post = fetchMock.mock.calls.find(([u, i]) => String(u).endsWith('/crop-cycles') && i?.method === 'POST')!;
    expect(JSON.parse(post[1]!.body as string)).toMatchObject({ crop: 'Rice', areaHa: 1.2, status: 'growing' });
  });

  it('shows profit per currency and keeps riel and dollars separate', async () => {
    renderAt('/finance', {
      'GET /me/tasks': () => ({ tasks: [] }),
      'GET /me/crop-cycles': () => ({ cycles: [] }),
      'GET /me/finance/summary': () => ({ totals: { KHR: { income: 4830000, expense: 750000, profit: 4080000 }, USD: { income: 0, expense: 12.5, profit: -12.5 } }, byCategory: [{ currency: 'KHR', kind: 'expense', category: 'fertilizer', total: 450000, count: 1 }] }),
      'GET /me/transactions': () => ({ transactions: [{ id: 't1', kind: 'expense', category: 'fertilizer', amount: 450000, currency: 'KHR', occurredOn: '2026-11-10', cropCycleId: null, animalGroupId: null, note: null }] }),
    });
    expect(await screen.findByText('4,080,000 ៛')).toBeInTheDocument();
    expect(screen.getAllByText('$12.50')).toHaveLength(2); // expense and loss
    expect(screen.getByText(/we do not convert currencies/)).toBeInTheDocument();
  });

  it('asks demo users to sign in before recording finance', () => {
    render(
      <I18nProvider initialLang="en"><AuthProvider initial={{ status: 'demo' }}><AppStateProvider>
        <MemoryRouter initialEntries={['/finance']}><AppRoutes /></MemoryRouter>
      </AppStateProvider></AuthProvider></I18nProvider>,
    );
    expect(screen.getByText('Sign in to record your farm income and expenses.')).toBeInTheDocument();
  });

  it('calculates fertilizer and shows the formula and warning', async () => {
    renderAt('/calculators?c=fert', { 'GET /me/tasks': () => ({ tasks: [] }) });
    fireEvent.change(screen.getByLabelText('Area (ha)'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Nutrient target (kg/ha)'), { target: { value: '60' } });
    fireEvent.change(screen.getByLabelText('Nutrient in product (%)'), { target: { value: '46' } });
    await waitFor(() => expect(screen.getByText('130.4 kg of product')).toBeInTheDocument());
    expect(screen.getByText(/Do not exceed it/)).toBeInTheDocument();
  });

  it('does not carry the crop link over to the next entry', async () => {
    const posts: any[] = [];
    renderAt('/finance', {
      'GET /me/tasks': () => ({ tasks: [] }),
      'GET /me/crop-cycles': () => ({ cycles: [{ id: 'c1', plotId: null, crop: 'Rice', variety: null, areaHa: 1, status: 'growing', plantedOn: null, expectedHarvestOn: null, harvestedOn: null, yieldKg: null, notes: null }] }),
      'GET /me/finance/summary': () => ({ totals: {}, byCategory: [] }),
      'GET /me/transactions': () => ({ transactions: [] }),
      'POST /me/transactions': (b) => { posts.push(b); return { transaction: { id: String(posts.length), ...b } }; },
    });
    for (const [amount, link] of [['300000', 'c1'], ['600000', null]] as const) {
      fireEvent.click((await screen.findAllByRole('button', { name: 'Add income or expense' }))[0]);
      const d = screen.getByRole('dialog');
      fireEvent.change(within(d).getByLabelText('Amount'), { target: { value: amount } });
      if (link) fireEvent.change(within(d).getByLabelText(/For crop/), { target: { value: link } });
      fireEvent.click(within(d).getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    }
    expect(posts[0].cropCycleId).toBe('c1');
    expect(posts[1].cropCycleId).toBeNull();
  });
});
