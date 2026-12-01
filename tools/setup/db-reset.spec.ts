import { describe, expect, it } from 'vitest';
import { dbResetPlan } from './db-reset.ts';

describe('pnpm db:reset', () => {
  it('db_reset_plan_removes_the_database_and_its_wal_files', () => {
    expect(dbResetPlan('data/gt7-tutor.sqlite', '/repo')).toEqual(['/repo/data/gt7-tutor.sqlite', '/repo/data/gt7-tutor.sqlite-wal', '/repo/data/gt7-tutor.sqlite-shm']);
    expect(dbResetPlan('/srv/gt7.sqlite', '/repo')[0]).toBe('/srv/gt7.sqlite');
  });
});
