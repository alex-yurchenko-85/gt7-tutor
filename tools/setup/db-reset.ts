import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { configured, configuredDatabaseFile, databaseFiles, DEFAULT_PORT } from '../start/database.ts';
import { portFree } from '../start/port.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

// The files to remove. The server makes a new database at its next start.
export function dbResetPlan(databaseFile: string, root = repoRoot): string[] {
  return databaseFiles(resolve(root, databaseFile));
}

export function serverPort(env: NodeJS.ProcessEnv, envFileText: string | null): number {
  return Number(configured(env, envFileText, 'HTTP_PORT')) || DEFAULT_PORT;
}

async function main(): Promise<void> {
  const envFile = join(repoRoot, '.env');
  const envText = existsSync(envFile) ? readFileSync(envFile, 'utf8') : null;
  const port = serverPort(process.env, envText);
  // A running server keeps writing to the removed file, so its data after the reset is lost.
  if (!(await portFree(port))) throw new Error(`Port ${port} is in use. Stop GT7 Tutor, then run pnpm db:reset again.`);
  for (const file of dbResetPlan(configuredDatabaseFile(process.env, envText))) {
    if (!existsSync(file)) continue;
    rmSync(file);
    console.log(`removed ${file}`);
  }
  console.log('The database is removed. The server makes a new database at its next start.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
