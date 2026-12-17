// Chaos monkey. An optimistic script let loose: on each map it talks to everyone and tries every
// option, uses every object, uses every inventory item on every person, walks about at random, then
// leaves for another map or town. It does not check that anything is right, it finds what breaks:
// engine errors (the digest sorts them), dead ends, stuck screens, objects that cannot be reached.
// Usage: node tools/f2.ts crawl [--allow VERBS] [--deny VERBS] [--config FILE.json] [--minutes N] [--maps N] [--seed N]
// Verbs: talk use items heal walk maps fight, and the skills sneak lockpick steal traps firstaid doctor
// science repair. Default: talk use items walk maps. --allow says exactly which,
// --deny removes from that. Look only, touch only, or a mixture: choose the verbs.
//
// Hostile people: without the verb fight, report them and end the map (a random fight kills the test
// character and spoils the run). With it the fight runs with the usual limits.
// Everything the crawl chose is in `actions` with the seed, so a failure can be tried again.

import { Player, SKILLDEX, StepFailed, spendOfferedLevel, type Ask, type Skill } from './play.ts';
import { sweep } from './sweep.ts';

// What each skill is tried on. Pointer hover already calls look_at. A pointer click examines plain scenery.
// Not a crawl verb yet: held-menu Look (critter description), plant, shoot, throw (see the later improvements list).
const skillTargets: Record<Skill, string[]> = { sneak: [], lockpick: ['door', 'container'], steal: ['critter'], traps: ['door', 'container', 'scenery'], firstaid: ['critter'], doctor: ['critter'], science: ['scenery', 'critter', 'container'], repair: ['scenery', 'critter', 'container'] };
export const verbs = ['talk', 'use', 'items', 'heal', 'walk', 'maps', 'fight', ...Object.keys(SKILLDEX)];
export const defaultVerbs = ['talk', 'use', 'items', 'walk', 'maps'];
export type CrawlLimits = { minutes: number; maps: number; modes: Set<string>; seed: number; targets: number; walks: number; stay?: boolean };

// Small seeded generator: the same seed picks the same things.
function generator(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export async function crawl(ask: Ask, limits: CrawlLimits) {
  const player = new Player(ask);
  const random = generator(limits.seed);
  const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)];
  const startedAt = Date.now();
  const deadline = Date.now() + limits.minutes * 60_000;
  const visited = new Set<string>();
  const report = { seed: limits.seed, modes: [...limits.modes], maps: [] as object[], actions: [] as string[], findings: [] as string[] };
  let recoveryCheckpoint: string | undefined;
  let idleWaits = 0;

  const note = (finding: string) => {
    if (!report.findings.includes(finding)) {
      report.findings.push(finding);
      console.log(`finding: ${finding}`);
    }
  };
  const act = (text: string) => {
    report.actions.push(text);
    console.log(`  ${text}`);
  };
  const issues = () => player.said.filter((message) => message.type === 'issue').forEach((message) => note(`engine: ${message.text.trim()}`));
  const allowed = (verb: string) => limits.modes.has(verb);
  const outOfTime = () => Date.now() >= deadline;

  // Back to walking around. A fight with --fight no ends the map: false.
  const settle = async () => {
    for (let attempt = 0; attempt < 6 && player.screen !== 'field'; attempt++) {
      if (player.screen.startsWith('combat')) {
        if (!allowed('fight')) {
          note('combat started, not fighting: this map ends here');
          return false;
        }
        await player.fight(true);
      } else if (player.screen === 'dialog') {
        if (player.dialog) await player.choose(player.dialog.options.length);
        else await player.send('wait', [2]);
      } else if (player.screen === 'barter') await player.send('key', ['t']);
      else if (player.screen === 'worldmap') return true;
      else await player.send('key', ['esc']);
    }
    if (player.screen !== 'field' && player.screen !== 'worldmap') throw new StepFailed(`stuck on screen ${player.screen}`);
    if (player.screen === 'field') await spendOfferedLevel(player, undefined, limits.seed);
    return true;
  };

  // Every inventory item on every person. One script, one display line before each use, so the
  // line before an engine error names the pair that caused it.
  const useItems = async (map: string, healing = false) => {
    const lines = [
      'variable crits; variable who; variable i; variable j; variable thing;',
      'crits := list_as_array(0);',
      `for (i := 0; i < len_array(crits) and i < ${limits.targets}; i++) begin`,
      '  who := crits[i];',
      healing ? '  if true then begin' : '  if who != dude_obj then begin',
      '    for (j := 0; j < 30; j++) begin',
      '      thing := inven_cmds(dude_obj, 13, j);',
      healing ? '      if thing and obj_item_subtype(thing) == 2 then begin' : '      if thing then begin',
      '        display_msg("CRAWLUSE " + obj_name(thing) + " ON " + obj_name(who));',
      '        use_obj_on_obj(thing, who);',
      '      end',
      '    end',
      '  end',
      'end',
    ];
    act(`${healing ? 'healing items on people and self' : 'items on people'}, ${map}`);
    player.clearSaid();
    try {
      await player.send('setup', [], { json: JSON.stringify({ script: lines }) });
    } catch (error) {
      if (!(error instanceof StepFailed)) throw error;
      note(`${map}: items pass failed: ${error.message.split('\n').find((line: string) => /Error/.test(line)) ?? error.message.slice(0, 120)}`);
      return true;
    }
    for (const line of player.heard().filter((text) => text.startsWith('CRAWLUSE'))) report.actions.push(line);
    issues();
    return settle();
  };

  const walkedTiles = new Map<string, Set<number>>();
  const walkAbout = async (map: string) => {
    let visitedTiles = walkedTiles.get(map);
    if (!visitedTiles) walkedTiles.set(map, (visitedTiles = new Set()));
    for (let count = 0; count < limits.walks && !outOfTime(); count++) {
      const view = await player.observe();
      const places = view.objects.filter((object: any) => object.steps >= 0 && object.kind !== 'exit' && !visitedTiles!.has(object.tile));
      if (!places.length) return false;
      const where = pick(places);
      visitedTiles.add(where.tile);
      act(`walk to ${where.kind} ${where.name ?? ''} at ${where.tile}`);
      player.clearSaid();
      try {
        await player.walk(where.tile);
        await player.send('wait', [1]);
      } catch (error) {
        if (!(error instanceof StepFailed)) throw error;
        note(`${map}: ${error.message}`);
      }
      issues();
      if (!(await settle())) return false;
    }
    return true;
  };

  // Each allowed skill on each fitting thing in reach, through the skilldex like a player. Whatever
  // opens (a loot window, a message) is closed by settle. Results are in the digest and the findings.
  const useSkills = async (map: string) => {
    let skilldexAvailable = true;
    for (const skill of Object.keys(SKILLDEX) as Skill[]) {
      if (!skilldexAvailable || !allowed(skill) || outOfTime()) continue;
      const kinds = skillTargets[skill];
      let targets: any[] = [];
      if (kinds.length) {
        const view = await player.observe();
        const seen = new Set<string>();
        targets = view.objects.filter((object: any) => {
          if (!kinds.includes(object.kind) || object.steps < 0) return false;
          const key = `${object.kind}:${object.tile}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        }).slice(0, limits.targets);
      }
      for (const target of kinds.length ? targets : [undefined]) {
        if (!skilldexAvailable) break;
        act(`${skill}${target ? ` on ${target.kind} ${target.name ?? ''} at ${target.tile}` : ''}`);
        player.clearSaid();
        try {
          await player.skill(skill, target);
          await player.send('wait', [1]);
          for (const text of player.heard().slice(-2)) report.actions.push(`  said: ${text.slice(0, 100)}`);
        } catch (error) {
          if (!(error instanceof StepFailed)) throw error;
          note(`${map}: ${skill}: ${error.message}`);
          await player.send('key', ['esc']);
          // A failed skilldex open is a shared precondition failure, not a
          // per-target result. Stop this skill pass instead of repeating it
          // for every remaining person/object on the map.
          if (/skilldex did not open/.test(error.message)) skilldexAvailable = false;
        }
        issues();
        if (!(await settle())) return false;
      }
    }
    return true;
  };

  // Another map: an exit of this one, else the world map and a town not seen yet.
  const moveOn = async () => {
    const view = await player.observe();
    if (view.screen === 'worldmap') return goToTown();
    const exits = view.objects.filter((object: any) => object.kind === 'exit' && object.steps >= 0 && object.to !== view.map);
    const fresh = exits.filter((object: any) => !visited.has(object.to));
    const choice = pick(fresh.length ? fresh : exits);
    if (!choice) return false;
    act(`leave for ${choice.to}`);
    try {
      await player.exit(choice.to);
    } catch (error) {
      if (!(error instanceof StepFailed)) throw error;
      note(`${view.map}: ${error.message}`);
      return false;
    }
    return player.screen === 'worldmap' ? goToTown() : true;
  };

  const goToTown = async () => {
    const view = await player.observe();
    const towns = view.areas.filter((area: any) => area.at && !visited.has(area.name));
    const town = pick(towns.length ? towns : view.areas.filter((area: any) => area.at));
    if (!town) return false;
    act(`travel to ${town.name}`);
    try {
      await player.travel(town.name);
    } catch (error) {
      if (!(error instanceof StepFailed)) throw error;
      note(`travel to ${town.name}: ${error.message}`);
      return player.screen === 'field';
    }
    return true;
  };

  try {
    let mapsVisited = 0;
    const processedMaps = new Set<string>();
    while ((limits.stay || mapsVisited < limits.maps) && !outOfTime()) {
      if (!(await settle())) break;
      let view = await player.observe();
      if (view.screen === 'worldmap' && !(await goToTown())) break;
      view = await player.observe();
      visited.add(view.map);
      const firstPass = !processedMaps.has(view.map);
      if (firstPass) {
        processedMaps.add(view.map);
        mapsVisited++;
        console.log(`map ${view.map}`);
        if (!recoveryCheckpoint && player.screen === 'field') {
          recoveryCheckpoint = `crawl-start-${Date.now()}`;
          try {
            await player.send('save', [recoveryCheckpoint]);
            report.actions.push(`saved recovery checkpoint ${recoveryCheckpoint}`);
          } catch (error) {
            recoveryCheckpoint = undefined;
            note(`could not save crawl recovery checkpoint: ${(error as Error).message}`);
          }
        }
      }
      const entry: any = firstPass ? { map: view.map } : undefined;
      if (firstPass && (allowed('talk') || allowed('use'))) {
        const done = await sweep(ask, { minutes: Math.max(0.5, (deadline - Date.now()) / 60_000), targets: limits.targets, fight: allowed('fight'), talk: allowed('talk'), use: allowed('use'), seed: limits.seed });
        entry.sweep = { talked: done.talked, options: done.options, used: done.used, fights: done.fights, unreachable: done.unreachable.length, stayedShut: done.stayedShut.length, interruptedByCombat: done.interruptedByCombat, lastAction: done.lastAction, lastDoorState: done.lastDoorState };
        done.findings.forEach(note);
        done.unreachable.forEach((place) => note(`unreachable: ${place}`));
        done.stayedShut.forEach((door) => note(`door stayed shut: ${door}`));
        if (done.findings.some((finding) => /exited|hung|combat started/.test(finding))) {
          report.maps.push(entry);
          if (done.interruptedByCombat && recoveryCheckpoint) {
            try {
              await player.send('load', [recoveryCheckpoint]);
              issues();
              note(`reloaded ${recoveryCheckpoint} after combat; crawl stopped at ${done.lastAction}${done.lastDoorState ? `; ${done.lastDoorState}` : ''}`);
            } catch (error) {
              note(`could not reload ${recoveryCheckpoint} after combat: ${(error as Error).message}`);
            }
          }
          break;
        }
      }
      if (firstPass && allowed('items') && !(await useItems(view.map))) {
        report.maps.push(entry);
        break;
      }
      if (firstPass && allowed('heal') && !(await useItems(view.map, true))) {
        report.maps.push(entry);
        break;
      }
      if (firstPass && !(await useSkills(view.map))) {
        report.maps.push(entry);
        break;
      }
      if (allowed('walk')) {
        const walked = await walkAbout(view.map);
        if (!walked && limits.stay && !outOfTime()) {
          // Keep the unattended session alive to its requested duration, but
          // do not repeat already-tried interactions or failed targets.
          await player.send('wait', [5]);
          idleWaits++;
          issues();
          continue;
        }
      }
      if (entry) report.maps.push(entry);
      if (mapsVisited >= limits.maps || !allowed('maps')) {
        if (!limits.stay || outOfTime()) break;
        if (!allowed('walk')) {
          await player.send('wait', [5]);
          idleWaits++;
          issues();
        }
        continue;
      }
      if (!(await moveOn())) {
        if (!limits.stay || outOfTime()) break;
        await player.send('wait', [5]);
        idleWaits++;
        issues();
      }
    }
  } catch (error) {
    if (!(error instanceof StepFailed)) throw error;
    note(error.message);
  }
  const endedAt = Date.now();
  return { ...report, startedAt: new Date(startedAt).toISOString(), endedAt: new Date(endedAt).toISOString(), durationSeconds: Math.round((endedAt - startedAt) / 1000), idleWaits, stayedToDeadline: limits.stay === true && endedAt >= deadline };
}
