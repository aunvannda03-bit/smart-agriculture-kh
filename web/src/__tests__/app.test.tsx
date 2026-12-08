import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nProvider';
import { AppStateProvider } from '../lib/AppState';
import { AuthProvider, type AuthStatus } from '../lib/auth';
import type { Me } from '../lib/api';
import { AppRoutes } from '../App';

function renderAt(path: string, lang: 'km' | 'en' = 'en', auth: { status: AuthStatus; me?: Me } = { status: 'demo' }) {
  return render(
    <I18nProvider initialLang={lang}>
      <AuthProvider initial={auth}>
        <AppStateProvider>
          <MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>
        </AppStateProvider>
      </AuthProvider>
    </I18nProvider>,
  );
}

const realMe = (over: Partial<Me> = {}): Me => ({
  user: { id: 'u1', phone: '+85512345678', email: null, displayName: 'Chan Sopheap', lang: 'en', role: 'farmer', isDemo: false, createdAt: '2026-12-01T00:00:00Z' },
  profile: { provinceCode: 'BTB', district: 'Sangkae', commune: null, village: null, landAreaHa: 1.5, soilType: null, waterSources: [], farmingTypes: ['rice', 'poultry'], latitude: null, longitude: null },
  consents: { terms_privacy: { granted: true, version: 'v1', at: '2026-12-01T00:00:00Z' }, ai_personalization: { granted: false, version: 'v1', at: '2026-12-01T00:00:00Z' }, location: null },
  permissions: ['self:read', 'self:write'],
  ...over,
});

/** Minimal fake of the API: routes by method + path. */
function mockApi(routes: Record<string, (body: unknown) => unknown>) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace(/^.*\/api\/v1/, '').split('?')[0];
    const key = `${init?.method ?? 'GET'} ${path}`;
    const handler = routes[key];
    if (!handler) return new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: { 'content-type': 'application/json' } });
    const out = handler(init?.body ? JSON.parse(init.body as string) : undefined);
    return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('core journeys', () => {
  it('renders the Khmer home dashboard with five navigation tabs', () => {
    renderAt('/', 'km');
    const navs = screen.getAllByRole('navigation', { name: 'ម៉ឺនុយមេ' });
    expect(navs).toHaveLength(2); // side nav (tablet/desktop) + bottom nav (phone)
    const nav = navs[1];
    for (const label of ['ទំព័រដើម', 'សួរ AI', 'ស្កេន', 'កសិដ្ឋាន', 'ផ្សេងៗ']) {
      expect(within(nav).getByText(label)).toBeInTheDocument();
    }
    expect(screen.getAllByText('ទិន្នន័យសាកល្បង').length).toBeGreaterThan(0);
  });

  it('switches language from Khmer to English', () => {
    renderAt('/', 'km');
    fireEvent.click(screen.getAllByRole('radio', { name: 'EN' })[0]);
    expect(screen.getByRole('heading', { name: 'Your AI farming assistant' })).toBeInTheDocument();
  });

  it('toggles a task and updates the progress count', () => {
    renderAt('/');
    expect(screen.getByText('2/4 done')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /Mark as done: Scout rice/ }));
    expect(screen.getByText('3/4 done')).toBeInTheDocument();
  });

  it('never fabricates an AI answer: sending shows the not-connected notice', () => {
    renderAt('/assistant');
    fireEvent.change(screen.getByLabelText('Type your question...'), { target: { value: 'Why are my rice leaves yellow?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByText('Why are my rice leaves yellow?')).toBeInTheDocument();
    expect(screen.getByText('AI service not connected yet')).toBeInTheDocument();
  });

  it('the AI attach button offers the phone gallery and files', () => {
    renderAt('/assistant');
    fireEvent.click(screen.getByRole('button', { name: 'Attach photo' }));
    expect(screen.getByRole('menuitem', { name: /Phone gallery/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /File/ })).toBeInTheDocument();
    const inputs = document.querySelectorAll('input[type=file]');
    expect([...inputs].map((i) => i.getAttribute('accept'))).toEqual(['image/*', 'image/*,application/pdf,.pdf']);
  });

  it('agricultural statistics show the key figures, charts and tables', () => {
    renderAt('/stats', 'km');
    expect(screen.getByRole('heading', { name: 'ស្ថិតិកសិកម្ម' })).toBeInTheDocument();
    expect(screen.getAllByText('៣៣,១៤៩').length).toBeGreaterThan(0);
    expect(screen.getByRole('img', { name: 'កំណើនវិស័យកសិកម្ម (តម្លៃថេរ)' })).toBeInTheDocument();
    // Charts show the last five years; the detailed data has every year, newest first.
    expect(screen.queryByText('-០.៤%')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'បង្ហាញទិន្នន័យលម្អិត' })[2]);
    expect(screen.getByText('-០.៤%')).toBeInTheDocument();
    const rows = screen.getAllByRole('row').map((r) => r.textContent ?? '');
    const growth = rows.filter((r) => /%$/.test(r) && r.length < 14);
    expect(growth[0]).toContain('២០២៥');
    expect(growth[growth.length - 1]).toContain('២០១៦');
  });

  it('My farm has a back button to Home', () => {
    renderAt('/farm');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { name: 'Your AI farming assistant' })).toBeInTheDocument();
  });

  it('scanner requires a photo before analysis', () => {
    renderAt('/scan?mode=animal');
    fireEvent.click(screen.getByRole('button', { name: 'Analyze' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Please take or choose a photo first');
  });

  it('officer directory starts at the farmer\'s province and lets them ask an officer', async () => {
    let asked = '';
    mockApi({ 'GET /officers': () => ({ officers: [
      { id: 'o1', name: 'Kim Sophea', title: 'Chief', organization: 'PDAFF Battambang', provinceCode: 'BTB', district: 'Sangkae', commune: null, communes: ['Ou Dambang'], expertise: ['crops'], phone: '012 000 111', email: null, officeAddress: 'Road 5', verifiedAt: '2026-12-01T00:00:00Z', workingHours: 'Mon–Fri 7:30–17:00', photo: null },
    ] }) });
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (u: string, i?: RequestInit) => { if (String(u).includes('/officers')) asked = String(u); return origFetch(u, i); }) as typeof fetch;
    renderAt('/officers', 'en', { status: 'signedIn', me: realMe() });
    expect(await screen.findByText('Kim Sophea')).toBeInTheDocument();
    expect(asked).toContain('province=BTB');
    expect(screen.getByText('Mon–Fri 7:30–17:00')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /012 000 111/ })).toHaveAttribute('href', 'tel:012000111');
    expect(screen.getByRole('link', { name: 'Ask a question' })).toHaveAttribute('href', '/cases/new?officer=o1');
    fireEvent.change(screen.getByLabelText('District or commune'), { target: { value: 'Kampong' } });
    expect(screen.queryByText('Kim Sophea')).toBeNull();
    globalThis.fetch = origFetch;
  });

  it('planned modules explain their phase instead of being dead buttons', () => {
    renderAt('/planned/soil');
    expect(screen.getByText('This feature is being prepared')).toBeInTheDocument();
  });

  it('shows the signed-in farmer\'s real profile and no demo notices', async () => {
    mockApi({ 'GET /me/tasks': () => ({ tasks: [{ id: 't1', title: 'Check paddy water', category: 'water', dueDate: null, dueTime: '07:00', done: false }] }) });
    renderAt('/', 'en', { status: 'signedIn', me: realMe() });
    expect(screen.getByText('Chan Sopheap')).toBeInTheDocument();
    expect(screen.getByText(/Sangkae, Battambang/)).toBeInTheDocument();
    expect(screen.queryByText(/You are viewing a demo farm/)).not.toBeInTheDocument();
    expect(await screen.findByText('Check paddy water')).toBeInTheDocument();
  });

  it('sends a new account without a profile to onboarding', () => {
    renderAt('/', 'en', { status: 'signedIn', me: realMe({ profile: null, consents: { terms_privacy: null, ai_personalization: null, location: null } }) });
    expect(screen.getByRole('heading', { name: 'Set up your farm' })).toBeInTheDocument();
  });

  it('sends signed-out visitors to the welcome screen', () => {
    renderAt('/farm', 'en', { status: 'signedOut' });
    expect(screen.getByRole('heading', { name: 'Welcome to Smart Agriculture' })).toBeInTheDocument();
  });

  it('shows administration only to users with the permission', () => {
    const { unmount } = renderAt('/more', 'en', { status: 'signedIn', me: realMe() });
    expect(screen.queryByText('Administration')).not.toBeInTheDocument();
    unmount();
    renderAt('/more', 'en', { status: 'signedIn', me: realMe({ permissions: ['self:read', 'users:read', 'users:manage', 'content:moderate'] }) });
    expect(screen.getByText('Administration')).toBeInTheDocument();
  });

  it('signs in with phone and code, then continues to onboarding', async () => {
    const calls = mockApi({
      'POST /auth/otp/request': () => ({ phone: '+85512345678', expiresInSec: 300, resendInSec: 60, devCode: '482913' }),
      'POST /auth/otp/verify': () => ({ accessToken: 'tok', isNewUser: true, needsOnboarding: true }),
      'GET /me': () => realMe({ profile: null }),
    });
    renderAt('/welcome', 'en', { status: 'signedOut' });
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '012 345 678' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByText('482913')).toBeInTheDocument(); // test-mode code is shown, clearly labelled
    fireEvent.change(screen.getByLabelText('6-digit code'), { target: { value: '482913' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Set up your farm' })).toBeInTheDocument());
    const verifyCall = calls.mock.calls.find(([u]) => String(u).endsWith('/otp/verify'))!;
    expect(JSON.parse(verifyCall[1]!.body as string)).toEqual({ phone: '+85512345678', code: '482913' });
    expect(verifyCall[1]!.credentials).toBe('include');
  });

  it('shows a clear error for a wrong code', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => String(url).endsWith('/otp/request')
      ? new Response(JSON.stringify({ phone: '+85512345678', expiresInSec: 300, resendInSec: 60 }), { headers: { 'content-type': 'application/json' } })
      : new Response(JSON.stringify({ error: 'invalid_code' }), { status: 400, headers: { 'content-type': 'application/json' } })));
    renderAt('/welcome', 'en', { status: 'signedOut' });
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '012345678' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    fireEvent.change(await screen.findByLabelText('6-digit code'), { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That code is not correct');
  });
});
