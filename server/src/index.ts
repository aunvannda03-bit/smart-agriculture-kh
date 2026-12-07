import { loadConfig } from './config';
import { migrateDb, openDb } from './db/client';
import { DevSmsProvider, LocalDiskStorage, NotConfiguredSmsProvider } from './lib/services';
import { buildApp } from './app';
import { createGoogleVerifier } from './lib/google';

async function main() {
  const config = loadConfig();
  const handle = await openDb(config);
  // PGlite (local dev without PostgreSQL) migrates automatically; PostgreSQL uses `npm run db:migrate`.
  if (config.DB_DRIVER === 'pglite') await migrateDb(handle, 'pglite');

  const sms = config.SMS_PROVIDER === 'dev' ? new DevSmsProvider((m) => console.warn(m)) : new NotConfiguredSmsProvider();
  const google = config.googleClientIds.length ? createGoogleVerifier(config.googleClientIds) : null;
  const app = await buildApp({ config, db: handle.db, sms, storage: new LocalDiskStorage(config.UPLOAD_DIR), google });
  if (!google) app.log.warn('GOOGLE_CLIENT_IDS is empty: Google sign-in is disabled.');
  if (config.SMS_PROVIDER === 'none') app.log.warn('SMS_PROVIDER=none: sign-in codes cannot be sent until an SMS gateway adapter is configured.');

  const shutdown = async () => {
    await app.close();
    await handle.close();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  await app.listen({ host: config.HOST, port: config.PORT });
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
