import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, FlaskConical, KeyRound, Lock, Phone, UserRound } from 'lucide-react';
import { GoogleButton, googleConfigured as gisConfigured } from './GoogleButton';
import { FirebaseGoogleButton } from './FirebaseGoogleButton';
import { FarmScene } from '../../components/illustrations/FarmScene';
import { BrandMark, LanguageSwitch } from '../../components/layout/AppShell';
import { Button } from '../../components/ui/primitives';
import { Notice } from '../../components/ui/states';
import { useI18n } from '../../i18n/I18nProvider';
import { api, cloudMode } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { toKhmerDigits } from '../../lib/format';
import { firebaseEnabled, firebaseGoogleSignIn, firebaseGuestSignIn } from '../../lib/firebase';

// Firebase (as in the Digital Care app) takes priority; Google Identity Services is the fallback.
const googleConfigured = firebaseEnabled || gisConfigured;
// In Firebase mode there is no server to text codes, so sign-in is with Google (as in Digital Care).
const phoneAvailable = !cloudMode;

const inputCls = 'h-14 w-full rounded-2xl border border-line bg-white px-4 text-lg tracking-wide placeholder:text-ink-faint focus:border-leaf-500 focus:outline-none';

export function prettyPhone(e164: string) {
  const n = e164.replace('+855', '0');
  return `${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`;
}

export function WelcomePage() {
  const { t, lang } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState<'choose' | 'phone' | 'code' | 'account'>(googleConfigured ? 'choose' : 'phone');
  const [accName, setAccName] = useState('');
  const [accPw, setAccPw] = useState('');
  const [phone, setPhone] = useState('');
  const [e164, setE164] = useState('');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);
  useEffect(() => { if (step === 'code') codeRef.current?.focus(); }, [step]);

  /** Firebase gives us an ID token; the server verifies it and opens our own session. */
  const finishFirebase = useCallback(async (idToken: string) => {
    const r = await api.firebaseSignIn(idToken);
    await auth.completeSignIn();
    navigate(r.needsOnboarding ? '/onboarding' : '/', { replace: true });
  }, [auth, navigate]);

  const showError = useCallback((err: unknown) => {
    // Closing Google's account picker is not an error worth shouting about.
    if ((err as { code?: string } | null)?.code !== 'firebase_cancelled') {
      const detail = (err as { detail?: string } | null)?.detail;
      setError(errorMessage(lang, err) + (detail ? `\n(${detail})` : ''));
    }
  }, [lang]);

  const requestCode = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await api.requestOtp(phone, lang);
      setE164(r.phone); setDevCode(r.devCode ?? null); setResendIn(r.resendInSec); setCode(''); setStep('code');
    } catch (err) {
      showError(err);
    } finally { setBusy(false); }
  };

  // Firebase mode: a real (guest) account, so every feature works — not the sample farm.
  const onGuest = async () => {
    setBusy(true); setError(null);
    try {
      await finishFirebase(await firebaseGuestSignIn());
    } catch (err) {
      showError(err);
      setBusy(false);
    }
  };

  const onFirebaseGoogle = async () => {
    setBusy(true); setError(null);
    try {
      await finishFirebase(await firebaseGoogleSignIn({ keepSession: cloudMode }));
    } catch (err) {
      showError(err);
      setBusy(false);
    }
  };

  // An account an admin made (officer or farmer): user name + password.
  const onAccount = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const { firebasePasswordSignIn } = await import('../../lib/firebase');
      await finishFirebase(await firebasePasswordSignIn(accName, accPw));
    } catch (err) {
      showError(err);
      setBusy(false);
    }
  };

  const onGoogle = useCallback(async (credential: string) => {
    setBusy(true); setError(null);
    try {
      const r = await api.googleSignIn(credential);
      await auth.completeSignIn();
      navigate(r.needsOnboarding ? '/onboarding' : '/', { replace: true });
    } catch (err) {
      setError(errorMessage(lang, err));
      setBusy(false);
    }
  }, [auth, lang, navigate]);
  const onGoogleError = useCallback((code: string) => setError(errorMessage(lang, { code } as never)), [lang]);

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await api.verifyOtp(e164, code);
      await auth.completeSignIn();
      navigate(r.needsOnboarding ? '/onboarding' : '/', { replace: true });
    } catch (err) {
      setError(errorMessage(lang, err));
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-cream md:grid md:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-leaf-700 via-leaf-800 to-leaf-900 md:block">
        <div className="relative z-10 p-10 text-white">
          <BrandMark />
          <h2 className="mt-16 max-w-md text-3xl font-bold leading-snug">{t('app.tagline')}</h2>
          <p className="mt-3 max-w-md text-leaf-100">{t('home.heroSub')}</p>
        </div>
        <FarmScene className="absolute inset-x-0 bottom-0 h-72 w-full" />
      </div>

      <main className="flex min-h-screen flex-col px-5 pb-[max(2rem,calc(var(--sab)+1rem))] pt-5 sm:px-10">
        <div className="flex items-center justify-between">
          <span className="md:hidden"><BrandMark /></span>
          <span className="ml-auto"><LanguageSwitch /></span>
        </div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
          {step === 'choose' && (
            <div className="animate-rise space-y-6">
              <div>
                <img src="/icon-192.png" alt="" className="mb-4 h-16 w-16 rounded-2xl shadow-card" />
                <h1 className="text-2xl font-bold sm:text-3xl">{t('auth.welcomeTitle')}</h1>
                <p className="mt-1 text-ink-muted">{t('auth.welcomeSub')}</p>
              </div>
              <div className="space-y-2">
                {firebaseEnabled
                  ? <FirebaseGoogleButton onClick={onFirebaseGoogle} busy={busy} />
                  : <GoogleButton onCredential={onGoogle} onError={onGoogleError} />}
                <p className="text-center text-xs text-ink-muted">{t('auth.googleHelp')}</p>
                {firebaseEnabled && (
                  <button type="button" onClick={() => { setStep('account'); setError(null); }}
                    className="flex min-h-[52px] w-full items-center justify-center gap-3 rounded-full border border-leaf-200 bg-leaf-50 px-5 text-base font-semibold text-leaf-800 hover:bg-leaf-100">
                    <KeyRound size={20} aria-hidden />{t('auth.withAccount')}
                  </button>
                )}
              </div>
              {error && <p role="alert" className="whitespace-pre-line rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{error}</p>}
              {phoneAvailable && <>
                <div className="flex items-center gap-3 text-sm text-ink-faint" aria-hidden><span className="h-px flex-1 bg-line" />{t('auth.or')}<span className="h-px flex-1 bg-line" /></div>
                <Button variant="secondary" size="lg" block onClick={() => { setStep('phone'); setError(null); }}><Phone size={20} aria-hidden />{t('auth.usePhone')}</Button>
              </>}
              <p className="flex items-start gap-2 text-xs text-ink-muted"><Lock size={14} className="mt-0.5 shrink-0" aria-hidden />{t('auth.privacyNote')}</p>
            </div>
          )}
          {step === 'account' && (
            <form onSubmit={onAccount} className="animate-rise space-y-5" noValidate>
              <button type="button" onClick={() => { setStep('choose'); setError(null); }} className="-ml-2 flex min-h-[44px] items-center gap-1 rounded-xl px-2 text-sm font-semibold text-leaf-700 hover:bg-leaf-50">
                <ArrowLeft size={18} aria-hidden />{t('common.back')}
              </button>
              <div>
                <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-leaf-100 text-leaf-700"><KeyRound size={28} aria-hidden /></span>
                <h1 className="text-2xl font-bold sm:text-3xl">{t('auth.accountTitle')}</h1>
                <p className="mt-1 text-ink-muted">{t('auth.accountSub')}</p>
              </div>
              <div className="space-y-3">
                <div>
                  <label htmlFor="acc-name" className="mb-2 block font-semibold">{t('acc.username')}</label>
                  <input id="acc-name" autoCapitalize="none" autoComplete="username" value={accName} onChange={(e) => setAccName(e.target.value.replace(/\s/g, ''))} className={inputCls} placeholder="sok.takeo" />
                </div>
                <div>
                  <label htmlFor="acc-pw" className="mb-2 block font-semibold">{t('acc.password').replace(/\s*\(.*\)$/, '')}</label>
                  <input id="acc-pw" type="password" autoComplete="current-password" value={accPw} onChange={(e) => setAccPw(e.target.value)} className={inputCls} />
                </div>
              </div>
              {error && <p role="alert" className="whitespace-pre-line rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{error}</p>}
              <Button type="submit" size="lg" block disabled={busy || accName.length < 3 || accPw.length < 6}>{busy ? t('common.loading') : t('auth.signIn')}</Button>
            </form>
          )}
          {step === 'phone' && (
            <form onSubmit={requestCode} className="animate-rise space-y-5" noValidate>
              {googleConfigured && (
                <button type="button" onClick={() => { setStep('choose'); setError(null); }} className="-ml-2 flex min-h-[44px] items-center gap-1 rounded-xl px-2 text-sm font-semibold text-leaf-700 hover:bg-leaf-50">
                  <ArrowLeft size={18} aria-hidden />{t('common.back')}
                </button>
              )}
              <div>
                <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-leaf-100 text-leaf-700"><Phone size={28} aria-hidden /></span>
                <h1 className="text-2xl font-bold sm:text-3xl">{t('auth.welcomeTitle')}</h1>
                <p className="mt-1 text-ink-muted">{t('auth.welcomeSub')}</p>
              </div>
              <div>
                <label htmlFor="phone" className="mb-2 block font-semibold">{t('auth.phoneLabel')}</label>
                <div className="flex gap-2">
                  <span className="flex h-14 shrink-0 items-center whitespace-nowrap rounded-2xl border border-line bg-cream-100 px-3 text-lg font-semibold text-ink-soft" aria-hidden>+855</span>
                  <input id="phone" type="tel" inputMode="tel" autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="012 345 678" className={inputCls} aria-describedby="phone-help" />
                </div>
                <p id="phone-help" className="mt-2 text-sm text-ink-muted">{t('auth.phoneHelp')}</p>
              </div>
              {error && <p role="alert" className="whitespace-pre-line rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{error}</p>}
              <Button type="submit" size="lg" block disabled={busy || phone.replace(/\D/g, '').length < 8}>{busy ? t('common.loading') : t('auth.sendCode')}</Button>
              <p className="flex items-start gap-2 text-xs text-ink-muted"><Lock size={14} className="mt-0.5 shrink-0" aria-hidden />{t('auth.privacyNote')}</p>
              {!googleConfigured && import.meta.env.DEV && <p className="text-xs text-ink-faint">{t('auth.googleNotConfigured')}</p>}
            </form>
          )}
          {step === 'code' && (
            <form onSubmit={verify} className="animate-rise space-y-5" noValidate>
              <button type="button" onClick={() => { setStep('phone'); setError(null); }} className="-ml-2 flex min-h-[44px] items-center gap-1 rounded-xl px-2 text-sm font-semibold text-leaf-700 hover:bg-leaf-50">
                <ArrowLeft size={18} aria-hidden />{t('auth.changePhone')}
              </button>
              <div>
                <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-leaf-100 text-leaf-700"><KeyRound size={28} aria-hidden /></span>
                <h1 className="text-2xl font-bold sm:text-3xl">{t('auth.codeTitle')}</h1>
                <p className="mt-1 text-ink-muted">{t('auth.codeSent', { phone: lang === 'km' ? toKhmerDigits(prettyPhone(e164)) : prettyPhone(e164) })}</p>
              </div>
              {devCode && (
                <Notice tone="warning">
                  <p>{t('auth.devCode')} <strong className="text-lg tracking-widest">{devCode}</strong></p>
                </Notice>
              )}
              <div>
                <label htmlFor="code" className="mb-2 block font-semibold">{t('auth.codeLabel')}</label>
                <input
                  id="code" ref={codeRef} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className={`${inputCls} text-center text-3xl font-bold tracking-[0.5em]`} placeholder="••••••"
                />
              </div>
              {error && <p role="alert" className="whitespace-pre-line rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{error}</p>}
              <Button type="submit" size="lg" block disabled={busy || code.length !== 6}>{busy ? t('common.loading') : t('auth.verify')}</Button>
              <div className="text-center">
                {resendIn > 0
                  ? <p className="text-sm text-ink-muted">{t('auth.resendIn', { s: resendIn })}</p>
                  : <button type="button" onClick={() => requestCode()} disabled={busy} className="min-h-[44px] rounded-xl px-3 text-sm font-semibold text-leaf-700 hover:bg-leaf-50">{t('auth.resend')}</button>}
              </div>
            </form>
          )}
        </div>
        <div className="mx-auto w-full max-w-md">
          {cloudMode ? (
            <>
              <button type="button" disabled={busy} onClick={onGuest} className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-harvest-500 bg-harvest-50 px-4 text-sm font-semibold text-harvest-700 hover:bg-harvest-100 disabled:opacity-60">
                <UserRound size={18} aria-hidden />{t('auth.tryGuest')}
              </button>
              <p className="mt-2 text-center text-xs text-ink-muted">{t('auth.guestNote')}</p>
            </>
          ) : (
          <button type="button" onClick={() => { auth.enterDemo(); navigate('/', { replace: true }); }} className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-harvest-500 bg-harvest-50 px-4 text-sm font-semibold text-harvest-700 hover:bg-harvest-100">
            <FlaskConical size={18} aria-hidden />{t('auth.tryDemo')}
          </button>
          )}
        </div>
      </main>
    </div>
  );
}
