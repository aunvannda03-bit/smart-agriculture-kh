import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { GoogleIdentity } from './google';

// Firebase Authentication (same Firebase project setup as the Digital Care app).
// The app signs in with Firebase (Google account or phone number + SMS code sent by Firebase), then
// sends the Firebase ID token here. We verify it ourselves against Google's published Firebase keys
// (signature, issuer, audience = project ID, expiry) — no service-account secret is needed.
// https://firebase.google.com/docs/auth/admin/verify-id-tokens#verify_id_tokens_using_a_third-party_jwt_library

export const FIREBASE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

export type FirebaseIdentity =
  | { provider: 'google'; uid: string; google: GoogleIdentity }
  | { provider: 'phone'; uid: string; phone: string };

export type FirebaseVerifier = (idToken: string) => Promise<FirebaseIdentity>;

export function createFirebaseVerifier(projectId: string, keys: JWTVerifyGetKey = createRemoteJWKSet(new URL(FIREBASE_JWKS_URL))): FirebaseVerifier {
  if (!projectId) throw new Error('A Firebase project ID is required');
  return async (idToken) => {
    const { payload } = await jwtVerify(idToken, keys, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      algorithms: ['RS256'],
    });
    if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) throw new Error('missing sub');
    if (typeof payload.auth_time !== 'number' || payload.auth_time > Date.now() / 1000 + 60) throw new Error('bad auth_time');
    const fb = (payload.firebase ?? {}) as { sign_in_provider?: unknown; identities?: Record<string, unknown> };

    if (fb.sign_in_provider === 'google.com') {
      const ids = fb.identities?.['google.com'];
      const googleSub = Array.isArray(ids) && typeof ids[0] === 'string' ? ids[0] : null;
      if (!googleSub) throw new Error('missing google identity');
      const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
      const emailVerified = payload.email_verified === true;
      return {
        provider: 'google',
        uid: payload.sub,
        // Keyed on the Google account ID, so a person who signed in with Google before Firebase
        // keeps the same account.
        google: {
          sub: googleSub,
          email,
          emailVerified,
          name: typeof payload.name === 'string' ? payload.name.slice(0, 80) : null,
          hostedDomain: null, // Firebase tokens don't carry Google's `hd` claim
          emailAuthoritative: !!email && emailVerified && email.endsWith('@gmail.com'),
        },
      };
    }
    if (fb.sign_in_provider === 'phone') {
      if (typeof payload.phone_number !== 'string' || !payload.phone_number) throw new Error('missing phone');
      return { provider: 'phone', uid: payload.sub, phone: payload.phone_number };
    }
    throw new Error('unsupported sign-in provider');
  };
}
