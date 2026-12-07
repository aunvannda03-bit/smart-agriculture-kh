import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import * as schema from './schema';
import type { Config } from '../config';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = PgDatabase<any, typeof schema>;
export interface DbHandle { db: Db; close: () => Promise<void> }

const here = path.dirname(fileURLToPath(import.meta.url));
/** drizzle/ sits next to src/ in dev and next to dist/ after bundling. */
export const MIGRATIONS_DIR = path.resolve(here, here.endsWith(path.join('src', 'db')) || here.endsWith(path.join('dist', 'db')) ? '../../drizzle' : '../drizzle');

export async function openDb(config: Pick<Config, 'DB_DRIVER' | 'DATABASE_URL' | 'PGLITE_DIR'>): Promise<DbHandle> {
  if (config.DB_DRIVER === 'pglite') {
    const { PGlite } = await import('@electric-sql/pglite');
    const { drizzle } = await import('drizzle-orm/pglite');
    const client = new PGlite(config.PGLITE_DIR);
    return { db: drizzle(client, { schema }) as unknown as Db, close: () => client.close() };
  }
  const { Pool } = await import('pg');
  const { drizzle } = await import('drizzle-orm/node-postgres');
  const pool = new Pool({ connectionString: config.DATABASE_URL, max: 10 });
  return { db: drizzle(pool, { schema }) as unknown as Db, close: () => pool.end() };
}

export async function migrateDb(handle: DbHandle, driver: Config['DB_DRIVER']): Promise<void> {
  if (driver === 'pglite') {
    const { migrate } = await import('drizzle-orm/pglite/migrator');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await migrate(handle.db as any, { migrationsFolder: MIGRATIONS_DIR });
  } else {
    const { migrate } = await import('drizzle-orm/node-postgres/migrator');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await migrate(handle.db as any, { migrationsFolder: MIGRATIONS_DIR });
  }
}
