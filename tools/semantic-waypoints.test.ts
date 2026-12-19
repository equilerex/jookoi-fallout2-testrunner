import assert from 'node:assert/strict';
import test from 'node:test';
import { Player } from './play.ts';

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

