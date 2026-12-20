// Shared by the data-file probes: drive f2.ts with timeouts, install throwaway compiled scripts,
// write message fixtures, and edit files the game reads (backed up and restored).
// Only the run folder _runs/spike is touched.

import { runRoot } from './runtime-paths.ts';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
// Errors are expected in these probes: keep them out of FINDINGS.md.
process.env.F2_FINDINGS = path.join(root, '.probe-findings.md');
const config = JSON.parse(fs.readFileSync(path.join(root, 'f2.local.json'), 'utf8'));
export const gameDir = path.resolve(root, process.env.F2_GAME_DIR ?? config.gameDir);
if (!gameDir.endsWith(path.join('_runs', 'spike'))) throw new Error(`refusing to use ${gameDir}: only _runs/spike`);
const build = path.join(runRoot(gameDir), 'f2-sessions', 'probe-build');
const commandTimeoutMs = 240_000;
const installed: string[] = [];
const fixtures: string[] = [];
const restores: { file: string; backup: string; digest: string }[] = [];

const digest = (data: Buffer) => crypto.createHash('sha256').update(data).digest('hex');

export const f2 = (...args: string[]): string => {
  try {
    return execFileSync(process.execPath, [path.join(root, 'tools/f2.ts'), ...args], {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
      stdio: 'pipe',
      timeout: commandTimeoutMs,
      env: { ...process.env, F2_GAME_DIR: gameDir },
    });
  } catch (error: any) {
    const timedOut = error.code === 'ETIMEDOUT' ? '\n[probe: command timed out]' : '';
    return `${error.stdout ?? ''}${error.stderr ?? ''}${timedOut}`;
  }
};

// One compiled script into data/scripts, removed by stop(). Compiler reads no stdin: input '' closes it.
export const install = (name: string, source: string) => {
  const target = path.join(gameDir, 'data/scripts', `${name}.int`);
  if (fs.existsSync(target)) throw new Error(`refusing to overwrite ${target}`);
  fs.mkdirSync(build, { recursive: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(path.join(build, `${name}.ssl`), source);
  try {
    execFileSync(path.resolve(root, config.compiler), ['-q', `${name}.ssl`, '-o', `${name}.int`], {
      cwd: build,
      input: '',
      stdio: 'pipe',
      windowsHide: true,
      timeout: 60_000,
    });
  } catch (error: any) {
    throw new Error(`${name} does not compile: ${error.stdout}${error.stderr}`);
  }
  fs.copyFileSync(path.join(build, `${name}.int`), target);
  installed.push(target);
};

// A .msg file under the game folder, removed by stop(). Refuses to overwrite.
export const writeFixture = (relative: string, content: string) => {
  const target = path.join(gameDir, relative);
  if (fs.existsSync(target)) throw new Error(`refusing to overwrite ${target}`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'latin1');
  fixtures.push(target);
};

// Replace text in a file the game reads. The original is copied to `<file>.bak` first and put back by restoreAll().
export const editFile = (file: string, change: (text: string) => string) => {
  const original = fs.readFileSync(file);
  const backup = `${file}.bak`;
  if (fs.existsSync(backup)) throw new Error(`refusing to overwrite ${backup}`);
  fs.copyFileSync(file, backup);
  restores.push({ file, backup, digest: digest(original) });
  fs.writeFileSync(file, change(original.toString('latin1')), 'latin1');
};

// Sets one line (1-based) of a list, keeping the line ending.
export const setLine = (text: string, lineNumber: number, line: string) => {
  const lines = text.split('\n');
  const ending = lines[lineNumber - 1].endsWith('\r') ? '\r' : '';
  lines[lineNumber - 1] = `${line}${ending}`;
  return lines.join('\n');
};

// Puts back every edited file and checks it matches the original bytes. Call in a finally block.
export const restoreAll = () => {
  let ok = true;
  for (const { file, backup, digest: expected } of restores.reverse()) {
    fs.copyFileSync(backup, file);
    const same = digest(fs.readFileSync(file)) === expected;
    if (same) fs.rmSync(backup, { force: true });
    else ok = false;
    console.log(`restored ${path.basename(file)}: ${same ? 'identical to original' : 'MISMATCH, backup kept at ' + backup}`);
  }
  restores.length = 0;
  return ok;
};

// Stops the game and removes what the probe installed. Output of `stop` is returned.
export const stop = () => {
  const output = f2('stop');
  for (const file of installed) fs.rmSync(file, { force: true });
  for (const file of fixtures) fs.rmSync(file, { force: true });
  installed.length = 0;
  fixtures.length = 0;
  return output;
};

// Lines that carry the probe's own text or an engine error, trimmed, with run-folder paths cut out.
export const probeLines = (output: string) =>
  output
    .split('\n')
    .filter((line) => /PROBE|Error during execution|Script Error|does not compile|timed out|session record/i.test(line))
    .map((line) => line.split(gameDir).join('<run folder>').trim().slice(0, 240))
    .join('\n');
