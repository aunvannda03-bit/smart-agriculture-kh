import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// Stand in for the Firebase SDK: what matters here is what the app does with the ID token it returns.
vi.hoisted(() => { vi.stubEnv('VITE_API_URL', 'http://api.test'); }); // server mode
const fb = vi.hoisted(() => ({ google: vi.fn<(o: { keepSession: boolean }) => Promise<string>>() }));
vi.mock('../lib/firebase', async (orig) => ({
  ...(await orig<typeof import('../lib/firebase')>()),
  firebaseEnabled: true,
  firebaseGoogleSignIn: fb.google,
}));

import { I18nProvider } from '../i18n/I18nProvider';
import { AuthProvider } from '../lib/auth';
import { AppStateProvider } from '../lib/AppState';
import { AppRoutes } from '../App';
import { mapFirebaseError } from '../lib/firebase';
import { normalizeCambodianPhone } from '../lib/phone';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const meBody = (over: Record<string, unknown>) => ({
  user: { id: 'u1', phone: null, email: null, displayName: null, lang: 'en', role: 'farmer', isDemo: false, createdAt: '', ...over },
  profile: null, consents: { terms_privacy: null, ai_personalization: null, location: null }, permissions: ['self:read', 'self:write'],
});

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fb.google.mockReset();
  fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith('/auth/firebase')) return json({ accessToken: 'tok', isNewUser: true, needsOnboarding: true });
    if (url.endsWith('/me')) return json(meBody({ phone: '+85512345678' }));
    return json({ error: 'not_found' }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const renderWelcome = () => render(
  <I18nProvider initialLang="en"><AuthProvider initial={{ status: 'signedOut' }}><AppStateProvider>
    <MemoryRouter initialEntries={['/welcome']}><AppRoutes /></MemoryRouter>
  </AppStateProvider></AuthProvider></I18nProvider>,
);
const sentToken = () => {
  const call = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/auth/firebase'));
  return call ? JSON.parse((call[1] as RequestInit).body as string) : null;
};

describe('Firebase sign-in with a server', () => {
  it('signs in with Google through Firebase and sends only the Firebase ID token to the server', async () => {
    fb.google.mockResolvedValue('firebase-google-token');
    renderWelcome();
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Set up your farm' })).toBeInTheDocument());
    expect(sentToken()).toEqual({ idToken: 'firebase-google-token' });
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/auth/google'))).toBe(false);
    expect(fb.google).toHaveBeenCalledWith({ keepSession: false }); // server mode: the server's session is the one that counts
  });

  it('stays quiet when the person closes the Google account picker', async () => {
    fb.google.mockRejectedValue(mapFirebaseError({ message: 'The user canceled the sign-in flow.' }));
    renderWelcome();
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeEnabled());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(sentToken()).toBeNull();
  });

});

describe('Firebase helpers', () => {
  it.each([
    [{ code: 'auth/too-many-requests' }, 'otp_hourly_limit'],
    [{ code: 'auth/popup-closed-by-user' }, 'firebase_cancelled'],
    [{ code: 'auth/network-request-failed' }, 'network_error'],
    [{ message: 'something odd' }, 'firebase_failed'],
    [{ message: 'No credentials available' }, 'firebase_config'],
    [{ message: '[16] Account reauth failed.' }, 'firebase_config'],
    [{ message: 'The user canceled the sign-in flow.' }, 'firebase_cancelled'],
    [{ code: 'auth/admin-restricted-operation' }, 'guest_disabled'],
    [{ code: 'auth/credential-already-in-use' }, 'google_account_in_use'],
  ])('maps %o to %s', (err, code) => expect(mapFirebaseError(err).code).toBe(code));

  it.each([
    ['012 345 678', '+85512345678'], ['+855 97 654 3210', '+855976543210'], ['85512345678', '+85512345678'],
    ['4155550100', null], ['012', null],
  ])('normalises %s', (input, out) => expect(normalizeCambodianPhone(input)).toBe(out));
});
