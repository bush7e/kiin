// Starts a local PostgreSQL for development only (no install needed).
// Production should point DATABASE_URL at a real PostgreSQL server instead.
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const databaseDir = path.join(root, '..', '.pgdata');
const DB_NAME = 'visitor_permit';

const pg = new EmbeddedPostgres({
  databaseDir,
  user: 'postgres',
  password: 'postgres',
  port: 5433,
  persistent: true,
  // Without this, initdb on Thai Windows picks WIN874 and rejects many UTF-8 characters.
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
});

const isNew = !existsSync(path.join(databaseDir, 'PG_VERSION'));
if (isNew) await pg.initialise();
await pg.start();
if (isNew) await pg.createDatabase(DB_NAME);

console.log(`PostgreSQL ready: postgresql://postgres:postgres@localhost:5433/${DB_NAME}`);
console.log('Press Ctrl+C to stop.');

const shutdown = async () => {
  await pg.stop();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
setInterval(() => {}, 1 << 30);
