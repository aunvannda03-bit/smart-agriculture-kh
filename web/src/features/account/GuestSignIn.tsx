// For people who started without an account (guest): sign in with Gmail at any time.
// New Gmail → the guest account is linked and keeps everything. A Gmail that already has an account
// in the app → the app signs in to that account.
import { useState } from 'react';
import { Loader2, LogIn, UserRound } from 'lucide-react';
import { Button, Card } from '../../components/ui/primitives';
import { useI18n } from '../../i18n/I18nProvider';
import { api, cloudMode } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';

export function useIsGuest() {
  const auth = useAuth();
  return cloudMode && auth.status === 'signedIn' && !!auth.me && !auth.me.user.email && !auth.me.user.phone;
}

export function useGuestGoogleSignIn() {
  const { lang, t } = useI18n();
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const run = async () => {
    setError(null); setDone(null); setBusy(true);
    try {
      const { firebaseLinkGoogle } = await import('../../lib/firebase');
      const how = await firebaseLinkGoogle();
      await api.firebaseSignIn(''); // creates or updates the account record for this Gmail
      await auth.reloadMe();
      setDone(t(how === 'linked' ? 'privacy.linked' : 'guest.switched'));
    } catch (err) {
      if ((err as { code?: string })?.code !== 'firebase_cancelled') {
        const detail = (err as { detail?: string })?.detail;
        setError(errorMessage(lang, err) + (detail ? ` (${detail})` : ''));
      }
    } finally { setBusy(false); }
  };
  return { run, busy, error, done };
}

/** A card shown to guests: "Sign in with Gmail". Renders nothing for everyone else. */
export function GuestSignInCard({ compact }: { compact?: boolean }) {
  const { t } = useI18n();
  const guest = useIsGuest();
  const g = useGuestGoogleSignIn();
  if (!guest && !g.done) return null;
  if (g.done) return <p role="status" className="rounded-2xl bg-leaf-50 px-4 py-3 text-sm font-semibold text-leaf-800">{g.done}</p>;
  return (
    <Card className={compact ? 'flex items-center gap-3 p-3' : 'space-y-3 p-4'}>
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-harvest-50 text-harvest-700"><UserRound size={22} aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <p className="font-bold">{t('privacy.guestTitle')}</p>
          {!compact && <p className="text-sm text-ink-muted">{t('guest.body')}</p>}
        </div>
      </div>
      <Button onClick={g.run} disabled={g.busy} block={!compact} className={compact ? 'shrink-0' : ''}>
        {g.busy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <LogIn size={18} aria-hidden />}{t('guest.signIn')}
      </Button>
      {g.error && <p role="alert" className="text-sm font-semibold text-alert-700">{g.error}</p>}
    </Card>
  );
}
