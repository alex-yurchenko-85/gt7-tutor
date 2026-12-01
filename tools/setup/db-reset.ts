import { existsSync, readFileSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { configuredDatabaseFile, databaseFiles } from '../start/database.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const DEFAULT_PORT = 3000;

// The files to remove. The server makes a new database at its next start.
export function dbResetPlan(databaseFile: string, root = repoRoot): string[] {
  return databaseFiles(resolve(root, databaseFile));
}

export function serverPort(env: NodeJS.ProcessEnv, envFileText: string | null): number {
  const configured = env.HTTP_PORT || (envFileText === null ? undefined : parseEnv(envFileText).HTTP_PORT);
  return Number(configured) || DEFAULT_PORT;
}

// A running server keeps writing to the removed file, so its data after the reset is lost.
function portAnswers(port: number): Promise<boolean> {
  return new Promise(done => {
    const socket = connect({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.once('error', () => done(false));
  });
}

async function main(): Promise<void> {
  const envFile = join(repoRoot, '.env');
  const envText = existsSync(envFile) ? readFileSync(envFile, 'utf8') : null;
  const port = serverPort(process.env, envText);
  if (await portAnswers(port)) throw new Error(`A program answers on port ${port}. Stop GT7 Tutor, then run pnpm db:reset again.`);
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
