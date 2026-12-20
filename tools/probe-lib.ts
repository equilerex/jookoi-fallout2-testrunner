// Shared by the probes: drive f2.ts, install throwaway compiled scripts, read what they printed.

import { runRoot } from './runtime-paths.ts';
import './profile.ts';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { matchExpectedError, recoverReceived, type ExpectedErrorRule } from './expect.ts';

const root = path.join(import.meta.dirname, '..');
// Errors are expected in probes: keep them out of FINDINGS.md.
process.env.F2_FINDINGS = path.join(root, '.probe-findings.md');
const config = JSON.parse(fs.readFileSync(path.join(root, 'f2.local.json'), 'utf8'));
const gameDir = path.resolve(root, process.env.F2_GAME_DIR ?? config.gameDir);
const build = path.join(runRoot(gameDir), 'f2-sessions', 'probe-build');
const installed: string[] = [];
let record = '';
let seen = 0;

export const f2 = (...args: string[]) => {
  try {
    return execFileSync(process.execPath, [path.join(root, 'tools/f2.ts'), ...args], { cwd: root, encoding: 'utf8', windowsHide: true, stdio: 'pipe' });
  } catch (error: any) {
    // Exit 75: a person took over the game. Stop the probe, its cleanup still runs.
    if (error.status === 75) throw new Error('interrupted: manual takeover');
    return `${error.stdout ?? ''}${error.stderr ?? ''}`;
  }
};

export const install = (name: string, source: string) => {
  const target = path.join(gameDir, 'data/scripts', `${name}.int`);
  // A killed run cannot clean up. A file identical to what a probe last built here is its own leftover.
  const built = path.join(build, `${name}.int`);
  if (fs.existsSync(target)) {
    if (!fs.existsSync(built) || !fs.readFileSync(target).equals(fs.readFileSync(built))) throw new Error(`refusing to overwrite ${target}`);
    fs.rmSync(target);
  }
  fs.mkdirSync(build, { recursive: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(path.join(build, `${name}.ssl`), source);
  try {
    execFileSync(path.resolve(root, config.compiler), ['-p', '-q', ...(config.headers ? [`-I${path.resolve(root, config.headers)}`] : []), `${name}.ssl`, '-o', `${name}.int`], { cwd: build, stdio: 'pipe', windowsHide: true });
  } catch (error: any) {
    throw new Error(`${name} does not compile: ${error.stdout}`);
  }
  fs.copyFileSync(path.join(build, `${name}.int`), target);
  installed.push(target);
};

export const recordPath = () => record;

export const start = (...args: string[]) => {
  const output = f2('start', ...args);
  const match = output.match(/session record: (.*)/);
  if (!match) throw new Error(`probe session did not start:\n${output.trim() || '(no runner output)'}`);
  record = match[1].trim();
};

export const run = (...script: string[]) => f2('setup', '--json', JSON.stringify({ script }));

// PROBE lines and script errors since the last report, each repeated line once with a count.
export const report = (what: string, also = /(?!)/) => {
  const lines = fs.readFileSync(record, 'utf8').split('\n').slice(0, -1);
  const rows = lines.map((line) => JSON.parse(line));
  const expectedErrors: ExpectedErrorRule[] = rows.flatMap((row) => [
    ...(Array.isArray(row['expected-errors']) ? row['expected-errors'] : []),
    ...(Array.isArray(row['step-start']?.expectedErrors) ? row['step-start'].expectedErrors : []),
  ]);
  const found = new Map<string, number>();
  for (const row of rows.slice(seen)) {
    if (matchExpectedError(row, expectedErrors)) continue;
    const received = recoverReceived(row);
    const text: string = (received?.text ?? '').trim().slice(0, 200);
    const wanted = (received?.type === 'monitor' && (text.includes('PROBE') || also.test(text))) || /Error during execution|Script Error|does not compile/.test(text);
    if (wanted) found.set(text, (found.get(text) ?? 0) + 1);
  }
  seen = lines.length;
  console.log(`--- ${what}\n${[...found].map(([text, times]) => (times > 1 ? `${text} x${times}` : text)).join('\n') || '(nothing)'}`);
};

export const stop = () => {
  if (record) {
    // In manual mode the stop is refused. The files still have to go.
    try {
      f2('stop');
    } catch (error) {
      console.error((error as Error).message);
    }
  }
  for (const file of installed) {
    const built = path.join(build, path.basename(file));
    if (fs.existsSync(file) && fs.existsSync(built) && fs.readFileSync(file).equals(fs.readFileSync(built))) {
      fs.rmSync(file, { force: true });
    }
  }
  installed.length = 0;
};
