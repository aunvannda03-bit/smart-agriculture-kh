import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nProvider';
import { AuthProvider } from '../lib/auth';
import { AppStateProvider } from '../lib/AppState';
import type { Me } from '../lib/api';
import { AppRoutes } from '../App';
import { offlineDocs } from '../features/library/LibraryPages';

const me = (permissions = ['self:read', 'self:write'], id = 'u1'): Me => ({
  user: { id, phone: '+85512345678', email: null, displayName: 'Dara', lang: 'en', role: 'farmer', isDemo: false, createdAt: '' },
  profile: { provinceCode: 'TKO', district: null, commune: null, village: null, landAreaHa: 1, soilType: null, waterSources: [], farmingTypes: [], latitude: null, longitude: null },
  consents: { terms_privacy: { granted: true, version: 'v', at: '2026-12-01T00:00:00Z' }, ai_personalization: null, location: null },
  permissions,
});
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
function renderAt(path: string, routes: Record<string, (b: any) => unknown>, who: Me | null = me()) {
  const calls: { key: string; body: any }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url.replace(/^.*\/api\/v1/, '').split('?')[0]}`;
    const body = init?.body ? JSON.parse(init.body as string) : undefined;
    calls.push({ key, body });
    const h = routes[key];
    return h ? json(h(body)) : key === 'GET /me/tasks' ? json({ tasks: [] }) : key === 'GET /me/notifications' ? json({ notifications: [], unread: 0 }) : json({ error: 'not_found' }, 404);
  }));
  render(<I18nProvider initialLang="en"><AuthProvider initial={who ? { status: 'signedIn', me: who } : { status: 'demo' }}><AppStateProvider>
    <MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter></AppStateProvider></AuthProvider></I18nProvider>);
  return calls;
}
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

const doc = { id: 'd1', titleKm: 'សុវត្ថិភាព', titleEn: 'Pesticide safety', summaryKm: null, summaryEn: 'Wear gloves', bodyKm: 'អត្ថបទ', bodyEn: 'Wear gloves and a mask.\n\nFollow the label.', category: 'pesticide_safety', publisher: 'MAFF', sourceUrl: null, publishedOn: '2025-03-01', status: 'approved', isDemo: false, reviewedAt: '2026-12-01T00:00:00Z', updatedAt: '' };

describe('library', () => {
  it('shows publisher and review date, and saves a copy for offline reading', async () => {
    renderAt('/library/d1', { 'GET /library/d1': () => ({ document: doc, bookmarked: false }) });
    expect(await screen.findByRole('heading', { level: 2, name: 'Pesticide safety' })).toBeInTheDocument();
    expect(screen.getByText('MAFF')).toBeInTheDocument();
    expect(screen.getByText('Reviewed and approved')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save to read offline' }));
    expect(offlineDocs.get('d1')?.bodyEn).toContain('Follow the label');
  });

  it('opens a saved document with no connection', async () => {
    offlineDocs.save(doc as never);
    renderAt('/library/d1', {}, null); // demo mode: no API at all
    expect(await screen.findByText('You are reading the copy saved on this phone')).toBeInTheDocument();
    expect(screen.getByText('Follow the label.')).toBeInTheDocument();
  });
});

describe('cases', () => {
  it('sends a case and shows the reply thread', async () => {
    const calls = renderAt('/cases/new?type=mass_deaths', {
      'POST /cases': (b) => ({ case: { id: 'c1', ...b } }),
      'GET /cases/c1': () => ({ case: { id: 'c1', farmerId: 'u1', provinceCode: 'TKO', type: 'mass_deaths', title: 'Chickens dying', description: '12 died since yesterday', urgent: true, status: 'in_progress', createdAt: '2026-12-08T00:00:00Z', updatedAt: '2026-12-08T00:00:00Z' },
        messages: [{ id: 'm1', authorRole: 'officer', body: 'I will visit tomorrow.', createdAt: '2026-12-08T01:00:00Z' }], viewerRole: 'farmer' }),
    });
    expect(screen.getByText(/Human emergency: ambulance 119/)).toBeInTheDocument(); // urgent type shows 119
    fireEvent.change(screen.getByLabelText('Short title'), { target: { value: 'Chickens dying' } });
    fireEvent.change(screen.getByLabelText('Describe the problem'), { target: { value: '12 died since yesterday' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('I will visit tomorrow.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /cases')!.body).toMatchObject({ type: 'mass_deaths', title: 'Chickens dying' });
  });
});

describe('market', () => {
  it('shows each price with its source and date', async () => {
    renderAt('/market', { 'GET /market/prices': () => ({ prices: [{ id: 'p1', product: 'paddy', productKm: 'ស្រូវ', productEn: 'Paddy', market: 'Takeo', provinceCode: 'TKO', unit: 'kg', price: 1180, currency: 'KHR', observedOn: '2026-12-07', source: 'Bati office survey', sourceKind: 'market_survey', sourceUrl: null, isDemo: false }] }) });
    expect(await screen.findByText('Paddy')).toBeInTheDocument();
    expect(screen.getByText('1,180 ៛')).toBeInTheDocument();
    expect(screen.getByText(/Bati office survey/)).toBeInTheDocument();
    expect(screen.getByText('Market survey')).toBeInTheDocument();
  });

  it('tells sellers their listing is reviewed before it appears', async () => {
    const calls = renderAt('/market?tab=mine', { 'GET /market/listings/mine': () => ({ listings: [] }), 'POST /market/listings': (b) => ({ listing: { id: 'l1', ...b } }) });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Sell a product' }))[0]);
    const d = screen.getByRole('dialog');
    expect(within(d).getByText(/checked by a moderator before they appear/)).toBeInTheDocument();
    fireEvent.change(within(d).getByLabelText('Product'), { target: { value: 'Paddy rice' } });
    fireEvent.change(within(d).getByLabelText('Quantity'), { target: { value: '2000' } });
    fireEvent.click(within(d).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /market/listings')).toBe(true));
    expect(calls.find((c) => c.key === 'POST /market/listings')!.body).toMatchObject({ title: 'Paddy rice', quantity: 2000, unit: 'kg', showPhone: false });
  });
});

describe('notifications and staff screens', () => {
  it('renders notifications in the reader language and shows the unread badge', async () => {
    renderAt('/', { 'GET /me/notifications': () => ({ notifications: [], unread: 3 }), 'GET /me/weather': () => ({ unexpected: true }) }); // malformed answer must not crash Home
    expect(await screen.findByRole('link', { name: 'Notifications (3)' })).toBeInTheDocument();
    expect(await screen.findByText('Weather could not be loaded')).toBeInTheDocument();
  });

  it('keeps staff pages away from farmers', () => {
    renderAt('/admin/library', {});
    expect(screen.queryByText('Review documents')).not.toBeInTheDocument();
    expect(screen.getByText('All services')).toBeInTheDocument(); // redirected to More
  });

  it('does not let authors approve their own document', async () => {
    renderAt('/admin/library', { 'GET /admin/library': () => ({ documents: [{ ...doc, status: 'in_review', createdBy: 'u1' }] }) }, me(['self:read', 'knowledge:manage', 'content:moderate']));
    const approve = await screen.findByRole('button', { name: 'Approve' });
    expect(approve).toBeDisabled();
    expect(screen.getAllByText(/must be a different person/).length).toBeGreaterThan(0);
  });
});

import { ErrorBoundary } from '../components/ErrorBoundary';
describe('error boundary', () => {
  it('contains a crashing widget instead of blanking the app', () => {
    const Boom = () => { throw new Error('boom'); };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<div><p>still here</p><ErrorBoundary inline><Boom /></ErrorBoundary></div>);
    expect(screen.getByText('still here')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    spy.mockRestore();
  });
});
