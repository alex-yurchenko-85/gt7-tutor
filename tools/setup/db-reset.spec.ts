import { describe, expect, it } from 'vitest';
import { dbResetPlan } from './db-reset.ts';

describe('pnpm db:reset', () => {
  it('db_reset_plan_removes_the_database_and_its_wal_files', () => {
    expect(dbResetPlan('data/gt7-tutor.sqlite', '/repo')).toEqual(['/repo/data/gt7-tutor.sqlite', '/repo/data/gt7-tutor.sqlite-wal', '/repo/data/gt7-tutor.sqlite-shm']);
    expect(dbResetPlan('/srv/gt7.sqlite', '/repo')[0]).toBe('/srv/gt7.sqlite');
  });
});

describe('db:reset server port', () => {
  it('server_port_prefers_process_env_then_env_file_then_3000', async () => {
    const { serverPort } = await import('./db-reset.ts');
    expect(serverPort({ HTTP_PORT: '4000' }, 'HTTP_PORT=3500\n')).toBe(4000);
    expect(serverPort({}, 'HTTP_PORT=3500\n')).toBe(3500);
    expect(serverPort({}, null)).toBe(3000);
  });
});
