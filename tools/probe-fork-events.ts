// Checks the fork's combat and world map hooks by the `hook` events the engine writes to the session record.
// No hook script is needed: the engine reports every hook call with its args and returns.
// Written for vanilla Fallout 2 data (profile "vanilla"): the new game start, vanilla critter and item ids.
// The checks test engine behaviour against sfall's documented hook args.
// Usage: node tools/probe-fork-events.ts   (prints CHECK lines: pass, fail or unseen)

import './profile.ts';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'f2.local.json'), 'utf8'));
const gameDir = path.resolve(root, process.env.F2_GAME_DIR ?? config.gameDir);
process.env.F2_FINDINGS = path.join(root, '.probe-findings.md');

const f2 = (...args: string[]) => {
  try {
    return execFileSync(process.execPath, [path.join(root, 'tools/f2.ts'), ...args], { cwd: root, encoding: 'utf8', windowsHide: true, stdio: 'pipe', timeout: 240_000 });
  } catch (error: any) {
    return `${error.stdout ?? ''}${error.stderr ?? ''}`;
  }
};

type Hook = { hook: number; scripts: number; args: any[]; returns: any[] };
const hooksIn = (record: string): Hook[] =>
  fs
    .readFileSync(record, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line).received)
    .filter((message) => message?.name === 'hook');
const jsonLines = (text: string) => text.split('\n').flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } });
// The window follows f2.local.json (shown by default). PROBE_WINDOW=hidden hides it, for unattended runs.
const windowArgs = process.env.PROBE_WINDOW ? ['--window', process.env.PROBE_WINDOW] : [];
const startSession = () => {
  const output = f2('start', '--character', '1', ...windowArgs);
  const record = output.match(/session record: (.*)/)?.[1].trim();
  if (!record) throw new Error(`f2 start gave no session record:\n${output.slice(0, 600)}`);
  return record;
};
const hp = (text: string): number | undefined => jsonLines(text).find((line) => line.player?.hp)?.player.hp[0];

const results: [string, 'pass' | 'fail' | 'unseen', string][] = [];
const check = (name: string, events: Hook[], accept: (hook: Hook) => boolean, wanted = 'one matching call') => {
  if (events.length === 0) return void results.push([name, 'unseen', 'the hook did not run']);
  const bad = events.filter((event) => !accept(event));
  results.push(bad.length === 0 ? [name, 'pass', `${events.length} calls`] : [name, 'fail', `${bad.length} of ${events.length} calls wrong, first ${JSON.stringify(bad[0])}, wanted ${wanted}`]);
};

// Single-session probe: runs combat on DESERT2.MAP, then both worldmap/car checks in the same game process.
const wantedHooks = [46, 37, 7, 47, 42, 3];
let record = '';
let combat: Hook[] = [];

try {
  // Phase 1: single-enemy fight on DESERT2.MAP, keeping the session open for Phase 2.
  const fight = spawn(process.execPath, [path.join(root, 'tools/f2.ts'), 'run', ...windowArgs, 'specs/fork-combat.json', '--keep', 'yes'], { cwd: root, windowsHide: true });
  let fightOutput = '';
  fight.stdout.on('data', (chunk) => (fightOutput += chunk));
  fight.stderr.on('data', (chunk) => (fightOutput += chunk));
  for (let waited = 0; waited < 60; waited += 2) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    record = record || (fightOutput.match(/session record: (.*)/)?.[1].trim() ?? '');
    if (record && fs.existsSync(record)) {
      combat = hooksIn(record);
      if (wantedHooks.every((id) => combat.some((event) => event.hook === id))) break;
    }
    if (fight.exitCode !== null) break;
  }
  await new Promise((resolve) => (fight.exitCode !== null ? resolve(null) : fight.once('exit', resolve)));
  if (record && fs.existsSync(record)) combat = hooksIn(record);
  const of = (id: number) => combat.filter((event) => event.hook === id);

  check('ROLLCHECK: attack roll, event 1, chance minus d100 stays 1 to 100', of(46).filter((e) => e.args[0] === 1), (e) => e.args.length === 5 && e.args[2] - e.args[4] >= 1 && e.args[2] - e.args[4] <= 100, 'args event, roll, chance, bonus, random');
  check('SUBCOMBATDAMAGE: 12 args (rounds, DR, DT, bonus, multiplier, difficulty)', of(37), (e) => e.args.length === 12 && e.args[4] >= 1 && [75, 100, 125].includes(e.args[9]) && e.args[8] > 0, '12 args');
  check('FINDTARGET: attacker and four targets', of(7), (e) => e.args.length === 5);
  // The enemy in specs/fork-combat.json carries a combat knife and a spear, so the AI compares two weapons.
  check('BESTWEAPON: attacker, best, first, second, target; best is one of the two', of(47), (e) => e.args.length === 5 && (JSON.stringify(e.args[1]) === JSON.stringify(e.args[2]) || JSON.stringify(e.args[1]) === JSON.stringify(e.args[3])));
  check('TARGETOBJECT: event 0 or 1, validity 0 or 1, target', of(42), (e) => e.args.length === 3 && [0, 1].includes(e.args[0]) && [0, 1].includes(e.args[1]));
  check('DEATHANIM1: five args, arg4 is -1', of(3), (e) => e.args.length === 5 && e.args[4] === -1);

  // Phase 2: car trips in the same session. Heal time 1 minute heals during travel, -1 does not.
  const drive = (script: string[], offsetX: number, offsetY: number) => {
    f2('setup', '--json', JSON.stringify({ script }));
    f2('wait', '3');
    const before = hp(f2('observe'));
    const area = jsonLines(f2('observe')).flatMap((line) => line.areas ?? []).find((candidate: any) => candidate.at);
    if (area) f2('click', String(area.at[0] + offsetX), String(area.at[1] + offsetY));
    f2('wait', '5');
    const observed = f2('observe');
    // A random encounter takes the party off the world map. The hp reading then says nothing about travel healing.
    const interrupted = !jsonLines(observed).some((line) => line.screen === 'worldmap');
    const after = interrupted ? undefined : hp(observed);
    return { before, after, interrupted, events: record && fs.existsSync(record) ? hooksIn(record) : [] };
  };

  const healing = drive(['sfall_func1("encounter_detection", 0);', 'metarule(32, 80000);', 'metarule(31, 0);', 'sfall_func1("set_worldmap_heal_time", 1);', 'critter_dmg(dude_obj, 20, 0);'], 70, 25);
  check('CARTRAVEL: vanilla speed 3 and fuel 100 without upgrades', healing.events.filter((e) => e.hook === 28), (e) => e.args.length === 2 && e.args[0] === 3 && e.args[1] === 100, 'args [3, 100]');
  results.push(
    healing.before !== undefined && healing.after !== undefined
      ? ['set_worldmap_heal_time(1): hp rises during travel', healing.after > healing.before ? 'pass' : 'fail', `hp ${healing.before} to ${healing.after}`]
      : ['set_worldmap_heal_time(1): hp rises during travel', 'unseen', healing.interrupted ? 'random encounter, rerun' : 'no hp reading'],
  );

  // After an encounter the party is in combat and hurt, so more damage would kill the character.
  const noHealing = healing.interrupted ? undefined : drive(['sfall_func1("set_worldmap_heal_time", -1);', 'critter_dmg(dude_obj, 10, 0);'], 20, 60);
  results.push(
    noHealing?.before !== undefined && noHealing.after !== undefined
      ? ['set_worldmap_heal_time(-1): hp unchanged during travel', noHealing.after === noHealing.before ? 'pass' : 'fail', `hp ${noHealing.before} to ${noHealing.after}`]
      : ['set_worldmap_heal_time(-1): hp unchanged during travel', 'unseen', !noHealing || noHealing.interrupted ? 'random encounter, rerun' : 'no hp reading'],
  );
} finally {
  f2('stop');
}

for (const [name, state, detail] of results) console.log(`CHECK ${state} ${name} | ${detail}`);
