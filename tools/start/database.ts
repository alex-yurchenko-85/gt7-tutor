import { join } from 'node:path';
import { parseEnv } from 'node:util';

export const DATABASE_FILE_NAME = 'gt7-tutor.sqlite';
export const DEFAULT_DATA_DIR = './data';
export const DEMO_DIR = '.demo';

function configured(env: NodeJS.ProcessEnv, envFileText: string | null, key: string): string | undefined {
  if (env[key]) return env[key];
  if (envFileText === null) return undefined;
  return parseEnv(envFileText)[key] || undefined;
}

// The same rule as the server: DATABASE_FILE, else gt7-tutor.sqlite in DATA_DIR. The path is relative to the repository.
export function configuredDatabaseFile(env: NodeJS.ProcessEnv, envFileText: string | null): string {
  return configured(env, envFileText, 'DATABASE_FILE') ?? join(configured(env, envFileText, 'DATA_DIR') ?? DEFAULT_DATA_DIR, DATABASE_FILE_NAME);
}

// SQLite keeps uncommitted pages of a WAL database in two files next to the database file.
export function databaseFiles(file: string): string[] {
  return [file, `${file}-wal`, `${file}-shm`];
}

// GT7 Tutor 1.x kept its data in PostgreSQL. Such an installation still has DATABASE_URL in .env.
export function postgresDatabaseUrl(envFileText: string | null): string | null {
  if (envFileText === null) return null;
  const url = parseEnv(envFileText).DATABASE_URL;
  return url && /^postgres(ql)?:\/\//.test(url) ? url : null;
}
