import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, apiEnabled, ApiError, refreshSession, type Me } from './api';
import { readStore, writeStore } from './storage';
import { translate } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/km';
import type { Lang } from './format';

/**
 * Session state.
 * - `demo`: no account; demo farm data stored on this device (always the case when no API is configured).
 * - `signedIn`: real account; farm data comes from the API.
 */
export type AuthStatus = 'loading' | 'signedOut' | 'signedIn' | 'demo';

interface AuthValue {
  status: AuthStatus;
  me: Me | null;
  needsOnboarding: boolean;
  setMe: (me: Me) => void;
  reloadMe: () => Promise<void>;
  completeSignIn: () => Promise<Me>;
  signOut: () => Promise<void>;
  enterDemo: () => void;
  exitDemo: () => void;
  can: (permission: string) => boolean;
}

const Ctx = createContext<AuthValue | null>(null);

export function AuthProvider({ children, initial }: { children: ReactNode; initial?: { status: AuthStatus; me?: Me } }) {
  const [status, setStatus] = useState<AuthStatus>(initial?.status ?? (apiEnabled ? 'loading' : 'demo'));
  const [me, setMe] = useState<Me | null>(initial?.me ?? null);

  useEffect(() => {
    if (initial || !apiEnabled) return;
    let cancelled = false;
    (async () => {
      if (await refreshSession()) {
        try {
          const m = await api.me();
          if (!cancelled) { setMe(m); setStatus('signedIn'); }
          return;
        } catch { /* fall through */ }
      }
      if (!cancelled) setStatus(readStore('demoMode', false) ? 'demo' : 'signedOut');
    })();
    return () => { cancelled = true; };
  }, [initial]);

  const reloadMe = useCallback(async () => { setMe(await api.me()); }, []);
  const completeSignIn = useCallback(async () => {
    const m = await api.me();
    writeStore('demoMode', false);
    setMe(m);
    setStatus('signedIn');
    return m;
  }, []);
  const signOut = useCallback(async () => {
    try { await api.logout(); } catch { /* the local session ends regardless */ }
    setMe(null);
    setStatus(apiEnabled ? 'signedOut' : 'demo');
  }, []);
  const enterDemo = useCallback(() => { writeStore('demoMode', true); setStatus('demo'); }, []);
  const exitDemo = useCallback(() => { writeStore('demoMode', false); setStatus(apiEnabled ? 'signedOut' : 'demo'); }, []);

  const value = useMemo<AuthValue>(() => ({
    status,
    me,
    // Everyone must accept the terms; only farmers must also describe a farm (staff accounts may have none).
    needsOnboarding: status === 'signedIn' && !!me && (!me.consents.terms_privacy?.granted || (me.user.role === 'farmer' && !me.profile)),
    setMe,
    reloadMe,
    completeSignIn,
    signOut,
    enterDemo,
    exitDemo,
    can: (p) => !!me?.permissions.includes(p),
  }), [status, me, reloadMe, completeSignIn, signOut, enterDemo, exitDemo]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** Human message for an API error code, in the current language. */
export function errorMessage(lang: Lang, err: unknown): string {
  const code = err instanceof ApiError ? err.code : (err as { code?: string } | null)?.code ?? 'generic';
  const key = `err.${code}` as MessageKey;
  const text = translate(lang, key);
  // "Check what you entered" also names the fields, so the admin knows what to fix.
  if (code === 'validation_error' && err instanceof ApiError && err.message !== code) {
    const fields = [...new Set(err.message.split(';').map((x) => x.split(':')[0].trim().split('.')[0]).filter(Boolean))];
    const names = fields.map((f) => { const k = `field.${f}` as MessageKey; const v = translate(lang, k); return v === k ? f : v; });
    if (names.length) return `${text}៖ ${names.join(', ')}`;
  }
  return text === key ? translate(lang, 'err.generic') : text;
}
