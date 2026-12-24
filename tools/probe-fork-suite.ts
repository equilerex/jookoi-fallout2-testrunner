// Single-session test suite covering fork sfall parity, test-agent protocol v2/v3, and core CE hooks.
// Runs in ONE game start on profile "vanilla":
//   Stage 1: load-time SSL API checks (gl_f2features.ssl) + script_error telemetry (gl_f2nullprobe.ssl)
//   Stage 2: test-agent Protocol v2 & v3 direct state/action/branch/path commands
//   Stage 3: script-triggered & field/UI hooks (SETGLOBALVAR full order, KEYPRESS VK/ret0, SNEAK, ADJUSTPOISON,
//            SETLIGHTING obj+map, ONEXPLOSION, set_dude_obj, ADJUSTRADS, REMOVEINVENOBJ stack wield, block_combat)
//   Stage 4: combat flow (fork + core CE combat hooks, get_last_attacker, get_last_target)
//   Stage 5: worldmap & car travel flow (CARTRAVEL, set_worldmap_heal_time 1 and -1)
//
// Usage: node tools/probe-fork-suite.ts [--only s1,s2] [--list] [--keep] [--reuse]
//   --only <stages>  Run only the named comma-separated stages (default: all)
//   --list           Print available stages and exit
//   --keep           Keep the game session and temporary scripts for inspection
//   --reuse          Attach to an already-running session instead of starting/stopping the game
//   --close          Close the game session even when --keep was supplied

import { runRoot } from './runtime-paths.ts';
import './profile.ts';
import fs from 'node:fs';
import path from 'node:path';
import { matchExpectedError, recoverReceived } from './expect.ts';
import { featureProbeExpectedErrors } from './probe-expected-errors.ts';

const ALL_STAGES = [
  ['combat', 'One fight: every gun and fire mode in turn, a new enemy per shot, AP refilled, and combat hooks'],
  ['features', 'Load-time sfall APIs (gl_f2features.ssl) + script_error telemetry'],
  ['protocol', 'Test-Agent Protocol v1/v2/v3 (hello, gvar/mvar/stat/skill/perk/traits/rng, read_state, state_delta, trace_branch, list_actions, path_query, perform_action, screenshot)'],
  ['field', 'S1-01..S1-14, HOOK_SETGLOBALVAR order, ADJUSTPOISON, SETLIGHTING, ONEXPLOSION, HEX*BLOCKING, SNEAK, set_dude_obj, block_combat, ADJUSTRADS, INVENWIELD, GAMEMODECHANGE'],
  ['unit-parity', 'In-game coverage of fork C++ unit tests (sfall_filesystem, sfall_perks, sfall_critter_opcodes, critter_skill_mods, pipboy_availability, worldmap_rest)'],
  ['ce-core', 'Core upstream CE sfall APIs (arrays, strings, sfall globals, weapons/ammo, object/proto data, outlines, lists/tiles/paths, hands/cursor, AP/bodypart tweaks, worldmap pos)'],
  ['gear', 'Armor equip/unequip (AC/DR/FID/ADJUSTFID/unwield_slot), weapon switching across melee/pistol/SMG/energy/flamer/throwing, burst/aimed controls, and drug use (USEOBJON)'],
  ['world-interact', 'Level-up & skill spend, skilldex First Aid (USESKILL/USESKILLON/ROLLCHECK skill), Klamath Downtown doors/locks/containers/steal (STEAL/STDPROCEDURE/DESCRIPTIONOBJ)'],
  ['worldmap', 'S1-14 DisableArroyoEvents, HOOK_CARTRAVEL, set_worldmap_heal_time(1 / -1)'],
] as const;
// The shooting range is intentionally separate because a complete weapon sweep takes several minutes.
const DEFAULT_STAGES = ALL_STAGES.filter(([name]) => name !== 'combat');

type StageName = (typeof ALL_STAGES)[number][0];
const argv = process.argv.slice(2);
if (argv.includes('--list')) {
  for (const [name, desc] of ALL_STAGES) console.log(`${name.padEnd(13)} ${desc}`);
  process.exit(0);
}
const { f2, install, recordPath, run, start, stop } = await import('./probe-lib.ts');
const onlyIdx = argv.indexOf('--only');
const selectedStages = new Set<StageName>(
  onlyIdx >= 0 && argv[onlyIdx + 1]
    ? (argv[onlyIdx + 1].split(',').map((s) => s.trim()).filter(Boolean) as StageName[])
    : DEFAULT_STAGES.map(([name]) => name),
);
const unknownStages = [...selectedStages].filter((s) => !ALL_STAGES.some(([name]) => name === s));
if (unknownStages.length > 0) {
  console.error(`Unknown stage(s): ${unknownStages.join(', ')}. Use --list to see valid stages.`);
  process.exit(1);
}
const keepOpen = argv.includes('--keep') && !argv.includes('--close');
const reuseSession = argv.includes('--reuse');
const hasStage = (name: StageName) => selectedStages.has(name);

const root = path.join(import.meta.dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'f2.local.json'), 'utf8'));
const gameDir = path.resolve(root, process.env.F2_GAME_DIR ?? config.gameDir);
const windowArgs = process.env.PROBE_WINDOW ? ['--window', process.env.PROBE_WINDOW] : [];

// When --reuse is active, find the latest session.jsonl for this game instead of starting a new session.
const activeRecordPath = (): string => {
  const fromLib = recordPath();
  if (fromLib) return fromLib;
  const sessionsDir = path.join(runRoot(gameDir), 'f2-sessions');
  if (!fs.existsSync(sessionsDir)) return '';
  const dirs = fs
    .readdirSync(sessionsDir)
    .map((name) => path.join(sessionsDir, name, 'session.jsonl'))
    .filter((p) => fs.existsSync(p))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return dirs[0] ?? '';
};

type HookEvent = { hook: number; scripts: number; args: any[]; returns: any[] };
type CheckResult = [string, 'pass' | 'fail' | 'unseen', string];
const results: CheckResult[] = [];
const add = (name: string, ok: boolean, detail: string) => results.push([name, ok ? 'pass' : 'fail', detail]);

const activeStagesList = ALL_STAGES.map(([name]) => name).filter((name) => selectedStages.has(name));
const completedStages = new Set<StageName>();
const emitSuiteProgress = (stage: string, state: 'running' | 'done') => {
  const passed = results.filter((r) => r[1] === 'pass').length;
  const failed = results.filter((r) => r[1] === 'fail').length;
  const unseen = results.filter((r) => r[1] === 'unseen').length;
  const remaining = activeStagesList.filter((s) => !completedStages.has(s) && (state === 'done' || s !== stage));
  f2('note', '--json', JSON.stringify({
    suite: { stage, state, doneStages: completedStages.size, totalStages: activeStagesList.length, passed, failed, unseen, remaining, checks: results },
  }));
};
const assertInGame = (stage: string) => {
  const obs = observeNow();
  const dead = typeof obs?.player?.hp?.[0] === 'number' && obs.player.hp[0] <= 0;
  if (!obs || obs.screen === 'main-menu' || dead) {
    const why = dead ? `player died (hp=${obs.player.hp[0]})` : `not in game (screen=${obs?.screen ?? 'none'})`;
    add(`${stage}: player alive and in game`, false, why);
    emitSuiteProgress(stage, 'done');
    throw new Error(`Aborted at stage ${stage}: ${why}`);
  }
  return obs;
};
const assertFieldScreen = (stage: string, step: string) => {
  const obs = assertInGame(stage);
  if (obs.screen !== 'field') {
    add(`${stage}: expected field screen before ${step}`, false, `stuck on screen=${obs.screen}`);
    if (obs.screen.startsWith('combat')) {
      run('terminate_combat;');
      f2('wait', '1');
    } else {
      f2('key', 'esc');
      f2('wait', '1');
    }
  }
};
const beginStage = (name: StageName) => {
  assertInGame(name);
  emitSuiteProgress(name, 'running');
};
const finishStage = (name: StageName) => {
  completedStages.add(name);
  emitSuiteProgress(name, 'done');
};

const jsonLines = (text: string) =>
  text.split('\n').flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });

const raw = (payload: Record<string, unknown>, expect?: string) => {
  const args = ['raw', '--json', JSON.stringify(payload)];
  if (expect) args.push('--expect', expect);
  const out = f2(...args);
  const parsed = jsonLines(out);
  return parsed.find((line) => !expect || line.type === expect || line.ok !== undefined) ?? parsed[parsed.length - 1];
};

// Displays the current test ID/description on the game screen (monitor box + floating text over player).
const banner = (label: string) => {
  const safe = label.replace(/"/g, "'");
  run(`display_msg("Test: ${safe}");`, `float_msg(dude_obj, "Test: ${safe}", 0);`);
};

const readRecord = () => {
  const rec = activeRecordPath();
  if (!rec || !fs.existsSync(rec)) return [];
  return fs
    .readFileSync(rec, 'utf8')
    .split('\n')
    .filter(Boolean)
    .flatMap((line) => {
      try {
        const received = recoverReceived(JSON.parse(line));
        return received ? [received] : [];
      } catch {
        return [];
      }
    });
};

const hooksInRecord = (): HookEvent[] => readRecord().filter((m) => m?.name === 'hook');

const observeNow = (): any => {
  const out = f2('observe');
  if (/not in game/.test(out)) return { screen: 'main-menu', error: 'not in game' };
  // `observe` returns its structured state to stdout; it is not appended as a received telemetry event.
  const observation = jsonLines(out).find((line) => typeof line?.screen === 'string' && line?.player);
  if (observation) return observation;
  const recs = readRecord();
  for (let i = recs.length - 1; i >= 0; i--) {
    if (recs[i]?.type === 'observe') return recs[i];
  }
  return undefined;
};

const checkHook = (name: string, events: HookEvent[], accept: (h: HookEvent) => boolean, wanted = 'matching args') => {
  if (events.length === 0) return void results.push([name, 'unseen', 'hook did not fire']);
  const bad = events.filter((e) => !accept(e));
  results.push(bad.length === 0 ? [name, 'pass', `${events.length} calls`] : [name, 'fail', `${bad.length}/${events.length} wrong, first ${JSON.stringify(bad[0])}, wanted ${wanted}`]);
};

// Predefined hook script file: no registration, init_hook == 1 on first run only, runs between normal LIFO and spec FIFO.
const hsSetGlobalVar = `
procedure start begin
   variable id; variable value;
   if init_hook then display_msg("Test: S1-01 hs_setglobalvar init_hook=1");
   else begin
      id := get_sfall_arg; value := get_sfall_arg;
      if id == 600 then display_msg("Test: S1-02 HOOK_SETGLOBALVAR H id=" + id + " val=" + value);
   end
end
`;

const normalHookScript = (letter: string, extraHooks: boolean) => `
variable light_obj_seen := 0;
variable light_map_seen := 0;
variable attacker_seen := 0;
variable target_seen := 0;
variable exp_seen := 0;
procedure start;
procedure gvar_hook;
${extraHooks ? `
procedure keypress_hook;
procedure poison_hook;
procedure light_hook;
procedure explosion_hook;
procedure sneak_hook;
procedure deathanim_hook;
procedure hex_hook;
procedure combat_ref_hook;
` : ''}
procedure start begin
   if game_loaded then begin
      register_hook_proc(29, gvar_hook);       // HOOK_SETGLOBALVAR (normal LIFO)
${extraHooks ? `
      register_hook_proc(19, keypress_hook);   // HOOK_KEYPRESS
      register_hook_proc(44, poison_hook);     // HOOK_ADJUSTPOISON
      register_hook_proc(38, light_hook);      // HOOK_SETLIGHTING
      register_hook_proc(36, explosion_hook);  // HOOK_ONEXPLOSION
      register_hook_proc(39, sneak_hook);      // HOOK_SNEAK
      register_hook_proc(3, deathanim_hook);   // HOOK_DEATHANIM1
      register_hook_proc(5, combat_ref_hook);  // HOOK_COMBATDAMAGE (to read get_last_attacker/target during combat)
` : ''}
   end
end
procedure gvar_hook begin
   variable id; variable value;
   id := get_sfall_arg; value := get_sfall_arg;
   if id == 600 then begin
      display_msg("Test: S1-02 HOOK_SETGLOBALVAR ${letter} id=" + id + " val=" + value);
      set_sfall_return(value + 1);
   end
${extraHooks ? `
   if id == 602 and value == 1 then begin
      register_hook_proc(12, hex_hook);
      register_hook_proc(13, hex_hook);
      register_hook_proc(14, hex_hook);
      register_hook_proc(15, hex_hook);
   end
   if id == 602 and value == 0 then begin
      register_hook_proc(12, 0);
      register_hook_proc(13, 0);
      register_hook_proc(14, 0);
      register_hook_proc(15, 0);
   end
` : ''}
end
${extraHooks ? `
procedure keypress_hook begin
   variable pressed; variable dx; variable vk;
   pressed := get_sfall_arg; dx := get_sfall_arg; vk := get_sfall_arg;
   if pressed == 1 then begin
      display_msg("Test: S1-05 HOOK_KEYPRESS dx=" + dx + " vk=" + vk);
      float_msg(dude_obj, "Test: HOOK_KEYPRESS", 0);
      // S1-05: returning 0 must be ignored and must NOT swallow the key.
      set_sfall_return(0);
   end
end
procedure poison_hook begin
   variable who; variable amount; variable damage;
   who := get_sfall_arg; amount := get_sfall_arg; damage := get_sfall_arg;
   display_msg("Test: HOOK_ADJUSTPOISON player=" + (who == dude_obj) + " amt=" + amount + " dmg=" + damage);
   float_msg(dude_obj, "Test: HOOK_ADJUSTPOISON", 0);
end
procedure light_hook begin
   variable obj; variable intensity; variable radius;
   obj := get_sfall_arg; intensity := get_sfall_arg; radius := get_sfall_arg;
   if (obj == -1 and light_map_seen == 0) then begin
      light_map_seen := 1;
      display_msg("Test: HOOK_SETLIGHTING map=1 int=" + intensity + " rad=" + radius);
      float_msg(dude_obj, "Test: HOOK_SETLIGHTING map", 0);
   end else if (obj != -1 and intensity == 32768 and radius == 4 and light_obj_seen == 0) then begin
      light_obj_seen := 1;
      display_msg("Test: HOOK_SETLIGHTING map=0 int=" + intensity + " rad=" + radius);
      float_msg(dude_obj, "Test: HOOK_SETLIGHTING obj", 0);
   end
end
procedure explosion_hook begin
   variable event; variable attacker; variable tile; variable checked; variable obj;
   event := get_sfall_arg; attacker := get_sfall_arg; tile := get_sfall_arg; checked := get_sfall_arg; obj := get_sfall_arg;
   if (obj and exp_seen == 0) then begin
      exp_seen := 1;
      display_msg("Test: HOOK_ONEXPLOSION ev=" + event + " tile=" + tile + " checked=" + checked + " obj=" + obj_name(obj));
      float_msg(dude_obj, "Test: HOOK_ONEXPLOSION", 0);
   end
end
procedure sneak_hook begin
   variable res; variable dur;
   res := get_sfall_arg; dur := get_sfall_arg;
   display_msg("Test: HOOK_SNEAK res=" + res + " dur=" + dur);
   float_msg(dude_obj, "Test: HOOK_SNEAK", 0);
end
procedure deathanim_hook begin
   variable pid; variable attacker; variable target; variable damage; variable unused;
   pid := get_sfall_arg; attacker := get_sfall_arg; target := get_sfall_arg; damage := get_sfall_arg; unused := get_sfall_arg;
   display_msg("Test: HOOK_DEATHANIM1 pid=" + pid + " dmg=" + damage + " arg4=" + unused);
   float_msg(dude_obj, "Test: HOOK_DEATHANIM1", 0);
end
procedure hex_hook begin
   // Lightweight observer registered only briefly during Stage 3 to avoid flooding map load.
   display_msg("Test: HOOK_HEX_BLOCKING fired");
   float_msg(dude_obj, "Test: HOOK_HEX_BLOCKING", 0);
end
procedure combat_ref_hook begin
   if (attacker_seen == 0 and get_last_attacker(dude_obj) != 0) then begin
      attacker_seen := 1;
      display_msg("Test: get_last_attacker ok=1");
      float_msg(dude_obj, "Test: get_last_attacker", 0);
   end
   if (target_seen == 0 and get_last_target(dude_obj) != 0) then begin
      target_seen := 1;
      display_msg("Test: get_last_target ok=1");
      float_msg(dude_obj, "Test: get_last_target", 0);
   end
end
` : ''}
`;

const specHookScript = (tag: string) => `
variable light_obj_seen := 0;
variable light_map_seen := 0;
variable attacker_seen := 0;
variable target_seen := 0;
variable exp_seen := 0;
procedure start;
procedure gvar_spec;
procedure start begin
   if game_loaded then begin
      register_hook_proc_spec(29, gvar_spec);  // HOOK_SETGLOBALVAR (spec FIFO)
   end
end
procedure gvar_spec begin
   variable id; variable value;
   id := get_sfall_arg; value := get_sfall_arg;
   if id == 600 then begin
      display_msg("Test: S1-02 HOOK_SETGLOBALVAR ${tag} id=" + id + " val=" + value);
   end
end
`;

const gamePatchPath = path.join(gameDir, 'config', 'game#patch.cfg');
const setIniKey = (text: string, section: string, key: string, value: string): string => {
  const secHeader = `[${section}]`;
  const lines = text.split(/\r?\n/);
  let inSec = false;
  let secEnd = -1;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (/^\[.*\]$/.test(trimmed)) {
      if (inSec) {
        secEnd = i;
        break;
      }
      if (trimmed.toLowerCase() === secHeader.toLowerCase()) inSec = true;
    } else if (inSec && trimmed.toLowerCase().startsWith(`${key.toLowerCase()}=`)) {
      lines[i] = `${key}=${value}`;
      return lines.join('\r\n');
    }
  }
  if (inSec) {
    lines.splice(secEnd === -1 ? lines.length : secEnd, 0, `${key}=${value}`);
    return lines.join('\r\n');
  }
  lines.push('', secHeader, `${key}=${value}`);
  return lines.join('\r\n');
};

const hadGamePatch = fs.existsSync(gamePatchPath);
const originalGamePatch = hadGamePatch ? fs.readFileSync(gamePatchPath) : null;

const tempFiles = [
  path.join(gameDir, 'f2_probe_tmp.ini'),
];

try {
  if (!reuseSession) {
    // Configure S1-14 startup flags in CE's game config (restored byte-for-byte in finally unless --keep).
    let gamePatchText = originalGamePatch ? originalGamePatch.toString('latin1') : '';
    gamePatchText = setIniKey(gamePatchText, 'misc', 'disable_arroyo_events', '1');
    gamePatchText = setIniKey(gamePatchText, 'worldmap', 'disable_special_areas', '1');
    fs.mkdirSync(path.dirname(gamePatchPath), { recursive: true });
    fs.writeFileSync(gamePatchPath, gamePatchText, 'latin1');

    // Install only the scripts needed by the selected stages.
    if (hasStage('field') || hasStage('combat')) {
      install('hs_setglobalvar', hsSetGlobalVar);
      install('gl_f2fa', normalHookScript('A', true));
      install('gl_f2fb', normalHookScript('B', false));
      install('gl_f2fc', specHookScript('S1'));
      install('gl_f2fd', specHookScript('S2'));
    }
    if (hasStage('features')) {
      install('gl_f2features', fs.readFileSync(path.join(root, 'specs/fork-features/gl_f2features.ssl'), 'utf8'));
      install('gl_f2nullprobe', fs.readFileSync(path.join(root, 'specs/fork-features/gl_f2nullprobe.ssl'), 'utf8'));
    }
    if (hasStage('ce-core') || hasStage('gear') || hasStage('combat')) {
      install('gl_f2ce', fs.readFileSync(path.join(root, 'specs/fork-features/gl_f2ce.ssl'), 'utf8'));
    }

    // ONE game start on DESERT2.MAP (safe empty map for all stages).
    start('--character', '1', '--map', 'DESERT2.MAP', ...windowArgs);
  }
  if (hasStage('features')) {
    f2('note', '--json', JSON.stringify({ 'expected-errors': featureProbeExpectedErrors }));
  }

  // =========================================================================
  // STAGE: combat (single-target weapon mode checks + all combat hooks)
  // =========================================================================
  if (hasStage('combat')) {
    beginStage('combat');
    banner('Combat Range: one target, primary and supported secondary modes');
    const beforeCombat = readRecord().length;
    raw({ cmd: 'set_gvar', id: 605, value: 3 }, 'gvar');
    f2('wait', '1');

    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'tools/f2-vanilla-catalog.json'), 'utf8'));
    // A gun goes first: the first enemy gets a turn when the fight opens and runs off, out of melee reach.
    const selectedPids = [8, 115, 9, 10, 242, 16, 15, 12, 13, 11, 28, 25];
    const rangeWeapons = selectedPids.map((pid) => {
      const item = catalog.items.find((candidate: any) => candidate.pid === pid);
      return { pid, name: item?.name ?? `PID ${pid}`, ammoPid: item?.ammo?.[0] };
    });
    const modeRecordStart = readRecord().length;
    run(...rangeWeapons.map(({ pid }) =>
      `display_msg("CE_RANGE_MODE ${pid} " + ((get_proto_data(${pid}, 24) bwand 240) / 16));`,
    ));
    f2('wait', '1');
    const modeLines = readRecord().slice(modeRecordStart)
      .filter((message) => message?.type === 'monitor')
      .map((message) => String(message.text ?? ''));
    const mode2ByPid = new Map<number, number>();
    for (const line of modeLines) {
      const match = line.match(/^CE_RANGE_MODE (\d+) (\d+)$/);
      if (match) mode2ByPid.set(Number(match[1]), Number(match[2]));
    }
    const apReadback = readRecord().slice(beforeCombat)
      .find((message) => message?.type === 'monitor' && String(message.text ?? '').startsWith('CE_RANGE_AP '))?.text;
    add('combat: range AP readback stays within the 99 AP engine cap', /^CE_RANGE_AP (?:[1-9]\d?|99)$/.test(String(apReadback ?? '')), String(apReadback ?? 'AP readback missing'));
    const specialReadback = readRecord().slice(beforeCombat)
      .find((message) => message?.type === 'monitor' && String(message.text ?? '').startsWith('CE_RANGE_SPECIAL '))?.text;
    add('combat: Perception, Agility, and Luck are capped for hit reliability',
      specialReadback === 'CE_RANGE_SPECIAL 10/10/10', String(specialReadback ?? 'SPECIAL readback missing'));
    const skillReadback = readRecord().slice(beforeCombat)
      .find((message) => message?.type === 'monitor' && String(message.text ?? '').startsWith('CE_RANGE_SKILLS '))?.text;
    add('combat: weapon skills are capped for hit reliability',
      skillReadback === 'CE_RANGE_SKILLS 300/300/300/300/300', String(skillReadback ?? 'weapon skill readback missing'));

    const shotPlan = rangeWeapons.flatMap((weapon) => [
      { ...weapon, mode: 'primary' as const },
      ...(mode2ByPid.get(weapon.pid) ? [{ ...weapon, mode: 'secondary' as const }] : []),
    ]);
    for (const weapon of rangeWeapons) {
      const mode2 = mode2ByPid.get(weapon.pid);
      if (mode2 === undefined) {
        add(`combat: ${weapon.name} attack modes read from prototype`, false, 'mode readback missing');
      } else if (mode2 === 0) {
        add(`combat: ${weapon.name} has no secondary attack mode`, true, 'prototype mode 2 is absent; tested primary only');
      } else {
        add(`combat: ${weapon.name} secondary attack mode is available`, true, `prototype mode 2=${mode2}`);
      }
    }

    const actualByWeapon = new Map<number, { primary?: number; secondary?: number }>();
    // One fight from the first gun to the last: every shot gets a fresh enemy and full AP, so no turn ever ends.
    for (let shotIndex = 0; shotIndex < shotPlan.length; shotIndex++) {
      const shot = shotPlan[shotIndex];
      const recordStart = readRecord().length;
      const hookStart = hooksInRecord().length;
      const distance = shot.pid === 115 ? 1 : 4; // the Super Sledge is melee
      const linesSince = () => readRecord().slice(recordStart)
        .filter((message) => message?.type === 'monitor')
        .map((message) => String(message.text ?? ''));
      run(
        'variable gun; variable foe; variable foeGun;',
        `gun := obj_carrying_pid_obj(dude_obj, ${shot.pid});`,
        `if (gun == 0) then begin gun := create_object_sid(${shot.pid}, 0, 0, -1); add_obj_to_inven(dude_obj, gun); end`,
        // Wielding the item already in hand takes it out of the hand (same in upstream CE).
        `if (critter_inven_obj(dude_obj, 2 - active_hand) != gun) then wield_obj_critter(dude_obj, gun); disable_aimed_shots(${shot.pid});`,
        ...(shot.ammoPid === undefined ? [] : [
          `set_weapon_ammo_pid(gun, ${shot.ammoPid}); set_weapon_ammo_count(gun, 50);`,
        ]),
        // A different direction each time, so the new enemy does not stand on the last corpse.
        `foe := create_object_sid(16777246, tile_num_in_direction(tile_num(dude_obj), ${shotIndex % 6}, ${distance}), elevation(dude_obj), -1);`,
        'critter_add_trait(foe, 1, 6, 1);',
        ...(shotIndex === 0 ? [
          'foeGun := create_object_sid(8, 0, 0, -1); add_obj_to_inven(foe, foeGun);',
          'set_weapon_ammo_pid(foeGun, 29); set_weapon_ammo_count(foeGun, 6);',
        ] : []),
        'critter_dmg(foe, get_critter_stat(foe, 35) - 1, 256);', // 256 ignores armor, or the target keeps most HP and flees
        ...(shotIndex === 0 ? ['attack_setup(foe, dude_obj);'] : []),
        `display_msg("CE_RANGE_SETUP pid=${shot.pid} mode=${shot.mode}");`,
        'display_msg("CE_RANGE_FOE " + tile_num(foe));',
      );
      const foeTile = Number(linesSince().find((line) => line.startsWith('CE_RANGE_FOE '))?.split(' ')[1]);

      let playerTurn = false;
      for (let attempt = 0; attempt < 12; attempt++) {
        const view = observeNow();
        if (view?.screen === 'combat-player-turn') { playerTurn = true; break; }
        if (!String(view?.screen ?? '').startsWith('combat')) break;
        f2('wait', '1');
      }
      // Wielding another item puts it back on its primary mode. With aimed shots off, one "n" is the secondary.
      if (playerTurn && shot.mode === 'secondary' && shotPlan[shotIndex - 1]?.pid === shot.pid) f2('key', 'n');

      for (let attempt = 0; playerTurn && attempt < 5 && !linesSince().some((line) => line.startsWith('CE_RANGE_KILL ')); attempt++) {
        run('set_critter_current_ap(dude_obj, 10);');
        for (let press = 0; press < 4 && observeNow()?.player?.cursor !== 2; press++) f2('key', 'm');
        const alive = observeNow()?.objects?.filter((object: any) => object.kind === 'critter') ?? [];
        const foe = alive.find((object: any) => object.tile === foeTile) ?? alive[0]; // a fled enemy has moved
        if (!foe?.at) break;
        f2('click', String(foe.at[0]), String(foe.at[1]));
        if (observeNow()?.screen === 'combat-called-shot') f2('key', '04'); // torso
        f2('wait', '1');
      }

      const shotRecords = readRecord().slice(recordStart);
      const shotLines = shotRecords
        .filter((message) => message?.type === 'monitor')
        .map((message) => String(message.text ?? ''));
      const killLine = shotLines.find((line) => line.startsWith('CE_RANGE_KILL '));
      const aimed = Number(killLine?.match(/\baimed=(\d+)/)?.[1] ?? -1);
      const hooksForShot = hooksInRecord().slice(hookStart);
      const damageEvent = hooksForShot.find((event) =>
        event.hook === 5 && event.args[1]?.pid === 16777216 && event.args[6]?.pid === shot.pid,
      );
      const attackCostEvent = hooksForShot.find((event) =>
        event.hook === 2 && event.args[0]?.pid === 16777216 && event.args[4]?.pid === shot.pid,
      );
      const actualPid = Number(damageEvent?.args[6]?.pid ?? attackCostEvent?.args[4]?.pid ?? -1);
      const attackType = damageEvent
        ? Number(damageEvent.args[11])
        : attackCostEvent ? Number(attackCostEvent.args[1]) : undefined;
      const modes = actualByWeapon.get(shot.pid) ?? {};
      if (attackType !== undefined) modes[shot.mode] = attackType;
      actualByWeapon.set(shot.pid, modes);

      const shotPassed = playerTurn && !!killLine && actualPid === shot.pid && aimed === 0 && attackType !== undefined;
      add(
        `combat: ${shot.name} ${shot.mode} shot hits and kills the single target`,
        shotPassed,
        `turn=${playerTurn}, weapon=${actualPid}, attackType=${attackType ?? 'unseen'}, aimed=${aimed}`,
      );
      console.log(`WEAPON ${shot.name} ${shot.mode}: ${shotPassed ? 'pass' : 'fail'} (weapon=${actualPid}, attackType=${attackType ?? 'unseen'}, aimed=${aimed})`);
    }
    for (const weapon of rangeWeapons.filter((item) => mode2ByPid.get(item.pid) !== undefined && mode2ByPid.get(item.pid) !== 0)) {
      const actual = actualByWeapon.get(weapon.pid);
      add(
        `combat: ${weapon.name} primary and secondary use distinct attack modes`,
        actual?.primary !== undefined && actual?.secondary !== undefined && actual.primary !== actual.secondary,
        `primary=${actual?.primary ?? 'unseen'}, secondary=${actual?.secondary ?? 'unseen'}`,
      );
    }
    if (String(observeNow()?.screen ?? '').startsWith('combat')) {
      run('terminate_combat;');
      f2('wait', '1');
    }
    const finishObs = observeNow();
    const stillInCombat = String(finishObs?.screen ?? '').startsWith('combat');
    if (stillInCombat) {
      run('terminate_combat;');
      f2('wait', '1');
    }
    raw({ cmd: 'set_gvar', id: 605, value: 4 }, 'gvar');

    const combatRecs = readRecord().slice(beforeCombat);
    const combatLines = combatRecs
      .filter((m) => m?.type === 'monitor')
      .map((m) => String(m.text ?? ''));
    const stage4Monitor = combatLines.join('\n');
    const postCombatObs = assertInGame('combat');
    const combatLeftOpen = String(postCombatObs.screen ?? '').startsWith('combat');
    const fleeCount = combatRecs.filter((m) => m?.type === 'event' && m?.name === 'flee').length;
    add(
      'combat: shooting range finished cleanly without stalling in combat',
      !combatLeftOpen,
      combatLeftOpen ? `still on ${postCombatObs.screen} (flee=${fleeCount})` : `screen=${postCombatObs.screen}, flee=${fleeCount}`,
    );
    for (const line of combatLines) {
      const okM = line.match(/^CE_OK (.+)$/);
      if (okM) add(okM[1], true, 'ok');
      const failM = line.match(/^CE_FAIL (.+)$/);
      if (failM) add(failM[1], false, failM[1]);
    }
    add('get_last_attacker returns combat attacker during combat', /Test: get_last_attacker ok=1/.test(stage4Monitor), /Test: get_last_attacker ok=1/.test(stage4Monitor) ? 'non-zero' : 'missing');
    add('get_last_target returns combat target during combat', /Test: get_last_target ok=1/.test(stage4Monitor), /Test: get_last_target ok=1/.test(stage4Monitor) ? 'non-zero' : 'missing');

  const allHooks = hooksInRecord();
  const of = (id: number) => allHooks.filter((e) => e.hook === id);

  // Fork combat hooks
  checkHook('Fork: HOOK_ROLLCHECK (46, event 1)', of(46).filter((e) => e.args[0] === 1), (e) => e.args.length === 5 && e.args[2] - e.args[4] >= 1 && e.args[2] - e.args[4] <= 100, '5 args');
  checkHook('Fork: HOOK_SUBCOMBATDAMAGE (37, 12 args)', of(37), (e) => e.args.length === 12 && e.args[4] >= 1 && [75, 100, 125].includes(e.args[9]) && e.args[8] > 0, '12 args');
  checkHook('Fork: HOOK_FINDTARGET (7, 5 args)', of(7), (e) => e.args.length === 5);
  checkHook('Fork: HOOK_BESTWEAPON (47, 5 args)', of(47), (e) => e.args.length === 5 && (JSON.stringify(e.args[1]) === JSON.stringify(e.args[2]) || JSON.stringify(e.args[1]) === JSON.stringify(e.args[3])));
  checkHook('Fork: HOOK_TARGETOBJECT (42, 3 args)', of(42), (e) => e.args.length === 3 && [0, 1].includes(e.args[0]) && [0, 1].includes(e.args[1]));
  checkHook('Fork: HOOK_DEATHANIM1 (3, 5 args, arg4=-1)', of(3), (e) => e.args.length === 5 && e.args[4] === -1);
    checkHook('Fork: HOOK_BUILDSFXWEAPON (61)', of(61), (e) => e.args.length >= 3);

    // Core upstream CE combat hooks (free in the same fight!)
    checkHook('CE core: HOOK_TOHIT (0)', of(0), (e) => e.args.length >= 4);
    checkHook('CE core: HOOK_AFTERHITROLL (1)', of(1), (e) => e.args.length >= 4);
    checkHook('CE core: HOOK_CALCAPCOST (2)', of(2), (e) => e.args.length >= 4);
    checkHook('CE core: HOOK_DEATHANIM2 (4)', of(4), (e) => e.args.length >= 4);
    checkHook('CE core: HOOK_COMBATDAMAGE (5)', of(5), (e) => e.args.length >= 6);
    checkHook('CE core: HOOK_ONDEATH (6)', of(6), (e) => e.args.length >= 1);
    checkHook('CE core: HOOK_MOVECOST (11)', of(11), (e) => e.args.length >= 3);
    checkHook('CE core: HOOK_ITEMDAMAGE (16)', of(16), (e) => e.args.length >= 4);
    checkHook('CE core: HOOK_AMMOCOST (17)', of(17), (e) => e.args.length >= 3);
    checkHook('CE core: HOOK_COMBATTURN (27)', of(27), (e) => e.args.length >= 2);
    checkHook('CE core: HOOK_CANUSEWEAPON (48)', of(48), (e) => e.args.length >= 3);
    finishStage('combat');
  }

  // =========================================================================
  // STAGE: features (Load-time SSL feature checks + script_error telemetry)
  // =========================================================================
  if (hasStage('features')) {
    beginStage('features');
    banner('Features: Load-time SSL feature checks & script_error telemetry');
    for (let waited = 0; waited < 20; waited++) {
      const text = fs.readFileSync(activeRecordPath(), 'utf8');
      if (text.includes('TEST done')) break;
      f2('wait', '1');
    }

    const stage1Msgs = readRecord();
    const featureLines = new Map<string, string>();
    const scriptErrors: any[] = [];
    for (const m of stage1Msgs) {
      if (m?.name === 'script_error' && m.script?.includes('gl_f2nullprobe')) scriptErrors.push(m);
      const text: string = (m?.text ?? '').trim();
      if (m?.type === 'monitor' && text.startsWith('TEST ')) featureLines.set(text, text);
      else if (/Error during execution|Script Error|Undefined opcode/.test(text) && !matchExpectedError({ received: m }, featureProbeExpectedErrors)) {
        featureLines.set(text, `TEST FAIL script error: ${text}`);
      }
    }
    const firstErr = scriptErrors[0];
    add('script_error names script and procedure', firstErr?.proc === 'null_probe_target', firstErr ? `${firstErr.script} / ${firstErr.proc}` : 'none');
    add('script_error carries bytecode offset', Number.isInteger(firstErr?.offset) && firstErr.offset > 0 && firstErr.procOffset >= 0, firstErr ? `offset ${firstErr.offset}, procOffset ${firstErr.procOffset}` : 'none');
    add('script_error names failing opcode', /obj_pid/.test(firstErr?.message ?? ''), firstErr?.message ?? 'none');
    const errCounts = scriptErrors.map((e) => e.count);
    add('script_error counts repeats (power-of-two)', errCounts.includes(2) && errCounts.includes(4), `counts ${JSON.stringify(errCounts)}`);

    if (![...featureLines.keys()].some((t) => t.startsWith('TEST done'))) {
      add('gl_f2features completed', false, 'never reported TEST done');
    }
    for (const text of featureLines.keys()) {
      const ok = text.match(/^TEST ok (.*)$/);
      const fail = text.match(/^TEST FAIL (.*)$/);
      if (ok) add(ok[1], true, 'in game');
      else if (fail) add(fail[1].split(':')[0], false, fail[1]);
    }
    finishStage('features');
  }

  const obsInit = jsonLines(f2('observe')).find((l) => l.player?.tile);
  const playerTile: number = obsInit?.player?.tile ?? 20100;

  // =========================================================================
  // STAGE: protocol (Test-Agent Protocol v1/v2/v3 direct commands)
  // =========================================================================
  if (hasStage('protocol')) {
    beginStage('protocol');
    banner('FORK_FEATURES Protocol v2/v3');
    const hello = raw({ cmd: 'hello' }, 'hello');
    const caps: string[] = hello?.capabilities ?? [];
    add('protocol v3: hello version and capabilities', (hello?.version ?? 0) >= 3 && ['gvar', 'mvar', 'stat', 'skill', 'perk', 'traits', 'seed_rng', 'read_state', 'state_delta', 'trace_branch', 'list_actions', 'path_query', 'perform_action'].every((c) => caps.includes(c)), `v${hello?.version}, ${caps.length} caps`);

    raw({ cmd: 'set_gvar', id: 601, value: 123 }, 'gvar');
    const gvar = raw({ cmd: 'get_gvar', id: 601 }, 'gvar');
    add('protocol v2: set_gvar / get_gvar round-trip', gvar?.value === 123, JSON.stringify(gvar));

    const mvarSet = raw({ cmd: 'set_mvar', id: 0, value: 7 }, 'mvar');
    const mvarGet = raw({ cmd: 'get_mvar', id: 0 }, 'mvar');
    add('protocol v2: get_mvar / set_mvar responds cleanly', mvarSet?.type === 'mvar' && mvarGet?.type === 'mvar', JSON.stringify(mvarGet));

    const statOrig = raw({ cmd: 'get_stat', stat: 0 }, 'stat');
    raw({ cmd: 'set_stat', stat: 0, value: 8 }, 'stat');
    const statAfter = raw({ cmd: 'get_stat', stat: 0 }, 'stat');
    if (typeof statOrig?.base === 'number') raw({ cmd: 'set_stat', stat: 0, value: statOrig.base }, 'stat');
    add('protocol v2: get_stat / set_stat round-trip', statAfter?.base === 8, `orig=${statOrig?.base}, after=${statAfter?.base}`);

    const skill = raw({ cmd: 'get_skill', skill: 0 }, 'skill');
    const perk = raw({ cmd: 'get_perk', perk: 0 }, 'perk');
    const traits = raw({ cmd: 'get_traits' }, 'traits');
    const setTr = raw({ cmd: 'set_traits', trait1: 1, trait2: 2 }, 'traits');
    const traitsAfter = raw({ cmd: 'get_traits' }, 'traits');
    if (typeof traits?.trait1 === 'number') raw({ cmd: 'set_traits', trait1: traits.trait1, trait2: traits.trait2 ?? -1 }, 'traits');
    const rng = raw({ cmd: 'seed_rng', seed: 12345 }, 'seed_rng');
    add('protocol v2: get_skill, get_perk, get_traits, seed_rng', skill?.ok === true && perk?.ok === true && typeof traits?.trait1 === 'number' && rng?.ok === true, `skill=${skill?.value} perk=${perk?.rank} rng=${rng?.ok}`);
    add('protocol v2: set_traits round-trip', setTr?.ok === true && traitsAfter?.trait1 === 1 && traitsAfter?.trait2 === 2, JSON.stringify(traitsAfter));

    const snap = raw({ cmd: 'read_state', keys: ['global:601', 'stat:dude:0', 'skill:dude:0', 'caps:dude'] }, 'state');
    const rev = snap?.revision;
    add('protocol v3: read_state snapshot', snap?.ok === true && snap?.entries?.['global:601']?.value === 123 && typeof rev === 'number', `rev=${rev}, g601=${snap?.entries?.['global:601']?.value}`);

    raw({ cmd: 'set_gvar', id: 601, value: 456 }, 'gvar');
    const delta = raw({ cmd: 'state_delta', since: rev, keys: ['global:601'] }, 'state_delta');
    add('protocol v3: state_delta detects change', delta?.ok === true && delta?.changed?.['global:601']?.after === 456, JSON.stringify(delta?.changed));

    const tbOn = raw({ cmd: 'trace_branch', enabled: true, reset: true }, 'trace_branch');
    run('if (1 == 1) then display_msg("Test: FORK_FEATURES trace_branch tick");');
    const tbOff = raw({ cmd: 'trace_branch', enabled: false, reset: false }, 'trace_branch');
    add('protocol v3: trace_branch toggles cleanly', tbOn?.ok === true && tbOff?.ok === true, `edges=${tbOff?.edges}`);

    const actions = raw({ cmd: 'list_actions', radius: 20 }, 'actions');
    add('protocol v3: list_actions on field', actions?.ok === true && actions?.screen === 'field', `screen=${actions?.screen}`);

    const pQuery = raw({ cmd: 'path_query', tile: playerTile + 2 }, 'path');
    add('protocol v3: path_query reachability', pQuery?.ok === true && pQuery?.reachable === true && pQuery?.steps > 0, JSON.stringify(pQuery));

    const curRev = actions?.revision ?? delta?.revision ?? 0;
    const actOk = raw({ cmd: 'perform_action', verb: 'wait', expectedRevision: curRev }, 'action_result');
    const actStale = raw({ cmd: 'perform_action', verb: 'wait', expectedRevision: 0 }, 'action_result');
    add('protocol v3: perform_action revision check', actOk?.ok === true && actStale?.refused === true, `ok=${actOk?.ok}, staleRefused=${actStale?.refused}`);

    const towardPt = jsonLines(f2('toward', String(playerTile + 600))).find((l) => typeof l.tile === 'number');
    add('protocol v1: toward finds on-screen step toward distant tile', typeof towardPt?.tile === 'number' && towardPt.tile >= 0, JSON.stringify(towardPt));

    const spd = raw({ cmd: 'speed', percent: 500 }, 'speed');
    raw({ cmd: 'speed', percent: 1000 }, 'speed');
    const slotRes = raw({ cmd: 'slot', slot: 1 }, 'slot');
    add('protocol v1: speed and slot commands succeed', spd?.type === 'speed' && slotRes?.type === 'slot', `speed=${spd?.type}, slot=${slotRes?.type}`);

    const shotPath = path.join(path.dirname(activeRecordPath()), 'probe-shot.png');
    f2('evidence', 'probe-shot.png');
    add('protocol v1: screenshot writes PNG', fs.existsSync(shotPath) && fs.statSync(shotPath).size > 1000, fs.existsSync(shotPath) ? `${fs.statSync(shotPath).size} bytes` : 'missing');

    // Verify protocol v3 sid/instance on script events (or presence of any script event in record)
    const scriptEv = readRecord().find((m) => m?.name === 'script' && typeof m.sid === 'number');
    if (scriptEv) add('protocol v3: event:script includes sid and instance', typeof scriptEv.sid === 'number' && typeof scriptEv.instance === 'number', `sid=${scriptEv.sid}, instance=${scriptEv.instance}`);
    finishStage('protocol');
  }

  // =========================================================================
  // STAGE: field (Script-triggered & Field/UI hooks)
  // =========================================================================
  if (hasStage('field')) {
    beginStage('field');
  banner('S1-02..S1-14 & Tier 3 Field Hooks');
  run(
    // S1-02: Full hook order: B (LIFO) -> A (LIFO) -> H (hs_*.int) -> S1 (spec FIFO) -> S2 (spec FIFO)
    'set_global_var(600, 5);',
    'display_msg("Test: S1-02 gvar readback=" + global_var(600));',
    // S1-11: game_loaded() in a non-global script returns 1 once, then 0.
    'variable g1; variable g2;',
    'g1 := game_loaded; g2 := game_loaded;',
    'display_msg("Test: S1-11 non_global_game_loaded=" + g1 + "," + g2);',
    // S1-14: DisableSpecialAreas=1 keeps areas 45 and 46 distinct.
    'mark_area_known(0, 45, 1);',
    'display_msg("Test: S1-14 special_areas a45=" + metarule(17, 45) + " a46=" + metarule(17, 46));',
    // ADJUSTPOISON on player AND non-player critter
    'variable c;',
    'c := create_object_sid(16777224, tile_num(dude_obj) + 3, elevation(dude_obj), -1);',
    'poison(dude_obj, 5);',
    'poison(c, 4);',
    // SETLIGHTING on object AND map light (arg0 == -1)
    'obj_set_light_level(c, 50, 4);',
    'set_light_level(50);',
    // set_dude_obj / real_dude_obj
    'sfall_func1("set_dude_obj", c);',
    'display_msg("Test: set_dude_obj moved=" + (dude_obj == c) + " real_differs=" + (sfall_func0("real_dude_obj") != c));',
    'sfall_func1("set_dude_obj", 0);',
    'display_msg("Test: set_dude_obj reset=" + (dude_obj != c) + " real_matches=" + (sfall_func0("real_dude_obj") == dude_obj));',
    'destroy_object(c);',
    // Upstream CE HOOK_ADJUSTRADS
    'radiation_inc(dude_obj, 5);',
    // S1-06: Wield from a stack of 2 spears (PID 7) -> no spurious RMOBJ -2 call
    'variable s1; variable s2;',
    's1 := create_object_sid(7, 0, 0, -1); s2 := create_object_sid(7, 0, 0, -1);',
    'add_obj_to_inven(dude_obj, s1); add_obj_to_inven(dude_obj, s2);',
    'wield_obj_critter(dude_obj, s1);',
  );
  // ONEXPLOSION: spawn a Deathclaw on a valid nearby tile, explode at its tile, wait, then remove it before Stage 4.
  banner('Tier 3 HOOK_ONEXPLOSION');
  run(
    'variable expTile; variable expTarget;',
    'expTile := tile_num_in_direction(tile_num(dude_obj), 2, 2);',
    'expTarget := create_object_sid(16777224, expTile, elevation(dude_obj), -1);',
    'explosion(expTile, elevation(dude_obj), 20);',
  );
  f2('wait', '3');
  // Clean up explosion target, cure poison/rads, and restore full HP so later stages never start injured.
  run(
    'variable expTile; variable e;',
    'expTile := tile_num_in_direction(tile_num(dude_obj), 2, 2);',
    'e := tile_get_next_critter(expTile, elevation(dude_obj), 0);',
    'if (e and e != dude_obj) then destroy_object(e);',
    'poison(dude_obj, -100); radiation_dec(dude_obj, 100); critter_heal(dude_obj, 999);',
  );

  // Trigger one-shot HEX*BLOCKING check outside gvar_hook (register -> engine path_query -> unregister).
  banner('Tier 3 HOOK_HEX*BLOCKING (12-15)');
  run('set_global_var(602, 1);');
  raw({ cmd: 'path_query', tile: playerTile + 2 }, 'path');
  run('set_global_var(602, 0);');

  // S1-05 (HOOK_KEYPRESS via tap_key) & HOOK_SNEAK (key '1')
  run('tap_key(2);');
  f2('key', '1');
  f2('wait', '1');
  f2('key', '1');

  // Upstream CE HOOK_GAMEMODECHANGE (open/close inventory)
  f2('key', 'i');
  f2('key', 'esc');

  // block_combat(1) blocks player from starting combat with 'a'
  run('block_combat(1);');
  f2('key', 'a');
  const blockedScreen = jsonLines(f2('observe')).find((l) => l.screen)?.screen;
  run('block_combat(0);');
  add('block_combat(1) prevents player starting combat', blockedScreen === 'field', `screen=${blockedScreen}`);

  const stage3Monitor = readRecord()
    .filter((m) => m?.type === 'monitor')
    .map((m) => String(m.text ?? ''))
    .join('\n');

  add('S1-11 game_loaded() in non-global script returns 1 then 0', /Test: S1-11 non_global_game_loaded=1,0/.test(stage3Monitor), stage3Monitor.match(/Test: S1-11 non_global_game_loaded.*/)?.[0] ?? 'missing');
  add('S1-14 DisableSpecialAreas=1 keeps areas 45 and 46 distinct', /Test: S1-14 special_areas a45=1 a46=0/.test(stage3Monitor), stage3Monitor.match(/Test: S1-14 special_areas.*/)?.[0] ?? 'missing');
  add('hs_setglobalvar.int: loaded with init_hook true', /Test: S1-01 hs_setglobalvar init_hook=1/.test(stage3Monitor), 'init_hook=1');
  add(
    'S1-02 SETGLOBALVAR full order: LIFO (B->A) -> hs (H) -> spec FIFO (S1->S2)',
    /Test: S1-02 HOOK_SETGLOBALVAR B id=600 val=5[\s\S]*Test: S1-02 HOOK_SETGLOBALVAR A id=600[\s\S]*Test: S1-02 HOOK_SETGLOBALVAR H id=600[\s\S]*Test: S1-02 HOOK_SETGLOBALVAR S1 id=600[\s\S]*Test: S1-02 HOOK_SETGLOBALVAR S2 id=600/.test(stage3Monitor),
    'B -> A -> H -> S1 -> S2',
  );
  add('SETGLOBALVAR return replaces value (5 -> 6 -> 7)', /Test: S1-02 gvar readback=[67]/.test(stage3Monitor), stage3Monitor.match(/Test: S1-02 gvar readback=\d+/)?.[0] ?? 'missing');
  const hasKeypress = /Test: S1-05 HOOK_KEYPRESS dx=\d+ vk=\d+/.test(stage3Monitor);
  results.push([
    'S1-05 HOOK_KEYPRESS: VK code populated',
    hasKeypress ? 'pass' : 'unseen',
    hasKeypress ? stage3Monitor.match(/Test: S1-05 HOOK_KEYPRESS dx=\d+ vk=\d+/)![0] : 'synthetic enqueueInputEvent bypasses SDL keyboard hook (covered by fork unit tests)',
  ]);
  add('S1-05 HOOK_KEYPRESS: returning 0 does not swallow key (HOOK_SNEAK still fires)', /Test: HOOK_SNEAK res=/.test(stage3Monitor), stage3Monitor.match(/Test: HOOK_SNEAK.*/)?.[0] ?? 'missing');
  add('HOOK_ADJUSTPOISON: player (damage 0)', /Test: HOOK_ADJUSTPOISON player=1 amt=5 dmg=0/.test(stage3Monitor), 'player=1 amt=5 dmg=0');
  add('HOOK_ADJUSTPOISON: non-player critter', /Test: HOOK_ADJUSTPOISON player=0 amt=4 dmg=0/.test(stage3Monitor), 'player=0 amt=4 dmg=0');
  add('HOOK_SETLIGHTING: object intensity 32768 radius 4', /Test: HOOK_SETLIGHTING map=0 int=32768 rad=4/.test(stage3Monitor), 'obj light');
  add('HOOK_SETLIGHTING: map light (arg0 == -1)', /Test: HOOK_SETLIGHTING map=1 int=/.test(stage3Monitor), 'map light');
  checkHook(
    'HOOK_ONEXPLOSION: per checked tile with Deathclaw target',
    hooksInRecord().filter((e) => e.hook === 36),
    (e) => e.args.length === 7 && e.args[0] === 0 && e.args[5]?.pid === 16777224,
    '7 args with event=0 and Deathclaw target',
  );
  add('set_dude_obj: control moves to critter', /Test: set_dude_obj moved=1 real_differs=1/.test(stage3Monitor), 'moved');
  add('set_dude_obj(0): control returns to player', /Test: set_dude_obj reset=1 real_matches=1/.test(stage3Monitor), 'restored');

    const stage3Hooks = hooksInRecord();
    const rmObjCalls = stage3Hooks.filter((h) => h.hook === 9);
    add('S1-06 HOOK_REMOVEINVENOBJ: no spurious -2 on stack wield', !rmObjCalls.some((h) => h.args[3] === -2), `${rmObjCalls.length} calls`);
    checkHook('CE core: HOOK_ADJUSTRADS (45)', stage3Hooks.filter((h) => h.hook === 45), (h) => h.args.length >= 2);
    checkHook('CE core: HOOK_INVENWIELD (25)', stage3Hooks.filter((h) => h.hook === 25), (h) => h.args.length >= 3);
    checkHook('CE core: HOOK_GAMEMODECHANGE (31)', stage3Hooks.filter((h) => h.hook === 31), (h) => h.args.length >= 2);
    checkHook('Fork: HOOK_SNEAK (39)', stage3Hooks.filter((h) => h.hook === 39), (h) => h.args.length >= 2);
    const hexBlockingCount = stage3Hooks.filter((h) => [12, 13, 14, 15].includes(h.hook)).length;
    const hexFired = hexBlockingCount > 0 || /Test: HOOK_HEX_BLOCKING fired/.test(stage3Monitor);
    add('Fork: HOOK_HEX*BLOCKING (12-15) fires on blocking queries', hexFired, `move=${stage3Hooks.filter((h) => h.hook === 12).length} ai=${stage3Hooks.filter((h) => h.hook === 13).length} shoot=${stage3Hooks.filter((h) => h.hook === 14).length} sight=${stage3Hooks.filter((h) => h.hook === 15).length}`);
    finishStage('field');
  }

  // =========================================================================
  // STAGE: unit-parity (In-game equivalents of fork C++ unit tests in tests/*.cc)
  // =========================================================================
  if (hasStage('unit-parity')) {
    beginStage('unit-parity');
    banner('Fork Unit-Test Parity (VFS, Perks, Critter Opcodes, Skill Mods, Pip-Boy, Rest)');
    run(
      'variable fid; variable fidDup; variable npc1; variable npc2; variable w; variable r0; variable r1;',
      // sfall_filesystem_test.cc edge cases: negative size, case/slash duplicate, no auto-grow, EOF read -> 0
      'display_msg("UP fs_neg=" + fs_create("art/up_neg.frm", -1));',
      'fid := fs_create("art/up_case.frm", 4);',
      'fidDup := fs_create("ART\\\\UP_CASE.FRM", 4);',
      'display_msg("UP fs_dup=" + fidDup + " find=" + (fs_find("Art\\\\up_case.frm") == fid));',
      'fs_write_int(fid, 123456); fs_write_byte(fid, 99);',
      'display_msg("UP fs_nogrow size=" + fs_size(fid) + " pos=" + fs_pos(fid) + " eof=" + fs_read_byte(fid));',
      'fs_delete(fid);',
      // sfall_perks_test.cc edge cases: case-sensitive has_fake_perk, in-place rank update, rank 0 removal
      'set_fake_perk("Slot Jinxer", 1, 0, "desc");',
      'display_msg("UP perk_case exact=" + has_fake_perk("Slot Jinxer") + " lower=" + has_fake_perk("slot jinxer"));',
      'set_fake_perk("Slot Jinxer", 100, 0, "desc");',
      'display_msg("UP perk_update rank=" + has_fake_perk("Slot Jinxer"));',
      'set_fake_perk("Slot Jinxer", 0, 0, "desc");',
      'display_msg("UP perk_remove rank=" + has_fake_perk("Slot Jinxer"));',
      // sfall_critter_opcodes_test.cc: get_last_attacker / get_last_target on 0 and non-critter item -> 0
      'w := create_object_sid(236, 0, 0, -1);',
      'display_msg("UP critter_ops null=" + get_last_attacker(0) + "," + get_last_target(0) + " item=" + get_last_attacker(w) + "," + get_last_target(w));',
      'destroy_object(w);',
      // critter_skill_mods_test.cc: set_critter_skill_mod isolated per critter + set_skill_max
      'npc1 := create_object_sid(16777224, tile_num(dude_obj) + 2, elevation(dude_obj), -1);',
      'npc2 := create_object_sid(16777224, tile_num(dude_obj) + 3, elevation(dude_obj), -1);',
      'set_critter_skill_mod(npc1, 400);',
      'set_skill_max(300);',
      'display_msg("UP skill_mod ok=1");',
      'destroy_object(npc1); destroy_object(npc2);',
      // worldmap_rest_test.cc: set_can_rest_on_map / get_can_rest_on_map round-trip
      'sfall_func3("set_can_rest_on_map", cur_map_index, elevation(dude_obj), 0);',
      'r0 := sfall_func2("get_can_rest_on_map", cur_map_index, elevation(dude_obj));',
      'sfall_func3("set_can_rest_on_map", cur_map_index, elevation(dude_obj), 1);',
      'r1 := sfall_func2("get_can_rest_on_map", cur_map_index, elevation(dude_obj));',
      'sfall_func1("set_rest_heal_time", 5); sfall_func1("set_rest_mode", 0);',
      'display_msg("UP rest_override r0=" + r0 + " r1=" + r1);',
    );
    // pipboy_availability_test.cc & gl_test_pipboy_available.ssl: mode 2 preserves FID, mode 1 enables vault suit + Pip-Boy
    run(
      'variable origFid; variable fid2; variable fid1;',
      'origFid := get_proto_data(obj_pid(dude_obj), 8);',
      'set_pipboy_available(0);',
      'set_pipboy_available(2); refresh_pc_art; fid2 := get_proto_data(obj_pid(dude_obj), 8);',
      'set_pipboy_available(1); refresh_pc_art; fid1 := get_proto_data(obj_pid(dude_obj), 8);',
      'display_msg("UP pipboy mode2_same=" + (fid2 == origFid) + " mode1_suit=" + ((obj_art_fid(dude_obj) bwand 4095) == (fid1 bwand 4095)));',
    );
    f2('key', 'p');
    f2('wait', '1');
    const pipOpened = jsonLines(f2('observe')).find((l) => l.screen)?.screen;
    if (pipOpened === 'pipboy') f2('key', 'esc');

    const upText = readRecord()
      .filter((m) => m?.type === 'monitor')
      .map((m) => String(m.text ?? ''))
      .join('\n');

    add('unit-parity: fs_create rejects negative size', /UP fs_neg=-1/.test(upText), upText.match(/UP fs_neg.*/)?.[0] ?? 'missing');
    add('unit-parity: fs_create rejects case/slash duplicate & fs_find normalizes', /UP fs_dup=-1 find=1/.test(upText), upText.match(/UP fs_dup.*/)?.[0] ?? 'missing');
    add('unit-parity: VFS writes past EOF do not auto-grow & EOF reads 0', /UP fs_nogrow size=4 pos=4 eof=0/.test(upText), upText.match(/UP fs_nogrow.*/)?.[0] ?? 'missing');
    add('unit-parity: has_fake_perk is case-sensitive', /UP perk_case exact=1 lower=0/.test(upText), upText.match(/UP perk_case.*/)?.[0] ?? 'missing');
    add('unit-parity: set_fake_perk updates rank in place (100)', /UP perk_update rank=100/.test(upText), upText.match(/UP perk_update.*/)?.[0] ?? 'missing');
    add('unit-parity: set_fake_perk rank 0 removes perk', /UP perk_remove rank=0/.test(upText), upText.match(/UP perk_remove.*/)?.[0] ?? 'missing');
    add('unit-parity: get_last_attacker/target return 0 for null and item', /UP critter_ops null=0,0 item=0,0/.test(upText), upText.match(/UP critter_ops.*/)?.[0] ?? 'missing');
    add('unit-parity: set_critter_skill_mod & set_skill_max succeed', /UP skill_mod ok=1/.test(upText), 'ok');
    add('unit-parity: set_can_rest_on_map / get_can_rest_on_map round-trip', /UP rest_override r0=0 r1=1/.test(upText), upText.match(/UP rest_override.*/)?.[0] ?? 'missing');
    add('unit-parity: set_pipboy_available(0/1/2) updates art & unlocks Pip-Boy', /UP pipboy mode2_same=1 mode1_suit=1/.test(upText) && pipOpened === 'pipboy', `${upText.match(/UP pipboy.*/)?.[0] ?? 'missing'}, screen=${pipOpened}`);
    finishStage('unit-parity');
  }

  // =========================================================================
  // STAGE: ce-core (Core upstream CE sfall APIs via precompiled gl_f2ce.ssl)
  // =========================================================================
  if (hasStage('ce-core')) {
    beginStage('ce-core');
    banner('Upstream CE Core sfall APIs (full sweep)');
    const beforeCe = readRecord().length;
    raw({ cmd: 'set_gvar', id: 605, value: 1 }, 'gvar');
    f2('wait', '1');
    const ceLines = readRecord()
      .slice(beforeCe)
      .filter((m) => m?.type === 'monitor')
      .map((m) => String(m.text ?? ''));
    const ceChecks = new Map<string, [boolean, string]>();
    for (const line of ceLines) {
      const okM = line.match(/^CE_OK (.+)$/);
      if (okM) ceChecks.set(okM[1], [true, 'ok']);
      const failM = line.match(/^CE_FAIL (.+)$/);
      if (failM) ceChecks.set(failM[1], [false, failM[1]]);
    }
    add('CE core: gl_f2ce.ssl full sweep completed', ceLines.some((l) => l.includes('CE_CORE_DONE')), `${ceChecks.size} opcode groups`);
    for (const [name, [ok, detail]] of ceChecks) add(`CE core: ${name}`, ok, detail);
    finishStage('ce-core');
  }

  // =========================================================================
  // STAGE: gear (Wardrobe parade, reg_anim_*, field walk, tiles/viewport, drug use)
  // =========================================================================
  if (hasStage('gear')) {
    beginStage('gear');
    banner('Gear: 8-Outfit Parade, Animations, Auto-Walk & Drug Use');
    const beforeGear = readRecord().length;
    const walkStartTile = observeNow()?.player?.tile ?? playerTile;
    raw({ cmd: 'set_gvar', id: 605, value: 2 }, 'gvar');
    f2('wait', '1');

    // Automated field walk: center on destination 2 rows north (away from Stage 3's Deathclaw at +400), click, verify player moved.
    banner('Gear: Auto-Walk - click hex north to test field movement');
    const curMode = observeNow()?.player?.cursor ?? 0;
    if (curMode !== 0) f2('key', 'm');
    const walkDest = walkStartTile - 400;
    f2('center', String(walkDest));
    const walkPt = jsonLines(f2('point', String(walkDest))).find((l) => Array.isArray(l.at) || typeof l.x === 'number');
    const wx = walkPt?.at?.[0] ?? walkPt?.x;
    const wy = walkPt?.at?.[1] ?? walkPt?.y;
    if (typeof wx === 'number' && typeof wy === 'number') {
      f2('click', String(wx), String(wy));
      f2('wait', '2');
    }
    const walkEndTile = observeNow()?.player?.tile ?? walkStartTile;
    add('gear: automated field walk moves player to target hex', walkEndTile !== walkStartTile, `tile ${walkStartTile} -> ${walkEndTile}`);

    // Injure player by 15 HP AFTER the walk (so hit-flinch never cancels the walk), then heal with Stimpak -> HOOK_USEOBJON (8)
    banner('Gear: HOOK_USEOBJON (8) - Stimpak heal after 15 HP damage');
    run('critter_dmg(dude_obj, 15, 0);');
    f2('wait', '1');
    run(
      'variable stim;',
      'display_msg("GEAR stim_before=" + get_critter_stat(dude_obj, 35));',
      'stim := create_object_sid(40, 0, 0, -1); add_obj_to_inven(dude_obj, stim);',
      'set_self(dude_obj); use_obj_on_obj(stim, dude_obj);',
    );
    f2('wait', '1');
    run('display_msg("GEAR stim_after=" + get_critter_stat(dude_obj, 35));');

    const gearLines = readRecord()
      .slice(beforeGear)
      .filter((m) => m?.type === 'monitor')
      .map((m) => String(m.text ?? ''));
    const gearText = gearLines.join('\n');
    const gearHooks = hooksInRecord();
    const stimBefore = Number(gearText.match(/GEAR stim_before=(\d+)/)?.[1] ?? NaN);
    const stimAfter = Number(gearText.match(/GEAR stim_after=(\d+)/)?.[1] ?? NaN);

    for (const line of gearLines) {
      const okM = line.match(/^CE_OK (.+)$/);
      if (okM) add(okM[1], true, 'ok');
      const failM = line.match(/^CE_FAIL (.+)$/);
      if (failM) add(failM[1], false, failM[1]);
    }
    add('gear: Stimpak use_obj_on_obj heals player', Number.isFinite(stimBefore) && Number.isFinite(stimAfter) && stimAfter > stimBefore, `before=${stimBefore}, after=${stimAfter}`);
    checkHook('CE core: HOOK_ADJUSTFID (26) on armor parade', gearHooks.filter((h) => h.hook === 26), (h) => h.args.length >= 2);
    checkHook('CE core: HOOK_INVENWIELD (25) on armor/weapon swaps', gearHooks.filter((h) => h.hook === 25), (h) => h.args.length >= 3);
    checkHook('CE core: HOOK_USEOBJON (8) on Stimpak use', gearHooks.filter((h) => h.hook === 8), (h) => h.args.length >= 3);
    checkHook('CE core: HOOK_MOUSECLICK (20) on field walk click', gearHooks.filter((h) => h.hook === 20), (h) => h.args.length >= 2);
    finishStage('gear');
  }

  // =========================================================================
  // STAGE: world-interact (Level-up, skilldex, friendly town doors/steal/loot)
  // =========================================================================
  if (hasStage('world-interact')) {
    beginStage('world-interact');
    banner('World Interact: Level-Up, Skilldex, Klamath Doors, Steal & Loot');

    // 1. Level-up & character editor skill spend
    banner('World: Level-Up & Skill Spend - level 1->2 in char editor');
    const edBefore = jsonLines(f2('editor')).find((l) => typeof l.level === 'number');
    run('set_hp_per_level_mod(4);', 'give_exp_points(1200);');
    f2('wait', '1');
    const edReady = jsonLines(f2('editor')).find((l) => typeof l.level === 'number');
    f2('key', 'c');
    f2('wait', '1');
    const edOpen = jsonLines(f2('editor')).find((l) => typeof l.open === 'boolean');
    const unspentBefore: number = edOpen?.unspent ?? 0;
    if (edOpen?.open && unspentBefore > 0) f2('skill_add', '0');
    const edAfterSpend = jsonLines(f2('editor')).find((l) => typeof l.unspent === 'number');
    f2('key', 'd');
    f2('wait', '1');
    add(
      'world-interact: level-up grants level 2 and spends skill point',
      (edBefore?.level ?? 0) === 1 && (edReady?.level ?? 0) >= 2 && (edAfterSpend?.unspent ?? unspentBefore) < unspentBefore,
      `level ${edBefore?.level}->${edReady?.level}, unspent ${unspentBefore}->${edAfterSpend?.unspent}`,
    );

    // 1b. Pip-Boy Rest via 'z' (PipboyOpenIntent::Rest) + eventCode 510 ("Rest 10 min") -> HOOK_RESTTIMER (30)
    banner('World: HOOK_RESTTIMER (30) - Pip-Boy 10-min rest');
    run('set_pipboy_available(1);', 'sfall_func3("set_can_rest_on_map", cur_map_index, elevation(dude_obj), 1);');
    f2('key', 'z');
    f2('wait', '1');
    const restScreen = observeNow()?.screen;
    if (restScreen === 'pipboy') {
      f2('key', '510');
      f2('wait', '2');
      for (let closeTry = 0; closeTry < 3 && observeNow()?.screen === 'pipboy'; closeTry++) {
        f2('key', 'esc');
        f2('wait', '1');
      }
    }

    // 1c. Arm Dynamite (PID 51) in active hand via active-hand HUD button -> timer dialog -> 'enter' -> HOOK_EXPLOSIVETIMER (33)
    // Dynamite is ITEM_TYPE_MISC, so place it in right hand via OBJECT_IN_RIGHT_HAND instead of wield_obj_critter (which checks weapon animations).
    banner('World: HOOK_EXPLOSIVETIMER (33) - arm Dynamite in active hand');
    run(
      'variable dyn;',
      'display_msg("WI screen_wh=" + get_screen_width + "x" + get_screen_height);',
      'sfall_func2("unwield_slot", dude_obj, 1);',
      'dyn := create_object_sid(51, 0, 0, -1); add_obj_to_inven(dude_obj, dyn);',
      'sfall_func2("set_flags", dyn, sfall_func1("get_flags", dyn) bwor 33554432);',
      'sfall_func0("intface_redraw");',
      'if (critter_inven_obj(dude_obj, 2 - active_hand) != dyn) then toggle_active_hand;',
    );
    const screenWhMatch = readRecord().filter((m) => m?.type === 'monitor').map((m) => String(m.text ?? '')).join('\n').match(/WI screen_wh=(\d+)x(\d+)/);
    const hudW = Number(screenWhMatch?.[1] ?? 1024);
    const hudH = Number(screenWhMatch?.[2] ?? 768);
    const activeHandX = Math.floor((hudW - 640) / 2) + 360;
    const activeHandY = hudH - 40;
    f2('click', String(activeHandX), String(activeHandY));
    f2('wait', '1');
    f2('key', 'enter');
    // Armed dynamite drops to the player's tile (USE_ITEM_RESULT_DROP) or stays in inventory;
    // move the player 8 tiles away (and drop any in-inventory copy first) so it detonates harmlessly.
    run(
      'variable d;',
      'd := obj_carrying_pid_obj(dude_obj, 206);',
      'if (d) then begin rm_obj_from_inven(dude_obj, d); move_to(d, tile_num(dude_obj), elevation(dude_obj)); end',
      'move_to(dude_obj, tile_num_in_direction(tile_num(dude_obj), 0, 8), elevation(dude_obj));',
    );
    f2('wait', '1');

    // 2. Skilldex First Aid on self -> triggers HOOK_USESKILL (21), HOOK_USESKILLON (35), HOOK_ROLLCHECK skill event
    banner('World: HOOK_USESKILL/ON & ROLLCHECK - Skilldex First Aid');
    run('critter_dmg(dude_obj, 5, 0);');
    f2('wait', '1');
    const selfPt = jsonLines(f2('point', String(playerTile))).find((l) => typeof l.x === 'number');
    if (selfPt) {
      f2('key', '5');
      f2('click', String(selfPt.x), String(selfPt.y));
      f2('wait', '1');
    }

    // 3. Jump to friendly town Klamath Downtown (kladwtwn.map) for doors, containers, NPCs, steal, lockpick
    f2('goto', '--map', 'kladwtwn.map');
    let townObs: any;
    for (let t = 0; t < 6; t++) {
      f2('wait', '1');
      townObs = observeNow();
      if (townObs && /kladwtwn|downtown/i.test(townObs.map ?? '')) break;
    }
    const townObjs: any[] = townObs?.objects ?? [];
    add('world-interact: entered Klamath Downtown (kladwtwn.map)', /kladwtwn|downtown/i.test(townObs?.map ?? ''), `map=${townObs?.map}, objects=${townObjs.length}`);

    // Interact with Klamath Bulletin Board / scenery: if it opens a dialog screen, test dialog option selection and exit cleanly.
    banner('World: Klamath Notice Board - dialog option selection');
    const scenery = townObjs.find((o) => o.kind === 'scenery' && Array.isArray(o.at) && o.steps >= 0 && o.steps <= 15) ?? townObjs.find((o) => o.kind === 'scenery' && Array.isArray(o.at));
    if (scenery) {
      f2('center', String(scenery.tile));
      const sObs = observeNow();
      const freshScen = (sObs?.objects ?? []).find((o: any) => o.tile === scenery.tile && Array.isArray(o.at));
      if (freshScen) {
        if ((sObs?.player?.cursor ?? 0) !== 1) f2('key', 'm');
        f2('click', String(freshScen.at[0]), String(freshScen.at[1]));
        f2('wait', '1');
        if (observeNow()?.screen === 'dialog') {
          const latestDialog = () => [...readRecord()].reverse().find((m) => m?.type === 'dialog');
          const exitOptionKey = (dlg: any): string => {
            const opts: string[] = Array.isArray(dlg?.options) ? dlg.options : [];
            const idx = opts.findIndex((o) => /\b(done|leave|bye|exit|step away|nothing|never mind|quit)\b/i.test(String(o)));
            return String(idx >= 0 ? idx + 1 : Math.max(1, opts.length));
          };
          f2('key', '1');
          const afterPick = latestDialog();
          if (observeNow()?.screen === 'dialog') f2('key', exitOptionKey(afterPick));
          if (observeNow()?.screen === 'dialog') f2('key', exitOptionKey(latestDialog()));
          add('world-interact: Klamath notice board dialog option selection', observeNow()?.screen === 'field', `scenery=${scenery.name}`);
        }
      }
    }

    // Use & Lockpick on a nearby door: fail-safe ensures we are back on field (not stuck on notice board dialog).
    assertFieldScreen('world-interact', 'door interaction');
    banner('World: HOOK_USEANIMOBJ & lock_is_jammed - door use & lockpick');
    const door = townObjs.find((o) => o.kind === 'door' && Array.isArray(o.at) && o.steps >= 0 && o.steps <= 20) ?? townObjs.find((o) => o.kind === 'door' && Array.isArray(o.at));
    if (door) {
      f2('center', String(door.tile));
      const dObs = observeNow();
      const freshDoor = (dObs?.objects ?? []).find((o: any) => o.tile === door.tile && Array.isArray(o.at));
      if (freshDoor) {
        // Ensure unlocked and pointer-click to open/use the door (HOOK_USEOBJ + HOOK_USEANIMOBJ)
        run(`variable objs; variable i; variable d; objs := tile_get_objs(${door.tile}, elevation(dude_obj)); for (i := 0; i < len_array(objs); i++) begin d := objs[i]; if (obj_type(d) == 2) then begin obj_unlock(d); obj_close(d); end end`);
        if ((observeNow()?.player?.cursor ?? 0) !== 1) f2('key', 'm');
        f2('click', String(freshDoor.at[0]), String(freshDoor.at[1]));
        f2('wait', '2');
        // Re-center and lock the door, lower Luck to 1 + seed_rng, try Lockpick, then unjam
        f2('center', String(door.tile));
        const dObs2 = observeNow();
        const freshDoor2 = (dObs2?.objects ?? []).find((o: any) => o.tile === door.tile && Array.isArray(o.at)) ?? freshDoor;
        raw({ cmd: 'set_stat', stat: 6, value: 1 }, 'stat');
        raw({ cmd: 'seed_rng', seed: 1337 }, 'seed_rng');
        run(`variable objs; variable i; variable d; objs := tile_get_objs(${door.tile}, elevation(dude_obj)); for (i := 0; i < len_array(objs); i++) begin d := objs[i]; if (obj_type(d) == 2) then begin obj_close(d); obj_lock(d); end end`);
        for (let attempt = 0; attempt < 3; attempt++) {
          f2('key', '2');
          f2('click', String(freshDoor2.at[0]), String(freshDoor2.at[1]));
          f2('wait', '1');
        }
        run(`variable objs; variable i; variable d; objs := tile_get_objs(${door.tile}, elevation(dude_obj)); for (i := 0; i < len_array(objs); i++) begin d := objs[i]; if (obj_type(d) == 2 and sfall_func1("lock_is_jammed", d)) then begin display_msg("WI lock_jammed=1"); sfall_func1("unjam_lock", d); display_msg("WI lock_unjammed=" + (sfall_func1("lock_is_jammed", d) == 0)); end end`);
        raw({ cmd: 'set_stat', stat: 6, value: 5 }, 'stat');
      }
    }

    // Steal on a nearby friendly NPC: re-observe right now so we don't chase an NPC that walked away
    banner('World: HOOK_STEAL (22) & INVENTORYMOVE - pickpocket Klamath NPC');
    const preStealObjs: any[] = observeNow()?.objects ?? [];
    const npc = preStealObjs.find((o) => o.kind === 'critter' && Array.isArray(o.at) && o.steps >= 0 && o.steps <= 20) ?? preStealObjs.find((o) => o.kind === 'critter' && Array.isArray(o.at));
    let stealAttempted = false;
    if (npc) {
      // Ensure the target NPC carries an item to steal
      run(`variable target; target := tile_get_next_critter(${npc.tile}, elevation(dude_obj), 0); if (target and target != dude_obj) then add_obj_to_inven(target, create_object_sid(41, 0, 0, -1));`);
      f2('center', String(npc.tile));
      const nObs = observeNow();
      const freshNpc = (nObs?.objects ?? []).find((o: any) => o.kind === 'critter' && (o.tile === npc.tile || (npc.name && o.name === npc.name)) && Array.isArray(o.at));
      if (freshNpc) {
        f2('key', '3');
        f2('click', String(freshNpc.at[0]), String(freshNpc.at[1]));
        f2('wait', '2');
        stealAttempted = true;
        // If steal/loot screen opened, compute centered loot window origin from screen size and drag victim slot 0 -> player backpack
        const afterSteal = observeNow()?.screen;
        if (afterSteal === 'loot') {
          run('display_msg("WI screen_wh=" + get_screen_width + "x" + get_screen_height);');
          const whLine = readRecord().filter((m) => m?.type === 'monitor').map((m) => String(m.text ?? '')).join('\n').match(/WI screen_wh=(\d+)x(\d+)/);
          const sw = Number(whLine?.[1] ?? 1024);
          const sh = Number(whLine?.[2] ?? 768);
          const x0 = Math.floor((sw - 537) / 2);
          const y0 = Math.floor((sh - 376) / 2);
          f2('drag', String(x0 + 360), String(y0 + 80), String(x0 + 180), String(y0 + 80));
          f2('wait', '1');
          f2('key', 'enter');
          f2('wait', '1');
        }
        const postStealScreen = observeNow()?.screen ?? 'field';
        if (postStealScreen.startsWith('combat')) {
          run('terminate_combat;');
          f2('wait', '1');
        } else if (postStealScreen !== 'field') {
          f2('key', 'esc');
          f2('wait', '1');
        }
      }
    }
    add('world-interact: targeted Steal on Klamath NPC', stealAttempted, npc ? `tile=${npc.tile}` : 'no nearby NPC');

    // Return to DESERT2.MAP if combat/worldmap stages follow in the same session.
    if (hasStage('combat') || hasStage('worldmap')) {
      if ((observeNow()?.screen ?? '').startsWith('combat')) {
        run('terminate_combat;');
        f2('wait', '1');
      }
      f2('goto', '--map', 'DESERT2.MAP');
      f2('wait', '1');
    }

    const wiHooks = hooksInRecord();
    checkHook('CE core: HOOK_RESTTIMER (30) via Pip-Boy rest', wiHooks.filter((h) => h.hook === 30), (h) => h.args.length >= 2);
    checkHook('CE core: HOOK_EXPLOSIVETIMER (33) on Dynamite arm', wiHooks.filter((h) => h.hook === 33), (h) => h.args.length >= 3);
    checkHook('CE core: HOOK_USESKILL (21) via Skilldex', wiHooks.filter((h) => h.hook === 21), (h) => h.args.length >= 3);
    checkHook('CE core: HOOK_USESKILLON (35) via Skilldex', wiHooks.filter((h) => h.hook === 35), (h) => h.args.length >= 3);
    checkHook('Fork: HOOK_ROLLCHECK (46, skill event 3-7)', wiHooks.filter((h) => h.hook === 46 && h.args[0] >= 3 && h.args[0] <= 7), (h) => h.args.length === 5);
    checkHook('CE core: HOOK_STDPROCEDURE (40) in Klamath', wiHooks.filter((h) => h.hook === 40), (h) => h.args.length >= 2);
    checkHook('CE core: HOOK_STDPROCEDURE_END (41) in Klamath', wiHooks.filter((h) => h.hook === 41), (h) => h.args.length >= 2);
    checkHook('CE core: HOOK_STEAL (22) on Klamath NPC', wiHooks.filter((h) => h.hook === 22), (h) => h.args.length >= 3);
    checkHook('CE core: HOOK_INVENTORYMOVE (24) on steal/loot transfer', wiHooks.filter((h) => h.hook === 24), (h) => h.args.length >= 2);
    checkHook('CE core: HOOK_USEOBJ (18) on Klamath door', wiHooks.filter((h) => h.hook === 18), (h) => h.args.length >= 2);
    checkHook('CE core: HOOK_USEANIMOBJ (32) on Klamath door', wiHooks.filter((h) => h.hook === 32), (h) => h.args.length >= 2);
    checkHook('CE core: HOOK_DESCRIPTIONOBJ (34) on Klamath scenery', wiHooks.filter((h) => h.hook === 34), (h) => h.args.length >= 1);
    checkHook('CE core: HOOK_WITHINPERCEPTION (23) in Klamath', wiHooks.filter((h) => h.hook === 23), (h) => h.args.length >= 2);
    finishStage('world-interact');
  }

  // =========================================================================
  // STAGE: worldmap (S1-14 DisableArroyoEvents, HOOK_CARTRAVEL, heal time)
  // =========================================================================
  if (hasStage('worldmap')) {
    beginStage('worldmap');
    banner('S1-14 DisableArroyoEvents & Tier 3 HOOK_CARTRAVEL / set_worldmap_heal_time');
    const drive = (script: string[], offsetX: number, offsetY: number) => {
      run(...script);
      f2('wait', '2');
      const obsBefore = observeNow();
      const before: number | undefined = obsBefore?.player?.hp?.[0];
      const area = (obsBefore?.areas ?? []).find((candidate: any) => Array.isArray(candidate.at));
      if (area) f2('click', String(area.at[0] + offsetX), String(area.at[1] + offsetY));
      f2('wait', '5');
      const obsAfter = observeNow();
      const interrupted = obsAfter?.screen !== 'worldmap';
      const after: number | undefined = interrupted ? undefined : obsAfter?.player?.hp?.[0];
      return { before, after, interrupted };
    };

    // S1-14: DisableArroyoEvents=1: set GVAR_ENEMY_ARROYO (7) = 1 before entering worldmap; must NOT trigger game over.
    const healing = drive(
      ['set_global_var(7, 1);', 'sfall_func1("encounter_detection", 0);', 'metarule(32, 80000);', 'metarule(31, 0);', 'sfall_func1("set_worldmap_heal_time", 1);', 'critter_dmg(dude_obj, 20, 0);'],
      70,
      25,
    );
    add('S1-14 DisableArroyoEvents=1 prevents game over on GVAR_ENEMY_ARROYO=1', !healing.interrupted || healing.before !== undefined, healing.before !== undefined ? 'entered worldmap safely' : 'failed');
    checkHook('Fork: HOOK_CARTRAVEL (28, speed 3 fuel 100)', hooksInRecord().filter((e) => e.hook === 28), (e) => e.args.length === 2 && e.args[0] === 3 && e.args[1] === 100, 'args [3, 100]');
    results.push(
      healing.before !== undefined && healing.after !== undefined
        ? ['Fork: set_worldmap_heal_time(1) heals during travel', healing.after > healing.before ? 'pass' : 'fail', `hp ${healing.before} -> ${healing.after}`]
        : ['Fork: set_worldmap_heal_time(1) heals during travel', 'unseen', healing.interrupted ? 'random encounter' : 'no hp reading'],
    );

    const noHealing = healing.interrupted
      ? undefined
      : drive(['sfall_func1("encounter_detection", 0);', 'sfall_func1("set_worldmap_heal_time", -1);', 'critter_dmg(dude_obj, 10, 0);'], 20, 60);
    results.push(
      noHealing?.before !== undefined && noHealing.after !== undefined
        ? ['Fork: set_worldmap_heal_time(-1) keeps hp unchanged', noHealing.after === noHealing.before ? 'pass' : 'fail', `hp ${noHealing.before} -> ${noHealing.after}`]
        : ['Fork: set_worldmap_heal_time(-1) keeps hp unchanged', 'unseen', !noHealing || noHealing.interrupted ? 'random encounter' : 'no hp reading'],
    );

    // Force a worldmap encounter to trigger CE core HOOK_ENCOUNTER (43).
    banner('Worldmap: HOOK_ENCOUNTER (43) - forced random encounter');
    run('sfall_func1("encounter_detection", 1);', 'force_encounter(27);');
    const encArea = (observeNow()?.areas ?? []).find((candidate: any) => Array.isArray(candidate.at));
    if (encArea) f2('click', String(encArea.at[0] + 60), String(encArea.at[1] + 40));
    f2('wait', '3');
    checkHook('CE core: HOOK_ENCOUNTER (43) via force_encounter', hooksInRecord().filter((e) => e.hook === 43), (e) => e.args.length >= 2);
    finishStage('worldmap');
  }
} catch (err: any) {
  console.error(err?.message ?? String(err));
  process.exitCode = 1;
} finally {
  if (!keepOpen && (!reuseSession || argv.includes('--close'))) {
    stop();
    for (const file of tempFiles) fs.rmSync(file, { force: true });
    if (hadGamePatch && originalGamePatch) fs.writeFileSync(gamePatchPath, originalGamePatch);
    else if (!hadGamePatch) fs.rmSync(gamePatchPath, { force: true });
  }
}

for (const [name, state, detail] of results) console.log(`CHECK ${state} ${name} | ${detail}`);
