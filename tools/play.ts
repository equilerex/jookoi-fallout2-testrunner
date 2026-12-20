// What a player does, built from single commands: find, click, check, fight.
// Used by specs (spec.ts) and the area sweep (sweep.ts).

export type Message = { type: string; [field: string]: any };
export type Answer = { ok: boolean; result?: any; error?: string; feed: Message[]; screen: string };
export type Ask = ((command: string, values?: (string | number)[], options?: Record<string, string>) => Promise<Answer>) & {
  bestEffort?: (command: string, values?: (string | number)[], options?: Record<string, string>, timeoutMs?: number) => Promise<Answer>;
};

export const CURSOR = { walk: 0, pointer: 1, attack: 2 } as const;
// Skilldex buttons (key s) in button order. The values are button y at 1024x768.
export const SKILLDEX = { sneak: 125, lockpick: 160, steal: 197, traps: 233, firstaid: 269, doctor: 305, science: 341, repair: 377 } as const;
export type Skill = keyof typeof SKILLDEX;
// CE's testAgentOnMap already clips to [0..screenWidth, 0..screenHeight - INTERFACE_BAR_HEIGHT]; keep a 16px margin from viewport edges.
const safeMapPoint = (point: [number, number] | undefined) => !!point && point[0] >= 16 && point[1] >= 16;
export const refusal = /cannot get there|can't get there|can not get there|out of range|not enough action points|is locked|does not work|doesn't work|you can't|you cannot/i;

export class StepFailed extends Error {}

export const FIGHT_LIMITS = { maxIdleTurns: 8 };
export type FightLimits = {
  maxTurns?: number;
  maxCombatants?: number;
  maxDamage?: number;
  maxIdleTurns?: number;
};
export type SurvivalAid = { itemPid?: number; healBelowPercent?: number; replenishTo?: number };

export class Player {
  // Everything the game said since `clearSaid`, and the dialog now on screen.
  said: Message[] = [];
  dialog: Message | undefined;
  screen = 'field';
  died = false;
  private ask: Ask;

  constructor(ask: Ask) {
    this.ask = ask;
  }

  async send(command: string, values: (string | number)[] = [], options: Record<string, string> = {}) {
    const answer = await this.ask(command, values, options);
    this.screen = answer.screen;
    this.said.push(...answer.feed);
    for (const message of answer.feed) if (message.type === 'dialog') this.dialog = message;
    // Kept through barter and other screens opened from a conversation: the
    // game does not repeat an unchanged reply when it returns.
    if (this.screen === 'field') this.dialog = undefined;
    const gone = answer.feed.find((message) => message.type === 'crash');
    if (gone) throw new StepFailed(gone.text);
    // Death ends the combat too, and must never pass for winning it.
    if (answer.feed.some((message) => message.type === 'event' && message.proc === 'destroy_p_proc' && message.script === 'obj_dude.int')) {
      this.died = true;
      throw new StepFailed('the player died');
    }
    if (!answer.ok) throw new StepFailed(answer.error);
    return answer.result;
  }

  clearSaid() {
    this.said = [];
  }

  heard(types = ['monitor', 'float', 'popup']) {
    return this.said.filter((message) => types.includes(message.type)).map((message) => message.text);
  }

  observe(radius = 200) {
    return this.send('observe', [], { radius: String(radius) });
  }

  async cursor(mode: number) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const view = await this.observe(1);
      if (view.player.cursor === mode) return;
      await this.send('key', ['m']);
    }
    throw new StepFailed(`cursor mode ${mode} is not available`);
  }

  // Nearest by walking first, so the first match is the one a player would take.
  // Tiles of the critters on this map that run the script with this line number in scripts.lst.
  // Read only, the engine's own answer: the name in the graph is not always the name in the game.
  async scriptTiles(script: number) {
    this.clearSaid();
    const lines = ['variable critters; variable index; variable critter;', 'critters := list_as_array(0);', 'for (index := 0; index < len_array(critters); index++) begin', 'critter := critters[index];', `if get_script(critter) == ${script} then display_msg("SCRIPTTILE " + tile_num(critter));`, 'end'];
    await this.send('setup', [], { json: JSON.stringify({ script: lines }), readonly: 'yes' });
    return this.heard().flatMap((text) => (text.match(/^SCRIPTTILE (\d+)/) ? [Number(text.slice(11))] : []));
  }

  async find(target: { reachable?: boolean; id?: number; pid?: number; who?: string; name?: string; tile?: number; kind?: string; script?: number; unique?: boolean }) {
    const doorScript = target.kind === 'door' ? target.script : undefined;
    const tiles = doorScript !== undefined || target.script === undefined ? undefined : await this.scriptTiles(target.script);
    if (tiles && !tiles.length) throw new StepFailed(`nobody on this map runs script ${target.script}`);
    const view = await this.observe();
    const matches = view.objects.filter(
      (object: any) =>
        (doorScript === undefined || object.sid === doorScript) &&
        (!target.reachable || object.steps >= 0) &&
        (target.id === undefined || object.id === target.id) &&
        (target.pid === undefined || object.pid === target.pid) &&
        (tiles === undefined || tiles.includes(object.tile)) &&
        (target.tile === undefined || object.tile === target.tile) &&
        (target.kind === undefined || object.kind === target.kind) &&
        ((target.who ?? target.name) === undefined || object.name === (target.who ?? target.name)),
    );
    if (!matches.length) throw new StepFailed(`not found nearby: ${JSON.stringify(target)}`);
    if (target.unique && (matches.length > 1 || (target.script !== undefined && (tiles?.length ?? 0) > 1))) {
      throw new StepFailed(`semantic target is ambiguous: ${JSON.stringify(target)} matches multiple live actors`);
    }
    return matches[0];
  }

  // Scrolls to it when it is off screen, and walks closer when the view will
  // not scroll that far, like a player would.
  // Gets a thing onto the screen (scrolls, walks closer) and says where to click it.
  async reveal(object: any) {
    const look = async () => (await this.find({ id: object.id, tile: object.tile, kind: object.kind })).at;
    let at = object.at;
    if (!at) {
      await this.send('center', [object.tile]);
      at = await look();
    }
    if (at && !safeMapPoint(at)) {
      await this.send('center', [object.tile]);
      at = await look();
    }
    const cursor = (await this.observe(1)).player.cursor;
    for (let hop = 0; hop < 8 && !safeMapPoint(at) && !this.screen.startsWith('combat'); hop++) {
      await this.send('center', [(await this.observe(1)).player.tile]);
      const point = await this.send('toward', [object.tile]);
      if (!safeMapPoint(point.at)) break;
      await this.cursor(CURSOR.walk);
      const before = (await this.observe(1)).player.tile;
      await this.send('click', [point.at[0], point.at[1]]);
      at = await look();
      if (!at && (await this.observe(1)).player.tile === before) break;
    }
    await this.cursor(cursor);
    if (!at || !safeMapPoint(at)) throw new StepFailed(`${object.name ?? object.kind} at ${object.tile} is covered, off screen, or too close to the viewport edge to click safely`);
    return at as [number, number];
  }

  async clickObject(object: any) {
    const at = await this.reveal(object);
    return this.send('click', [at[0], at[1]]);
  }

  async clickTile(tile: number, beside = false) {
    let point = await this.send('point', [tile], beside ? { beside: 'yes' } : {});
    if (point.tile !== -1 && !point.at) {
      await this.send('center', [point.tile]);
      point = await this.send('point', [tile], beside ? { beside: 'yes' } : {});
    }
    if (point.at && !safeMapPoint(point.at)) {
      await this.send('center', [tile]);
      point = await this.send('point', [tile], beside ? { beside: 'yes' } : {});
    }
    // Too far for the view to scroll to: walk closer first.
    for (let hop = 0; hop < 8 && point.tile !== -1 && !safeMapPoint(point.at) && !this.screen.startsWith('combat'); hop++) {
      await this.send('center', [(await this.observe(1)).player.tile]);
      const nearer = await this.send('toward', [point.tile]);
      if (!safeMapPoint(nearer.at)) break;
      await this.send('click', [nearer.at[0], nearer.at[1]]);
      point = await this.send('point', [tile], beside ? { beside: 'yes' } : {});
      if (!point.at) {
        await this.send('center', [point.tile]);
        point = await this.send('point', [tile], beside ? { beside: 'yes' } : {});
      }
    }
    if (point.tile === -1 || !safeMapPoint(point.at)) throw new StepFailed(`no safe way to click tile ${tile}`);
    await this.send('click', [point.at[0], point.at[1]]);
    return point.tile;
  }

  async act(target: { reachable?: boolean; id?: number; pid?: number; who?: string; name?: string; tile?: number; kind?: string; script?: number }) {
    let object = await this.find(target);
    // Doors and other small fixtures are interacted with from an adjacent
    // reachable tile. Walking onto the fixture can put the player between it
    // and the pointer, making the subsequent pointer click select the player.
    if (object.steps === -1) throw new StepFailed(`no way to reach ${object.name} at ${object.tile}`);
    if (object.steps > 1) {
      const before = await this.observe(1);
      await this.walk(object.tile);
      if (this.screen !== 'field') return object;
      const after = await this.observe(1);
      if (after.map !== before.map) return object;
      object = await this.find(target);
      if (object.steps === -1) throw new StepFailed(`lost reachability while approaching ${object.name} at ${object.tile}`);
      if (after.player.tile === before.player.tile && object.steps > 1) {
        throw new StepFailed(`walk cursor made no progress toward ${object.kind} ${object.name} at ${object.tile}`);
      }
    }
    await this.cursor(CURSOR.pointer);
    this.clearSaid();
    const before = await this.observe(1);
    await this.clickObject(object);
    if (this.screen !== 'field') return object;
    const after = await this.observe(1);
    if (after.map !== before.map) return object;
    const doorEvent = this.said.some((message) => message.type === 'event' && ['door-opened', 'door-closed'].includes(message.name) && message.tile === object.tile);
    const current = await this.find(target).catch(() => undefined);
    if (doorEvent || (object.kind === 'door' && current && current.open !== object.open)) return current ?? object;
    if (after.player.tile !== before.player.tile) {
      throw new StepFailed(`pointer click moved the player from ${before.player.tile} to ${after.player.tile} instead of interacting with ${object.kind} ${object.name}`);
    }
    return object;
  }

  async walk(tile: number) {
    await this.cursor(CURSOR.walk);
    this.clearSaid();
    return this.clickTile(tile);
  }

  // Follow a moving semantic target by resolving its current tile after each
  // walking action. A route step is bounded so an unreachable or moving-away
  // actor cannot trap an unattended run.
  async walkTo(target: { pid?: number; reachable?: boolean; who?: string; name?: string; kind?: string; script?: number }, maxReplans = 8) {
    for (let attempt = 0; attempt < maxReplans; attempt++) {
      const object = await this.find({ ...target, unique: true });
      if (!Number.isFinite(object.steps)) throw new StepFailed(`path length is unknown for ${object.kind} ${object.name} at ${object.tile}`);
      if (object.steps === -1) throw new StepFailed(`no way to reach ${object.name} at ${object.tile}`);
      if (object.steps <= 1) return object.tile;
      const before = await this.observe(1);
      await this.walk(object.tile);
      if (this.screen !== 'field') return object.tile;
      const after = await this.observe(1);
      if (after.map !== before.map) return object.tile;
      if (after.player.tile === before.player.tile) {
        const updated = await this.find({ ...target, unique: true });
        if (updated.tile === object.tile) throw new StepFailed(`no progress while walking toward ${object.kind} ${object.name} at ${object.tile}`);
      }
    }
    const object = await this.find({ ...target, unique: true });
    if (!Number.isFinite(object.steps)) throw new StepFailed(`path length is unknown for ${object.kind} ${object.name} at ${object.tile}`);
    if (object.steps === -1) throw new StepFailed(`no way to reach ${object.name} at ${object.tile}`);
    if (object.steps > 1) throw new StepFailed(`replan limit ${maxReplans} reached while walking toward ${object.kind} ${object.name} at ${object.tile} (${object.steps} path steps remain)`);
    return object.tile;
  }

  // Advances incidental dialogue: prefer a recognized exit, option 1, or a seeded random choice.
  async walkThroughDialog(maxTurns = 12, strategy: 'exit-first' | 'first' | 'random' = 'exit-first', seed = 1) {
    let randomState = seed >>> 0;
    const nextRandom = (length: number) => {
      randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
      return randomState % length;
    };
    for (let turn = 0; turn < maxTurns && this.screen === 'dialog'; turn++) {
      const options: string[] = this.dialog?.options ?? [];
      if (!options.length) {
        await this.send('wait', [1]);
        continue;
      }
      const exitIdx = options.findIndex((text) => /\[leave\]|\b(bye|goodbye|later|done|see ya|leave)\b/i.test(text));
      const pick = strategy === 'random'
        ? nextRandom(options.length) + 1
        : strategy === 'first'
          ? 1
          : exitIdx >= 0 ? exitIdx + 1 : 1;
      await this.send('key', [String(pick)]);
      await this.send('wait', [1]);
    }
    if (this.screen === 'dialog') throw new StepFailed(`dialog did not end after ${maxTurns} automatic choices`);
  }

  // Walks onto the exit grid that leads to a map, or to the world map.
  // If a scripted dialogue opens on exit, walks through it by default unless allowDialog is set.
  async exit(to: string, options: { allowDialog?: boolean; mapIndex?: number; elevation?: number } = {}) {
    const source = await this.observe();
    const ways = source.objects.filter((object: any) => object.kind === 'exit' && object.to === to &&
      (options.mapIndex === undefined || object.toMap === options.mapIndex) &&
      (options.elevation === undefined || object.toElevation === options.elevation));
    if (ways.length > 1) throw new StepFailed('ambiguous exit to ' + to);
    const way = ways[0];
    if (!way || way.steps === -1) throw new StepFailed(`no way to an exit to ${to}`);
    await this.walk(way.tile);
    await this.send('wait', [3]);
    let view = await this.observe(1);
    if (view.screen === 'dialog') {
      if (options.allowDialog) return;
      await this.walkThroughDialog();
      view = await this.observe(1);
    }
    const arrived = to === 'world map' ? view.screen === 'worldmap' : view.map === to;
    if (arrived && to !== 'world map' && way.toMap !== undefined &&
        (view.mapIndex !== way.toMap || view.player.elevation !== way.toElevation)) {
      throw new StepFailed('exit destination map index or elevation differs from the selected grid');
    }
    if (!arrived) throw new StepFailed(`did not leave for ${to}, still on ${view.map ?? view.screen}`);
    return { from: source.mapIndex, grid: way.id, to: view.mapIndex, elevation: view.player?.elevation };
  }

  // On the world map: walk to a known town and go in.
  // Handles scripted/random encounters along the way by default (walk through dialogue, survive combat, exit back to world map, resume).
  async travel(to: string, options: { onEncounter?: 'pass' | 'stop' | 'fail'; sturdy?: boolean; maxEncounters?: number } = {}) {
    const onEncounter = options.onEncounter ?? 'pass';
    const maxEncounters = options.maxEncounters ?? 3;
    let encounters = 0;

    const handleEncounter = async (view: any) => {
      if (onEncounter === 'fail') {
        throw new StepFailed(`left the world map on the way to ${to} (screen ${view.screen}), likely an encounter`);
      }
      if (onEncounter === 'stop') return false;
      if (++encounters > maxEncounters) {
        throw new StepFailed(`exceeded ${maxEncounters} encounters on the way to ${to}`);
      }
      for (let guard = 0; guard < 6 && this.screen !== 'worldmap'; guard++) {
        if (this.screen === 'dialog') {
          await this.walkThroughDialog();
        } else if (this.screen.startsWith('combat')) {
          await this.fight(options.sturdy ?? false);
        } else if (this.screen === 'field') {
          const encView = await this.observe();
          const out = encView.objects.find((o: any) => o.kind === 'exit' && o.to === 'world map')
            ?? encView.objects.find((o: any) => o.kind === 'exit' && o.steps !== -1);
          if (!out) throw new StepFailed(`stuck on encounter map "${encView.map}" with no reachable exit back to world map`);
          await this.walk(out.tile);
          await this.send('wait', [3]);
        } else {
          await this.send('wait', [1]);
        }
        await this.observe(1);
      }
      if (this.screen !== 'worldmap') {
        throw new StepFailed(`could not return to worldmap after encounter (screen ${this.screen})`);
      }
      return true;
    };

    const startLeg = async () => {
      const view = await this.observe(1);
      if (view.screen !== 'worldmap') {
        const resumed = await handleEncounter(view);
        if (!resumed) return undefined;
        return this.observe(1);
      }
      const area = view.areas.find((candidate: any) => candidate.name === to);
      if (!area?.at) throw new StepFailed(`${to} is not ${area ? 'in view' : 'a known place'}, known: ${view.areas.map((known: any) => known.name).join(', ')}`);
      await this.send('click', [area.at[0], area.at[1]]);
      return view;
    };

    let view = await startLeg();
    if (!view) return;
    for (let waited = 0; waited < 60; waited++) {
      view = await this.observe(1);
      if (view.screen !== 'worldmap') {
        const resumed = await handleEncounter(view);
        if (!resumed) return;
        view = await startLeg();
        if (!view) return;
        continue;
      }
      if (!view.party.walking) break;
      await this.send('wait', [1]);
    }
    if (view.party.walking || !view.party.at) throw new StepFailed(`did not arrive at ${to}`);
    // Prefer keyboard 't' (Town map) to enter a visited location regardless of UI layout;
    // fall back to clicking the party triangle for unvisited/wilderness destinations.
    await this.openTown();
    await this.send('wait', [1]);
    if (this.screen === 'worldmap') {
      await this.send('click', [view.party.at[0], view.party.at[1]]);
      await this.send('wait', [2]);
    }
    // If a town-map sub-menu opened (still reported under worldmap), pick entrance 1.
    if (this.screen === 'worldmap') {
      await this.send('key', ['1']);
      await this.send('wait', [2]);
    }
    if (this.screen === 'dialog' && onEncounter === 'pass') {
      await this.walkThroughDialog();
    }
    if (this.screen !== 'field' && !(this.screen === 'dialog' && onEncounter === 'stop')) {
      throw new StepFailed(`did not get into ${to}, screen is ${this.screen}`);
    }
  }

  async openTown() {
    if (this.screen !== 'worldmap') throw new StepFailed(`cannot open the town map on ${this.screen}`);
    await this.send('key', ['t']);
  }

  async itemCount(pid: number): Promise<number> {
    if (!Number.isSafeInteger(pid) || pid <= 0) throw new StepFailed('item count requires a positive PID');
    const key = 'item:dude:' + pid;
    const state = await this.send('raw', [], { json: JSON.stringify({ cmd: 'read_state', keys: [key] }), expect: 'state' });
    const row = state?.entries?.[key];
    if (state?.ok === false || row?.status !== 'ok' || !Number.isSafeInteger(row.value) || row.value < 0) {
      throw new StepFailed('unavailable inventory count for PID ' + pid);
    }
    return row.value;
  }

  async applySurvivalAid(policy: SurvivalAid) {
    if (this.screen !== 'field' && this.screen !== 'combat-player-turn') return undefined;
    const itemPid = policy.itemPid ?? 40;
    const healBelowPercent = policy.healBelowPercent ?? 50;
    const replenishTo = policy.replenishTo ?? 5;
    if (!Number.isSafeInteger(itemPid) || itemPid <= 0 || !Number.isFinite(healBelowPercent) || healBelowPercent <= 0 || healBelowPercent >= 100 || !Number.isSafeInteger(replenishTo) || replenishTo <= 0) {
      throw new StepFailed('survivalAid requires a positive item PID/count and a health threshold between 0 and 100');
    }
    const view = await this.observe();
    const [hp, maxHp] = view.player.hp ?? [];
    if (!Number.isFinite(hp) || !Number.isFinite(maxHp) || maxHp <= 0) throw new StepFailed('survivalAid needs current and maximum HP observations');
    if (hp * 100 >= maxHp * healBelowPercent) return undefined;
    let count = await this.itemCount(itemPid);
    let refilled = false;
    if (count === 0) {
      await this.send('setup', [], { json: JSON.stringify({ items: [[itemPid, replenishTo]] }), skipVaultSuit: 'yes' });
      refilled = true;
      count = await this.itemCount(itemPid);
      if (count < replenishTo) throw new StepFailed(`survivalAid could not replenish item ${itemPid}: ${count}/${replenishTo}`);
    }
    if (this.screen === 'combat-player-turn') {
      // Let CE check and charge inventory AP, including any perk discount.
      await this.send('key', ['i']);
      if (String(this.screen) !== 'inventory') return undefined;
      await this.send('key', ['esc']);
      if (this.screen !== 'combat-player-turn') return undefined;
    } else if (this.screen !== 'field') return undefined;
    // The agent's inventory_use is for untargeted items. Apply a carried drug
    // to the player through CE's normal use-on handler and verify both deltas.
    await this.send('setup', [], { skipVaultSuit: 'yes', json: JSON.stringify({ script: [
      'variable stim;',
      `stim := obj_carrying_pid_obj(dude_obj, ${itemPid});`,
      'if (stim != 0) then begin set_self(dude_obj); use_obj_on_obj(stim, dude_obj); end',
    ] }) });
    const after = await this.observe();
    const [afterHp] = after.player.hp ?? [];
    const afterCount = await this.itemCount(itemPid);
    if (!Number.isFinite(afterHp) || afterHp <= hp) throw new StepFailed(`survivalAid item ${itemPid} did not increase HP (${hp} -> ${afterHp})`);
    if (afterCount !== count - 1) throw new StepFailed(`survivalAid item ${itemPid} count did not drop by one (${count} -> ${afterCount})`);
    return { itemPid, thresholdPercent: healBelowPercent, refilled, countBefore: count, countAfter: afterCount, hpBefore: hp, hpAfter: afterHp };
  }

  async lootContainer(target: { pid?: number; name?: string; tile?: number }, item: number, gain: number, settleCombat?: () => Promise<void>) {
    if (!Number.isSafeInteger(gain) || gain <= 0) throw new StepFailed('loot requires a positive expected gain');
    const container = await this.find({ ...target, kind: 'container', unique: true, reachable: true });
    if (!Number.isInteger(container.id)) throw new StepFailed('missing container identity');
    const before = await this.itemCount(item);
    if (this.screen !== 'field') throw new StepFailed('loot must start in the field');
    await this.act({ ...target, kind: 'container', id: container.id });
    if (this.screen !== 'loot') throw new StepFailed('container did not open a loot screen');
    await this.takeAll();
    if (this.screen === 'loot') await this.send('key', ['esc']);
    // A combat can start on closing the loot window. Resume only the count check.
    if (this.screen.startsWith('combat') && settleCombat) await settleCombat();
    if (this.screen !== 'field') throw new StepFailed('loot did not return to the field');
    const after = await this.itemCount(item);
    if (after - before !== gain) throw new StepFailed('item ' + item + ' count ' + before + ' -> ' + after + ', expected gain ' + gain);
    return { containerId: container.id, containerPid: container.pid, item, before, after };
  }

  async takeAll() {
    await this.send('key', ['a']);
  }

  async equip(pid: number, slot: 'left' | 'right' | 'armor') {
    if (!Number.isInteger(pid) || pid <= 0) throw new StepFailed('equip requires a valid item PID');
    const result = await this.send('inventory_equip', [pid, slot]);
    if (result?.ok === false) throw new StepFailed(result.error ?? `could not equip PID ${pid}`);
    return result;
  }

  async useItem(pid: number, target?: number, seconds?: number) {
    if (!Number.isInteger(pid) || pid <= 0) throw new StepFailed('useItem requires a valid item PID');
    if (seconds !== undefined && (!Number.isInteger(seconds) || seconds < 10 || seconds > 180 || seconds % 10 !== 0)) {
      throw new StepFailed('useItem timer must be 10–180 seconds in 10-second increments');
    }
    const result = await this.send('inventory_use', [pid, ...(target === undefined ? [] : [target])], {
      action: 'use', ...(seconds === undefined ? {} : { seconds: String(seconds) }),
    });
    if (result?.ok === false) throw new StepFailed(result.error ?? `could not use PID ${pid}`);
    return result;
  }

  async throwItem(pid: number, tile: number) {
    if (!Number.isInteger(pid) || pid <= 0 || !Number.isInteger(tile) || tile < 0) throw new StepFailed('throwItem requires a valid item PID and tile');
    const result = await this.send('inventory_use', [pid, tile], { action: 'throw' });
    if (result?.ok === false) throw new StepFailed(result.error ?? `could not throw PID ${pid}`);
    return result;
  }

  async switchHand() { return this.send('key', ['b']); }
  async switchAttackMode() { return this.send('key', ['n']); }

  async unlockDoor(target: { script?: number; pid?: number; name?: string; tile?: number }, attempts = 1) {
    if (!Number.isInteger(attempts) || attempts < 1 || attempts > 10) throw new StepFailed('lockpick attempts must be 1–10');
    const selector = { ...target, kind: 'door', unique: true, reachable: true };
    const door = await this.find(selector);
    const source = await this.observe(1);
    if (!Number.isInteger(door.id) || !Number.isInteger(source.mapIndex) || !Number.isInteger(source.player.elevation)) {
      throw new StepFailed('missing door or map identity');
    }
    const identity = { id: door.id, pid: door.pid, sid: door.sid, mapIndex: source.mapIndex, elevation: source.player.elevation };
    const readDoor = async () => {
      const view = await this.observe();
      const matches = view.objects.filter((o: any) => o.kind === 'door' && o.id === door.id && o.pid === door.pid &&
        o.sid === door.sid && o.tile === door.tile);
      if (this.screen !== 'field' || view.mapIndex !== identity.mapIndex || view.player.elevation !== identity.elevation || matches.length !== 1) {
        throw new StepFailed('lost door identity during lockpick');
      }
      const current = matches[0];
      if (current.jammed === true) throw new StepFailed('door lock is jammed');
      if (current.jammed !== false || typeof current.locked !== 'boolean') throw new StepFailed('unknown door lock state');
      return current;
    };
    if (!(await readDoor()).locked) throw new StepFailed('door was already unlocked');
    for (let attempt = 1; attempt <= attempts; attempt++) {
      await this.skill('lockpick', { id: door.id, tile: door.tile, kind: door.kind });
      await this.send('wait', [2]);
      const current = await readDoor();
      const dispatched = this.said.some(m => m.type === 'event' && m.name === 'script' &&
        m.proc === 'use_skill_on_p_proc' && m.instance === door.id);
      if (this.said.some(m => m.type === 'event' && m.name === 'script_error')) throw new StepFailed('script error during lockpick');
      if (door.sid !== undefined && !dispatched) throw new StepFailed('no confirmed skill dispatch on scripted door');
      if (!current.locked) return { ...identity, beforeLocked: true, afterLocked: false, attempts: attempt, dispatched };
      if (!dispatched) throw new StepFailed('door still locked without confirmed skill dispatch, refusing retry');
    }
    throw new StepFailed('door still locked after ' + attempts + ' lockpick attempts');
  }

  // Opens the skilldex, picks the skill, then clicks the target like a player. Sneak has no target.
  // What it opens next (a loot window for steal, a message for lockpick) is left for the caller.
  async skill(name: Skill, target?: { id?: number; tile: number; kind: string }) {
    if (this.screen !== 'field') throw new StepFailed(`cannot use a skill now, screen is ${this.screen}`);
    // Target on screen first, then the skilldex, so nothing between picking and clicking can fail.
    let at: [number, number] | undefined;
    if (target) {
      const object = await this.find(target);
      if (object.steps === -1) throw new StepFailed(`no way to reach ${object.name} at ${object.tile}`);
      // Move close before opening the skilldex. A target that is behind the
      // player cannot be clicked safely from its center point.
      if (object.steps > 1) {
        await this.walk(object.tile);
        object = await this.find({ id: object.id, tile: object.tile, kind: object.kind });
      }
    }
    await this.send('key', ['s']);
    if (this.screen !== 'skilldex') throw new StepFailed(`the skilldex did not open, screen is ${this.screen}`);
    // The engine's button key codes (501 + position), not points: the skilldex moves with the screen size.
    await this.send('key', [String(501 + Object.keys(SKILLDEX).indexOf(name))]);
    if (!at) return;
    const current = await this.find({ id: target!.id ?? (await this.find(target!)).id, tile: target!.tile, kind: target!.kind });
    at = await this.reveal(current);
    this.clearSaid();
    await this.send('click', [at[0], at[1]]);
  }

  // Ends a conversation that is only waiting for its last "done" option.
  async leave() {
    for (let attempt = 0; attempt < 4 && this.screen === 'dialog'; attempt++) {
      const options: string[] = this.dialog?.options ?? [];
      if (options.length !== 1) throw new StepFailed(`cannot leave, the options are ${JSON.stringify(options)}`);
      await this.choose(1);
    }
    if (this.screen === 'dialog') throw new StepFailed('the dialog does not end');
  }

  async choose(option: string | number) {
    const options: string[] = this.dialog?.options ?? [];
    const index = typeof option === 'number' ? option - 1 : options.findIndex((text) => new RegExp(option, 'i').test(text));
    if (index < 0 || index >= options.length) throw new StepFailed(`no option ${JSON.stringify(option)} among ${JSON.stringify(options)}`);
    this.clearSaid();
    this.dialog = undefined;
    await this.send('key', [String(index + 1)]);
    if (this.screen === 'dialog' && !this.dialog) await this.send('wait', [2]);
  }

  // Plays until combat ends. It advances every opponent turn and ends the player's
  // turn when no attack or movement is available, preserving the game's AP carryover.
  async fight(sturdy: boolean, limits: FightLimits = {}, survivalAid?: SurvivalAid) {
    const maxIdleTurns = Math.max(1, limits.maxIdleTurns ?? FIGHT_LIMITS.maxIdleTurns);
    let playerTurns = 0;
    let stalledTurns = 0;
    let damage = 0;
    const aid = { itemPid: survivalAid?.itemPid ?? 40, healBelowPercent: survivalAid?.healBelowPercent ?? 50, replenishTo: survivalAid?.replenishTo ?? 5 };
    if (survivalAid && (!Number.isSafeInteger(aid.itemPid) || aid.itemPid <= 0 || !Number.isFinite(aid.healBelowPercent) || aid.healBelowPercent <= 0 || aid.healBelowPercent >= 100 || !Number.isSafeInteger(aid.replenishTo) || aid.replenishTo <= 0)) {
      throw new StepFailed('survivalAid requires a positive item PID/count and a health threshold between 0 and 100');
    }
    if (survivalAid && sturdy) throw new StepFailed('choose either sturdy diagnostics or consumable survivalAid, not both');
    const aidProof = survivalAid ? { itemPid: aid.itemPid, thresholdPercent: aid.healBelowPercent, replenishTo: aid.replenishTo, refills: 0, used: 0 } : undefined;
    const giveUp = (reason: string) => new StepFailed(`gave up on the fight after ${playerTurns} player turns: ${reason}`);
    const hostileState = (view: any) => view.objects
      .filter((object: any) => object.kind === 'critter' && object.hostile)
      .map((object: any) => `${object.name}|${object.tile}`)
      .sort()
      .join(';');

    // An aimed hit mode opens the body part window. "04" is key code 4, the torso.
    const pickTorso = async () => {
      if (this.screen === 'combat-called-shot') await this.send('key', ['04']);
    };

    while (this.screen.startsWith('combat')) {
      await pickTorso();
      if (this.screen !== 'combat-player-turn') {
        // Enemy turns can be long. They do not consume the player's-turn budget.
        await this.send('wait', [2]);
        continue;
      }

      if (limits.maxTurns !== undefined && playerTurns >= limits.maxTurns) {
        throw giveUp(`explicit player-turn limit ${limits.maxTurns} reached`);
      }
      let beforeTurn = await this.observe();
      if (limits.maxCombatants !== undefined && beforeTurn.player.combatants > limits.maxCombatants) {
        throw giveUp(`${beforeTurn.player.combatants} combatants, explicit limit ${limits.maxCombatants}`);
      }
      if (limits.maxDamage !== undefined && damage > limits.maxDamage) {
        throw giveUp(`${damage} damage taken, explicit limit ${limits.maxDamage}`);
      }
      if (sturdy) await this.send('setup', [], { json: JSON.stringify({ heal: true }) });
      if (survivalAid) {
        const applied = await this.applySurvivalAid(survivalAid);
        if (applied) {
          if (applied.refilled) aidProof!.refills++;
          aidProof!.used++;
          beforeTurn = await this.observe();
        }
      }

      const eventStart = this.said.length;
      for (let action = 0; action < 32 && this.screen === 'combat-player-turn'; action++) {
        const view = await this.observe();
        // If no action points remain, stop probing actions and yield the turn.
        // The player-turn fallback below sends Space while hostiles remain.
        if ((view.player.ap?.[0] ?? 0) <= 0) break;
        const enemy = view.objects.find((object: any) => object.kind === 'critter' && object.hostile);
        if (!enemy) break;

        await this.cursor(CURSOR.attack);
        const apBefore = view.player.ap[0];
        const tileBeforeAttack = view.player.tile;
        try {
          await this.clickObject(enemy);
        } catch (error) {
          if (!(error instanceof StepFailed)) throw error;
        }
        await pickTorso();
        if (!this.screen.startsWith('combat')) break;
        const afterAttack = await this.observe(1);
        if (afterAttack.player.ap[0] < apBefore || afterAttack.player.tile !== tileBeforeAttack) continue;

        // Keep advancing toward the hostile while movement spends AP. The next
        // loop retries the attack from the new position; the turn ends only
        // when neither an attack attempt nor another step made progress.
        try {
          await this.cursor(CURSOR.walk);
          await this.clickTile(enemy.tile, true).catch(async (error) => {
            const point = await this.send('toward', [enemy.tile]);
            if (!safeMapPoint(point.at)) throw error;
            await this.send('click', [point.at[0], point.at[1]]);
          });
        } catch (error) {
          if (!(error instanceof StepFailed)) throw error;
        }
        const afterMove = await this.observe(1);
        if (afterMove.player.tile === afterAttack.player.tile || afterMove.player.ap[0] >= afterAttack.player.ap[0]) break;
      }

      if (this.screen !== 'combat-player-turn') continue;
      const enemies = (await this.observe()).objects.filter((object: any) => object.hostile);
      // Enter asks to end combat when nobody is hostile; space ends this turn otherwise.
      await this.send('key', [enemies.length === 0 ? 'enter' : 'space']);
      if (enemies.length === 0 && this.screen === 'combat-player-turn') await this.send('key', ['space']);

      // Keep advancing the opposing side until the player gets another turn or combat ends.
      while (this.screen.startsWith('combat') && this.screen !== 'combat-player-turn') {
        await this.send('wait', [2]);
      }

      const turnEvents = this.said.slice(eventStart);
      const afterTurn = this.screen.startsWith('combat') ? await this.observe() : undefined;
      const madeDamage = turnEvents.some((message: any) => message.type === 'event' && message.name === 'attack' && message.hit && message.damage > 0);
      const fled = turnEvents.some((message: any) => message.type === 'event' && message.name === 'flee');
      const targetStateChanged = afterTurn ? hostileState(beforeTurn) !== hostileState(afterTurn) : true;
      const playerMoved = afterTurn ? afterTurn.player.tile !== beforeTurn.player.tile : true;
      if (madeDamage || fled || targetStateChanged || playerMoved) stalledTurns = 0;
      else stalledTurns++;

      for (const text of turnEvents.filter((message) => message.type === 'monitor').map((message) => message.text)) {
        damage += Number(text.match(/^You (?:were (?:critically )?hit|suffer) (?:for )?(\d+)/)?.[1] ?? 0);
      }
      playerTurns++;
      if (limits.maxDamage !== undefined && damage > limits.maxDamage) {
        throw giveUp(`${damage} damage taken, explicit limit ${limits.maxDamage}`);
      }
      if (this.screen.startsWith('combat') && stalledTurns >= maxIdleTurns) {
        throw giveUp(`no hit, movement, flee, or target-state change for ${stalledTurns} consecutive player turns`);
      }
    }
    // Some clicks above tolerate failure, death must still come through.
    if (this.died) throw new StepFailed('the player died');
    return aidProof ? { turns: playerTurns, survivalAid: aidProof } : playerTurns;
  }
}

// skill_defs.h order. SKILL_SMALL_GUNS is 0.
const SKILL_ID: Record<string, number> = {
  small_guns: 0,
  big_guns: 1,
  energy_weapons: 2,
  unarmed: 3,
  melee_weapons: 4,
  throwing: 5,
  first_aid: 6,
  doctor: 7,
  sneak: 8,
  lockpick: 9,
  steal: 10,
  traps: 11,
  science: 12,
  repair: 13,
  speech: 14,
  barter: 15,
  gambling: 16,
  outdoorsman: 17,
};

// perk_defs.h. Excluded from random and from a perk list.
const PERK_TAG = 51;
const PERK_MUTATE = 52;

export type SkillSpend = { name: string; until?: number };
export type Leveling =
  | 'ignore'
  | {
      skills?: SkillSpend[];
      perks?: 'random' | 'skip' | number[];
      seed?: number;
    };

const DEFAULT_SKILLS: SkillSpend[] = [
  { name: 'speech', until: 120 },
  { name: 'science', until: 100 },
  { name: 'repair' },
];

export type TakenPerk = { id: number; before: number; after: number };

type ResolvedLevel = { skills: SkillSpend[]; perks: 'random' | 'skip' | number[]; seed: number };

function roll(seed: number) {
  let state = seed >>> 0;
  state = (state + 0x6d2b79f5) >>> 0;
  let value = state;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
}

function policyOf(leveling: Leveling | undefined, seed?: number): 'ignore' | ResolvedLevel {
  if (leveling === 'ignore') return 'ignore';
  const body = leveling ?? {};
  return {
    skills: body.skills?.length ? body.skills : DEFAULT_SKILLS,
    perks: body.perks ?? 'random',
    seed: body.seed ?? seed ?? 1,
  };
}

export async function skillValue(player: Player, name: string) {
  const id = SKILL_ID[name];
  if (id === undefined) throw new StepFailed(`unknown skill "${name}"`);
  const reply = await player.send('skill', [id]);
  if (!reply.ok) throw new StepFailed(`could not read ${name}`);
  return reply.value as number;
}

async function editorView(player: Player) {
  const view = await player.send('editor');
  if (!view?.ok) throw new StepFailed('editor was read outside the game');
  return view;
}

// Escape on the perk list only skips that perk. A second Escape restores the character.
async function cancelLevel(player: Player) {
  const view = await editorView(player);
  await player.send('key', ['esc']);
  if (view.perkDialog) await player.send('key', ['esc']);
  if (player.screen !== 'field') await player.send('reach', ['field']);
}

async function highlightPerk(player: Player, perk: number) {
  for (let step = 0; step < 60; step++) {
    const view = await editorView(player);
    if (!view.perkDialog) throw new StepFailed('perk list closed before the choice');
    if (view.current === perk) return;
    const options: number[] = view.options ?? [];
    const at = options.indexOf(view.current);
    const want = options.indexOf(perk);
    if (want < 0) throw new StepFailed(`perk ${perk} left the list`);
    await player.send('key', [want < at ? 'up' : 'down']);
  }
  throw new StepFailed(`could not highlight perk ${perk}`);
}

async function spendSkills(player: Player, skills: SkillSpend[]) {
  const values = new Map<string, number>();
  for (const skill of skills) values.set(skill.name, await skillValue(player, skill.name));
  let unspent = (await editorView(player)).unspent as number;
  for (let guard = 0; unspent > 0 && guard < 200; guard++) {
    let spent = false;
    const trySkill = async (skill: SkillSpend, ignoreUntil: boolean) => {
      const current = values.get(skill.name) ?? 0;
      if (!ignoreUntil && skill.until !== undefined && current >= skill.until) return false;
      const reply = await player.send('skill_add', [SKILL_ID[skill.name]]);
      if (reply.ok) {
        values.set(skill.name, reply.value);
        unspent = reply.unspent;
        return true;
      }
      if (reply.code !== -3 && reply.code !== -4) throw new StepFailed(`skill_add ${skill.name} returned ${reply.code}`);
      return false;
    };
    for (const skill of skills) {
      if (SKILL_ID[skill.name] === undefined) throw new StepFailed(`unknown skill "${skill.name}"`);
      if (await trySkill(skill, false)) {
        spent = true;
        break;
      }
    }
    if (!spent) {
      for (const skill of skills) {
        if (await trySkill(skill, true)) {
          spent = true;
          break;
        }
      }
    }
    if (!spent) break;
  }
  if (unspent !== 0) {
    await cancelLevel(player);
    throw new StepFailed(`left ${unspent} skill points unspent`);
  }
}

// Spend a pending level-up before the next field action. "ignore" does not press c.
export async function spendOfferedLevel(player: Player, leveling?: Leveling, seed?: number): Promise<{ taken: TakenPerk[]; levelUp?: boolean; ignored?: boolean; skipped?: string }> {
  const policy = policyOf(leveling, seed);
  if (policy === 'ignore') return { ignored: true, taken: [] };
  if (player.screen !== 'field') return { skipped: player.screen, taken: [] };
  const pending = await editorView(player);
  if (!pending.levelUp) return { levelUp: false, taken: [] };
  if (pending.perkDialog) throw new StepFailed('perk dialog is open on the field');

  await player.send('key', ['c']);
  await player.send('reach', ['character-editor']);
  const taken: TakenPerk[] = [];
  try {
    let view = await editorView(player);
    if (view.creation) throw new StepFailed('character creation is not a level-up');
    let dialogs = 0;
    let nextSeed = policy.seed;
    while (view.perkDialog) {
      if (++dialogs > 8) throw new StepFailed('perk dialog did not close');
      const options: number[] = view.options ?? [];
      const usable = options.filter((id) => id !== PERK_TAG && id !== PERK_MUTATE);
      if (policy.perks === 'skip') {
        await player.send('key', ['esc']);
        view = await editorView(player);
        continue;
      }
      if (!usable.length) {
        await cancelLevel(player);
        throw new StepFailed('only Tag or Mutate were offered');
      }
      let perk: number;
      if (policy.perks === 'random') {
        perk = usable[Math.floor(roll(nextSeed) * usable.length)];
        nextSeed = (nextSeed + 1) >>> 0;
      } else {
        const listed = policy.perks.filter((id) => id !== PERK_TAG && id !== PERK_MUTATE);
        const found = listed.find((id) => usable.includes(id));
        if (found === undefined) {
          await cancelLevel(player);
          throw new StepFailed(`none of the listed perks are offered (${options.join(', ')})`);
        }
        perk = found;
      }
      await highlightPerk(player, perk);
      const before = Number((await player.send('perk', [perk])).rank ?? 0);
      await player.send('key', ['enter']);
      await player.send('note', [], { json: JSON.stringify({ levelUp: { perk } }) });
      view = await editorView(player);
      taken.push({ id: perk, before, after: before });
    }
    await spendSkills(player, policy.skills);
    await player.send('key', ['d']);
    await player.send('reach', ['field']);
    const after = await editorView(player);
    if (after.unspent !== 0 || after.open) throw new StepFailed(`level-up did not finish: unspent ${after.unspent}, screen ${player.screen}`);
    for (const perk of taken) perk.after = Number((await player.send('perk', [perk.id])).rank ?? perk.before);
    return { levelUp: true, taken };
  } catch (error) {
    if (player.screen === 'character-editor') await cancelLevel(player).catch(() => {});
    throw error;
  }
}
