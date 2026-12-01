import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Knex } from 'knex';
import { isBusy } from './sqlite-errors.js';

// knex has no dialect for the built-in node:sqlite module. Its better-sqlite3 dialect compiles the same SQL,
// so this client keeps that dialect and replaces only the driver calls. GT7 Tutor then needs no native module.
const require = createRequire(import.meta.url);
const BetterSqliteClient = require('knex/lib/dialects/better-sqlite3/index.js') as new (config: Knex.Config) => Knex.Client;

type QueryObject = { sql: string; bindings?: unknown[]; response?: unknown; context?: unknown };
type Row = Record<string, unknown>;
type Column = { name: string; type: string | null };
type Decoder = (value: unknown) => unknown;

// node:sqlite waits for a lock synchronously, which stops the event loop. Then the connection that holds the lock
// in this process cannot finish. So the driver does not wait, and the client tries again after a timer.
const BUSY_TIMEOUT_MS = 5000;

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function decoderFor(declaredType: string | null): Decoder | null {
  switch (declaredType?.toLowerCase()) {
    case 'boolean':
      return value => (value === null ? null : value !== 0);
    case 'timestamp':
      return value => (typeof value === 'number' ? new Date(value) : value);
    case 'json':
      return value => (typeof value === 'string' ? JSON.parse(value) : value);
    default:
      return null;
  }
}

// The declared column type tells how a value was stored: booleans as 0 or 1, timestamps as epoch milliseconds,
// JSON as text. Columns made by an expression have no declared type, so their values come back unchanged.
function decodeRows(columns: Column[], rows: Row[]): Row[] {
  const decoders = columns.flatMap(column => {
    const decode = decoderFor(column.type);
    return decode ? [{ name: column.name, decode }] : [];
  });
  return rows.map(source => {
    const row: Row = { ...source };
    for (const { name, decode } of decoders) row[name] = decode(row[name]);
    return row;
  });
}

function encodeBinding(binding: unknown): unknown {
  if (binding === undefined) return null;
  if (binding instanceof Date) return binding.getTime();
  if (typeof binding === 'boolean') return binding ? 1 : 0;
  if (ArrayBuffer.isView(binding)) return binding;
  if (binding !== null && typeof binding === 'object') return JSON.stringify(binding);
  return binding;
}

export class NodeSqliteClient extends BetterSqliteClient {
  _driver(): unknown {
    return DatabaseSync;
  }

  async acquireRawConnection(): Promise<DatabaseSync> {
    const { filename } = (this as unknown as { connectionSettings: { filename: string } }).connectionSettings;
    if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
    const db = new DatabaseSync(filename, { timeout: 0 });
    db.exec('pragma journal_mode = wal; pragma synchronous = normal; pragma foreign_keys = on;');
    return db;
  }

  async destroyRawConnection(connection: DatabaseSync): Promise<void> {
    connection.close();
  }

  async _query(connection: DatabaseSync, obj: QueryObject): Promise<QueryObject> {
    if (!obj.sql) throw new Error('The query is empty');
    if (!connection) throw new Error('No connection provided');
    // A transaction takes the write lock at its start. It then cannot fail later because another connection writes.
    const sql = obj.sql === 'BEGIN;' ? 'BEGIN IMMEDIATE;' : obj.sql;
    const deadline = Date.now() + BUSY_TIMEOUT_MS;
    for (let waitMs = 5; ; waitMs = Math.min(waitMs * 2, 100)) {
      try {
        return this.execute(connection, sql, obj);
      } catch (error) {
        if (!isBusy(error) || Date.now() >= deadline) throw error;
        await pause(waitMs);
      }
    }
  }

  private execute(connection: DatabaseSync, sql: string, obj: QueryObject): QueryObject {
    const statement = connection.prepare(sql);
    const bindings = (obj.bindings ?? []).map(encodeBinding) as never[];
    const columns = statement.columns() as Column[];
    if (columns.length > 0) {
      obj.response = decodeRows(columns, statement.all(...bindings) as Row[]);
      return obj;
    }
    const result = statement.run(...bindings);
    obj.response = result;
    obj.context = { lastID: result.lastInsertRowid, changes: result.changes };
    return obj;
  }
}

Object.assign(NodeSqliteClient.prototype, { driverName: 'node:sqlite' });

export function sqliteConfig(filename: string): Knex.Config {
  return {
    client: NodeSqliteClient as unknown as typeof Knex.Client,
    connection: { filename },
    useNullAsDefault: true,
    pool: { min: 1, max: 1 }
  };
}

// knex writes a multi-row insert for SQLite as one compound SELECT, and SQLite takes at most 500 terms in it.
export const MAX_INSERT_ROWS = 500;

export async function insertRows(db: Knex | Knex.Transaction, table: string, rows: object[]): Promise<void> {
  for (let start = 0; start < rows.length; start += MAX_INSERT_ROWS) await db(table).insert(rows.slice(start, start + MAX_INSERT_ROWS));
}
