import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import { GOOGLE_CLIENT_ID } from '../../lib/api';

// Google Identity Services renders Google's own, recognisable button (required by Google's branding rules)
// and hands back an ID token, which the server verifies. No Google secrets live in the app.
const GIS_SRC = 'https://accounts.google.com/gsi/client';

interface GoogleIdApi {
  initialize: (cfg: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: 'popup'; use_fedcm_for_prompt?: boolean }) => void;
  renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
}
declare global { interface Window { google?: { accounts: { id: GoogleIdApi } } } }

let loader: Promise<void> | null = null;
function loadGis(): Promise<void> {
  loader ??= new Promise((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve();
    const s = document.createElement('script');
    s.src = GIS_SRC; s.async = true; s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => { loader = null; reject(new Error('gis_load_failed')); };
    document.head.appendChild(s);
  });
  return loader;
}

export const googleConfigured = GOOGLE_CLIENT_ID.length > 0;

export function GoogleButton({ onCredential, onError }: { onCredential: (credential: string) => void; onError: (code: string) => void }) {
  const { t, lang } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const cb = useRef(onCredential);
  cb.current = onCredential;

  useEffect(() => {
    if (!googleConfigured) return;
    let cancelled = false;
    loadGis()
      .then(() => {
        if (cancelled || !ref.current || !window.google) return;
        window.google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: (r) => cb.current(r.credential), ux_mode: 'popup' });
        const width = Math.min(400, Math.max(240, ref.current.clientWidth));
        window.google.accounts.id.renderButton(ref.current, { type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', logo_alignment: 'center', width, locale: lang === 'km' ? 'km' : 'en' });
        setReady(true);
      })
      .catch(() => !cancelled && onError('google_unavailable'));
    return () => { cancelled = true; };
  }, [lang, onError]);

  if (!googleConfigured) return null;
  return (
    <div className="min-h-[44px]">
      {!ready && <div className="flex h-11 items-center justify-center rounded-full border border-line bg-white text-sm text-ink-muted">{t('auth.googleLoading')}</div>}
      <div ref={ref} className="flex justify-center" />
    </div>
  );
}
