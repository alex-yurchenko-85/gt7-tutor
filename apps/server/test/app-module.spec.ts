import { realpathSync } from 'node:fs';
import { Test } from '@nestjs/testing';
import type { Knex } from 'knex';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { parseAppConfig } from '../src/config/app-config.js';
import { KNEX } from '../src/storage/knex.provider.js';
import { createMigratedDatabase, type DisposableDatabase } from './support/database.js';
import { testTempDir } from '../../../tools/testing/temp-root.js';

describe('AppModule', () => {
  let database: DisposableDatabase;

  beforeAll(async () => {
    database = await createMigratedDatabase();
  });

  afterAll(async () => {
    await database.drop();
  });

  it('app_module_uses_given_config_without_environment', async () => {
    const before = process.env.DATABASE_FILE;
    const config = parseAppConfig({ DATABASE_FILE: database.file, DATA_DIR: testTempDir('gt7-server-') });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.register(config)] }).compile();
    const app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    const db = app.get<Knex>(KNEX);
    const [row] = await db.raw<{ file: string }[]>("select file from pragma_database_list where name = 'main'");
    expect(realpathSync(row!.file)).toBe(realpathSync(database.file));
    await app.close();
    expect(process.env.DATABASE_FILE).toBe(before);
  });
});
