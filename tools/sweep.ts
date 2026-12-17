// Tries everything reachable on the current map: every person and option, every object.
// Finds crashes, engine errors, dead ends. Does not leave the map on purpose.

import { Player, StepFailed, spendOfferedLevel, type Ask, type Leveling } from './play.ts';

const optionLimit = 25;

export async function sweep(ask: Ask, limits: { minutes: number; targets: number; fight: boolean; talk?: boolean; use?: boolean; seed?: number; leveling?: Leveling }) {
  const player = new Player(ask);
  const done = new Set<string>();
  const report = { targets: 0, talked: 0, options: 0, used: 0, fights: 0, findings: [] as string[], unreachable: [] as string[], stayedShut: [] as string[], interruptedByCombat: false, lastAction: '', lastDoorState: '' };
  const deadline = Date.now() + limits.minutes * 60_000;
  let map = '';

  const note = (finding: string) => {
    if (!report.findings.includes(finding)) {
      report.findings.push(finding);
      console.log(`finding: ${finding}`);
    }
  };
  const issues = () => player.said.filter((message) => message.type === 'issue').forEach((message) => note(`engine: ${message.text.trim()}`));

  // Back to walking around, whatever opened.
  const settle = async () => {
    for (let attempt = 0; attempt < 6 && player.screen !== 'field'; attempt++) {
      if (player.screen.startsWith('combat')) {
        report.fights++;
        if (!limits.fight) throw new StepFailed('combat started');
        await player.fight(true);
      } else if (player.screen === 'dialog') {
        if (player.dialog) await player.choose(player.dialog.options.length);
        else await player.send('wait', [2]);
      } else if (player.screen === 'barter') {
        await player.send('key', ['t']);
      } else {
        await player.send('key', ['esc']);
      }
    }
    if (player.screen !== 'field') throw new StepFailed(`stuck on screen ${player.screen}`);
    await spendOfferedLevel(player, limits.leveling, limits.seed);
  };

  const talk = async (who: any) => {
    const tried = new Set<string>();
    // A conversation that ends is started again while options are left untried.
    for (let round = 0; round < 6; round++) {
      await player.act({ tile: who.tile, kind: 'critter' });
      if (player.screen !== 'dialog') return;
      let chose = false;
      while (player.screen === 'dialog' && player.dialog && tried.size < optionLimit) {
        const { reply, options } = player.dialog;
        let next = options.findIndex((text: string) => !tried.has(`${reply}|${text}`));
        // All tried here: the last option usually leads out.
        const leaving = next < 0;
        if (leaving) next = options.length - 1;
        else {
          tried.add(`${reply}|${options[next]}`);
          report.options++;
          chose = true;
        }
        console.log(`  ${who.name}: "${options[next].trim()}"`);
        await player.choose(next + 1);
        issues();
        if (leaving) break;
      }
      await settle();
      if (!chose) return;
    }
  };

  try {
    await player.observe(1);
    while (report.targets < limits.targets && Date.now() < deadline) {
      try {
        await settle();
      } catch (error) {
        if (!(error instanceof StepFailed)) throw error;
        note(error.message);
        break;
      }
      const view = await player.observe();
      map ||= view.map;
      if (view.map !== map) {
        note(`left ${map} for ${view.map}, stopping`);
        break;
      }

      const key = (object: any) => `${object.kind}|${object.name}|${object.tile}`;
      for (const object of view.objects) {
        if (object.steps === -1 && !report.unreachable.includes(key(object))) report.unreachable.push(key(object));
      }
      const target = view.objects.find(
        (object: any) => object.steps >= 0 && !done.has(key(object)) && object.kind !== 'exit' && (object.kind !== 'critter' ? limits.use !== false : object.talk && limits.talk !== false),
      );
      if (!target) break;

      // People walk around: remember them by name and first tile is not enough.
      done.add(key(target));
      if (target.kind === 'critter' && done.has(`talked|${target.name}`)) continue;
      report.targets++;
      console.log(`${target.kind} ${target.name} at ${target.tile}, ${target.steps} steps`);
      report.lastAction = `${target.kind} ${target.name ?? ''} at ${target.tile}`.trim();
      player.clearSaid();
      try {
        if (target.kind === 'critter') {
          done.add(`talked|${target.name}`);
          report.talked++;
          await talk(target);
        } else {
          await player.act({ tile: target.tile, kind: target.kind });
          report.used++;
          if (target.kind === 'door' && !target.open && player.screen === 'field') {
            const after = (await player.observe()).objects.find((object: any) => object.tile === target.tile && object.kind === 'door');
            if (after && !after.open) report.stayedShut.push(`${key(target)}: ${player.heard(['monitor']).join(' ') || 'nothing said'}`);
          }
        }
        issues();
        await settle();
      } catch (error) {
        if (!(error instanceof StepFailed)) throw error;
        note(`${target.kind} ${target.name} at ${target.tile}: ${error.message}`);
        if (/combat started/.test(error.message)) {
          report.interruptedByCombat = true;
          if (target.kind === 'door') {
            try {
              const after = await player.observe();
              const door = after.objects.find((object: any) => object.tile === target.tile && object.kind === 'door');
              report.lastDoorState = door ? `door ${target.name ?? ''} at ${target.tile} ${door.open ? 'opened' : 'remained closed'}` : `door ${target.name ?? ''} at ${target.tile} state unavailable`;
            } catch {
              report.lastDoorState = `door ${target.name ?? ''} at ${target.tile} state unavailable`;
            }
          }
          note(`combat interrupted after ${report.lastAction}${report.lastDoorState ? `; ${report.lastDoorState}` : ''}`);
        }
        if (/game exited|hung|stuck|combat/.test(error.message)) break;
      }
    }
  } catch (error) {
    if (!(error instanceof StepFailed)) throw error;
    note(error.message);
  }
  return { map, ...report };
}
