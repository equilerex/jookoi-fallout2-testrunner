// Phase 4 pass-check test suite: compiled branch offset correlation, script instance
// disambiguation, delayed timer effects across save/load, dropped/unsupported -> unknown,
// and traced vs untraced control run equivalence.
// Run: node --test tools/route/phase4.test.ts

import assert from 'node:assert/strict';
import test from 'node:test';
import { adaptGraph, type RawGraph } from './adapter.ts';
import { indexObjectives } from './objectives.ts';
import { ROUTE_SCHEMA_VERSION } from './schema.ts';
import {
  compareControlRuns,
  computeStateDelta,
  correlateBranchTrace,
  instanceLocalKey,
  verifyDelayedEffectAcrossSaveLoad,
  type StateSnapshot,
} from './trace.ts';

function makePhase4Graph(): RawGraph {
  return {
    project: 'synthetic-enrichment',
    engine: 'ce',
    nodes: [
      { id: 'map:outpost', kind: 'map', label: 'Outpost' },
      { id: 'variable:60', kind: 'variable', label: 'GVAR_ALARM_TIMER', props: { number: 60, initial: 0 } },
      {
        id: 'script:guard_npc',
        kind: 'script',
        label: 'guard_npc',
        props: {
          procedures: {
            talk_p_proc: {
              effects: [
                {
                  do: 'add_timer_event',
                  args: ['self_obj', '10', '7'],
                  offset: 0x01a4,
                  branchOffset: 0x0190,
                  when: ['local_var(0) == 1'],
                },
              ],
            },
            timed_event_p_proc: {
              effects: [
                {
                  do: 'set_global_var',
                  args: ['GVAR_ALARM_TIMER', '1'],
                  offset: 0x0240,
                },
              ],
            },
          },
        },
      },
    ],
    edges: [{ from: 'map:outpost', to: 'script:guard_npc', relation: 'has script' }],
  };
}

test('Pass check Phase 4: matches live branch to compiled offset and treats dropped trace as unknown', () => {
  const adapted = adaptGraph(makePhase4Graph(), { graphPath: 'enrich.json' });
  indexObjectives(adapted);

  // Live branch event at compiled offset 0x01a4 matches the add_timer_event outcome.
  const matched = correlateBranchTrace(adapted.index, {
    actionId: 'act:script:guard_npc:talk_p_proc',
    scriptId: 'script:guard_npc',
    instanceId: 'inst_101',
    procedure: 'talk_p_proc',
    offset: 0x01a4,
    taken: true,
    guardOperands: { 'local:script:guard_npc@inst_101:0': 1 },
  });
  assert.equal(matched.matched, true);
  assert.equal(matched.status, 'matched');
  assert.equal(matched.actionId, 'act:script:guard_npc:talk_p_proc');
  assert.ok(matched.outcomeId);

  // Dropped trace events must report status 'unknown' (never silently accepted).
  const dropped = correlateBranchTrace(adapted.index, {
    actionId: 'act:script:guard_npc:talk_p_proc',
    scriptId: 'script:guard_npc',
    instanceId: 'inst_101',
    procedure: 'talk_p_proc',
    offset: 0x01a4,
    taken: true,
    dropped: 3,
  });
  assert.equal(dropped.matched, false);
  assert.equal(dropped.status, 'unknown');
  assert.match(dropped.reason ?? '', /dropped/);
});

test('Pass check Phase 4: distinguishes two instances of one script and reports dropped/unsupported entries as unknown', () => {
  const guardA = instanceLocalKey('script:guard_npc', 'inst_101', 0);
  const guardB = instanceLocalKey('script:guard_npc', 'inst_202', 0);
  assert.notEqual(guardA, guardB);

  const before: StateSnapshot = {
    version: ROUTE_SCHEMA_VERSION,
    revision: 1,
    mapId: 'map:outpost',
    mapGeneration: 1,
    saveLineage: 'root',
    gameTime: 1000,
    mode: 'field',
    entries: {
      [guardA]: { key: guardA, status: 'ok', value: 0, instanceId: 'inst_101' },
      [guardB]: { key: guardB, status: 'ok', value: 0, instanceId: 'inst_202' },
      'global:60': { key: 'global:60', status: 'ok', value: 0 },
    },
    pendingTimers: [],
    droppedEvents: 0,
  };

  const after: StateSnapshot = {
    version: ROUTE_SCHEMA_VERSION,
    revision: 2,
    mapId: 'map:outpost',
    mapGeneration: 1,
    saveLineage: 'root',
    gameTime: 1010,
    mode: 'field',
    entries: {
      // Only guardA's local_var(0) changed to 1; guardB stayed 0!
      [guardA]: { key: guardA, status: 'ok', value: 1, instanceId: 'inst_101' },
      [guardB]: { key: guardB, status: 'ok', value: 0, instanceId: 'inst_202' },
      'global:60': { key: 'global:60', status: 'ok', value: 0 },
      'map:unloaded_map:2': { key: 'map:unloaded_map:2', status: 'unsupported', detail: 'unloaded map not initialized' },
      'local:script:guard_npc@inst_101:5': { key: 'local:script:guard_npc@inst_101:5', status: 'dropped', detail: 'ring buffer overflow' },
    },
    pendingTimers: [],
    droppedEvents: 1,
  };

  const delta = computeStateDelta(before, after);
  assert.deepEqual(delta.changed[guardA], { before: 0, after: 1 });
  assert.equal(delta.changed[guardB], undefined, 'second script instance must remain unchanged and distinct');
  assert.equal(delta.unknownOrDropped.length, 2);
  assert.ok(delta.unknownOrDropped.some((u) => u.key === 'map:unloaded_map:2' && u.status === 'unsupported'));
  assert.ok(delta.unknownOrDropped.some((u) => u.key === 'local:script:guard_npc@inst_101:5' && u.status === 'dropped'));
});

test('Pass check Phase 4: observes delayed timer effect across save/load and verifies traced vs untraced control runs', () => {
  const beforeSave: StateSnapshot = {
    version: ROUTE_SCHEMA_VERSION,
    revision: 10,
    mapId: 'map:outpost',
    mapGeneration: 1,
    saveLineage: 'save-slot-1',
    gameTime: 2000,
    mode: 'field',
    entries: { 'global:60': { key: 'global:60', status: 'ok', value: 0 } },
    pendingTimers: [
      { timerId: 'tmr:7', scriptId: 'script:guard_npc', instanceId: 'inst_101', param: 7, fireAtGameTime: 2100 },
    ],
    droppedEvents: 0,
  };

  const afterLoad: StateSnapshot = {
    ...beforeSave,
    revision: 11,
    saveLineage: 'save-slot-1->loaded',
  };

  const afterFire: StateSnapshot = {
    version: ROUTE_SCHEMA_VERSION,
    revision: 12,
    mapId: 'map:outpost',
    mapGeneration: 1,
    saveLineage: 'save-slot-1->loaded',
    gameTime: 2110,
    mode: 'field',
    entries: { 'global:60': { key: 'global:60', status: 'ok', value: 1 } },
    pendingTimers: [],
    droppedEvents: 0,
  };

  const obs = verifyDelayedEffectAcrossSaveLoad(beforeSave, afterLoad, afterFire, 'tmr:7', 'global:60', 1);
  assert.equal(obs.survivedSaveLoad, true);
  assert.equal(obs.fired, true);
  assert.equal(obs.status, 'verified');
  assert.equal(obs.appliedFacts['global:60'], 1);

  // Compare traced vs untraced control runs (identical RNG, gameTimeDelta, finalState, outcomeStatus).
  const eq = compareControlRuns(
    { rngSequence: [14, 88, 3, 51], gameTimeDelta: 110, finalState: { 'global:60': 1 }, outcomeStatus: 'replayed' },
    { rngSequence: [14, 88, 3, 51], gameTimeDelta: 110, finalState: { 'global:60': 1 }, outcomeStatus: 'replayed' },
  );
  assert.equal(eq.equivalent, true);
  assert.equal(eq.differences.length, 0);

  // Perturbed RNG or gameTime is immediately caught.
  const perturbed = compareControlRuns(
    { rngSequence: [14, 89, 3, 51], gameTimeDelta: 115, finalState: { 'global:60': 1 }, outcomeStatus: 'replayed' },
    { rngSequence: [14, 88, 3, 51], gameTimeDelta: 110, finalState: { 'global:60': 1 }, outcomeStatus: 'replayed' },
  );
  assert.equal(perturbed.equivalent, false);
  assert.equal(perturbed.differences.length, 2);
});
