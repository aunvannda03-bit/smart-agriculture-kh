import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// Firebase mode end to end in the UI: no server (VITE_API_URL empty), Google sign-in through Firebase,
// data through the Firestore backend — here an in-memory store standing in for Firestore.
const h = vi.hoisted(() => ({ signedIn: false }));
vi.mock('../lib/firebase', async (orig) => ({
  ...(await orig<typeof import('../lib/firebase')>()),
  firebaseEnabled: true,
  firebaseGoogleSignIn: vi.fn(async () => { h.signedIn = true; return 'firebase-id-token'; }),
}));
vi.mock('../lib/cloud/client', async () => {
  const { memoryStore } = await import('../lib/cloud/store');
  const { handle } = await import('../lib/cloud/backend');
  const store = memoryStore();
  const user = { uid: 'g-1', email: 'sopheap@gmail.com', emailVerified: true, phone: null, displayName: 'Chan Sopheap' };
  return {
    store,
    cloudSignedIn: async () => h.signedIn,
    cloudFetch: async (path: string, init: RequestInit = {}) => {
      const r = await handle({ store, user: h.signedIn ? user : null, ownerEmail: 'owner@example.com' }, (init.method ?? 'GET').toUpperCase(), path, init.body ? JSON.parse(init.body as string) : undefined);
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
    },
  };
});

import { I18nProvider } from '../i18n/I18nProvider';
import { AuthProvider } from '../lib/auth';
import { AppStateProvider } from '../lib/AppState';
import { AppRoutes } from '../App';
import { cloudMode } from '../lib/api';
import * as client from '../lib/cloud/client';

describe('Firebase mode (no server), like Digital Care', () => {
  it('signs in with Google, creates the account in Firestore and goes to onboarding', async () => {
    expect(cloudMode).toBe(true);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    render(
      <I18nProvider initialLang="en"><AuthProvider><AppStateProvider>
        <MemoryRouter initialEntries={['/welcome']}><AppRoutes /></MemoryRouter>
      </AppStateProvider></AuthProvider></I18nProvider>,
    );
    const google = await screen.findByRole('button', { name: 'Continue with Google' });
    expect(screen.queryByRole('button', { name: 'Use a phone number instead' })).toBeNull(); // no server to send SMS
    fireEvent.click(google);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Set up your farm' })).toBeInTheDocument());
    expect(screen.getByLabelText('Your name')).toHaveValue('Chan Sopheap');
    const store = (client as unknown as { store: { get: (p: string) => Promise<Record<string, unknown> | null> } }).store;
    expect(await store.get('users/g-1')).toMatchObject({ role: 'farmer', email: 'sopheap@gmail.com', status: 'active' });
    expect(fetchSpy).not.toHaveBeenCalled(); // nothing went to a server
    vi.unstubAllGlobals();
  });
});
