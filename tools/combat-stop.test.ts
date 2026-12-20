import assert from 'node:assert/strict';
import test from 'node:test';
import { settleCombatBeforeStop } from './combat-stop.ts';

test('stop preflight leaves field sessions alone', async () => {
  let fights = 0;
  await settleCombatBeforeStop({ screen: 'field', manual: false }, async () => { fights++; });
  assert.equal(fights, 0);
});

test('stop preflight settles active combat before allowing closure', async () => {
  let fights = 0;
  await settleCombatBeforeStop({ screen: 'combat-player-turn', manual: false }, async () => { fights++; });
  assert.equal(fights, 1);
});

test('stop preflight refuses to drive combat in manual control', async () => {
  let fights = 0;
  await assert.rejects(
    settleCombatBeforeStop({ screen: 'combat-opponent-turn', manual: true }, async () => { fights++; }),
    /finish it first or pass --force yes/,
  );
  assert.equal(fights, 0);
});
