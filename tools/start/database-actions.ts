import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATABASE_FILE_NAME, DEMO_DIR } from './database.ts';

// True when every capture of the demo database has its raw file in the demo folder.
// A demo without a database, or with a database that cannot be read, starts from the beginning anyway.
export function demoFilesPresent(repoRoot: string): boolean {
  const demoDir = join(repoRoot, DEMO_DIR);
  const file = join(demoDir, DATABASE_FILE_NAME);
  if (!existsSync(file)) return true;
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const rows = db.prepare('select raw_path from captures').all() as { raw_path: string }[];
    return rows.every(row => existsSync(join(demoDir, row.raw_path)));
  } catch {
    return true;
  } finally {
    db?.close();
  }
}
