import { describe, expect, it } from 'vitest';
import { configuredDatabaseFile, DATABASE_FILE_NAME, databaseFiles, DEMO_DIR, postgresDatabaseUrl } from './database.ts';

describe('database helpers', () => {
  it('database_constants_have_the_agreed_values', () => {
    expect(DATABASE_FILE_NAME).toBe('gt7-tutor.sqlite');
    expect(DEMO_DIR).toBe('.demo');
  });

  it('database_file_prefers_process_env_then_env_file_then_the_data_folder', () => {
    const file = 'DATABASE_FILE=from-file.sqlite\nDATA_DIR=./file-data\n';
    expect(configuredDatabaseFile({ DATABASE_FILE: 'from-env.sqlite' }, file)).toBe('from-env.sqlite');
    expect(configuredDatabaseFile({}, file)).toBe('from-file.sqlite');
    expect(configuredDatabaseFile({ DATA_DIR: '/srv/gt7' }, 'PORT=1\n')).toBe('/srv/gt7/gt7-tutor.sqlite');
    expect(configuredDatabaseFile({}, 'DATA_DIR=./file-data\n')).toBe('file-data/gt7-tutor.sqlite');
    expect(configuredDatabaseFile({}, null)).toBe('data/gt7-tutor.sqlite');
  });

  it('database_files_include_the_wal_files', () => {
    expect(databaseFiles('data/gt7-tutor.sqlite')).toEqual(['data/gt7-tutor.sqlite', 'data/gt7-tutor.sqlite-wal', 'data/gt7-tutor.sqlite-shm']);
  });

  it('postgres_url_comes_only_from_an_old_env_file', () => {
    expect(postgresDatabaseUrl('DATABASE_URL=postgres://gt7:gt7@127.0.0.1:5432/gt7_tutor\n')).toBe('postgres://gt7:gt7@127.0.0.1:5432/gt7_tutor');
    expect(postgresDatabaseUrl('DATABASE_URL=\n')).toBeNull();
    expect(postgresDatabaseUrl('HTTP_PORT=3000\n')).toBeNull();
    expect(postgresDatabaseUrl(null)).toBeNull();
  });
});
