import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseAppConfig } from '../../src/config/app-config.js';

describe('AppConfig', () => {
  it('defaults_follow_the_specification', () => {
    expect(parseAppConfig({})).toEqual({
      HTTP_HOST: '0.0.0.0',
      HTTP_PORT: 3000,
      DATA_DIR: resolve('data'),
      DATABASE_FILE: resolve('data', 'gt7-tutor.sqlite'),
      TELEMETRY_SOURCE: 'udp',
      DEV_REPLAY: false,
      DEMO_MODE: false,
      CATALOGUE_DIR: fileURLToPath(new URL('../../../../content/catalogue', import.meta.url)),
      CATALOGUE_TIMEOUT_MS: 30000,
      AUDIO_DIR: fileURLToPath(new URL('../../../../content/audio', import.meta.url)),
      FIXTURES_DIR: fileURLToPath(new URL('../../../../fixtures', import.meta.url)),
      WEB_DIR: fileURLToPath(new URL('../../../web/dist', import.meta.url))
    });
  });

  it('invalid_values_name_the_variable', () => {
    expect(() => parseAppConfig({ HTTP_PORT: 'abc' })).toThrow(/HTTP_PORT/);
    expect(() => parseAppConfig({ TELEMETRY_SOURCE: 'tcp' })).toThrow(/TELEMETRY_SOURCE/);
    expect(() => parseAppConfig({ DEV_REPLAY: 'yes' })).toThrow(/DEV_REPLAY/);
  });

  it('database_file_follows_the_data_folder_unless_it_is_set', () => {
    expect(parseAppConfig({ DATA_DIR: '/srv/gt7' }).DATABASE_FILE).toBe('/srv/gt7/gt7-tutor.sqlite');
    expect(parseAppConfig({ DATA_DIR: '/srv/gt7', DATABASE_FILE: 'other/db.sqlite' }).DATABASE_FILE).toBe(resolve('other/db.sqlite'));
    expect(parseAppConfig({ DATA_DIR: '/srv/gt7', DATABASE_FILE: '' }).DATABASE_FILE).toBe('/srv/gt7/gt7-tutor.sqlite');
  });

  it('dev_replay_and_loopback_are_configurable', () => {
    const config = parseAppConfig({ HTTP_HOST: '127.0.0.1', DEV_REPLAY: '1', TELEMETRY_SOURCE: 'replay' });
    expect(config.HTTP_HOST).toBe('127.0.0.1');
    expect(config.DEV_REPLAY).toBe(true);
    expect(config.TELEMETRY_SOURCE).toBe('replay');
  });

  it('demo_mode_is_off_by_default', () => {
    expect(parseAppConfig({}).DEMO_MODE).toBe(false);
  });

  it('demo_mode_needs_the_replay_source', () => {
    expect(() => parseAppConfig({ DEMO_MODE: '1' })).toThrow(/DEMO_MODE/);
    expect(() => parseAppConfig({ DEMO_MODE: '1', TELEMETRY_SOURCE: 'udp' })).toThrow(/DEMO_MODE/);
    expect(parseAppConfig({ DEMO_MODE: '1', TELEMETRY_SOURCE: 'replay' }).DEMO_MODE).toBe(true);
  });
});
