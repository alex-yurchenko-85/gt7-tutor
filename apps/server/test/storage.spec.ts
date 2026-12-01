import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { Knex } from 'knex';
import { ConfigModule } from '@nestjs/config';
import { KNEX, openDatabase } from '../src/storage/knex.provider.js';
import { insertRows, MAX_INSERT_ROWS } from '../src/storage/sqlite-client.js';
import { StorageModule } from '../src/storage/storage.module.js';
import { SQLITE_CONSTRAINT_CHECK, SQLITE_CONSTRAINT_FOREIGNKEY } from '../src/storage/sqlite-errors.js';
import { connect, createDisposableDatabase, createMigratedDatabase, migrationConfig, type DisposableDatabase } from './support/database.js';
import { testTempDir } from '../../../tools/testing/temp-root.js';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const applicationTables = ['users', 'sessions', 'settings', 'exercises', 'captures', 'references', 'attempts', 'cue_events', 'attempt_findings', 'attempt_comparisons', 'races', 'race_laps', 'race_events'];

async function tableNames(db: Knex): Promise<string[]> {
  const rows = await db.raw<{ name: string }[]>("select name from sqlite_master where type = 'table' and name not like 'knex_%' and name not like 'sqlite_%'");
  return rows.map(row => row.name).sort();
}

async function withDatabase(test: (db: Knex) => Promise<void>): Promise<void> {
  const database = createDisposableDatabase();
  const db = connect(database.file);
  try {
    await test(db);
  } finally {
    await db.destroy();
    await database.drop();
  }
}

async function seedOwner(db: Knex, exerciseName: string, userName = 'migrator') {
  const [user] = await db('users').insert({ name: userName, password_hash: 'x' }).returning('id');
  const [exercise] = await db('exercises').insert({ user_id: user.id, family: 'Licence', name: exerciseName }).returning('id');
  const [capture] = await db('captures').insert({ user_id: user.id, purpose: 'demo', raw_path: 'raw/seed.ndjson', started_at: new Date() }).returning('id');
  return { user, exercise, capture };
}

describe('database schema', () => {
  it('migration_up_down_up', async () => {
    await withDatabase(async db => {
      await db.migrate.latest(migrationConfig());
      expect(await tableNames(db)).toEqual([...applicationTables].sort());
      await db.migrate.rollback(migrationConfig(), true);
      expect(await tableNames(db)).toEqual([]);
      await db.migrate.latest(migrationConfig());
      expect(await tableNames(db)).toEqual([...applicationTables].sort());
    });
  });

  describe('constraints', () => {
    let database: DisposableDatabase;
    let db: Knex;

    beforeAll(async () => {
      database = await createMigratedDatabase();
      db = connect(database.file);
    });

    afterAll(async () => {
      await db.destroy();
      await database.drop();
    });

    it('references_restrict_delete', async () => {
      const [user] = await db('users').insert({ name: 'driver', password_hash: 'x' }).returning('id');
      const [exercise] = await db('exercises').insert({ user_id: user.id, family: 'Brand Central', name: 'Yangwang' }).returning('id');
      const [capture] = await db('captures')
        .insert({ user_id: user.id, exercise_id: exercise.id, purpose: 'demo', raw_path: 'raw/a.ndjson', started_at: new Date() })
        .returning('id');
      const [reference] = await db('references')
        .insert({ exercise_id: exercise.id, capture_id: capture.id, first_raw_index: 352, last_raw_index: 1897, origin: 'demo' })
        .returning('id');
      await db('attempts').insert({
        exercise_id: exercise.id,
        capture_id: capture.id,
        reference_id: reference.id,
        first_raw_index: 1162,
        last_raw_index: 2786,
        completion: 'complete',
        game_ms: 17071,
        started_at: new Date()
      });
      const deletion = await db('references').where({ id: reference.id }).delete().then(() => null, (error: { errcode: number }) => error);
      expect(deletion?.errcode).toBe(SQLITE_CONSTRAINT_FOREIGNKEY);
      expect(await db('references').where({ id: reference.id }).first()).toBeDefined();
    });

    it('complete_attempt_without_game_time_is_rejected_by_the_schema', async () => {
      const { exercise, capture } = await seedOwner(db, 'C-1', 'checker');
      const [reference] = await db('references')
        .insert({ exercise_id: exercise.id, capture_id: capture.id, first_raw_index: 0, last_raw_index: 10, origin: 'demo' })
        .returning('id');
      const attempt = { exercise_id: exercise.id, capture_id: capture.id, reference_id: reference.id, first_raw_index: 0, last_raw_index: 10, started_at: new Date() };
      await expect(db('attempts').insert({ ...attempt, completion: 'complete' })).rejects.toThrow(/attempts_game_time_check/);
      await expect(db('attempts').insert({ ...attempt, completion: 'aborted', game_ms: 1000 })).rejects.toThrow(/attempts_game_time_check/);
      await db('attempts').insert({ ...attempt, completion: 'complete', game_ms: 1000 });
      await db('attempts').insert({ ...attempt, completion: 'aborted' });
    });

    it('exercise_delete_cascades_to_references_and_attempts', async () => {
      const [user] = await db('users').insert({ name: 'cascader', password_hash: 'x' }).returning('id');
      const [exercise] = await db('exercises').insert({ user_id: user.id, family: 'Licence', name: 'D-1' }).returning('id');
      const [capture] = await db('captures')
        .insert({ user_id: user.id, exercise_id: exercise.id, purpose: 'demo', raw_path: 'raw/d.ndjson', started_at: new Date() })
        .returning('id');
      const [reference] = await db('references')
        .insert({ exercise_id: exercise.id, capture_id: capture.id, first_raw_index: 0, last_raw_index: 10, origin: 'demo' })
        .returning('id');
      await db('exercises').where({ id: exercise.id }).update({ active_reference_id: reference.id });
      const [attempt] = await db('attempts')
        .insert({ exercise_id: exercise.id, capture_id: capture.id, reference_id: reference.id, first_raw_index: 0, last_raw_index: 10, completion: 'complete', game_ms: 1000, started_at: new Date() })
        .returning('id');
      await db('cue_events').insert({ attempt_id: attempt.id, event_key: 'a', kind: 'brake', event_kind: 'brake', decided_mono_ms: 1, outcome: 'played' });
      await db('attempt_findings').insert({ attempt_id: attempt.id, reference_id: reference.id, kind: 'brake-late', s_m: 1, size: 1, unit: 'm' });
      await db('exercises').where({ id: exercise.id }).delete();
      expect(await db('references').where({ id: reference.id })).toEqual([]);
      expect(await db('attempts').where({ id: attempt.id })).toEqual([]);
      expect(await db('cue_events').where({ attempt_id: attempt.id })).toEqual([]);
      expect(await db('attempt_findings').where({ attempt_id: attempt.id })).toEqual([]);
      expect((await db('captures').where({ id: capture.id }).first()).exercise_id).toBeNull();
    });

    it('side_cue_distance_defaults_to_off_in_the_schema', async () => {
      const [user] = await db('users').insert({ name: 'sider', password_hash: 'x' }).returning('id');
      const [exercise] = await db('exercises').insert({ user_id: user.id, family: 'Licence', name: 'E-1' }).returning('id');
      expect((await db('exercises').where({ id: exercise.id }).first()).side_cue_distance_m).toBeNull();
    });

    it('reference_range_must_be_ordered', async () => {
      const { exercise, capture } = await seedOwner(db, 'B-1', 'second');
      await expect(
        db('references').insert({ exercise_id: exercise.id, capture_id: capture.id, first_raw_index: 10, last_raw_index: 9, origin: 'demo' })
      ).rejects.toMatchObject({ errcode: SQLITE_CONSTRAINT_CHECK });
    });
  });

  it('knex_pool_is_destroyed_on_shutdown', async () => {
    const database = await createMigratedDatabase();
    try {
      const moduleRef = await Test.createTestingModule({
        imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, skipProcessEnv: true, load: [() => ({ DATABASE_FILE: database.file })] }), StorageModule]
      }).compile();
      const app = moduleRef.createNestApplication();
      await app.init();
      const db = app.get<Knex>(KNEX);
      expect(await db.raw('select 1 as one')).toEqual([{ one: 1 }]);
      await app.close();
      await expect(db.raw('select 1')).rejects.toThrow();
    } finally {
      await database.drop();
    }
  });
});

describe('sqlite client', () => {
  let database: DisposableDatabase;
  let db: Knex;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    db = connect(database.file);
  });

  afterAll(async () => {
    await db.destroy();
    await database.drop();
  });

  it('reads_values_as_the_declared_column_types', async () => {
    const startedAt = new Date('2026-03-04T05:06:07.089Z');
    const { user, exercise } = await seedOwner(db, 'T-1', 'typer');
    await db('exercises').where({ id: exercise.id }).update({ muted_cues: JSON.stringify(['brake']), cue_offsets: { brake: 1.5 }, speak_targets: false });
    const [capture] = await db('captures').insert({ user_id: user.id, purpose: 'player', raw_path: 'raw/t.ndjson', started_at: startedAt, complete: true }).returning('*');
    expect(user.id).toMatch(UUID_V4);
    expect(capture).toMatchObject({ started_at: startedAt, ended_at: null, complete: true, packets: 0 });
    expect(Object.getPrototypeOf(capture)).toBe(Object.prototype);
    const stored = await db('exercises').where({ id: exercise.id }).first();
    expect(stored).toMatchObject({ muted_cues: ['brake'], cue_offsets: { brake: 1.5 }, speak_targets: false, side_cue_distance_m: null });
    expect(stored.created_at).toBeInstanceOf(Date);
    expect(Math.abs(stored.created_at.getTime() - Date.now())).toBeLessThan(60000);
  });

  it('leaves_expression_columns_unchanged', async () => {
    const [row] = await db.raw<{ ms: number; flag: number }[]>('select max(created_at) as ms, 1 = 1 as flag from users');
    expect(typeof row!.ms).toBe('number');
    expect(row!.flag).toBe(1);
  });

  it('waits_for_the_lock_of_another_connection_without_blocking', async () => {
    const other = connect(database.file);
    try {
      let release!: () => void;
      const released = new Promise<void>(resolve => (release = resolve));
      const holding = other.transaction(async trx => {
        await trx('settings').insert({ key: 'lock', value: JSON.stringify('held') });
        await released;
      });
      await new Promise(resolve => setTimeout(resolve, 20));
      const write = db('settings').insert({ key: 'waiting', value: JSON.stringify('done') });
      setTimeout(release, 100);
      await Promise.all([holding, write]);
      expect((await db('settings').whereIn('key', ['lock', 'waiting']).orderBy('key')).map(row => row.value)).toEqual(['held', 'done']);
    } finally {
      await other.destroy();
    }
  });

  it('insert_rows_writes_more_rows_than_one_insert_takes', async () => {
    const { user } = await seedOwner(db, 'R-1', 'racer');
    const [capture] = await db('captures').insert({ user_id: user.id, purpose: 'race', raw_path: 'raw/r.ndjson', started_at: new Date() }).returning('id');
    const [race] = await db('races')
      .insert({ user_id: user.id, capture_id: capture.id, first_raw_index: 0, last_raw_index: 1, car_id: 1, first_lap: 1, laps_in_race: 1, cars: 1, start_position: 1, finish_position: 1, race_ms: 1, best_lap: 1, best_lap_ms: 1, reference_lap: 1, complete: true, position_steps: '[]', fuel_points: '[]', recurring: '[]', started_at: new Date() })
      .returning('id');
    const events = Array.from({ length: MAX_INSERT_ROWS * 2 + 1 }, (_, lap) => ({ race_id: race.id, kind: 'off-track', lap, x: 0, z: 0, duration_ms: 1, first_raw_index: 0, last_raw_index: 0 }));
    await expect(db('race_events').insert(events)).rejects.toThrow(/too many terms/);
    await db.transaction(trx => insertRows(trx, 'race_events', events));
    expect(await db('race_events').where({ race_id: race.id }).count('* as count')).toEqual([{ count: events.length }]);
    await insertRows(db, 'race_events', []);
  });

  it('failed_migration_names_the_reset_command_of_its_database', async () => {
    const file = join(testTempDir('gt7-db-'), 'broken.sqlite');
    writeFileSync(file, 'not a database');
    await expect(openDatabase(file, './start.sh --demo --reset')).rejects.toThrow(/cannot be updated: .*\. \.\/start\.sh --demo --reset makes it again/);
  });

  it('server_creates_and_migrates_a_new_database_file', async () => {
    const file = join(testTempDir('gt7-db-'), 'nested', 'new.sqlite');
    const db = await openDatabase(file);
    try {
      expect(existsSync(file)).toBe(true);
      expect(await tableNames(db)).toEqual([...applicationTables].sort());
      expect(await db.raw('pragma foreign_keys')).toEqual([{ foreign_keys: 1 }]);
      expect(await db.raw('pragma journal_mode')).toEqual([{ journal_mode: 'wal' }]);
    } finally {
      await db.destroy();
    }
  });
});
