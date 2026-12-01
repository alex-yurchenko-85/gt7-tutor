// SQLite schema. Value types follow the declared column types, which the storage client reads back:
// boolean columns hold 0 or 1, timestamp columns hold epoch milliseconds, json columns hold JSON text.

const UUID_V4 =
  "(lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || " +
  "substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))))";
const NOW_MS = "(cast(unixepoch('subsec') * 1000 as integer))";

const uuidKey = (knex, table) => table.uuid('id').primary().defaultTo(knex.raw(UUID_V4));
const timestamp = (table, name) => table.specificType(name, 'timestamp');
const createdAt = (knex, table) => timestamp(table, 'created_at').notNullable().defaultTo(knex.raw(NOW_MS));
const json = (table, name) => table.specificType(name, 'json');
const rawRange = (table, name) => {
  table.integer('first_raw_index').notNullable();
  table.integer('last_raw_index').notNullable();
  table.check('first_raw_index >= 0 and last_raw_index >= first_raw_index', [], name);
};

exports.up = async function up(knex) {
  await knex.schema.createTable('users', table => {
    uuidKey(knex, table);
    table.text('name').notNullable().unique();
    table.text('password_hash').notNullable();
    createdAt(knex, table);
  });

  await knex.schema.createTable('sessions', table => {
    uuidKey(knex, table);
    table.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    table.text('token_hash').notNullable().unique();
    timestamp(table, 'expires_at').notNullable();
    createdAt(knex, table);
    table.index(['user_id']);
  });

  await knex.schema.createTable('settings', table => {
    table.text('key').primary();
    json(table, 'value').notNullable();
    createdAt(knex, table);
    timestamp(table, 'updated_at').notNullable().defaultTo(knex.raw(NOW_MS));
  });

  await knex.schema.createTable('exercises', table => {
    uuidKey(knex, table);
    table.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    table.text('catalogue_id');
    table.text('family').notNullable();
    table.text('name').notNullable();
    table.integer('car_id');
    table.integer('target_ms');
    json(table, 'muted_cues').notNullable().defaultTo('[]');
    table.boolean('speak_targets').notNullable().defaultTo(true);
    json(table, 'cue_offsets').notNullable().defaultTo('{}');
    table.double('side_cue_distance_m');
    table.uuid('active_reference_id').references('id').inTable('references').onDelete('SET NULL');
    createdAt(knex, table);
    table.index(['user_id']);
    table.index(['catalogue_id']);
  });

  await knex.schema.createTable('captures', table => {
    uuidKey(knex, table);
    table.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    table.uuid('exercise_id').references('id').inTable('exercises').onDelete('SET NULL');
    table.text('purpose').notNullable();
    table.text('raw_path').notNullable();
    timestamp(table, 'started_at').notNullable();
    timestamp(table, 'ended_at');
    table.integer('packets').notNullable().defaultTo(0);
    table.boolean('complete').notNullable().defaultTo(false);
    table.text('error_reason');
    createdAt(knex, table);
    table.check("purpose in ('demo', 'player', 'race')", [], 'captures_purpose_check');
    table.index(['user_id']);
    table.index(['exercise_id']);
  });

  await knex.schema.createTable('references', table => {
    uuidKey(knex, table);
    table.uuid('exercise_id').notNullable().references('id').inTable('exercises').onDelete('CASCADE');
    table.uuid('capture_id').notNullable().references('id').inTable('captures').onDelete('NO ACTION');
    rawRange(table, 'references_range_check');
    table.text('origin').notNullable();
    table.text('game_version');
    table.integer('timer_ms');
    table.boolean('needs_check').notNullable().defaultTo(false);
    createdAt(knex, table);
    table.check("origin in ('demo', 'attempt')", [], 'references_origin_check');
    table.index(['exercise_id']);
    table.index(['capture_id']);
  });

  await knex.schema.createTable('attempts', table => {
    uuidKey(knex, table);
    table.uuid('exercise_id').notNullable().references('id').inTable('exercises').onDelete('CASCADE');
    table.uuid('capture_id').notNullable().references('id').inTable('captures').onDelete('NO ACTION');
    table.uuid('reference_id').notNullable().references('id').inTable('references').onDelete('NO ACTION');
    rawRange(table, 'attempts_range_check');
    table.text('completion').notNullable();
    table.text('reason');
    table.double('game_ms');
    timestamp(table, 'started_at').notNullable();
    createdAt(knex, table);
    table.check("completion in ('complete', 'aborted')", [], 'attempts_completion_check');
    table.check("(completion = 'complete') = (game_ms IS NOT NULL)", [], 'attempts_game_time_check');
    table.index(['exercise_id', 'started_at']);
    table.index(['reference_id']);
    table.index(['capture_id']);
  });

  await knex.schema.createTable('cue_events', table => {
    uuidKey(knex, table);
    table.uuid('attempt_id').notNullable().references('id').inTable('attempts').onDelete('CASCADE');
    table.text('event_key').notNullable();
    table.text('kind').notNullable();
    table.text('event_kind').notNullable();
    table.double('s_m');
    table.integer('target_kph');
    table.double('decided_mono_ms').notNullable();
    table.text('outcome').notNullable();
    table.double('start_delay_ms');
    table.double('device_delay_ms');
    createdAt(knex, table);
    table.index(['attempt_id']);
  });

  await knex.schema.createTable('attempt_findings', table => {
    uuidKey(knex, table);
    table.uuid('attempt_id').notNullable().references('id').inTable('attempts').onDelete('CASCADE');
    table.uuid('reference_id').notNullable().references('id').inTable('references').onDelete('CASCADE');
    table.text('kind').notNullable();
    table.text('event_key');
    table.double('s_m').notNullable();
    table.double('size').notNullable();
    table.text('unit').notNullable();
    createdAt(knex, table);
    table.check("unit in ('m', 'm/s')", [], 'attempt_findings_unit_check');
    table.index(['attempt_id', 'reference_id']);
  });

  await knex.schema.createTable('attempt_comparisons', table => {
    table.uuid('attempt_id').notNullable().references('id').inTable('attempts').onDelete('CASCADE');
    table.uuid('reference_id').notNullable().references('id').inTable('references').onDelete('CASCADE');
    table.integer('version').notNullable().defaultTo(0);
    json(table, 'turn_losses').notNullable().defaultTo('[]');
    table.primary(['attempt_id', 'reference_id']);
  });

  await knex.schema.createTable('races', table => {
    uuidKey(knex, table);
    table.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    table.uuid('capture_id').notNullable().references('id').inTable('captures').onDelete('NO ACTION');
    rawRange(table, 'races_range_check');
    table.text('track_name');
    json(table, 'track_candidates').notNullable().defaultTo('[]');
    table.integer('car_id').notNullable();
    table.integer('first_lap').notNullable();
    table.integer('laps_in_race').notNullable();
    table.integer('cars').notNullable();
    table.integer('start_position').notNullable();
    table.integer('finish_position').notNullable();
    table.integer('race_ms').notNullable();
    table.integer('best_lap').notNullable();
    table.integer('best_lap_ms').notNullable();
    table.integer('reference_lap').notNullable();
    table.double('lap_length_m');
    table.boolean('complete').notNullable();
    json(table, 'position_steps').notNullable();
    json(table, 'fuel_points').notNullable();
    json(table, 'recurring').notNullable();
    timestamp(table, 'started_at').notNullable();
    createdAt(knex, table);
    table.index(['user_id', 'started_at']);
    table.index(['capture_id']);
  });

  await knex.schema.createTable('race_laps', table => {
    table.uuid('race_id').notNullable().references('id').inTable('races').onDelete('CASCADE');
    table.integer('number').notNullable();
    rawRange(table, 'race_laps_range_check');
    table.integer('time_ms').notNullable();
    table.integer('position_start').notNullable();
    table.integer('position_end').notNullable();
    table.double('top_speed_mps').notNullable();
    table.double('fuel_start').notNullable();
    table.double('fuel_end').notNullable();
    table.boolean('pit_in').notNullable();
    table.boolean('pit_out').notNullable();
    table.unique(['race_id', 'number']);
  });

  await knex.schema.createTable('race_events', table => {
    table.uuid('race_id').notNullable().references('id').inTable('races').onDelete('CASCADE');
    table.text('kind').notNullable();
    table.integer('lap').notNullable();
    table.double('s_m');
    table.double('x').notNullable();
    table.double('z').notNullable();
    table.integer('wheels');
    table.double('duration_ms').notNullable();
    table.double('speed_in_mps');
    table.double('speed_min_mps');
    table.double('fuel_before');
    table.double('fuel_after');
    rawRange(table, 'race_events_range_check');
    table.check("kind in ('off-track', 'pit-stop')", [], 'race_events_kind_check');
    table.index(['race_id']);
  });
};

exports.down = async function down(knex) {
  for (const name of ['race_events', 'race_laps', 'races', 'attempt_comparisons', 'attempt_findings', 'cue_events', 'attempts', 'references', 'captures', 'exercises', 'settings', 'sessions', 'users']) {
    await knex.schema.dropTable(name);
  }
};
