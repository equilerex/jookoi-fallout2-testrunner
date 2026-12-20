// Phase 7 pass-check test suite: preparation detour discovery & cost recalculation,
// unassisted fight survival & verification, permanent failure stopping retries,
// and visible missing estimates.
// Run: node --test tools/route/phase7.test.ts

import assert from 'node:assert/strict';
import test from 'node:test';
import { adaptGraph, type RawGraph } from './adapter.ts';
import type { CeCapabilities, CeExecutionResult, CeReadResult, CeSession, ExecutableAction } from './ce-control.ts';
import { runLiveLoop } from './loop.ts';
import { indexObjectives } from './objectives.ts';
import type { ActionRecord } from './schema.ts';
import { assessReadiness, decideChanceRetry, planPreparationDetour } from './survival.ts';

function makeSurvivalGraph(): RawGraph {
  const actions: ActionRecord[] = [
    {
      id: 'act:clinic_heal',
      verb: 'use',
      targetSelector: 'clinic:autodoc',
      trigger: 'use_p_proc',
      precondition: {
        kind: 'cmp',
        op: 'gte',
        left: { kind: 'fact', key: 'caps:dude', scope: 'caps' },
        right: { kind: 'literal', value: 50 },
      },
      outcomes: [
        {
          id: 'out:heal_full',
          guard: { kind: 'const', value: true },
          changes: [
            { factKey: 'caps:dude', op: 'delta', delta: -50 },
            { factKey: 'stat:dude:hp', op: 'set', value: 45 },
          ],
          outcomeClass: 'success',
          evidenceIds: ['ev:clinic'],
        },
      ],
      estimatedCost: 4,
      dependencies: ['map:town'],
      evidenceIds: ['ev:clinic'],
    },
    {
      id: 'act:resupply_ammo',
      verb: 'use',
      targetSelector: 'vendor:ammo_crate',
      trigger: 'use_p_proc',
      precondition: {
        kind: 'cmp',
        op: 'gte',
        left: { kind: 'fact', key: 'caps:dude', scope: 'caps' },
        right: { kind: 'literal', value: 30 },
      },
      outcomes: [
        {
          id: 'out:buy_ammo',
          guard: { kind: 'const', value: true },
          changes: [
            { factKey: 'caps:dude', op: 'delta', delta: -30 },
            { factKey: 'item:dude:ammo', op: 'delta', delta: 24 },
          ],
          outcomeClass: 'success',
          evidenceIds: ['ev:ammo'],
        },
      ],
      estimatedCost: 3,
      dependencies: ['map:town'],
      evidenceIds: ['ev:ammo'],
    },
    {
      id: 'act:unassisted_raider_fight',
      verb: 'fight',
      targetSelector: 'encounter:raider_camp',
      trigger: 'combat_p_proc',
      precondition: {
        kind: 'all',
        items: [
          {
            kind: 'cmp',
            op: 'gte',
            left: { kind: 'fact', key: 'stat:dude:hp', scope: 'stat' },
            right: { kind: 'literal', value: 35 },
          },
          {
            kind: 'cmp',
            op: 'gte',
            left: { kind: 'fact', key: 'item:dude:ammo', scope: 'item' },
            right: { kind: 'literal', value: 12 },
          },
        ],
      },
      outcomes: [
        {
          id: 'out:raiders_cleared',
          guard: { kind: 'const', value: true },
          changes: [
            { factKey: 'stat:dude:hp', op: 'delta', delta: -18 },
            { factKey: 'item:dude:ammo', op: 'delta', delta: -10 },
            { factKey: 'global:88', op: 'set', value: 1 },
          ],
          outcomeClass: 'success',
          evidenceIds: ['ev:fight'],
        },
      ],
      estimatedCost: 5,
      dependencies: ['map:camp'],
      evidenceIds: ['ev:fight'],
    },
  ];

  return {
    project: 'synthetic-raider-prep',
    engine: 'ce',
    nodes: [
      { id: 'variable:88', kind: 'variable', label: 'GVAR_RAIDERS_CLEARED', props: { number: 88, initial: 0 } },
    ],
    edges: [],
    actions,
  };
}

test('Pass check Phase 7: discovers preparation detour, recalculates cost, and keeps missing estimates visible', () => {
  const adapted = adaptGraph(makeSurvivalGraph(), { graphPath: 'survival.json' });
  indexObjectives(adapted);

  // 1. Missing estimates remain visible (never invented).
  const unknownEnc = assessReadiness({ hp: 20, level: 2 }, { id: 'enc:mystery', reserveHp: 10 });
  assert.equal(unknownEnc.ready, false);
  assert.ok(unknownEnc.missingEstimates.includes('expectedDamageRange'));

  // 2. Under-prepared build (hp=20, ammo=4) against encounter expecting [12, 22] dmg and [6, 10] ammo with reserves (hp>=10, ammo>=4).
  const enc = {
    id: 'encounter:raider_camp',
    expectedDamageRange: [12, 22] as [number, number],
    expectedAmmoRange: [6, 10] as [number, number],
    reserveHp: 10,
    reserveAmmo: 4,
  };
  const build = { name: 'scout-lvl2', hp: 20, maxHp: 45, ammo: 4, caps: 100, level: 2 };
  const before = assessReadiness(build, enc);
  assert.equal(before.ready, false);
  assert.equal(before.shortfallHp, 12); // 20 - 22 = -2, reserve 10 -> need +12 HP (32+)
  assert.equal(before.shortfallAmmo, 10); // 4 - 10 = -6, reserve 4 -> need +10 ammo (14+)

  const detour = planPreparationDetour(
    adapted.index,
    { 'stat:dude:hp': 20, 'item:dude:ammo': 4, 'caps:dude': 100 },
    build,
    enc,
    5,
  );
  assert.equal(detour.found, true);
  assert.ok(detour.detourCandidate);
  assert.equal(detour.detourCandidate.steps.length, 2); // clinic_heal + resupply_ammo
  assert.ok(detour.addedCost > 0);
  assert.equal(detour.recomputedTotalCost, Number((5 + detour.addedCost).toFixed(4)));
  assert.equal(detour.postDetourReadiness.ready, true);
  assert.equal(detour.postDetourReadiness.shortfallHp, 0);
  assert.equal(detour.postDetourReadiness.shortfallAmmo, 0);
});

test('Pass check Phase 7: survives unassisted fight (sturdy: false), verifies result, and stops retries on permanent failure', async () => {
  const adapted = adaptGraph(makeSurvivalGraph(), { graphPath: 'survival.json' });
  indexObjectives(adapted);

  // Permanent failed check stops retries immediately; repeatable transient failure allows bounded retry.
  const perm = decideChanceRetry('permanent-failure', 1, 3, 100, 1);
  assert.equal(perm.allowRetry, false);
  assert.equal(perm.requireStateChange, true);

  const detRefusal = decideChanceRetry('deterministic-refusal', 1, 3, 100, 1);
  assert.equal(detRefusal.allowRetry, false);
  assert.equal(detRefusal.requireStateChange, true);

  const transient = decideChanceRetry('transient-failure', 1, 3, 100, 1);
  assert.equal(transient.allowRetry, true);

  const exhausted = decideChanceRetry('transient-failure', 3, 3, 100, 1);
  assert.equal(exhausted.allowRetry, false);

  // Full unassisted run: clinic_heal + resupply_ammo -> unassisted_raider_fight -> global:88 == 1, replayed cleanly!
  class SimulatedCombatCe implements CeSession {
    private rev = 0;
    private state: Record<string, number | string | boolean> = {
      'stat:dude:hp': 20,
      'item:dude:ammo': 4,
      'caps:dude': 100,
      'global:88': 0,
    };

    async hello(): Promise<CeCapabilities> {
      return { version: 2, capabilities: ['gvar', 'stat', 'read_state'] };
    }
    async readFact(factKey: string): Promise<CeReadResult> {
      return factKey in this.state
        ? { factKey, status: 'ok', value: this.state[factKey], revision: ++this.rev }
        : { factKey, status: 'absent', revision: this.rev };
    }
    async executeAction(action: ExecutableAction): Promise<CeExecutionResult> {
      const revBefore = this.rev;
      if (action.actionId === 'act:clinic_heal') {
        this.state['caps:dude'] = Number(this.state['caps:dude']) - 50;
        this.state['stat:dude:hp'] = 45;
      } else if (action.actionId === 'act:resupply_ammo') {
        this.state['caps:dude'] = Number(this.state['caps:dude']) - 30;
        this.state['item:dude:ammo'] = Number(this.state['item:dude:ammo']) + 24;
      } else if (action.actionId === 'act:unassisted_raider_fight') {
        this.state['stat:dude:hp'] = Number(this.state['stat:dude:hp']) - 18;
        this.state['item:dude:ammo'] = Number(this.state['item:dude:ammo']) - 10;
        this.state['global:88'] = 1;
      }
      const reads: Record<string, CeReadResult> = {};
      for (const k of action.expectedFactKeys) reads[k] = await this.readFact(k);
      return { accepted: true, revisionBefore: revBefore, revisionAfter: ++this.rev, events: [], postTransitionReads: reads };
    }
    async saveCheckpoint() { return { ok: true, revision: ++this.rev }; }
    async loadCheckpoint() { return { ok: true, revision: ++this.rev }; }
    async restartNewGame() {
      this.state = { 'stat:dude:hp': 20, 'item:dude:ammo': 4, 'caps:dude': 100, 'global:88': 0 };
      return { ok: true, revision: ++this.rev };
    }
    async close() {}
  }

  const ce = new SimulatedCombatCe();
  const run = await runLiveLoop(adapted.index, ce, {
    request: {
      version: 1,
      start: { state: { 'stat:dude:hp': 20, 'item:dude:ammo': 4, 'caps:dude': 100, 'global:88': 0 } },
      goal: { eq: ['global:88', 1] },
    },
  });

  assert.equal(run.status, 'replayed');
  assert.ok(run.replaySpec);
  const fightStep = run.replaySpec.steps.find((s) => s.do === 'fight');
  assert.ok(fightStep, 'expected fight step in exported spec');
  assert.equal(run.replaySpec.interruptions?.sturdy, false);
  assert.equal(run.replaySpec.interruptions?.dialog, undefined);
  assert.equal(run.replaySpec.checkpoints, false);
  assert.equal(fightStep.sturdy, false, 'walkthrough fight must explicitly disable sturdy assistance');
});
