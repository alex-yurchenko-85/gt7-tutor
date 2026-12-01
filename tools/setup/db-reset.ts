import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { configuredDatabaseFile, databaseFiles } from '../start/database.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

// The files to remove. The server makes a new database at its next start.
export function dbResetPlan(databaseFile: string, root = repoRoot): string[] {
  return databaseFiles(resolve(root, databaseFile));
}

function main(): void {
  const envFile = join(repoRoot, '.env');
  const databaseFile = configuredDatabaseFile(process.env, existsSync(envFile) ? readFileSync(envFile, 'utf8') : null);
  for (const file of dbResetPlan(databaseFile)) {
    if (!existsSync(file)) continue;
    rmSync(file);
    console.log(`removed ${file}`);
  }
  console.log('The database is removed. The server makes a new database at its next start.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
