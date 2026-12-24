// Firebase, set up the same way as the Digital Care app.
// - Sign-in: the Google account on the phone (native Credential Manager through
//   @capacitor-firebase/authentication), or a Google pop-up in a browser. Either way the Firebase JS SDK
//   ends up signed in, which is what Firestore uses.
// - With no server configured (VITE_API_URL empty) the app keeps its data in Cloud Firestore
//   (lib/cloud/*), so nothing needs hosting. With a server, the Firebase ID token is exchanged for the
//   server's own session instead.
// The web config is public (not a secret). In the APK, CI takes it from google-services.json, which comes
// from the GOOGLE_SERVICES_JSON secret and is never committed.
import { Capacitor } from '@capacitor/core';
import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';

const env = import.meta.env;
export const webConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY ?? '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: env.VITE_FIREBASE_PROJECT_ID ?? '',
  appId: env.VITE_FIREBASE_APP_ID ?? '',
};

export const isNativeApp = Capacitor.isNativePlatform();
const webConfigComplete = !!(webConfig.apiKey && webConfig.authDomain && webConfig.projectId && webConfig.appId);
/** On Android also requires the native plugin, which is only built in with google-services.json (VITE_FIREBASE_NATIVE=true). */
export const firebaseEnabled = webConfigComplete && (!isNativeApp || env.VITE_FIREBASE_NATIVE === 'true');
/** Google address of the app owner: their first sign-in becomes super admin (must match firebase/firestore.rules). */
export const OWNER_EMAIL: string = env.VITE_OWNER_EMAIL || 'aunvannda06@gmail.com';

let appP: Promise<FirebaseApp> | null = null;
export function firebaseApp(): Promise<FirebaseApp> {
  if (!firebaseEnabled) return Promise.reject(new FirebaseAuthError('firebase_not_configured'));
  appP ??= import('firebase/app').then(async ({ getApps, initializeApp }) => {
    const existing = getApps()[0];
    if (existing) return existing;
    const app = initializeApp(webConfig);
    await startAppCheck(app);
    return app;
  });
  return appP;
}
/**
 * App Check (optional). When it is *enforced* in the Firebase console, Firestore, sign-in and Gemini only
 * answer requests that carry an App Check token:
 * - test builds: a debug token (VITE_APPCHECK_DEBUG_TOKEN, from the APPCHECK_DEBUG_TOKEN secret), registered
 *   in Firebase → App Check → Apps → ⋮ → Manage debug tokens;
 * - website: reCAPTCHA Enterprise (VITE_RECAPTCHA_ENTERPRISE_KEY).
 * Without either, nothing is attached — fine while enforcement is off.
 */
async function startAppCheck(app: FirebaseApp): Promise<void> {
  const debugToken = env.VITE_APPCHECK_DEBUG_TOKEN;
  const siteKey = env.VITE_RECAPTCHA_ENTERPRISE_KEY;
  if (!debugToken && !siteKey) return;
  const { initializeAppCheck, CustomProvider, ReCaptchaEnterpriseProvider } = await import('firebase/app-check');
  if (debugToken) (globalThis as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string }).FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;
  initializeAppCheck(app, {
    // With a debug token the SDK never calls the provider.
    provider: siteKey ? new ReCaptchaEnterpriseProvider(siteKey) : new CustomProvider({ getToken: () => Promise.reject(new Error('no App Check provider')) }),
    isTokenAutoRefreshEnabled: true,
  });
}

export async function firebaseAuth(): Promise<Auth> {
  const [{ getAuth }, app] = await Promise.all([import('firebase/auth'), firebaseApp()]);
  return getAuth(app);
}

export class FirebaseAuthError extends Error {
  /** `detail`: Firebase's own error code, shown small under the message so problems can be reported. */
  constructor(public code: string, public detail?: string) { super(code); }
}

/** Maps Firebase/plugin errors to the app's error codes (shown through i18n `err.*`). */
export function mapFirebaseError(err: unknown): FirebaseAuthError {
  if (err instanceof FirebaseAuthError) return err;
  const e = err as { code?: unknown; message?: unknown } | null;
  const text = `${typeof e?.code === 'string' ? e.code : ''} ${typeof e?.message === 'string' ? e.message : ''}`.toLowerCase();
  const raw = typeof e?.code === 'string' ? e.code : typeof e?.message === 'string' ? e.message.slice(0, 120) : undefined;
  const code =
    /app-check|appcheck|app check/.test(text) ? 'app_check'
    // Only the person closing the picker is silent. "No credentials" / "[16]" usually mean a setup problem.
    : /popup-closed-by-user|cancelled-popup-request|canceled by the user|cancelled by the user|user canceled|user cancelled|12501/.test(text) ? 'firebase_cancelled'
    : /no credentials|nocredential|\[16\]|16:|account reauth|developer_error|\b10:|default_web_client_id|unregistered|sha-?1|invalid-credential|configuration|28444/.test(text) ? 'firebase_config'
    : /admin-restricted-operation|operation-not-allowed/.test(text) ? 'guest_disabled'
    : /credential-already-in-use|email-already-in-use|provider-already-linked/.test(text) ? 'google_account_in_use'
    : /too-many-requests|quota/.test(text) ? 'otp_hourly_limit'
    : /network|unavailable|timeout/.test(text) ? 'network_error'
    : /user-disabled/.test(text) ? 'account_suspended'
    : 'firebase_failed';
  return new FirebaseAuthError(code, raw);
}

/**
 * Google sign-in. Leaves the Firebase JS SDK signed in and returns its ID token.
 * `keepSession: false` (server mode) signs Firebase out again once the token is taken.
 */
export async function firebaseGoogleSignIn({ keepSession }: { keepSession: boolean }): Promise<string> {
  try {
    const auth = await firebaseAuth();
    const { GoogleAuthProvider, signInWithCredential, signInWithPopup, signOut } = await import('firebase/auth');
    if (isNativeApp) {
      // Native account picker; the plugin hands back Google's ID token and the JS SDK signs in with it.
      await signInWithCredential(auth, await googleCredential());
    } else {
      await signInWithPopup(auth, new GoogleAuthProvider());
    }
    const token = await auth.currentUser!.getIdToken();
    if (!keepSession) await signOut(auth);
    return token;
  } catch (err) {
    throw mapFirebaseError(err);
  }
}

/** Native account picker → Google credential for the Firebase JS SDK. */
async function googleCredential() {
  const { GoogleAuthProvider } = await import('firebase/auth');
  const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
  const r = await FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true });
  const googleIdToken = r.credential?.idToken;
  if (!googleIdToken) throw new FirebaseAuthError('firebase_config', 'no Google ID token');
  return GoogleAuthProvider.credential(googleIdToken);
}

/**
 * "Use without an account": a Firebase guest (anonymous) account, so every feature works and the data is
 * kept in Firestore. The person can link their Gmail later and keep everything (firebaseLinkGoogle).
 */
export async function firebaseGuestSignIn(): Promise<string> {
  try {
    const auth = await firebaseAuth();
    const { signInAnonymously } = await import('firebase/auth');
    const { user } = await signInAnonymously(auth);
    return await user.getIdToken();
  } catch (err) {
    throw mapFirebaseError(err);
  }
}

/** Adds the person's Google account to their guest account: same account, same data, now with Gmail. */
/**
 * A guest signs in with Gmail. A new Gmail account is linked to the guest account, so everything the guest
 * saved stays ('linked'). If that Gmail already has an account in the app, the app signs in to it instead
 * ('switched'): that account's own data is used.
 */
export async function firebaseLinkGoogle(): Promise<'linked' | 'switched'> {
  try {
    const auth = await firebaseAuth();
    const { GoogleAuthProvider, linkWithCredential, linkWithPopup, signInWithCredential } = await import('firebase/auth');
    const user = auth.currentUser;
    if (!user) throw new FirebaseAuthError('unauthorized');
    const inUse = (e: unknown) => /credential-already-in-use|email-already-in-use/.test(String((e as { code?: string })?.code ?? (e as Error)?.message ?? ''));
    if (isNativeApp) {
      const credential = await googleCredential();
      try { await linkWithCredential(user, credential); }
      catch (e) {
        if (!inUse(e)) throw e;
        await signInWithCredential(auth, credential);
        await auth.currentUser?.getIdToken(true);
        return 'switched';
      }
    } else {
      try { await linkWithPopup(user, new GoogleAuthProvider()); }
      catch (e) {
        const credential = inUse(e) ? GoogleAuthProvider.credentialFromError(e as never) : null;
        if (!credential) throw e;
        await signInWithCredential(auth, credential);
        await auth.currentUser?.getIdToken(true);
        return 'switched';
      }
    }
    await user.getIdToken(true); // the new token carries the email the security rules check
    return 'linked';
  } catch (err) {
    throw mapFirebaseError(err);
  }
}

export async function firebaseSignOut(): Promise<void> {
  const auth = await firebaseAuth();
  const { signOut } = await import('firebase/auth');
  await signOut(auth);
  if (isNativeApp) {
    // Also forget the account choice, so the next sign-in shows the account picker again.
    const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
    await FirebaseAuthentication.signOut().catch(() => undefined);
  }
}

/* ---------------- Accounts made by admins (name + password) ---------------- */
// An admin creates an officer's or a farmer's account with a user name and a password. Firebase needs an
// e-mail form, so a plain name becomes name@accounts.smartagri.app (no e-mail is ever sent there).
// Requires Firebase Console → Authentication → Sign-in method → Email/Password: enabled.
export const ACCOUNT_DOMAIN = 'accounts.smartagri.app';
export const accountEmail = (name: string) => {
  const n = name.trim().toLowerCase();
  return n.includes('@') ? n : `${n}@${ACCOUNT_DOMAIN}`;
};
export const accountName = (email: string | null | undefined) => (email?.endsWith(`@${ACCOUNT_DOMAIN}`) ? email.slice(0, -ACCOUNT_DOMAIN.length - 1) : email ?? '');

function mapPasswordError(err: unknown): FirebaseAuthError {
  const text = String((err as { code?: string })?.code ?? (err as Error)?.message ?? '').toLowerCase();
  const code = /invalid-credential|wrong-password|user-not-found|invalid-email|invalid-login/.test(text) ? 'login_failed'
    : /email-already-in-use/.test(text) ? 'username_taken'
    : /weak-password/.test(text) ? 'weak_password'
    : /operation-not-allowed|admin-restricted/.test(text) ? 'password_login_disabled'
    : null;
  return code ? new FirebaseAuthError(code, text.slice(0, 80)) : mapFirebaseError(err);
}

/** Signs in with an admin-made account; returns the ID token. */
export async function firebasePasswordSignIn(name: string, password: string): Promise<string> {
  try {
    const auth = await firebaseAuth();
    const { signInWithEmailAndPassword } = await import('firebase/auth');
    const { user } = await signInWithEmailAndPassword(auth, accountEmail(name), password);
    return await user.getIdToken();
  } catch (err) { throw mapPasswordError(err); }
}

/**
 * Creates someone else's account without signing the admin out: done on a second, separate Firebase
 * app whose session is closed straight after. Returns the new account's id.
 */
export async function firebaseCreateAccount(name: string, password: string): Promise<string> {
  try {
    const [{ initializeApp, getApps, deleteApp }, { getAuth, createUserWithEmailAndPassword, signOut, inMemoryPersistence, setPersistence }] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
    await firebaseApp();
    const second = getApps().find((a) => a.name === 'account-maker') ?? initializeApp(webConfig, 'account-maker');
    try {
      const a = getAuth(second);
      await setPersistence(a, inMemoryPersistence);
      const { user } = await createUserWithEmailAndPassword(a, accountEmail(name), password);
      await signOut(a);
      return user.uid;
    } finally { await deleteApp(second).catch(() => undefined); }
  } catch (err) { throw mapPasswordError(err); }
}

/** The signed-in person changes their own password (accounts made by an admin). */
export async function firebaseChangePassword(current: string, next: string): Promise<void> {
  try {
    const auth = await firebaseAuth();
    const { EmailAuthProvider, reauthenticateWithCredential, updatePassword } = await import('firebase/auth');
    const user = auth.currentUser;
    if (!user?.email) throw new FirebaseAuthError('unauthorized');
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
    await updatePassword(user, next);
  } catch (err) { throw mapPasswordError(err); }
}
