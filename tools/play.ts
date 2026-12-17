// What a player does, built from single commands: find, click, check, fight.
// Used by specs (spec.ts) and the area sweep (sweep.ts).

export type Message = { type: string; [field: string]: any };
export type Answer = { ok: boolean; result?: any; error?: string; feed: Message[]; screen: string };
export type Ask = (command: string, values?: (string | number)[], options?: Record<string, string>) => Promise<Answer>;

export const CURSOR = { walk: 0, pointer: 1, attack: 2 } as const;
// Skilldex buttons (key s), x is the same for all. Read from a screenshot of the skilldex.
export const SKILLDEX = { sneak: 125, lockpick: 160, steal: 197, traps: 233, firstaid: 269, doctor: 305, science: 341, repair: 377 } as const;
export type Skill = keyof typeof SKILLDEX;
const safeMapPoint = (point: [number, number] | undefined) => !!point && point[0] >= 16 && point[0] <= 944 && point[1] >= 16 && point[1] <= 430;
export const refusal = /cannot get there|can't get there|can not get there|out of range|not enough action points|is locked|does not work|doesn't work|you can't|you cannot/i;

export class StepFailed extends Error {}

export const FIGHT_LIMITS = { maxTurns: 15, maxCombatants: 6, maxDamage: 200, maxIdleTurns: 3 };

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

  async find(target: { who?: string; name?: string; tile?: number; kind?: string; script?: number }) {
    const tiles = target.script === undefined ? undefined : await this.scriptTiles(target.script);
    if (tiles && !tiles.length) throw new StepFailed(`nobody on this map runs script ${target.script}`);
    const view = await this.observe();
    const found = view.objects.find(
      (object: any) =>
        (tiles === undefined || tiles.includes(object.tile)) &&
        (target.tile === undefined || object.tile === target.tile) &&
        (target.kind === undefined || object.kind === target.kind) &&
        ((target.who ?? target.name) === undefined || object.name === (target.who ?? target.name)),
    );
    if (!found) throw new StepFailed(`not found nearby: ${JSON.stringify(target)}`);
    return found;
  }

  // Scrolls to it when it is off screen, and walks closer when the view will
  // not scroll that far, like a player would.
  // Gets a thing onto the screen (scrolls, walks closer) and says where to click it.
  async reveal(object: any) {
    const look = async () => (await this.find({ tile: object.tile, kind: object.kind })).at;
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
    for (let hop = 0; hop < 8 && !at && !this.screen.startsWith('combat'); hop++) {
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
    for (let hop = 0; hop < 8 && point.tile !== -1 && !point.at && !this.screen.startsWith('combat'); hop++) {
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

  async act(target: { who?: string; name?: string; tile?: number; kind?: string; script?: number }) {
    let object = await this.find(target);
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

  // Walks onto the exit grid that leads to a map, or to the world map.
  async exit(to: string) {
    const way = (await this.observe()).objects.find((object: any) => object.kind === 'exit' && object.to === to);
    if (!way || way.steps === -1) throw new StepFailed(`no way to an exit to ${to}`);
    await this.walk(way.tile);
    await this.send('wait', [3]);
    const view = await this.observe(1);
    const arrived = to === 'world map' ? view.screen === 'worldmap' : view.map === to;
    if (!arrived) throw new StepFailed(`did not leave for ${to}, still on ${view.map ?? view.screen}`);
  }

  // On the world map: walk to a known town and go in.
  async travel(to: string) {
    const look = async () => {
      const view = await this.observe(1);
      if (view.screen !== 'worldmap') throw new StepFailed(`left the world map on the way to ${to} (screen ${view.screen}), likely an encounter`);
      return view;
    };
    let view = await look();
    const area = view.areas.find((candidate: any) => candidate.name === to);
    if (!area?.at) throw new StepFailed(`${to} is not ${area ? 'in view' : 'a known place'}, known: ${view.areas.map((known: any) => known.name).join(', ')}`);
    await this.send('click', [area.at[0], area.at[1]]);
    for (let waited = 0; waited < 60; waited++) {
      view = await look();
      if (!view.party.walking) break;
      await this.send('wait', [1]);
    }
    if (view.party.walking || !view.party.at) throw new StepFailed(`did not arrive at ${to}`);
    // Click where the party stands to go in, then take the first entrance of a town map.
    await this.send('click', [view.party.at[0], view.party.at[1]]);
    await this.send('wait', [3]);
    if (this.screen === 'worldmap') await this.send('key', ['1']);
    await this.send('wait', [3]);
    if (this.screen !== 'field') throw new StepFailed(`did not get into ${to}, screen is ${this.screen}`);
  }

  // Opens the skilldex, picks the skill, then clicks the target like a player. Sneak has no target.
  // What it opens next (a loot window for steal, a message for lockpick) is left for the caller.
  async skill(name: Skill, target?: { tile: number; kind: string }) {
    if (this.screen !== 'field') throw new StepFailed(`cannot use a skill now, screen is ${this.screen}`);
    // Target on screen first, then the skilldex, so nothing between picking and clicking can fail.
    let at: [number, number] | undefined;
    if (target) {
      const object = await this.find({ tile: target.tile, kind: target.kind });
      if (object.steps === -1) throw new StepFailed(`no way to reach ${object.name} at ${object.tile}`);
      at = await this.reveal(object);
    }
    await this.send('key', ['s']);
    if (this.screen !== 'skilldex') throw new StepFailed(`the skilldex did not open, screen is ${this.screen}`);
    await this.send('click', [750, SKILLDEX[name]]);
    if (!at) return;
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

  // Plays turns until combat ends. Attacks the nearest hostile, walks up when out of range.
  // Gives up on fights that are not worth testing, such as a whole town against the player.
  async fight(sturdy: boolean, limits: Partial<typeof FIGHT_LIMITS> = {}) {
    const { maxTurns, maxCombatants, maxDamage, maxIdleTurns } = { ...FIGHT_LIMITS, ...limits };
    let turns = 0;
    let idle = 0;
    let damage = 0;
    const giveUp = (reason: string) => new StepFailed(`gave up on the fight after ${turns} turns: ${reason}`);
    for (; this.screen.startsWith('combat'); turns++) {
      if (turns >= maxTurns) throw giveUp(`combat not over after ${maxTurns} turns`);
      const { combatants } = (await this.observe(1)).player;
      if (combatants > maxCombatants) throw giveUp(`${combatants} combatants, limit ${maxCombatants}`);
      if (damage > maxDamage) throw giveUp(`${damage} damage taken, limit ${maxDamage}`);
      if (idle >= maxIdleTurns) throw giveUp(`${idle} turns without an attack or a step`);
      if (this.screen !== 'combat-player-turn') {
        await this.send('wait', [2]);
        continue;
      }
      if (sturdy) await this.send('setup', [], { json: JSON.stringify({ heal: true }) });

      let walked = false;
      let acted = false;
      const before = this.said.length;
      for (let action = 0; action < 8 && this.screen === 'combat-player-turn'; action++) {
        const view = await this.observe();
        const enemy = view.objects.find((object: any) => object.kind === 'critter' && object.hostile);
        if (!enemy) break;

        await this.cursor(CURSOR.attack);
        const apBefore = view.player.ap[0];
        try {
          await this.clickObject(enemy);
        } catch (error) {
          if (!(error instanceof StepFailed)) throw error;
        }
        if (!this.screen.startsWith('combat')) break;
        const ap = (await this.observe(1)).player.ap[0];
        if (ap < apBefore) {
          acted = true;
          continue;
        }

        // The attack did not happen. Close in once, then give the turn away.
        if (walked) break;
        walked = true;
        try {
          await this.cursor(CURSOR.walk);
          const at = (await this.observe(1)).player.tile;
          // Next to the enemy if that can be shown, otherwise part of the way.
          await this.clickTile(enemy.tile, true).catch(async (error) => {
            const point = await this.send('toward', [enemy.tile]);
          if (!safeMapPoint(point.at)) throw error;
            await this.send('click', [point.at[0], point.at[1]]);
          });
          if ((await this.observe(1)).player.tile !== at) acted = true;
        } catch (error) {
          if (!(error instanceof StepFailed)) throw error;
          break;
        }
      }

      idle = acted ? 0 : idle + 1;
      if (this.screen !== 'combat-player-turn') continue;
      const enemies = (await this.observe()).objects.filter((object: any) => object.hostile);
      // Return asks to end combat, the game allows it once nobody is after the player.
      await this.send('key', [enemies.length === 0 ? 'enter' : 'space']);
      if (enemies.length === 0 && this.screen === 'combat-player-turn') await this.send('key', ['space']);
      await this.send('wait', [2]);
      for (const text of this.said.slice(before).filter((message) => message.type === 'monitor').map((message) => message.text)) {
        damage += Number(text.match(/^You (?:were (?:critically )?hit|suffer) (?:for )?(\d+)/)?.[1] ?? 0);
      }
    }
    // Some clicks above tolerate failure, death must still come through.
    if (this.died) throw new StepFailed('the player died');
    return turns;
  }
}
