import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Knex } from 'knex';
import { configured, configuredDatabaseFile } from '../start/database.ts';

// Copies the data of GT7 Tutor 1.x from PostgreSQL into the SQLite database file. It runs once per installation.

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const serverImport = new URL('../../apps/server/dist/storage/knex.provider.js', import.meta.url);
const clientImport = new URL('../../apps/server/dist/storage/sqlite-client.js', import.meta.url);

export const DEFAULT_POSTGRES_URL = 'postgres://gt7:gt7@127.0.0.1:5432/gt7_tutor';
export const LAST_POSTGRES_MIGRATION = '015-circuit-experience-sectors.cjs';

// Parents come before children. exercises.active_reference_id points forward to references,
// so the foreign keys are checked at the commit and not at each insert.
export const TABLES = ['users', 'sessions', 'settings', 'exercises', 'captures', 'references', 'attempts', 'cue_events', 'attempt_findings', 'attempt_comparisons', 'races', 'race_laps', 'race_events'];

export type Column = { name: string; type: string };
type Row = Record<string, unknown>;

// pg gives jsonb as parsed values. A JSON string such as the game version must stay a JSON string in SQLite.
export function sqliteRow(row: Row, columns: Column[]): Row {
  const out: Row = {};
  for (const { name, type } of columns) {
    if (!(name in row)) continue;
    const value = row[name];
    out[name] = type.toLowerCase() === 'json' && value !== null && value !== undefined ? JSON.stringify(value) : value;
  }
  return out;
}

export function postgresUrl(env: NodeJS.ProcessEnv, envFileText: string | null): string {
  return configured(env, envFileText, 'DATABASE_URL') ?? DEFAULT_POSTGRES_URL;
}

type InsertRows = (db: Knex.Transaction, table: string, rows: object[]) => Promise<void>;

async function copyTables(source: Knex, target: Knex, insertRows: InsertRows): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  await target.transaction(async trx => {
    await trx.raw('pragma defer_foreign_keys = on');
    for (const table of TABLES) {
      const columns = await trx.raw<Column[]>('select name, type from pragma_table_info(?)', [table]);
      const rows = (await source(table).select()) as Row[];
      await insertRows(trx, table, rows.map(row => sqliteRow(row, columns)));
      counts[table] = rows.length;
    }
  });
  return counts;
}

async function main(): Promise<void> {
  const envFile = join(repoRoot, '.env');
  const envText = existsSync(envFile) ? readFileSync(envFile, 'utf8') : null;
  const databaseFile = resolve(repoRoot, configuredDatabaseFile(process.env, envText));
  const url = postgresUrl(process.env, envText);
  if (!existsSync(serverImport)) throw new Error('The server is not built. Run pnpm --filter @gt7/server... run build.');

  console.log('Starting the PostgreSQL container of GT7 Tutor 1.x (docker compose up -d --wait postgres)');
  const compose = spawnSync('docker', ['compose', 'up', '-d', '--wait', 'postgres'], { cwd: repoRoot, stdio: 'inherit' });
  if (compose.status !== 0) console.log('Docker did not start the container. The import tries to connect to DATABASE_URL anyway.');

  const { default: knex } = await import('knex');
  const { openDatabase } = (await import(serverImport.href)) as { openDatabase(file: string): Promise<Knex> };
  const { insertRows } = (await import(clientImport.href)) as { insertRows: InsertRows };
  const source = knex({ client: 'pg', connection: url });
  const target = await openDatabase(databaseFile);
  try {
    if (!(await source.schema.hasTable('knex_migrations'))) throw new Error(`The PostgreSQL database at ${new URL(url).host} has no GT7 Tutor tables. There is nothing to import.`);
    const done = (await source('knex_migrations').pluck<string[]>('name')).includes(LAST_POSTGRES_MIGRATION);
    if (!done) throw new Error(`The PostgreSQL database is not at migration ${LAST_POSTGRES_MIGRATION}. Start GT7 Tutor 1.x once with this database, then import again.`);
    if (await target('users').first('id')) throw new Error(`${databaseFile} already has profiles. Run pnpm db:reset first to import into an empty database.`);
    const counts = await copyTables(source, target, insertRows);
    for (const table of TABLES) console.log(`${table}: ${counts[table]}`);
    console.log(`The data is in ${databaseFile}. Raw captures stay in DATA_DIR/raw. Remove DATABASE_URL from .env. Then "docker compose down" stops PostgreSQL.`);
  } finally {
    await source.destroy();
    await target.destroy();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
