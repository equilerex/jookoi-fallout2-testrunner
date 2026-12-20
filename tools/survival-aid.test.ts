import test from 'node:test';
import assert from 'node:assert/strict';
import { Player } from './play.ts';

for (const [initial, canPay, uses] of [
  ['field', false, true],
  ['combat-player-turn', true, true],
  ['combat-player-turn', false, false],
  ['combat-enemy-turn', true, false],
] as const) {
  test('Stimpak on ' + initial + ' with inventory access ' + canPay, async () => {
    let screen: string = initial;
    let used = false;
    const keys: string[] = [];
    const player = new Player(async (cmd, args, opts) => {
      let result;
      if (cmd === 'observe') result = { player: { hp: [used ? 19 : 9, 27] } };
      if (cmd === 'raw') result = { entries: { 'item:dude:40': { status: 'ok', value: used ? 4 : 5 } } };
      if (cmd === 'key') {
        keys.push(String(args![0]));
        if (canPay) screen = args![0] === 'i' ? 'inventory' : initial;
      }
      if (cmd === 'setup') {
        assert.match(opts!.json, /use_obj_on_obj/);
        assert.equal(screen, initial);
        used = true;
      }
      return { ok: true, screen, feed: [], result };
    });
    player.screen = initial;
    const proof = await player.applySurvivalAid({ itemPid: 40, healBelowPercent: 50, replenishTo: 5 });
    assert.equal(Boolean(proof), uses);
    assert.deepEqual(keys, initial === 'combat-player-turn' ? canPay ? ['i', 'esc'] : ['i'] : []);
  });
}
