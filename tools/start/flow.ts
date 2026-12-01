import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { needsBuild, STAMP_PATH } from './build-stamp.ts';
import { DATABASE_FILE_NAME, databaseFiles, DEMO_DIR, postgresDatabaseUrl } from './database.ts';
import { changelogVersion, KEEP_LOGS, lastLines, LOG_DIR, logFileName, logHeader, logsToRemove } from './logs.ts';
import type { StartOptions } from './options.ts';
import { readyBlock } from './ready.ts';

export type ServerHandle = { stop(): Promise<void>; exited: Promise<number> };

type DemoProfile = { profileName: string; password: string };

export type StartRunner = {
  repoRoot: string;
  databaseFile: string;
  system: { node: string; platform: string };
  print(line: string): void;
  ask(question: string): Promise<string>;
  run(command: string, args: string[], options?: { quiet?: boolean }): Promise<number>;
  exists(path: string): boolean;
  readText(path: string): string | null;
  writeText(path: string, text: string): void;
  copy(from: string, to: string): void;
  listDir(path: string): string[];
  remove(path: string): void;
  portFree(port: number): Promise<boolean>;
  demoFilesPresent(): Promise<boolean>;
  inputHash(): string;
  startServer(env: Record<string, string>, logPath: string, header: string): ServerHandle;
  waitUntilReady(port: number, server: ServerHandle, demo: boolean): Promise<DemoProfile | null>;
  lanAddresses(): string[];
  qrRenderer(): Promise<(text: string) => string>;
  now(): Date;
  pnpm: { command: string; prefix: string[] };
};

export const RESET_QUESTION = 'Type yes to remove all GT7 Tutor data: ';
export const STOPPED = 'Stopped.';
export const ABORTED_EXIT = 130;
const DEFAULT_PORT = 3000;
const DEMO_PORT = 3001;
const LOG_TAIL = 20;

class Halt {
  readonly code: number;
  readonly lines: string[];
  constructor(code: number, lines: string[]) {
    this.code = code;
    this.lines = lines;
  }
}

function halt(code: number, ...lines: string[]): never {
  throw new Halt(code, lines);
}

function logLine(logPath: string): string {
  return `Log of this start: ${logPath}`;
}

export const POSTGRES_HINT =
  'GT7 Tutor keeps its data in one file now and does not use Docker. The data of the earlier version is still in PostgreSQL. To copy it, start Docker once and run pnpm db:import-postgres. Then remove DATABASE_URL from .env.';

function portMessage(port: number): string {
  return `Port ${port} is in use. Stop the other program, or start with ./start.sh --port ${port + 1}. HTTP_PORT in .env changes the port for every start.`;
}

function whenAborted(signal: AbortSignal): Promise<'aborted'> {
  if (signal.aborted) return Promise.resolve('aborted');
  return new Promise(resolve => signal.addEventListener('abort', () => resolve('aborted'), { once: true }));
}

export async function runStart(runner: StartRunner, options: StartOptions, signal: AbortSignal): Promise<number> {
  try {
    return await startFlow(runner, options, signal);
  } catch (error) {
    if (!(error instanceof Halt)) throw error;
    for (const line of error.lines) runner.print(line);
    return error.code;
  }
}

async function startFlow(runner: StartRunner, options: StartOptions, signal: AbortSignal): Promise<number> {
  const demo = options.demo;
  const step = async <T>(work: Promise<T>): Promise<T> => {
    const value = await work;
    if (signal.aborted) halt(ABORTED_EXIT, STOPPED);
    return value;
  };

  runner.print(demo ? 'GT7 Tutor demo' : 'GT7 Tutor');
  if (options.reset && !demo) {
    const answer = await step(runner.ask(RESET_QUESTION));
    if (answer.trim() !== 'yes') halt(1, 'Nothing was removed.');
  }

  if (!runner.exists('.env')) runner.copy('.env.example', '.env');

  const hash = runner.inputHash();
  const built = { stamp: runner.readText(STAMP_PATH), hash, serverBuilt: runner.exists('apps/server/dist/main.js'), webBuilt: runner.exists('apps/web/dist/index.html') };
  if (needsBuild(built)) {
    runner.print('Preparing GT7 Tutor (first start or new version), this takes a few minutes');
    const { command, prefix } = runner.pnpm;
    for (const args of [['install', '--frozen-lockfile'], ['build']]) {
      if ((await step(runner.run(command, [...prefix, ...args]))) !== 0) halt(1, 'GT7 Tutor could not be prepared. Read the messages above.');
    }
    runner.writeText(STAMP_PATH, hash);
  }

  const envText = runner.readText('.env');
  const envFile = (envText === null ? {} : parseEnv(envText)) as Record<string, string>;
  const port = options.port ?? (demo ? DEMO_PORT : Number(envFile.HTTP_PORT) || DEFAULT_PORT);
  if (!(await step(runner.portFree(port)))) halt(1, portMessage(port));

  const dataDir = join(runner.repoRoot, DEMO_DIR);
  if (options.reset && !demo) {
    for (const file of databaseFiles(runner.databaseFile)) runner.remove(file);
    runner.print('The raw captures in data/raw stay.');
  } else if (demo) {
    let reset = options.reset;
    if (!reset && !(await step(runner.demoFilesPresent()))) {
      runner.print('The demo files of this folder do not match the demo database. The demo starts from the beginning.');
      reset = true;
    }
    if (reset) runner.remove(dataDir);
  } else if (!runner.exists(runner.databaseFile) && postgresDatabaseUrl(envText) !== null) {
    runner.print(POSTGRES_HINT);
  }

  for (const old of logsToRemove(runner.listDir(LOG_DIR), KEEP_LOGS - 1)) runner.remove(`${LOG_DIR}/${old}`);
  const start = runner.now();
  const logPath = `${LOG_DIR}/${logFileName(start, demo)}`;
  const header = logHeader({ start, version: changelogVersion(runner.readText('CHANGELOG.md')), buildHash: hash, node: runner.system.node, platform: runner.system.platform });
  const env: Record<string, string> = demo
    ? {
        DEMO_MODE: '1',
        TELEMETRY_SOURCE: 'replay',
        DEV_REPLAY: '0',
        HTTP_HOST: '0.0.0.0',
        HTTP_PORT: String(port),
        DATA_DIR: dataDir,
        DATABASE_FILE: join(dataDir, DATABASE_FILE_NAME),
        NO_COLOR: '1'
      }
    : { ...envFile, DATABASE_FILE: runner.databaseFile, HTTP_PORT: String(port), NO_COLOR: '1' };

  const server = runner.startServer(env, logPath, header);
  const aborted = whenAborted(signal);
  const ready = await Promise.race([
    runner.waitUntilReady(port, server, demo).then(
      profile => ({ profile }),
      () => null
    ),
    aborted
  ]);
  if (ready === 'aborted' || signal.aborted) {
    await server.stop();
    halt(ABORTED_EXIT, STOPPED);
  }
  if (ready === null) {
    await server.stop();
    halt(1, 'GT7 Tutor did not start.', ...lastLines(runner.readText(logPath) ?? '', LOG_TAIL), logLine(logPath));
  }

  runner.print(readyBlock({ port, lan: runner.lanAddresses(), logPath, demo: ready.profile, qr: await runner.qrRenderer() }));
  if (options.check) {
    await server.stop();
    runner.print('Check passed.');
    return 0;
  }
  const end = await Promise.race([server.exited, aborted]);
  if (end === 'aborted') await server.stop();
  if (end === 'aborted' || end === 0) {
    runner.print(STOPPED);
    return 0;
  }
  halt(1, 'GT7 Tutor stopped with an error.', logLine(logPath));
}
