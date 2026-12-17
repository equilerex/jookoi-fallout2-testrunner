// One command: build the fork engine, run the fork probes against it, check the results.
// Usage: node tools/run-fork-probes.ts [--no-build]
// Exit code 1 when a check fails. Runs the "vanilla" profile unless F2_PROFILE says otherwise, with the fork build via F2_ENGINE_EXE.

import './profile.ts';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const forkDir = path.resolve(root, '../jookoi-fallout2-ce-forked');
const buildDir = path.join(forkDir, 'out/build/windows-x64');
const engineExe = path.join(buildDir, 'RelWithDebInfo/fallout2-ce.exe');

if (!process.argv.includes('--no-build')) {
  console.log('Building the fork engine (RelWithDebInfo)...');
  const build = spawnSync('cmake', ['--build', buildDir, '--config', 'RelWithDebInfo'], { cwd: forkDir, encoding: 'utf8' });
  const errors = `${build.stdout}${build.stderr}`.split('\n').filter((line) => / error |FAILED/.test(line));
  if (build.status !== 0) {
    console.log(`BUILD FAILED\n${errors.slice(0, 20).join('\n')}`);
    process.exit(1);
  }
  console.log('Build ok.');
}

// The windows stay shown with sound, so a run that goes wrong can be seen and stopped. PROBE_WINDOW=hidden hides them.
// A game left running by an earlier probe makes the next `f2 start` fail, so every probe starts from no session.
const stopSession = () => {
  spawnSync(process.execPath, [path.join(root, 'tools/f2.ts'), 'stop'], { cwd: root, encoding: 'utf8', windowsHide: true, env: { F2_PROFILE: 'vanilla', ...process.env, F2_ENGINE_EXE: engineExe } });
  spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 3000)'], { windowsHide: true });
};

const runProbe = (file: string) => {
  stopSession();
  const probe = spawnSync(process.execPath, [path.join(root, 'tools', file)], {
    cwd: root,
    windowsHide: true,
    encoding: 'utf8',
    env: { F2_PROFILE: 'vanilla', ...process.env, F2_ENGINE_EXE: engineExe },
    timeout: 1_200_000,
  });
  stopSession();
  return `${probe.stdout}${probe.stderr}`;
};
const scriptOutput = runProbe('probe-fork-hooks.ts');
const eventOutput = `${runProbe('probe-fork-events.ts')}\n${runProbe('probe-fork-features.ts')}`;
const output = `${scriptOutput}\n${eventOutput}`;

// Each check is a regex on the probe output. Order matters where a pattern spans lines.
const checks: [string, RegExp][] = [
  ['SETGLOBALVAR: scripts run last registered first (B, then A)', /PROBE B gvar hook id 600 value 5[\s\S]*PROBE A gvar hook id 600/],
  ['SETGLOBALVAR: hook return replaces the value (5 becomes 6)', /PROBE gvar read back 6/],
  ['hs_setglobalvar.int: loaded at start with init_hook true', /PROBE H init/],
  ['hs_setglobalvar.int: runs after the registered hooks', /PROBE A gvar hook id 600[\s\S]*PROBE H gvar hook id 600/],
  ['ADJUSTPOISON: three args, damage 0', /PROBE A poison hook player 1 amount 5 damage 0/],
  ['SETLIGHTING: intensity 32768 and radius 4 reach the hook', /PROBE A light hook intensity 32768 radius 4/],
  ['ONEXPLOSION: per checked tile with the found critter', /explosion hook event 0 explosion tile \d+ checked \d+ found Deathclaw/],
  ['set_dude_obj: control moves to the critter', /after set_dude_obj: dude is critter 1, real dude differs 1/],
  ['set_dude_obj(0): control returns, real_dude_obj is the player', /after reset: dude is critter 0, real dude is dude 1/],
  ['add_trait: invalid id returns -1', /add_trait 99 returns -1/],
];
const notCovered = [
  'ROLLCHECK events 3 to 7 (skill rolls): roll_vs_skill does not roll from a global script or the setup script',
  'VFS temp-file names: needs two game processes and a way to make the engine write a spill file',
  'add_trait with a valid id: the premade character may already have 2 traits',
];

let failed = 0;
for (const [name, pattern] of checks) {
  const passed = pattern.test(output);
  failed += passed ? 0 : 1;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}`);
}
// Event checks print CHECK <pass|fail|unseen> <name> | <detail>. Unseen means the hook never ran in that scenario.
for (const match of eventOutput.matchAll(/^CHECK (pass|fail|unseen) (.*?) \| (.*)$/gm)) {
  const [, state, name, detail] = match;
  failed += state === 'fail' ? 1 : 0;
  console.log(`${state === 'pass' ? 'PASS' : state === 'fail' ? 'FAIL' : 'UNSEEN'}  ${name}  (${detail})`);
}
console.log(`\nNot covered: \n - ${notCovered.join('\n - ')}`);
if (failed > 0) console.log(`\n${failed} failed. Probe output:\n${output}`);
process.exit(failed > 0 ? 1 : 0);
