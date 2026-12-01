import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEMO_ATTEMPT_FIXTURES } from '@gt7/contracts';

// Makes the release archive: the built application with its production packages and without the sources.
// A player unpacks it and runs ./start.sh. The start script sees .prebuilt and never installs or builds.
// Run it after pnpm build: node tools/release/pack.ts v2.0.0. The archive is release/gt7-tutor-v2.0.0.zip.

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const outDir = join(repoRoot, 'release');

const ROOT_FILES = ['start.sh', '.env.example', 'README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'CHANGELOG.md', 'package.json'];
// Only for the production install in the staging folder. The archive does not keep them.
const INSTALL_FILES = ['pnpm-workspace.yaml', 'pnpm-lock.yaml'];
const BUILT = ['apps/server/dist', 'apps/server/db', 'apps/web/dist', 'packages/contracts/locales', 'content'];

function sh(command: string, args: string[], cwd: string): string {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed with exit code ${result.status}.`);
  return result.stdout;
}

function copy(from: string, to: string, path: string): void {
  const source = join(from, path);
  if (!existsSync(source)) throw new Error(`${path} is missing. Run pnpm build first.`);
  cpSync(source, join(to, path), { recursive: true });
}

function symlinks(folder: string, found: string[] = []): string[] {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isSymbolicLink()) found.push(path);
    else if (entry.isDirectory()) symlinks(path, found);
  }
  return found;
}

function pack(tag: string): string {
  const name = `gt7-tutor-${tag}`;
  const staging = join(outDir, `${name}.staging`);
  const final = join(outDir, name);
  const archive = join(outDir, `${name}.zip`);
  for (const path of [staging, final, archive]) rmSync(path, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });

  for (const path of [...ROOT_FILES, ...INSTALL_FILES, ...BUILT]) copy(repoRoot, staging, path);
  for (const group of ['apps', 'packages']) {
    for (const entry of readdirSync(join(repoRoot, group))) {
      if (existsSync(join(repoRoot, group, entry, 'package.json'))) copy(repoRoot, staging, `${group}/${entry}/package.json`);
      if (group === 'packages') copy(repoRoot, staging, `${group}/${entry}/dist`);
    }
  }
  copy(repoRoot, staging, 'tools/package.json');
  for (const file of readdirSync(join(repoRoot, 'tools/start'))) {
    if (file.endsWith('.ts') && !file.endsWith('.spec.ts')) copy(repoRoot, staging, `tools/start/${file}`);
  }
  // The demo records its reference from the demo-* files and its attempts from DEMO_ATTEMPT_FIXTURES.
  for (const file of readdirSync(join(repoRoot, 'fixtures'))) {
    if (/^demo-.*\.ndjson$/.test(file)) copy(repoRoot, staging, `fixtures/${file}`);
  }
  for (const fixture of DEMO_ATTEMPT_FIXTURES) copy(repoRoot, staging, `fixtures/${fixture}.ndjson`);

  // Hoisted packages need no links inside node_modules, except the links to the workspace packages.
  // The copy below replaces those links with the files, so the archive has no links at all.
  // The web app is bundled already, so only the server and the start script need packages.
  sh('pnpm', ['install', '--prod', '--frozen-lockfile', '--ignore-scripts', '--config.node-linker=hoisted', '--filter', '@gt7/server...', '--filter', '@gt7/tools'], staging);
  for (const file of INSTALL_FILES) rmSync(join(staging, file));
  // pnpm links every workspace project into node_modules. Nothing imports these, and the start script needs only uqr.
  for (const path of ['node_modules/@gt7/server', 'node_modules/@gt7/tools', 'node_modules/@gt7/web', 'tools/node_modules/@gt7']) {
    rmSync(join(staging, path), { recursive: true, force: true });
  }
  cpSync(staging, final, { recursive: true, dereference: true });
  rmSync(staging, { recursive: true, force: true });
  const links = symlinks(final);
  if (links.length > 0) throw new Error(`The archive folder still has links: ${links.slice(0, 5).join(', ')}`);
  if (!lstatSync(join(final, 'apps/server/dist/main.js')).isFile()) throw new Error('apps/server/dist/main.js is missing.');

  writeFileSync(join(final, '.prebuilt'), sh('git', ['rev-parse', 'HEAD'], repoRoot));
  sh('zip', ['-qrX', archive, name], outDir);
  return archive;
}

const tag = process.argv[2] ?? sh('git', ['describe', '--tags', '--always'], repoRoot).trim();
console.log(pack(tag));
