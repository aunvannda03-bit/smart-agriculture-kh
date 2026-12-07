import { loadConfig } from '../config';
import { migrateDb, openDb } from './client';

const config = loadConfig();
const handle = await openDb(config);
await migrateDb(handle, config.DB_DRIVER);
await handle.close();
console.log('Migrations applied.');
