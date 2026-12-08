// Firebase Authentication, set up the same way as the Digital Care app.
// - In the Android app the native Firebase SDK signs in (Google account on the phone, or phone number +
//   SMS code sent by Firebase). Its config comes from google-services.json, which CI writes from the
//   GOOGLE_SERVICES_JSON secret and which is never committed.
// - In a browser the Firebase JS SDK does the same, with the public web config from VITE_FIREBASE_*.
// Either way the app only gets a Firebase ID token, hands it to our server once, and the server
// verifies it and opens its own session. Firebase secrets never live in the app.
import { Capacitor } from '@capacitor/core';

const env = import.meta.env;
const webConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY ?? '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: env.VITE_FIREBASE_PROJECT_ID ?? '',
  appId: env.VITE_FIREBASE_APP_ID ?? '',
};

export const isNativeApp = Capacitor.isNativePlatform();
/** On Android: only when the APK was built with google-services.json (CI sets VITE_FIREBASE_NATIVE=true). */
export const firebaseEnabled = isNativeApp
  ? env.VITE_FIREBASE_NATIVE === 'true'
  : !!(webConfig.apiKey && webConfig.authDomain && webConfig.projectId && webConfig.appId);

type Plugin = typeof import('@capacitor-firebase/authentication').FirebaseAuthentication;
let loading: Promise<Plugin> | null = null;

function plugin(): Promise<Plugin> {
  if (!firebaseEnabled) return Promise.reject(new FirebaseAuthError('firebase_not_configured'));
  loading ??= (async () => {
    if (!isNativeApp) {
      const { getApps, initializeApp } = await import('firebase/app');
      if (getApps().length === 0) initializeApp(webConfig);
    }
    return (await import('@capacitor-firebase/authentication')).FirebaseAuthentication;
  })().catch((e) => { loading = null; throw e; });
  return loading;
}

export class FirebaseAuthError extends Error {
  constructor(public code: string) { super(code); }
}

/** Maps Firebase/plugin errors to the app's error codes (shown through i18n `err.*`). */
export function mapFirebaseError(err: unknown): FirebaseAuthError {
  if (err instanceof FirebaseAuthError) return err;
  const e = err as { code?: unknown; message?: unknown } | null;
  const text = `${typeof e?.code === 'string' ? e.code : ''} ${typeof e?.message === 'string' ? e.message : ''}`.toLowerCase();
  const code =
    /cancel|popup-closed|user-cancelled|16:|12501/.test(text) ? 'firebase_cancelled'
    : /invalid-verification-code|invalid verification code|sms code has expired.*invalid/.test(text) ? 'invalid_code'
    : /code-expired|session-expired|expired/.test(text) ? 'code_expired'
    : /too-many-requests|quota|blocked all requests|unusual activity/.test(text) ? 'otp_hourly_limit'
    : /invalid-phone|phone number.*(invalid|format)/.test(text) ? 'invalid_phone'
    : /network|unavailable|timeout/.test(text) ? 'network_error'
    : 'firebase_failed';
  return new FirebaseAuthError(code);
}

/** Exchanges the Firebase session for an ID token, then drops the Firebase session: our server's session is the one that counts. */
async function takeIdToken(fa: Plugin): Promise<string> {
  const { token } = await fa.getIdToken({ forceRefresh: false });
  if (!token) throw new FirebaseAuthError('firebase_failed');
  await fa.signOut().catch(() => undefined);
  return token;
}

/** Google account sign-in (account picker on Android, pop-up in a browser). Returns a Firebase ID token. */
export async function firebaseGoogleSignIn(): Promise<string> {
  try {
    const fa = await plugin();
    await fa.signInWithGoogle({ mode: 'popup' });
    return await takeIdToken(fa);
  } catch (err) {
    throw mapFirebaseError(err);
  }
}

export type PhoneStart = { verificationId: string } | { idToken: string };
let recaptcha: { clear: () => void } | null = null;

/**
 * Asks Firebase to text a code to `e164`. Resolves with the verification ID once the SMS is sent or,
 * on Android, directly with an ID token when the phone verifies the number by itself.
 * In a browser, `recaptchaHost` holds Firebase's invisible reCAPTCHA (required by Firebase on the web).
 */
export async function firebaseSendCode(e164: string, recaptchaHost?: HTMLElement | null): Promise<PhoneStart> {
  try {
    const fa = await plugin();
    let verifier: unknown;
    if (!isNativeApp) {
      if (!recaptchaHost) throw new FirebaseAuthError('firebase_failed');
      const { getAuth, RecaptchaVerifier } = await import('firebase/auth');
      recaptcha?.clear();
      const v = new RecaptchaVerifier(getAuth(), recaptchaHost, { size: 'invisible' });
      recaptcha = v;
      verifier = v;
    }
    let resolveFn!: (v: PhoneStart) => void;
    let rejectFn!: (e: unknown) => void;
    const result = new Promise<PhoneStart>((res, rej) => { resolveFn = res; rejectFn = rej; });
    // Listeners are registered (and awaited) before the request, so no event can be missed.
    const handles = await Promise.all([
      fa.addListener('phoneCodeSent', (ev) => resolveFn({ verificationId: ev.verificationId })),
      fa.addListener('phoneVerificationCompleted', () => { takeIdToken(fa).then((idToken) => resolveFn({ idToken }), rejectFn); }),
      fa.addListener('phoneVerificationFailed', (ev) => rejectFn(mapFirebaseError(ev))),
    ]);
    const timer = setTimeout(() => rejectFn(new FirebaseAuthError('network_error')), 90_000);
    void result.catch(() => undefined).finally(() => { clearTimeout(timer); handles.forEach((h) => void h.remove()); });
    await fa.signInWithPhoneNumber({ phoneNumber: e164, ...(verifier ? { recaptchaVerifier: verifier } : {}) });
    return await result;
  } catch (err) {
    throw mapFirebaseError(err);
  }
}

/** Confirms the 6-digit SMS code. Returns a Firebase ID token. */
export async function firebaseConfirmCode(verificationId: string, code: string): Promise<string> {
  try {
    const fa = await plugin();
    await fa.confirmVerificationCode({ verificationId, verificationCode: code });
    return await takeIdToken(fa);
  } catch (err) {
    throw mapFirebaseError(err);
  }
}
