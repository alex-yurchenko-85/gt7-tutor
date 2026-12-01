import { rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import knex, { type Knex } from 'knex';
import { migrationConfig, openDatabase } from '../../src/storage/knex.provider.js';
import { sqliteConfig } from '../../src/storage/sqlite-client.js';
import { testTempDir } from '../../../../tools/testing/temp-root.js';

export { migrationConfig };

export type DisposableDatabase = { file: string; drop(): Promise<void> };

export function connect(file: string): Knex {
  return knex(sqliteConfig(file));
}

export function createDisposableDatabase(): DisposableDatabase {
  const file = join(testTempDir('gt7-db-'), 'test.sqlite');
  return { file, drop: () => rm(dirname(file), { recursive: true, force: true }) };
}

export async function createMigratedDatabase(): Promise<DisposableDatabase> {
  const database = createDisposableDatabase();
  await (await openDatabase(database.file)).destroy();
  return database;
}

// Deleting users cascades to every row that a profile owns, sessions included.
export async function clearTables(db: Knex, ...tables: string[]): Promise<void> {
  await db.transaction(async trx => {
    for (const table of tables) await trx(table).delete();
  });
}
