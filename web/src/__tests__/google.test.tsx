import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// Stand in for Google's script: a button that returns a credential, as Google Identity Services would.
vi.mock('../features/account/GoogleButton', () => ({
  googleConfigured: true,
  GoogleButton: ({ onCredential }: { onCredential: (c: string) => void }) => (
    <button type="button" onClick={() => onCredential('google-id-token')}>Continue with Google</button>
  ),
}));

import { I18nProvider } from '../i18n/I18nProvider';
import { AuthProvider } from '../lib/auth';
import { AppStateProvider } from '../lib/AppState';
import { AppRoutes } from '../App';

afterEach(() => vi.unstubAllGlobals());

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('Google sign-in', () => {
  it('offers Google first, sends the ID token to the server, and continues to onboarding', async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url.endsWith('/auth/google')) return json({ accessToken: 'tok', isNewUser: true, needsOnboarding: true });
      if (url.endsWith('/me')) return json({
        user: { id: 'g1', phone: null, email: 'sopheap.chan@gmail.com', displayName: 'Chan Sopheap', lang: 'en', role: 'farmer', isDemo: false, createdAt: '' },
        profile: null, consents: { terms_privacy: null, ai_personalization: null, location: null }, permissions: ['self:read', 'self:write'],
      });
      return json({ error: 'not_found' }, 404);
    });
    vi.stubGlobal('fetch', fetchMock);
    render(
      <I18nProvider initialLang="en"><AuthProvider initial={{ status: 'signedOut' }}><AppStateProvider>
        <MemoryRouter initialEntries={['/welcome']}><AppRoutes /></MemoryRouter>
      </AppStateProvider></AuthProvider></I18nProvider>,
    );
    expect(screen.getByRole('button', { name: 'Use a phone number instead' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Set up your farm' })).toBeInTheDocument());
    expect(screen.getByLabelText('Your name')).toHaveValue('Chan Sopheap'); // prefilled from Google
    const call = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/auth/google'))!;
    expect(JSON.parse(call[1]!.body as string)).toEqual({ credential: 'google-id-token' });
  });
});
