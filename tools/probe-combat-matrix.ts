#!/usr/bin/env node
/**
 * Auto-generated Weapon x Creature combat matrix probe.
 *
 * Reads tools/f2-vanilla-catalog.json and sweeps (weapon, fire mode) x creature
 * pairs inside a single continuous player turn (refilling AP and swapping targets
 * in place, with a scenery backstop behind the target for knockback).
 *
 * Usage:
 *   node tools/probe-combat-matrix.ts                     # curated fast matrix (both low & high accuracy)
 *   node tools/probe-combat-matrix.ts --full              # all catalog weapons x all catalog critters
 *   node tools/probe-combat-matrix.ts --weapons 11,12 --critters 10,75 --accuracy low
 *   node tools/probe-combat-matrix.ts --accuracy high --timeout 8 --viewer yes
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GameDriver, ManualTakeoverError } from './driver.ts';
import type { Answer } from './play.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalogPath = path.join(root, 'tools', 'f2-vanilla-catalog.json');

interface CatalogItem {
  name: string;
  pid: number;
  ammo?: number[];
  tags?: string[];
}
interface CatalogCritter {
  name: string;
  proto: number;
  role?: string;
}
interface ShotResult {
  weaponPid: number;
  weaponName: string;
  mode: 'primary' | 'secondary';
  critterProto: number;
  critterName: string;
  accuracy: 'low' | 'high';
  status: 'pass' | 'hang' | 'anim_fail' | 'crash' | 'error';
  ms: number;
  detail?: string;
}

function parseArgs(argv: string[]) {
  const opts: Record<string, string> = {};
  const flags = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      opts[key] = next;
      i++;
    } else {
      flags.add(key);
    }
  }
  return { opts, flags };
}

const { opts, flags } = parseArgs(process.argv.slice(2));
const profile = opts.profile ?? 'vanilla';
const sessionId = opts.session ?? 'matrix';
const viewer = opts.viewer ?? 'no';
const accuracyMode = (opts.accuracy ?? 'both') as 'low' | 'high' | 'both';
const timeoutSec = Math.max(3, Number(opts.timeout ?? '8'));
const isFull = flags.has('full');
const limit = opts.limit ? Math.max(1, Number(opts.limit)) : Infinity;

const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as {
  items: CatalogItem[];
  critters: CatalogCritter[];
};

const CURATED_WEAPONS = [8, 9, 10, 11, 12, 13, 15, 16, 115, 25];
const CURATED_CRITTERS = [11, 10, 75, 8, 119]; // Rat, Brahmin (multi-hex), Robobrain (multi-hex), Large Deathclaw (multi-hex), Super Mutant

const allWeapons = catalog.items.filter((i) => (i.tags ?? []).includes('weapon'));
const chosenWeapons = opts.weapons
  ? opts.weapons.split(',').map((s) => Number(s.trim())).map((pid) => allWeapons.find((w) => w.pid === pid)).filter((x): x is CatalogItem => Boolean(x))
  : isFull
    ? allWeapons
    : CURATED_WEAPONS.map((pid) => allWeapons.find((w) => w.pid === pid)).filter((x): x is CatalogItem => Boolean(x));

const chosenCritters = opts.critters
  ? opts.critters.split(',').map((s) => Number(s.trim())).map((proto) => catalog.critters.find((c) => c.proto === proto)).filter((x): x is CatalogCritter => Boolean(x))
  : isFull
    ? catalog.critters
    : CURATED_CRITTERS.map((proto) => catalog.critters.find((c) => c.proto === proto)).filter((x): x is CatalogCritter => Boolean(x));

const accuracyPasses: Array<'low' | 'high'> = accuracyMode === 'both' ? ['high', 'low'] : [accuracyMode];

const sessionFile = path.join(root, `.f2-session-id-${sessionId}.json`);
let session: { port: number; token: string; record: string; gameDir: string } | null = null;
let driver: GameDriver;

function f2Cli(...args: string[]) {
  return execFileSync(process.execPath, [path.join(root, 'tools/f2.ts'), ...args], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60_000,
  });
}

function loadSession() {
  session = JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
  driver = new GameDriver({ ask: matrixAsk, askWithTimeout: matrixRequest, recordFile: session!.record, timeoutMs: timeoutSec * 1000 });
  return session!;
}

async function matrixRequest(command: string, args: (string | number)[] = [], options: Record<string, string> = {}, timeoutMs = timeoutSec * 1000): Promise<Answer> {
  if (!session) throw new Error('no active session');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://127.0.0.1:${session.port}/`, {
      method: 'POST', headers: { 'x-f2-token': session.token },
      body: JSON.stringify({ command, arguments: args.map(String), options: { ...options, client: String(process.pid) } }),
      signal: controller.signal,
    });
    return await res.json() as Answer & { takeover?: boolean };
  } finally { clearTimeout(timer); }
}

const matrixAsk = (command: string, args: (string | number)[] = [], options: Record<string, string> = {}) => matrixRequest(command, args, options);

async function rpc(command: string, args: string[] = [], options: Record<string, string> = {}, timeoutMs = timeoutSec * 1000) {
  if (!session) throw new Error('no active session');
  const answer = await driver.askWithTimeout(command, args, options, timeoutMs);
  if (!answer.ok) throw new Error(answer.error ?? `command ${command} failed`);
  return answer.result;
}

async function runSsl(scriptLines: string[], timeoutMs = timeoutSec * 1000) {
  return rpc('setup', [], { json: JSON.stringify({ script: scriptLines }) }, timeoutMs);
}

function readRecordLines(): any[] {
  if (!session || !fs.existsSync(session.record)) return [];
  return fs.readFileSync(session.record, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    })
    .filter(Boolean);
}

function stopSession() {
  try { f2Cli('stop', '--session', sessionId, '--force', 'yes'); } catch { /* already stopped */ }
  session = null;
}

async function startFreshSession() {
  stopSession();
  f2Cli('start', '--profile', profile, '--session', sessionId, '--speed', '1000', '--map', 'DESERT2.MAP', '--viewer', viewer, '--label', `matrix:${sessionId}`);
  loadSession();
  // Equip Power Armor (PID 3) so every weapon class has valid FRMs, and place a blocking scenery backstop behind target tile.
  await runSsl([
    'variable armor; variable backstop; variable tgtTile;',
    'armor := create_object_sid(3, 0, 0, -1);',
    'add_obj_to_inven(dude_obj, armor);',
    'wield_obj_critter(dude_obj, armor);',
    'set_critter_stat(dude_obj, 7, 200);',
    'critter_heal(dude_obj, 9999);',
    'tgtTile := tile_num_in_direction(tile_num(dude_obj), 0, 4);',
    // Blocking rock scenery (0x02000000 + 18) 1 hex behind target tile as knockback backstop.
    'backstop := create_object_sid(33554450, tile_num_in_direction(tgtTile, 0, 1), elevation(dude_obj), -1);',
  ], 15_000);
}

async function setAccuracyProfile(mode: 'low' | 'high') {
  if (mode === 'high') {
    await runSsl([
      'set_critter_stat(dude_obj, 1, 10);', // PE
      'set_critter_stat(dude_obj, 5, 10);', // AG
      'set_critter_stat(dude_obj, 6, 10);', // LK
      'critter_mod_skill(dude_obj, 0, 200);', // Small Guns
      'critter_mod_skill(dude_obj, 1, 200);', // Big Guns
      'critter_mod_skill(dude_obj, 2, 200);', // Energy
      'critter_mod_skill(dude_obj, 3, 200);', // Unarmed
      'critter_mod_skill(dude_obj, 4, 200);', // Melee
      'critter_mod_skill(dude_obj, 5, 200);', // Throwing
    ], 10_000);
  } else {
    await runSsl([
      'set_critter_stat(dude_obj, 1, 1);',
      'set_critter_stat(dude_obj, 5, 10);',
      'set_critter_stat(dude_obj, 6, 1);',
      'critter_mod_skill(dude_obj, 0, -300);',
      'critter_mod_skill(dude_obj, 1, -300);',
      'critter_mod_skill(dude_obj, 2, -300);',
      'critter_mod_skill(dude_obj, 3, -300);',
      'critter_mod_skill(dude_obj, 4, -300);',
      'critter_mod_skill(dude_obj, 5, -300);',
    ], 10_000);
  }
}

async function querySecondaryModes(weapons: CatalogItem[]): Promise<Map<number, number>> {
  const before = readRecordLines().length;
  await runSsl(weapons.map((w) => `display_msg("MX_MODE ${w.pid} " + ((get_proto_data(${w.pid}, 24) bwand 240) / 16));`), 15_000);
  const map = new Map<number, number>();
  for (const row of readRecordLines().slice(before)) {
    const text = row?.received?.type === 'monitor' ? String(row.received.text ?? '') : '';
    const m = text.match(/^MX_MODE (\d+) (\d+)$/);
    if (m) map.set(Number(m[1]), Number(m[2]));
  }
  return map;
}

async function main() {
  console.log(`Combat matrix: ${chosenWeapons.length} weapons x ${chosenCritters.length} critters x [${accuracyPasses.join(', ')}] (watchdog=${timeoutSec}s)`);
  await startFreshSession();
  const mode2ByPid = await querySecondaryModes(chosenWeapons);

  const pairs: Array<{ weapon: CatalogItem; mode: 'primary' | 'secondary'; critter: CatalogCritter; accuracy: 'low' | 'high' }> = [];
  for (const accuracy of accuracyPasses) {
    for (const weapon of chosenWeapons) {
      const modes: Array<'primary' | 'secondary'> = ['primary'];
      if (mode2ByPid.get(weapon.pid)) modes.push('secondary');
      for (const mode of modes) {
        for (const critter of chosenCritters) {
          pairs.push({ weapon, mode, critter, accuracy });
        }
      }
    }
  }
  const plan = pairs.slice(0, limit);
  console.log(`Generated ${plan.length} test shots.`);

  const results: ShotResult[] = [];
  let activeAccuracy: 'low' | 'high' | null = null;
  let lastWeaponPid = -1;
  let needsRestart = false;

  for (let i = 0; i < plan.length; i++) {
    const { weapon, mode, critter, accuracy } = plan[i];
    const started = Date.now();
    const label = `[${i + 1}/${plan.length}] ${weapon.name} (${weapon.pid}, ${mode}) vs ${critter.name} (proto ${critter.proto}) [${accuracy}]`;
    try {
      if (needsRestart) {
        await startFreshSession();
        activeAccuracy = null;
        lastWeaponPid = -1;
        needsRestart = false;
      }
      if (activeAccuracy !== accuracy) {
        await setAccuracyProfile(accuracy);
        activeAccuracy = accuracy;
      }

      const isMelee = (weapon.tags ?? []).includes('melee') && !(weapon.tags ?? []).includes('throwing');
      const dist = isMelee ? 1 : 4;
      const critterPid = 16777216 + critter.proto;
      const before = readRecordLines().length;

      await runSsl([
        'variable gun; variable foe; variable tgtTile;',
        `gun := obj_carrying_pid_obj(dude_obj, ${weapon.pid});`,
        `if (gun == 0) then begin gun := create_object_sid(${weapon.pid}, 0, 0, -1); add_obj_to_inven(dude_obj, gun); end`,
        `if (critter_inven_obj(dude_obj, 2 - active_hand) != gun) then wield_obj_critter(dude_obj, gun);`,
        `disable_aimed_shots(${weapon.pid});`,
        ...(weapon.ammo?.[0] ? [`set_weapon_ammo_pid(gun, ${weapon.ammo[0]}); set_weapon_ammo_count(gun, 50);`] : []),
        'critter_heal(dude_obj, 9999);',
        'set_critter_current_ap(dude_obj, 99);',
        `tgtTile := tile_num_in_direction(tile_num(dude_obj), 0, ${dist});`,
        // Clear any previous critter on target tile or nearby before spawning the next one.
        `foe := tile_contains_pid_obj(tgtTile, elevation(dude_obj), ${critterPid});`,
        `if (foe == 0) then begin`,
        `   foe := create_object_sid(${critterPid}, tgtTile, elevation(dude_obj), -1);`,
        '   critter_add_trait(foe, 1, 6, 1);',
        'end else begin',
        '   critter_heal(foe, 9999);',
        'end',
        'if (combat_is_initialized == 0) then attack_setup(foe, dude_obj);',
        `display_msg("Test: ${weapon.name.replace(/"/g, "'")} (${mode}) vs ${critter.name.replace(/"/g, "'")} [${accuracy}]");`,
        `float_msg(dude_obj, "Test: ${weapon.name.replace(/"/g, "'")} vs ${critter.name.replace(/"/g, "'")}", 0);`,
        'display_msg("MX_FOE " + tile_num(foe));',
      ]);

      // Switch to secondary mode if needed (wielding a new weapon resets to primary).
      if (mode === 'secondary' && lastWeaponPid === weapon.pid) {
        await rpc('key', ['n']);
      }
      lastWeaponPid = weapon.pid;

      // Ensure attack cursor (cursor === 2) and click target.
      let view = await rpc('observe');
      for (let k = 0; k < 4 && view?.player?.cursor !== 2; k++) {
        await rpc('key', ['m']);
        view = await rpc('observe');
      }
      const target = (view?.objects ?? []).find((o: any) => o.kind === 'critter' && o.pid === critterPid)
        ?? (view?.objects ?? []).find((o: any) => o.kind === 'critter');
      if (!target?.at) {
        results.push({ weaponPid: weapon.pid, weaponName: weapon.name, mode, critterProto: critter.proto, critterName: critter.name, accuracy, status: 'error', ms: Date.now() - started, detail: 'target not visible on screen' });
        console.log(`ERR  ${label} — target not visible`);
        continue;
      }

      await rpc('click', [String(target.at[0]), String(target.at[1])]);

      // Despawn this target so corpses/critters don't pile up on the tile.
      await runSsl([
        'variable c;',
        `c := tile_contains_pid_obj(${target.tile}, elevation(dude_obj), ${critterPid});`,
        'if (c != 0) then destroy_object(c);',
        'set_critter_current_ap(dude_obj, 99);',
      ]);

      const shotLogs = readRecordLines().slice(before);
      const animFail = shotLogs.some((r) => String(r?.received?.text ?? '').includes('Something went wrong with a ranged attack sequence'));
      const ms = Date.now() - started;
      if (animFail) {
        results.push({ weaponPid: weapon.pid, weaponName: weapon.name, mode, critterProto: critter.proto, critterName: critter.name, accuracy, status: 'anim_fail', ms, detail: 'ranged attack sequence failed' });
        console.log(`FAIL ${label} (${ms}ms) — ranged attack sequence failed`);
      } else {
        results.push({ weaponPid: weapon.pid, weaponName: weapon.name, mode, critterProto: critter.proto, critterName: critter.name, accuracy, status: 'pass', ms });
        console.log(`PASS ${label} (${ms}ms)`);
      }
    } catch (err: any) {
      if (err instanceof ManualTakeoverError) throw err;
      const ms = Date.now() - started;
      const msg = String(err?.message ?? err);
      const isHang = err?.name === 'AbortError' || /watchdog|timeout|timed out|abort/i.test(msg);
      const status = isHang ? 'hang' : /ECONNREFUSED|fetch failed|socket/i.test(msg) ? 'crash' : 'error';
      results.push({ weaponPid: weapon.pid, weaponName: weapon.name, mode, critterProto: critter.proto, critterName: critter.name, accuracy, status, ms, detail: msg });
      console.log(`${status.toUpperCase().padEnd(4)} ${label} (${ms}ms) — ${msg}`);
      needsRestart = true;
    }
  }

  const reportDir = session ? path.dirname(session.record) : root;
  const reportFile = path.join(reportDir, 'matrix-report.json');
  const counts = {
    total: results.length,
    pass: results.filter((r) => r.status === 'pass').length,
    hang: results.filter((r) => r.status === 'hang').length,
    anim_fail: results.filter((r) => r.status === 'anim_fail').length,
    crash: results.filter((r) => r.status === 'crash').length,
    error: results.filter((r) => r.status === 'error').length,
  };
  fs.writeFileSync(reportFile, `${JSON.stringify({ counts, results }, null, 2)}\n`);
  stopSession();

  console.log(`\nSummary: ${counts.pass}/${counts.total} passed (hang=${counts.hang}, anim_fail=${counts.anim_fail}, crash=${counts.crash}, error=${counts.error})`);
  console.log(`Report: ${reportFile}`);
  if (counts.hang + counts.anim_fail + counts.crash > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  if (err instanceof ManualTakeoverError) process.exitCode = err.exitCode;
  else { stopSession(); process.exitCode = 1; }
});
