import type { FactoryProvider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { fileURLToPath } from 'node:url';
import knex, { type Knex } from 'knex';
import { sqliteConfig } from './sqlite-client.js';

export const KNEX = Symbol('KNEX');

export const MIGRATIONS_DIR = fileURLToPath(new URL('../../db/migrations', import.meta.url));

export function migrationConfig(): Knex.MigratorConfig {
  return { directory: MIGRATIONS_DIR, loadExtensions: ['.cjs'] };
}

// resetCommand names the start command that makes this database again, for the message when a migration fails.
export async function openDatabase(filename: string, resetCommand = './start.sh --reset'): Promise<Knex> {
  const db = knex(sqliteConfig(filename));
  try {
    await db.migrate.latest(migrationConfig());
  } catch (error) {
    await db.destroy();
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`The database ${filename} cannot be updated: ${reason}. ${resetCommand} makes it again and removes all GT7 Tutor data.`, { cause: error });
  }
  return db;
}

export const knexProvider: FactoryProvider<Promise<Knex>> = {
  provide: KNEX,
  inject: [ConfigService],
  useFactory: (config: ConfigService) =>
    openDatabase(config.getOrThrow<string>('DATABASE_FILE'), config.get<boolean>('DEMO_MODE') ? './start.sh --demo --reset' : './start.sh --reset')
};
