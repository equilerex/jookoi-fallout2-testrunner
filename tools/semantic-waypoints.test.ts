import assert from 'node:assert/strict';
import test from 'node:test';
import { Player } from './play.ts';
import { runSpec } from './spec.ts';

test('container transfer needs a known baseline and the exact inventory gain', async () => {
  for (const mode of ['gain', 'combat', 'unknown', 'unchanged', 'ambiguous']) {
    let screen = 'field';
    let took = false;
    let opened = 0;
    const success = mode === 'gain' || mode === 'combat';
    const container = { kind: 'container', id: 8, pid: 7, steps: 1, tile: 11, at: [100, 100] };
    const player = new Player(async (command, args) => {
      if (command === 'click') { opened++; screen = 'loot'; }
      if (command === 'key' && args?.[0] === 'a') took = true;
      if (command === 'key' && args?.[0] === 'esc') screen = mode === 'combat' ? 'combat-player-turn' : 'field';
      const result = command === 'raw' ? { entries: { 'item:dude:63': {
        status: mode === 'unknown' ? 'unsupported' : 'ok', value: took && success ? 3 : 2,
      } } } : { player: { cursor: 1 }, objects: mode === 'ambiguous' ? [container, { ...container, id: 9 }] : [container] };
      return { result, ok: true, screen, feed: [] };
    });
    const action = player.lootContainer({ pid: 7 }, 63, 1, async () => {
      assert.equal(mode, 'combat');
      screen = 'field';
      await player.observe();
    });
    if (success) assert.deepEqual(await action, { containerId: 8, containerPid: 7, item: 63, before: 2, after: 3 });
    else await assert.rejects(action, /inventory count|expected gain|ambiguous/);
    assert.equal(took, success || mode === 'unchanged');
    assert.equal(opened, took ? 1 : 0);
  }
});

test('lockpick retries only a confirmed failure on the same unjammed door', async () => {
  for (const mode of ['retry', 'jam', 'missing', 'replacement', 'already', 'exhausted']) {
    let clicks = 0;
    const player = new Player(async (command, args) => {
      if (command === 'click') clicks++;
      const door = {
        kind: 'door', pid: 44, sid: 79, tile: 90, id: clicks && mode === 'replacement' ? 8 : 7,
        locked: mode !== 'already' && !(mode === 'retry' && clicks === 2),
        jammed: mode === 'jam' && clicks > 0, steps: 1, at: [120, 120],
      };
      return {
        ok: true, screen: command === 'key' && args?.[0] === 's' ? 'skilldex' : 'field',
        result: { mapIndex: 50, player: { elevation: 1, cursor: 0 }, objects: [door, { ...door, id: 15, sid: 81 }] },
        feed: command === 'click' ? [{ type: 'event', name: 'script', proc: 'use_skill_on_p_proc', instance: mode === 'missing' ? 15 : 7 }] : [],
      };
    });
    const action = player.unlockDoor({ script: 79 }, 2);
    if (mode === 'retry') assert.equal((await action).attempts, 2);
    else await assert.rejects(action, /jammed|dispatch|identity|already unlocked|still locked/);
    assert.equal(clicks, mode === 'already' ? 0 : ['retry', 'exhausted'].includes(mode) ? 2 : 1);
  }
});

test('door proof requires a reachable closed door and rejects a replacement on the same tile', async () => {
  for (const replace of [false, true]) {
    let clicked = false;
    const report = await runSpec(async (command) => {
      if (command === 'click') clicked = true;
      const door = { kind: 'door', pid: 22, id: clicked && replace ? 4 : 3, open: clicked, tile: 110, steps: 1, at: [100, 100] };
      return { ok: true, screen: 'field', feed: [], result: command === 'observe' ? {
        mapIndex: 91, player: { elevation: 1, cursor: 1, tile: 111 },
        objects: [{ ...door, id: 2, tile: 130, steps: -1 }, { kind: 'scenery', tile: 110 }, door],
      } : {} };
    }, { name: 'door', start: {}, leveling: 'ignore', steps: [
      { do: 'use', pid: 22, kind: 'door', reachable: true, beforeOpen: false, expect: { open: true } },
    ] }, async () => '');
    assert.equal(clicked, true);
    assert.equal(report.passed, !replace);
    if (replace) assert.match((report.steps[0] as any).reason, /identity changed/);
    else assert.deepEqual((report.steps[0] as any).proof, { id: 3, pid: 22, mapIndex: 91, elevation: 1, beforeOpen: false, afterOpen: true });
  }
});

test('semantic walk re-resolves a moving target between path segments', async () => {
  let playerTile = 10;
  let targetTile = 30;
  let targetMoves = true;
  let pointTile = 0;
  const clickedTiles: number[] = [];
  const ask: any = async (command: string, values: any[] = []) => {
    let result: any;
    if (command === 'observe') {
      result = {
        map: 'test.map',
        player: { tile: playerTile, cursor: 0 },
        objects: [{ kind: 'critter', name: 'Patrol', tile: targetTile, steps: targetTile - playerTile }],
      };
    } else if (command === 'point') {
      pointTile = Number(values[0]);
      result = { tile: pointTile, at: [100, 100] };
    } else if (command === 'click') {
      clickedTiles.push(pointTile);
      playerTile = pointTile - 1;
      if (targetMoves) {
        targetTile++;
        targetMoves = false;
      }
      result = { tile: playerTile };
    } else {
      result = {};
    }
    return { ok: true, result, feed: [], screen: 'field' };
  };
  const player = new Player(ask);

  const reached = await player.walkTo({ name: 'Patrol', kind: 'critter' });

  assert.equal(reached, 31);
  assert.deepEqual(clickedTiles, [30, 31]);
});

test('semantic walk refuses duplicate live names before moving', async () => {
  let clicks = 0;
  const ask: any = async (command: string) => ({
    ok: true,
    result: command === 'observe' ? {
      map: 'test.map', player: { tile: 10, cursor: 0 },
      objects: [
        { kind: 'critter', name: 'Guard', tile: 30, steps: 20 },
        { kind: 'critter', name: 'Guard', tile: 31, steps: 21 },
      ],
    } : (command === 'click' ? (clicks++, {}) : {}),
    feed: [], screen: 'field',
  });
  const player = new Player(ask);

  await assert.rejects(player.walkTo({ name: 'Guard', kind: 'critter' }), /semantic target is ambiguous/);
  assert.equal(clicks, 0);
});

