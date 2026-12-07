// ⚠️ DEMO SEED — creates clearly flagged demo accounts (is_demo = true) for development and staging.
// Refuses to run in production. Phone numbers use the +855 10 000 0xx range reserved here for demos.
import { eq } from 'drizzle-orm';
import { loadConfig } from '../config';
import { openDb, type Db } from './client';
import { consents, farmerProfiles, farmTasks, users, type Role } from './schema';
import { CONSENT_VERSION } from '../data/provinces';

export const DEMO_ACCOUNTS: { phone: string; name: string; role: Role }[] = [
  { phone: '+85510000001', name: 'Demo Super Admin', role: 'super_admin' },
  { phone: '+85510000002', name: 'Demo Admin', role: 'admin' },
  { phone: '+85510000003', name: 'Demo Officer', role: 'officer' },
  { phone: '+85510000010', name: 'សុខ ដារ៉ា (Demo farmer)', role: 'farmer' },
];

export async function seedDemo(db: Db) {
  for (const acc of DEMO_ACCOUNTS) {
    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.phone, acc.phone)).limit(1);
    if (existing) continue;
    const [u] = await db.insert(users).values({ phone: acc.phone, displayName: acc.name, role: acc.role, isDemo: true }).returning();
    await db.insert(consents).values({ userId: u.id, type: 'terms_privacy', granted: true, version: CONSENT_VERSION });
    if (acc.role === 'farmer') {
      await db.insert(farmerProfiles).values({
        userId: u.id, provinceCode: 'TKO', district: 'Bati', commune: null, landAreaHa: 2.6, soilType: 'sandy loam (not tested)',
        waterSources: ['canal', 'pond'], farmingTypes: ['rice', 'vegetables', 'poultry', 'cattle', 'fish'],
      });
      await db.insert(consents).values({ userId: u.id, type: 'ai_personalization', granted: true, version: CONSENT_VERSION });
      await db.insert(farmTasks).values([
        { userId: u.id, title: 'ពិនិត្យកម្រិតទឹកក្នុងស្រែ', category: 'water', dueTime: '07:00', done: true },
        { userId: u.id, title: 'ផ្ដល់ចំណីមាន់ពេលព្រឹក', category: 'livestock', dueTime: '07:30', done: true },
        { userId: u.id, title: 'ពិនិត្យរកមមាចត្នោតនៅគល់ស្រូវ', category: 'crop', dueTime: '16:00' },
        { userId: u.id, title: 'កត់ត្រាគុណភាពទឹកស្រះត្រី', category: 'fish', dueTime: '17:00' },
      ]);
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const config = loadConfig();
  if (config.NODE_ENV === 'production') {
    console.error('Refusing to seed demo accounts in production.');
    process.exit(1);
  }
  const handle = await openDb(config);
  await seedDemo(handle.db);
  await handle.close();
  console.log(`Seeded ${DEMO_ACCOUNTS.length} demo accounts (is_demo = true).`);
}
