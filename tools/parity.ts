// Runs CE probes (many originating in sfall_testing/ and parity-tests/) on one CE fork build and keeps what each did.
// node tools/parity.ts --label ce                        measure, only what has no result for this engine yet
// node tools/parity.ts --label ce --from-session FOLDER  score an existing session record, no game start
// node tools/parity.ts --compare ce ce-aligned           what differs between two labels
// Options: --dir SFALL_TESTING  --engine EXE  --only a,b  --hooks no  --force (measure again)
//          --include-npc-level --checkpoint VANILLA_MYRON_ABSENT (fixture-only test)
//
// How it runs: every script not measured yet loads together in ONE game start. A global script runs its
// whole start at once, so the lines between two "DONE" lines belong to one script. Message boxes are
// dismissed as they appear. Only a real crash (nonzero exit, hang, crash event) makes it search by halves,
// over the scripts without a result, and the culprit goes into parity/known-quitters.json so it is never
// searched for again. A script is measured once per engine build: result key = source hash + engine size.
//
// Outcomes: pass, fail (assertions failed), aborted (it started and stopped: an engine error), no-result
// (loaded, said nothing, normal for hook scripts), crash, does-not-compile, manual.
// Result files hold test names and counts only: no game files.

import { bundledEngine, runRoot } from './runtime-paths.ts';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const option = (name: string, fallback?: string) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const resultsFolder = path.join(root, 'parity');
const quittersFile = path.join(resultsFolder, 'known-quitters.json');

type Result = { outcome: string; suites?: string[]; notes?: string[]; key?: string };

function count(report: { tests: Record<string, Result> }) {
  const counts: Record<string, number> = {};
  for (const test of Object.values(report.tests)) counts[test.outcome] = (counts[test.outcome] ?? 0) + 1;
  return Object.entries(counts).map(([outcome, number]) => `${number} ${outcome}`).join(', ');
}

if (args.includes('--compare')) {
  const [first, second] = args.slice(args.indexOf('--compare') + 1);
  const read = (label: string) => JSON.parse(fs.readFileSync(path.join(resultsFolder, `${label}.json`), 'utf8'));
  const [a, b] = [read(first), read(second)];
  const names = [...new Set([...Object.keys(a.tests), ...Object.keys(b.tests)])].sort();
  const changed = names.filter((name) => a.tests[name]?.outcome !== b.tests[name]?.outcome || (a.tests[name]?.suites ?? []).join() !== (b.tests[name]?.suites ?? []).join());
  console.log(`${first}: ${count(a)}\n${second}: ${count(b)}`);
  for (const name of changed) console.log(`  ${name}: ${a.tests[name]?.outcome ?? 'missing'} ${(a.tests[name]?.suites ?? []).join(',')} -> ${b.tests[name]?.outcome ?? 'missing'} ${(b.tests[name]?.suites ?? []).join(',')}`);
  if (!changed.length) console.log('no differences');
  process.exit(0);
}

const label = option('label');
if (!label) throw new Error('--label is needed, for example --label ce');
const local = JSON.parse(fs.readFileSync(path.join(root, 'f2.local.json'), 'utf8'));
const gameDir = path.resolve(root, process.env.F2_GAME_DIR ?? local.gameDir);
if (!local.compiler) throw new Error('Select the SSL compiler in Set up folders before running parity tests');
const compiler = path.resolve(root, local.compiler);
const testsDir = path.resolve(root, option('dir', local.parityDir ?? 'parity-tests')!);
const headers = path.join(root, '.agents/skills/jookoi-fallout2-modder/assets/sfall-headers');
const only = option('only')?.split(',');
const engine = option('engine');
const checkpoint = option('checkpoint');
const includeNpcLevel = args.includes('--include-npc-level');
if (includeNpcLevel && !checkpoint) throw new Error('--include-npc-level requires --checkpoint with a vanilla save where Myron has never joined');
const manual = /manual|^Test0$/;
const scriptsFolder = path.join(gameDir, 'data', 'scripts');
const buildFolder = path.join(runRoot(gameDir), 'parity-build');
const sessionFile = path.join(root, `.f2-session-${path.basename(gameDir)}.json`);
const resultFile = path.join(resultsFolder, `${label}.json`);
// The build the run uses: --engine, else the pin of the run folder (f2-defaults.json), else f2.local.json.
const pinned = (() => {
  const folderFile = path.join(gameDir, 'f2-defaults.json');
  const folder = fs.existsSync(folderFile) ? JSON.parse(fs.readFileSync(folderFile, 'utf8')) : {};
  return folder.engineExe ? path.resolve(gameDir, folder.engineExe) : local.engineExe ? path.resolve(root, local.engineExe) : bundledEngine;
})();
const engineKey = () => {
  const exe = engine ? path.resolve(root, engine) : pinned;
  return fs.existsSync(exe) ? `${fs.statSync(exe).size}` : 'unknown';
};

// Sources: the sfall test folder, its hooks, and the tests for ledger items kept in this repository.
fs.rmSync(buildFolder, { recursive: true, force: true });
fs.mkdirSync(buildFolder, { recursive: true });
const hookNames = new Set<string>();
fs.cpSync(headers, path.join(buildFolder, 'sfall'), { recursive: true });
fs.mkdirSync(path.join(buildFolder, 'hooks'), { recursive: true });
for (const folder of new Set([testsDir, path.join(testsDir, 'hooks'), path.join(root, 'parity-tests')])) {
  if (!fs.existsSync(folder)) continue;
  const isHooks = folder.endsWith('hooks');
  if (isHooks && option('hooks') === 'no') continue;
  for (const file of fs.readdirSync(folder)) {
    if (!fs.statSync(path.join(folder, file)).isFile()) continue;
    fs.copyFileSync(path.join(folder, file), path.join(isHooks ? path.join(buildFolder, 'hooks') : buildFolder, file));
    if (isHooks && file.endsWith('.ssl')) hookNames.add(file.slice(0, -4));
  }
}
// Some upstream regression scripts require a small companion mod or loose text fixtures.
// Install those into this dedicated run copy, not into the supplied game installation.
const testModData = path.join(testsDir, 'test_mod_data');
const testModFolder = path.join(gameDir, 'mods', 'test_script_override');
if (fs.existsSync(testModData)) {
  fs.cpSync(testModData, testModFolder, { recursive: true, force: true });
  const orderFile = path.join(gameDir, 'mods', 'mods_order.txt');
  const order = fs.existsSync(orderFile) ? fs.readFileSync(orderFile, 'utf8') : '';
  if (!order.split(/\r?\n/).some((line) => line.trim() === 'test_script_override')) {
    const existing = order.trimEnd();
    fs.writeFileSync(orderFile, `${existing ? `${existing}\n` : ''}test_script_override\n`);
  }
  const helper = path.join(testsDir, 'Test0.ssl');
  if (fs.existsSync(helper)) {
    // The test expects a controllable map_enter_p_proc on the replacement object.
    // The checked-in helper omits it, so provide the fixture behavior in this build copy.
    const helperSource = fs.readFileSync(helper, 'utf8')
      .replace('procedure spatial_p_proc;', 'procedure spatial_p_proc;\nprocedure map_enter_p_proc;')
      .concat('\nprocedure map_enter_p_proc begin\n    set_sfall_global("T0MAPEN1", get_sfall_global_int("T0MAPEN1") + 11);\nend\n');
    fs.writeFileSync(path.join(buildFolder, 'Test0.ssl'), helperSource);
    execFileSync(compiler, ['-q', '-p', '-l', '-O2', '-n', `-I${headers}`, 'Test0.ssl'], { cwd: buildFolder, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: 60_000 });
    const scripts = path.join(testModFolder, 'scripts');
    fs.mkdirSync(scripts, { recursive: true });
    fs.copyFileSync(path.join(buildFolder, 'Test0.int'), path.join(scripts, 'Test0.int'));
  }
}
const extraMessage = path.join(testsDir, 'test_extra_msg_file.msg');
if (fs.existsSync(extraMessage)) {
  const destination = path.join(gameDir, 'text', 'English', 'game');
  fs.mkdirSync(destination, { recursive: true });
  fs.copyFileSync(extraMessage, path.join(destination, path.basename(extraMessage)));
}
// Where a script's source is built: hooks sit one folder down.
const dirOf = (name: string) => (hookNames.has(name) ? path.join(buildFolder, 'hooks') : buildFolder);
for (const file of ['test.ini']) if (fs.existsSync(path.join(testsDir, file))) fs.copyFileSync(path.join(testsDir, file), path.join(gameDir, file));

const needsVanillaMyron = 'gl_test_npc_level';
const scripts = [...fs.readdirSync(buildFolder), ...[...hookNames].map((name) => `${name}.ssl`)]
  .filter((file) => file.endsWith('.ssl') && (file.startsWith('gl_') || file === 'Test0.ssl'))
  .map((file) => file.slice(0, -4))
  .filter((name) => (!only || only.includes(name)) && (includeNpcLevel || name !== needsVanillaMyron));
const source = (name: string) => fs.readFileSync(path.join(dirOf(name), `${name}.ssl`), 'utf8');
// What a script says about itself: its suite name at the end and its first "Testing ..." line.
const suiteOf = new Map<string, string>();
const startLineOf = new Map<string, string>();
for (const name of scripts) {
  const scriptSource = source(name);
  for (const match of scriptSource.matchAll(/report_test_results\("([^"]+)"\)/g)) suiteOf.set(match[1], name);
  const startBody = /procedure\s+start\s+begin([\s\S]*?)\nend\b/.exec(scriptSource)?.[1] ?? scriptSource;
  const start = /display_msg\("(Testing[^"]*)"/.exec(startBody)?.[1];
  if (start) startLineOf.set(start, name);
}

// Scores one session record for the given scripts.
function score(lines: any[], names: string[]) {
  const results: Record<string, Result> = {};
  const said = lines.flatMap((entry) => (entry.received && ['monitor', 'float', 'popup'].includes(entry.received.type) ? String(entry.received.text).split(/\r?\n/).map((text: string) => text.trim()).filter(Boolean) : []));
  const logs = lines.flatMap((entry) => (entry.received?.type === 'log' ? [entry.received.text.replace(/\s+/g, ' ').trim()] : []));
  const started = new Set<string>();
  let current = '';
  let pending: string[] = [];
  for (const text of said) {
    const first = text.split('\n')[0];
    for (const [line, name] of startLineOf) {
      if (first.startsWith(line.replace(/\.\.\.$/, '')) && name !== current) {
        // A new script began: lines of one that never finished must not count for this one.
        current = name;
        pending = [];
        started.add(name);
      }
    }
    pending.push(first);
    const done = /^DONE (.+?) (\d+)\/(\d+)$/.exec(first);
    if (!done) continue;
    const name = suiteOf.get(done[1]) ?? current;
    const failures = pending.filter((line) => /^FAIL|^Assertion failed/.test(line));
    const ok = done[2] === done[3] && !failures.length;
    if (name) {
      // A script can report several suites: it passes when all of them do.
      const before = results[name];
      results[name] = {
        outcome: before?.outcome === 'fail' || !ok ? 'fail' : 'pass',
        suites: [...(before?.suites ?? []), `${done[1]} ${done[2]}/${done[3]}`],
        notes: [...(before?.notes ?? []), ...failures].slice(0, 6),
      };
    }
    pending = [];
  }
  // An engine error counts against a test only when the log names its script. The installed mod has
  // errors of its own that appear in every run.
  for (const name of names) {
    if (results[name]) continue;
    const mine = new RegExp(name.replace(/^gl_?/, ''), 'i');
    const issues = logs.flatMap((text, index) => (/error during execution|undefined opcode|script error|can't find|not implemented/i.test(text) && logs.slice(index, index + 3).some((near) => mine.test(near)) ? [text] : []));
    if (started.has(name)) results[name] = { outcome: 'aborted', notes: issues.length ? [...new Set(issues)].slice(0, 3) : ['started, never finished'] };
    else if (issues.length) results[name] = { outcome: 'aborted', notes: [...new Set(issues)].slice(0, 3) };
    else results[name] = { outcome: 'no-result', notes: [] };
  }
  return results;
}

const readRecord = () => {
  const record = JSON.parse(fs.readFileSync(sessionFile, 'utf8')).record;
  return fs.readFileSync(record, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
};
const f2 = (...words: string[]) => execFileSync('node', [path.join(root, 'tools/f2.ts'), ...words], { cwd: root, env: { ...process.env, F2_GAME_DIR: gameDir, F2_FINDINGS: path.join(gameDir, 'FINDINGS.md'), ...(engine ? { F2_ENGINE_EXE: path.resolve(root, engine) } : {}) }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180_000 });

const hashOf = (name: string) => createHash('sha1').update(source(name)).update(engineKey()).digest('hex').slice(0, 12);
const previous: Record<string, Result> = fs.existsSync(resultFile) ? JSON.parse(fs.readFileSync(resultFile, 'utf8')).tests : {};
const tests: Record<string, Result> = { ...previous };
if (!includeNpcLevel && (!only || only.includes(needsVanillaMyron))) {
  tests[needsVanillaMyron] = { outcome: 'requires-fixture', notes: ['requires vanilla Myron prototypes and a disposable save where Myron has never joined; pass --include-npc-level only on that fixture'] };
}
const quitters: Record<string, string> = fs.existsSync(quittersFile) ? JSON.parse(fs.readFileSync(quittersFile, 'utf8')) : {};

function save() {
  fs.mkdirSync(resultsFolder, { recursive: true });
  const report = { label, date: new Date().toISOString(), engine: engineKey(), tests };
  fs.writeFileSync(resultFile, `${JSON.stringify(report, null, 1)}\n`);
  return report;
}
const show = () => {
  for (const name of Object.keys(tests).sort()) console.log(`${tests[name].outcome.padEnd(10)} ${name}   ${(tests[name].suites ?? []).join(',')} ${tests[name].notes?.[0]?.slice(0, 80) ?? ''}`);
};

// Offline: score a record that exists, no game start.
if (option('from-session')) {
  const lines = fs.readFileSync(path.join(path.resolve(option('from-session')!), 'session.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  for (const [name, result] of Object.entries(score(lines, scripts.filter((name) => !manual.test(name))))) tests[name] = { ...result, key: hashOf(name) };
  for (const name of scripts.filter((name) => manual.test(name))) tests[name] = { outcome: 'manual' };
  show();
  console.log(`\n${label}: ${count(save())}. Written to parity/${label}.json`);
  process.exit(0);
}

// Which scripts still need measuring: no result for this source and engine, or --force.
const force = args.includes('--force');
const todo: string[] = [];
for (const name of scripts) {
  if (manual.test(name)) tests[name] = { outcome: 'manual' };
  else if (!force && previous[name]?.key === hashOf(name) && previous[name].outcome !== 'does-not-compile') tests[name] = previous[name];
  else todo.push(name);
}
console.log(`${scripts.length} scripts: ${scripts.length - todo.length} already measured on this engine, ${todo.length} to run`);
if (!todo.length) {
  console.log(`nothing to run. ${label}: ${count(save())}`);
  process.exit(0);
}

const compiled: string[] = [];
for (const name of todo) {
  try {
    execFileSync(compiler, ['-q', '-p', '-l', '-O2', '-n', `-I${headers}`, `${name}.ssl`], { cwd: dirOf(name), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: 60_000 });
    compiled.push(name);
  } catch (error: any) {
    tests[name] = { outcome: 'does-not-compile', notes: [String(error.stdout ?? error.message).split('\n').find((line) => /Error/.test(line)) ?? 'compile failed'], key: hashOf(name) };
  }
}

// One game start for a group. Returns whether the game really crashed.
function runGroup(names: string[]) {
  fs.rmSync(scriptsFolder, { recursive: true, force: true });
  fs.mkdirSync(scriptsFolder, { recursive: true });
  for (const name of names) fs.copyFileSync(path.join(dirOf(name), `${name}.int`), path.join(scriptsFolder, name.startsWith('gl') ? `${name}.int` : `gl_${name}.int`));
  let lines: any[] = [];
  try {
    f2('start', ...(checkpoint ? ['--checkpoint', checkpoint] : []));
    // Poll the record: dismiss each message box, stop when nothing new has come for a while.
    let dismissed = 0;
    let lastSize = -1;
    let quiet = 0;
    for (let waited = 0; waited < 40 && quiet < 3; waited++) {
      f2('wait', '1');
      lines = readRecord();
      const popups = lines.filter((entry) => entry.received?.type === 'popup').length;
      if (popups > dismissed) {
        for (; dismissed < popups; dismissed++) f2('key', 'enter');
        quiet = 0;
      } else {
        // Quiet = no new test message (monitor or popup). The log can keep growing, for example from a script that aborts again each frame.
        const messages = lines.filter((entry) => ['monitor', 'popup'].includes(entry.received?.type)).length;
        quiet = messages === lastSize ? quiet + 1 : 0;
        lastSize = messages;
      }
    }
  } catch {
    try {
      lines = readRecord();
    } catch {}
  } finally {
    try {
      f2('stop');
    } catch {}
  }
  // Read again after the stop. Our own stop writes exit 0 (or null): that is not a crash.
  try {
    lines = readRecord();
  } catch {}
  const crashed = lines.some((entry) => entry.hang || entry.received?.type === 'crash' || (typeof entry.exit === 'number' && entry.exit !== 0));
  const results = score(lines, names);
  for (const [name, result] of Object.entries(results)) if (!crashed || result.outcome === 'pass' || result.outcome === 'fail') tests[name] = { ...result, key: hashOf(name) };
  return { crashed, unfinished: names.filter((name) => !tests[name]) };
}

// A real crash: halves of the scripts without a result, down to one. The culprit is remembered.
function search(names: string[]) {
  const { crashed, unfinished } = runGroup(names);
  if (!crashed || !unfinished.length) return;
  if (unfinished.length === 1) {
    tests[unfinished[0]] = { outcome: 'crash', notes: ['the game exited or hung while this script ran'], key: hashOf(unfinished[0]) };
    quitters[unfinished[0]] = `crashed on engine ${engineKey()}`;
    return;
  }
  console.log(`game crashed, ${unfinished.length} scripts without a result: searching by halves`);
  const middle = Math.ceil(unfinished.length / 2);
  search(unfinished.slice(0, middle));
  search(unfinished.slice(middle));
}

// Known quitters run alone, after the rest: one that ends a start never costs the others a restart.
const knownBad = compiled.filter((name) => quitters[name]);
const safe = compiled.filter((name) => !quitters[name]);
const began = Date.now();
if (safe.length) search(safe);
for (const name of knownBad) search([name]);
for (const name of compiled) tests[name] ??= { outcome: 'no-result', notes: [], key: hashOf(name) };
fs.mkdirSync(resultsFolder, { recursive: true });
if (Object.keys(quitters).length) fs.writeFileSync(quittersFile, `${JSON.stringify(quitters, null, 1)}\n`);
show();
fs.rmSync(scriptsFolder, { recursive: true, force: true });
fs.mkdirSync(scriptsFolder, { recursive: true });
console.log(`\n${label}: ${count(save())} in ${Math.round((Date.now() - began) / 1000)} s. Written to parity/${label}.json`);
