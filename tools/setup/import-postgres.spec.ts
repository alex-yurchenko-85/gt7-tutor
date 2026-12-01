import { describe, expect, it } from 'vitest';
import { DEFAULT_POSTGRES_URL, postgresUrl, sqliteRow, TABLES } from './import-postgres.ts';

describe('pnpm db:import-postgres', () => {
  it('json_columns_are_written_as_json_text', () => {
    const columns = [
      { name: 'key', type: 'text' },
      { name: 'value', type: 'json' },
      { name: 'updated_at', type: 'timestamp' }
    ];
    const updatedAt = new Date('2026-01-02T03:04:05Z');
    expect(sqliteRow({ key: 'gameVersion', value: '1.60', updated_at: updatedAt }, columns)).toEqual({ key: 'gameVersion', value: '"1.60"', updated_at: updatedAt });
    expect(sqliteRow({ key: 'list', value: [1, 2], updated_at: updatedAt }, columns).value).toBe('[1,2]');
  });

  it('columns_unknown_to_sqlite_are_left_out_and_nulls_stay', () => {
    const columns = [
      { name: 'id', type: 'char(36)' },
      { name: 'targets', type: 'json' }
    ];
    expect(sqliteRow({ id: 'a', targets: null, mode: 'guided' }, columns)).toEqual({ id: 'a', targets: null });
  });

  it('postgres_url_prefers_process_env_then_env_file_then_default', () => {
    expect(postgresUrl({ DATABASE_URL: 'postgres://env/db' }, 'DATABASE_URL=postgres://file/db\n')).toBe('postgres://env/db');
    expect(postgresUrl({}, 'DATABASE_URL=postgres://file/db\n')).toBe('postgres://file/db');
    expect(postgresUrl({}, null)).toBe(DEFAULT_POSTGRES_URL);
  });

  it('every_table_is_copied_once', () => {
    expect(new Set(TABLES).size).toBe(13);
  });
});
