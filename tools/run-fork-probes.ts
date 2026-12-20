// One command: use the bundled engine or optionally rebuild, run the consolidated fork test flows, check the results.
// Usage: node tools/run-fork-probes.ts [--build] [--with-parity] [--only s1,s2] [--list] [--keep] [--reuse]
//   Default: runs probe-fork-suite.ts (single-session flow covering all stages).
//   --only s1,s2:  run only the selected stage(s) without re-running the whole suite.
//   --list:        list available stages and exit.
//   --keep:        leave the game session and temporary scripts for inspection.
//   --close:       close a reused session too; otherwise reuse remains open.
//   --reuse:       attach to an already-running session (no restart).
//   --with-parity: also runs tools/parity.ts --label ce-fork (upstream CE sfall_testing/ batch in 1 start).
// Exit code 1 when a check fails. Runs the "vanilla" profile unless F2_PROFILE says otherwise, with the fork build via F2_ENGINE_EXE.

import { bundledEngine } from './runtime-paths.ts';
import './profile.ts';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

const argv = process.argv.slice(2);

if (argv.includes('--list')) {
  const listed = spawnSync(process.execPath, [path.join(root, 'tools/probe-fork-suite.ts'), '--list'], { cwd: root, stdio: 'inherit' });
  process.exit(listed.status ?? 0);
}

// What "Set up folders" saved for the target these scripts run on.
const target = process.env.F2_PROFILE ?? 'vanilla';
const savedTarget = () => {
  const file = path.join(root, 'f2.local.json');
  const profile = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).profiles?.[target] : undefined;
  return profile?.gameDir && fs.existsSync(path.resolve(root, profile.gameDir, 'master.dat')) ? profile : undefined;
};
let saved = savedTarget();
if (!saved) {
  console.log(`No game folder is saved for "${target}".`);
  // Only a person at a terminal gets a window. Anything else must not wait on one.
  if (process.stdout.isTTY) spawnSync('python', [path.join(root, 'tools/f2-viewer.py'), '--workspace', root, '--setup', target], { stdio: 'inherit' });
  saved = savedTarget();
  if (!saved) {
    console.log('Run "npm start", press "Set up folders", then run this again.');
    process.exit(1);
  }
}
// A build of this fork is what gets tested after building it. Without a build, use the saved engine.
const local = JSON.parse(fs.readFileSync(path.join(root, 'f2.local.json'), 'utf8'));
let engineExe = path.resolve(root, process.env.F2_ENGINE_EXE ?? saved.engineExe ?? local.engineExe ?? bundledEngine);

if (argv.includes('--build') && !argv.includes('--no-build')) {
  const configured = process.env.F2_BUILD_DIR ?? local.buildDir;
  if (!configured) throw new Error('Set F2_BUILD_DIR or buildDir in f2.local.json to a configured CMake build directory');
  const buildDir = path.resolve(root, configured);
  engineExe = path.join(buildDir, 'RelWithDebInfo/fallout2-ce.exe');
  console.log('Building the fork engine (RelWithDebInfo)...');
  const build = spawnSync('cmake', ['--build', buildDir, '--config', 'RelWithDebInfo'], { cwd: buildDir, encoding: 'utf8' });
  const errors = `${build.stdout}${build.stderr}`.split('\n').filter((line) => / error |FAILED/.test(line));
  if (build.status !== 0) {
    console.log(`BUILD FAILED\n${errors.slice(0, 20).join('\n')}`);
    process.exit(1);
  }
  console.log('Build ok.');
}

const env = { F2_PROFILE: 'vanilla', F2_RUN_LABEL: 'test:ce', ...process.env, F2_ENGINE_EXE: engineExe };
const reuseSession = argv.includes('--reuse');
const keepOpen = argv.includes('--keep') && !argv.includes('--close');
const shouldClose = !reuseSession || argv.includes('--close');

const stopSession = () => {
  spawnSync(process.execPath, [path.join(root, 'tools/f2.ts'), 'stop'], { cwd: root, encoding: 'utf8', windowsHide: true, env });
  spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 1500)'], { windowsHide: true });
};

const runProbe = (file: string, extraArgs: string[] = [], manageLifecycle = true) => {
  if (manageLifecycle && !reuseSession) stopSession();
  const started = Date.now();
  const probe = spawnSync(process.execPath, [path.join(root, 'tools', file), ...extraArgs], {
    cwd: root,
    windowsHide: true,
    encoding: 'utf8',
    env,
    timeout: 1_200_000,
  });
  if (manageLifecycle && shouldClose && !keepOpen) stopSession();
  const sec = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`[${file}] finished in ${sec}s (exit ${probe.status}${probe.signal ? `, signal ${probe.signal}` : ''})`);
  const output = `${probe.stdout ?? ''}${probe.stderr ?? ''}`;
  const spawnFailure = probe.error ? `\n[child process error: ${probe.error.message}]` : '';
  return `${output}${spawnFailure}`;
};

const suiteArgs: string[] = [];
const onlyIdx = argv.indexOf('--only');
if (onlyIdx >= 0 && argv[onlyIdx + 1]) suiteArgs.push('--only', argv[onlyIdx + 1]);
if (keepOpen) suiteArgs.push('--keep');
if (argv.includes('--close')) suiteArgs.push('--close');
if (reuseSession) suiteArgs.push('--reuse');

const suiteOutput = runProbe('probe-fork-suite.ts', suiteArgs);
const combined = suiteOutput;

let passed = 0;
let failed = 0;
let unseen = 0;
for (const match of combined.matchAll(/^CHECK (pass|fail|unseen) (.*?) \| (.*)$/gm)) {
  const [, state, name, detail] = match;
  if (state === 'pass') passed++;
  else if (state === 'fail') failed++;
  else unseen++;
  console.log(`${state.toUpperCase().padEnd(6)} ${name}  (${detail})`);
}

if (passed + failed + unseen === 0) {
  console.log('FAIL   No CHECK lines produced! Raw output:\n' + combined);
  process.exit(1);
}

console.log(`\nFork flows summary: ${passed} passed, ${failed} failed, ${unseen} unseen.`);

if (process.argv.includes('--with-parity')) {
  console.log('\nRunning upstream CE sfall_testing/ batch (parity.ts)...');
  const parityOut = runProbe('parity.ts', ['--label', 'ce-fork', '--engine', engineExe]);
  console.log(parityOut.trim());
}

if (failed > 0) {
  console.log(`\n${failed} failed. Probe output:\n${combined}`);
}
process.exit(failed > 0 ? 1 : 0);
