import { describe, expect, it } from 'vitest';
import { DATABASE_FILE_NAME as SERVER_DATABASE_FILE_NAME } from '../../apps/server/src/config/app-config.ts';
import { configuredDatabaseFile, DATABASE_FILE_NAME, databaseFiles, DEMO_DIR, isPostgresUrl } from './database.ts';

describe('database helpers', () => {
  it('database_constants_have_the_agreed_values', () => {
    expect(DATABASE_FILE_NAME).toBe('gt7-tutor.sqlite');
    expect(DATABASE_FILE_NAME).toBe(SERVER_DATABASE_FILE_NAME);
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

  it('postgres_url_is_recognised', () => {
    expect(isPostgresUrl('postgres://gt7:gt7@127.0.0.1:5432/gt7_tutor')).toBe(true);
    expect(isPostgresUrl('postgresql://host/db')).toBe(true);
    expect(isPostgresUrl('')).toBe(false);
    expect(isPostgresUrl(undefined)).toBe(false);
  });
});
