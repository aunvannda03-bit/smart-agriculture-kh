// Turns the app's API requests into calls to the Firestore backend (Firebase mode, no server).
import { firebaseAuth, firebaseSignOut, OWNER_EMAIL } from '../firebase';
import { handle, type CloudUser, type Ctx } from './backend';
import { firestoreStore, type Store } from './store';

let storeP: Promise<Store> | null = null;
const store = () => (storeP ??= firestoreStore().catch((e) => { storeP = null; throw e; }));

async function currentUser(): Promise<CloudUser | null> {
  const auth = await firebaseAuth();
  await auth.authStateReady();
  const u = auth.currentUser;
  if (!u) return null;
  return { uid: u.uid, email: u.email, emailVerified: u.emailVerified, phone: u.phoneNumber, displayName: u.displayName };
}

/** Is someone signed in with Firebase on this device? (Firebase keeps the session between app starts.) */
export async function cloudSignedIn(): Promise<boolean> {
  return (await currentUser()) !== null;
}

export async function cloudFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase();
  if (path === '/auth/logout') {
    await firebaseSignOut().catch(() => undefined);
    return Response.json({ ok: true });
  }
  const ctx: Ctx = { store: await store(), user: await currentUser(), ownerEmail: OWNER_EMAIL };
  const body = typeof init.body === 'string' && init.body ? JSON.parse(init.body) : undefined;
  const reply = await handle(ctx, method, path, body);
  if (reply.status === 0) throw new Error('network');
  const headers = new Headers(reply.headers);
  if (typeof reply.body === 'string') return new Response(reply.body, { status: reply.status, headers });
  headers.set('Content-Type', 'application/json');
  return new Response(JSON.stringify(reply.body), { status: reply.status, headers });
}
