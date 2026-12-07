import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

// Google Sign-In: the browser obtains an ID token from Google Identity Services and sends it here.
// We verify it ourselves (signature via Google's published keys, issuer, audience, expiry) — the
// token is never trusted just because it arrived. https://developers.google.com/identity/gsi/web/guides/verify-google-id-token

export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];

export interface GoogleIdentity {
  sub: string;              // stable, never reused: the account identifier
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  hostedDomain: string | null;
  /** True when Google is authoritative for the email, so it may be used to find an existing account. */
  emailAuthoritative: boolean;
}

export type GoogleVerifier = (credential: string) => Promise<GoogleIdentity>;

export function createGoogleVerifier(clientIds: string[], keys: JWTVerifyGetKey = createRemoteJWKSet(new URL(GOOGLE_JWKS_URL))): GoogleVerifier {
  if (clientIds.length === 0) throw new Error('At least one Google client ID is required');
  return async (credential) => {
    const { payload } = await jwtVerify(credential, keys, { issuer: ISSUERS, audience: clientIds, algorithms: ['RS256'] });
    if (typeof payload.sub !== 'string' || !payload.sub) throw new Error('missing sub');
    const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
    const emailVerified = payload.email_verified === true;
    const hostedDomain = typeof payload.hd === 'string' ? payload.hd : null;
    return {
      sub: payload.sub,
      email,
      emailVerified,
      name: typeof payload.name === 'string' ? payload.name.slice(0, 80) : null,
      hostedDomain,
      // Google's guidance: authoritative for @gmail.com, or for verified addresses on a Google-hosted domain.
      emailAuthoritative: !!email && emailVerified && (email.endsWith('@gmail.com') || !!hostedDomain),
    };
  };
}
