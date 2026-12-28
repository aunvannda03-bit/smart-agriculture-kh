// @vitest-environment node
// Firestore security rules, tested against the Firestore emulator (CI job "firestore-rules"):
//   npx firebase-tools emulators:exec --only firestore --project demo-smartagri "npm run test:rules"
// 1. Every Firebase-mode scenario runs again with each user signed in under the real rules, so the rules
//    allow everything the app legitimately does.
// 2. Direct writes that skip the app — what an attacker with the public web config could try — fail.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import type { CloudUser } from '../lib/cloud/backend';
import type { Data, Row, Store } from '../lib/cloud/store';
import { OWNER, scenarios } from '../__tests__/cloudScenarios';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = any;
let env: RulesTestEnvironment;
let clock = new Date('2026-12-08T03:00:00Z');

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-smartagri',
    firestore: { rules: readFileSync(new URL('../../../firebase/firestore.rules', import.meta.url), 'utf8') },
  });
});
beforeEach(async () => { await env.clearFirestore(); clock = new Date('2026-12-08T03:00:00Z'); });
afterAll(async () => { await env?.cleanup(); });

/** The Store interface over the (compat) Firestore client that rules-unit-testing provides. */
function compatStore(db: Db): Store {
  return {
    async get(path) { const s = await db.doc(path).get(); return s.exists ? (s.data() as Data) : null; },
    async query(collection, filters = []) {
      let q = db.collection(collection);
      for (const [f, op, v] of filters) q = q.where(f, op, v);
      return ((await q.get()).docs as any[]).map((d): Row => ({ id: d.id, data: d.data() }));
    },
    newId: (collection) => db.collection(collection).doc().id,
    async commit(writes) {
      const b = db.batch();
      for (const w of writes) {
        const ref = db.doc(w.path);
        const data = w.type === 'delete' ? null : JSON.parse(JSON.stringify(w.data));
        if (w.type === 'delete') b.delete(ref);
        else if (w.type === 'set') b.set(ref, data, { merge: !!w.merge });
        else b.update(ref, data);
      }
      await b.commit();
    },
  };
}
const dbFor = (u: CloudUser | null): Db => (u
  ? env.authenticatedContext(u.uid, u.email
    ? { email: u.email, email_verified: u.emailVerified }
    : { firebase: { sign_in_provider: 'anonymous' } } as never).firestore()
  : env.unauthenticatedContext().firestore());
const admin = <T,>(fn: (db: Db) => Promise<T>): Promise<T> => {
  let out!: T;
  return env.withSecurityRulesDisabled(async (ctx) => { out = await fn(ctx.firestore()); }).then(() => out);
};

describe('the app works under the security rules', () => {
  scenarios({
    storeFor: (u) => compatStore(dbFor(u)),
    read: (p) => admin(async (db) => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; }),
    update: (p, d) => admin((db) => db.doc(p).update(d)),
    now: () => clock,
    advance: (ms) => { clock = new Date(clock.getTime() + ms); },
  });
});

describe('direct writes that skip the app are refused', () => {
  const at = '2026-12-08T03:00:00.000Z';
  const user = (uid: string, role = 'farmer', extra: Data = {}) => ({ email: `${uid}@gmail.com`, phone: null, displayName: uid, lang: 'km', role, status: 'active', officerProvinces: [], createdAt: at, updatedAt: at, lastLoginAt: at, ...extra });
  const as = (uid: string, email = `${uid}@gmail.com`) => env.authenticatedContext(uid, { email, email_verified: true }).firestore();
  beforeEach(async () => {
    await admin(async (db) => {
      await db.doc('users/f1').set(user('f1'));
      await db.doc('users/f2').set(user('f2'));
      await db.doc('users/a1').set(user('a1', 'admin'));
      await db.doc('users/a2').set(user('a2', 'admin'));
      await db.doc('users/o1').set(user('o1', 'officer', { officerProvinces: ['KCH'] }));
      await db.doc('users/o2').set(user('o2', 'officer', { officerProvinces: ['PP'] }));
      await db.doc('users/f1/tasks/t1').set({ title: 'secret' });
      await db.doc('profiles/f1').set({ provinceCode: 'KCH', latitude: 12.2, longitude: 104.6 });
      await db.doc('cases/c1').set({ farmerId: 'f1', provinceCode: 'KCH', status: 'open', title: 'x', description: 'y', farmerName: 'f1', farmerPhone: null, updatedAt: at });
      await db.doc('library/d1').set({ status: 'in_review', createdBy: 'a1', titleKm: 'draft' });
      await db.doc('listings/l1').set({ sellerId: 'f1', status: 'pending', reportCount: 0, title: 'rice' });
      await db.doc('audit/x1').set({ actorId: 'a1', action: 'document.created' });
    });
  });

  it('disaster reports: farmers send pending ones only; only published ones are public', async () => {
    const r = { type: 'flood', severity: 'high', provinceCode: 'KCH', district: null, commune: null, village: null, lat: null, lng: null,
      description: 'Water over the fields', photos: [], thumb: null, videoUrl: null, reporterId: 'f1', reporterName: 'f1',
      status: 'pending', published: false, reviewedBy: null, reviewedAt: null, reviewNote: null, alertId: null, createdAt: at, updatedAt: at };
    await assertFails(as('f1').doc('disasters/x1').set({ ...r, status: 'verified' }));
    await assertFails(as('f1').doc('disasters/x1').set({ ...r, published: true }));
    await assertFails(as('f1').doc('disasters/x1').set({ ...r, reporterId: 'f2' }));
    await assertFails(as('f1').doc('disasters/x1').set({ ...r, type: 'earthquake' }));
    await assertSucceeds(as('f1').doc('disasters/x1').set(r));
    await assertFails(as('f2').doc('disasters/x1').get());
    await assertFails(as('f1').doc('disasters/x1').update({ status: 'verified', published: true }));
    await assertFails(as('a1').doc('disasters/x1').update({ status: 'reviewing', published: true, reviewedBy: 'a1', updatedAt: at }));
    await assertFails(as('a1').doc('disasters/x1').update({ status: 'verified', published: true, reviewedBy: 'a2', updatedAt: at }));
    await assertSucceeds(as('a1').doc('disasters/x1').update({ status: 'verified', published: true, reviewedBy: 'a1', reviewedAt: at, updatedAt: at }));
    await assertSucceeds(as('f2').doc('disasters/x1').get());
    await assertFails(as('f1').doc('disasters/x1').delete());
  });

  it('knowledge files: everyone signed in reads, only admins write', async () => {
    const e = { sector: 'cultivation', item: 'rice', topic: 'planting', kind: 'audio', title: 'x', publishedOn: '2026-12-01', audioUrl: 'https://drive.google.com/file/d/a/view' };
    await assertFails(as('f1').doc('knowledgeEntries/e1').set(e));
    await assertSucceeds(as('a1').doc('knowledgeEntries/e1').set(e));
    await assertSucceeds(as('f1').doc('knowledgeEntries/e1').get());
    await assertFails(as('f1').doc('knowledgeEntries/e1').delete());
  });

  it('public services: everyone signed in reads, only admins write', async () => {
    const v = { name: 'Land title', category: 'Land', feeRiel: 50000 };
    await assertFails(as('f1').doc('publicServices/s1').set(v));
    await assertSucceeds(as('a1').doc('publicServices/s1').set(v));
    await assertSucceeds(as('f1').doc('publicServices/s1').get());
    await assertFails(as('f1').doc('publicServices/s1').delete());
  });

  it('only admins write the statistics, and only the one document', async () => {
    const stats = { share: [], valueAdded: [], growth: [], subsectors: [], note: '', updatedAt: at };
    await assertFails(as('f1').doc('stats/agri').set({ ...stats, updatedBy: 'f1' }));
    await assertFails(as('a1').doc('stats/agri').set({ ...stats, updatedBy: 'a2' }));
    await assertFails(as('a1').doc('stats/other').set({ ...stats, updatedBy: 'a1' }));
    await assertFails(as('a1').doc('stats/agri').set({ ...stats, updatedBy: 'a1', extra: 1 }));
    await assertSucceeds(as('a1').doc('stats/agri').set({ ...stats, updatedBy: 'a1' }));
    await assertSucceeds(as('f1').doc('stats/agri').get());
  });

  it('nobody signed out can read anything', async () => {
    const db = env.unauthenticatedContext().firestore();
    await assertFails(db.doc('users/f1').get());
    await assertFails(db.collection('library').where('status', '==', 'approved').get());
  });

  it('a farmer cannot give themselves a role or unsuspend themselves', async () => {
    await assertFails(as('f1').doc('users/f1').update({ role: 'admin' }));
    await assertFails(as('f1').doc('users/f1').update({ officerProvinces: ['KCH'] }));
    await assertSucceeds(as('f1').doc('users/f1').update({ displayName: 'Sokha' }));
    await admin((db) => db.doc('users/f1').update({ status: 'suspended' }));
    await assertFails(as('f1').doc('users/f1').update({ status: 'active' }));
    await assertFails(as('f1').doc('users/f1/tasks/t1').get()); // suspended: no access to records
  });

  it('only the owner’s verified Google address can create a super admin', async () => {
    const base = user('n1', 'super_admin', { email: 'n1@gmail.com' });
    await assertFails(as('n1').doc('users/n1').set(base));
    await assertFails(as('n1').doc('users/n1').set({ ...base, role: 'farmer', officerProvinces: ['KCH'] }));
    await assertSucceeds(as('n1').doc('users/n1').set({ ...base, role: 'farmer' }));
    await assertSucceeds(as('n2', OWNER).doc('users/n2').set({ ...user('n2', 'super_admin'), email: OWNER }));
    await assertFails(env.authenticatedContext('n3', { email: OWNER, email_verified: false }).firestore().doc('users/n3').set({ ...user('n3', 'super_admin'), email: OWNER }));
  });

  it('a guest cannot claim an email that is not theirs', async () => {
    await admin((db) => db.doc('users/g9').set(user('g9', 'farmer', { email: null })));
    const guest = env.authenticatedContext('g9', { firebase: { sign_in_provider: 'anonymous' } } as never).firestore();
    await assertFails(guest.doc('users/g9').update({ email: 'boss@gmail.com' }));
    await assertFails(as('g9', 'other@gmail.com').doc('users/g9').update({ email: 'boss@gmail.com' }));
    await assertSucceeds(as('g9', 'g9real@gmail.com').doc('users/g9').update({ email: 'g9real@gmail.com' }));
    await assertFails(as('g9', 'g9real@gmail.com').doc('users/g9').update({ email: 'again@gmail.com' }));
  });

  it('farmers cannot see each other’s records or location', async () => {
    await assertFails(as('f2').doc('users/f1/tasks/t1').get());
    await assertFails(as('f2').collection('users/f1/tasks').get());
    await assertFails(as('f2').doc('profiles/f1').get());
    await assertFails(as('f2').doc('users/f1').get());
    await assertFails(as('f2').doc('users/f1/tasks/t2').set({ title: 'planted' }));
    await assertSucceeds(as('f1').doc('users/f1/tasks/t1').get());
  });

  it('admins manage roles only below their own', async () => {
    await assertSucceeds(as('a1').doc('users/f1').update({ role: 'officer' }));
    await assertFails(as('a1').doc('users/f1').update({ role: 'admin' }));
    await assertFails(as('a1').doc('users/a2').update({ role: 'farmer' }));
    await assertFails(as('a1').doc('users/a1').update({ role: 'super_admin' }));
    await assertFails(as('a1').doc('users/f1').update({ displayName: 'renamed' }));
  });

  it('admins publish library documents themselves, in their own name; farmers cannot', async () => {
    const approve = { status: 'approved', reviewedBy: 'a1', reviewedAt: at, updatedAt: at };
    await assertFails(as('a2').doc('library/d1').update({ ...approve, reviewedBy: 'a1' }));
    await assertFails(as('a1').doc('library/d1').update({ ...approve, createdBy: 'a2' }));
    await assertSucceeds(as('a1').doc('library/d1').update(approve));
    await assertSucceeds(as('a1').doc('library/d3').set({ status: 'approved', createdBy: 'a1', reviewedBy: 'a1', titleKm: 'x' }));
    await assertFails(as('a1').doc('library/d4').set({ status: 'approved', createdBy: 'a1', reviewedBy: null, titleKm: 'x' }));
    await assertFails(as('f1').doc('library/d2').set({ status: 'approved', createdBy: 'f1', reviewedBy: null }));
    await assertFails(as('f1').doc('library/d1').update({ titleKm: 'edited after approval' }));
  });

  it('cases are visible only to the farmer, officers covering the province and admins', async () => {
    await assertSucceeds(as('f1').doc('cases/c1').get());
    await assertSucceeds(as('o1').doc('cases/c1').get());
    await assertSucceeds(as('a1').doc('cases/c1').get());
    await assertFails(as('o2').doc('cases/c1').get());
    await assertFails(as('f2').doc('cases/c1').get());
    await assertFails(as('f1').doc('cases/c1').update({ status: 'resolved' }));
    await assertFails(as('f1').collection('cases/c1/messages').doc('m1').set({ authorId: 'f1', authorRole: 'officer', body: 'fake officer', createdAt: at }));
    await assertFails(as('f2').doc('cases/c2').set({ farmerId: 'f1', provinceCode: 'KCH', type: 'other', title: 'abc', description: 'not mine', officerId: null, urgent: false, status: 'open', createdAt: at, updatedAt: at, farmerName: 'f1', farmerPhone: null }));
  });

  it('sellers cannot approve their own listing; reports are one per person', async () => {
    await assertFails(as('f1').doc('listings/l1').update({ status: 'active' }));
    await assertFails(as('f2').doc('listings/l1').get());
    await admin((db) => db.doc('listings/l1').update({ status: 'active' }));
    await assertFails(as('f2').doc('listings/l1').update({ reportCount: 5 }));
    await assertFails(as('f2').doc('listings/l1').update({ status: 'removed' }));
  });

  it('notifications and the audit trail cannot be forged or read by others', async () => {
    await assertFails(as('f2').doc('users/f1/notifications/n1').set({ kind: 'x', titleKey: 'notif.caseReply', params: {}, link: '/', readAt: null, from: 'a1', createdAt: at }));
    await assertFails(as('f2').doc('users/f1/notifications/n1').set({ kind: 'x', titleKey: 'anything.else', params: {}, link: '/', readAt: null, from: 'f2', createdAt: at }));
    await assertFails(as('f1').doc('audit/x1').get());
    await assertFails(as('a1').doc('audit/x1').update({ action: 'nothing happened' }));
    await assertFails(as('f1').doc('audit/x2').set({ actorId: 'a1', action: 'blame someone else' }));
  });
});

it('runs against the emulator', () => expect(process.env.FIRESTORE_EMULATOR_HOST).toBeTruthy());
