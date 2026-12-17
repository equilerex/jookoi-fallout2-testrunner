// Integrated multi-act synthetic campaign test exercising Phases 1-8 end-to-end:
// - Act 1: Dialogue with negotiated IQ read, write-reverted-on-exit repair, ambiguous labels & gaps
// - Act 2: Non-dialogue gate pass consumption, interruption recovery without repeating confirmed steps,
//          readiness shortfall -> preparation detour -> unassisted fight (sturdy: false)
// - Act 3: Checkpoint prefix reuse across two ending branches, patched ancestor & stale map rejection,
//          delayed timer across save/load, traced vs untraced control comparison, clean replay,
//          structured dossier.json + report.json + per-mod FINDINGS.md provenance.
// Run: node --test tools/route/campaign-e2e.test.ts

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { jumpsWithoutSayingSo } from '../spec.ts';
import type { RawGraph } from './adapter.ts';
import { runAutoRegression } from './auto.ts';
import type { CeCapabilities, CeExecutionResult, CeReadResult, CeSession, ExecutableAction } from './ce-control.ts';
import {
  checkCheckpointCompatibility,
  selectCompatibleAncestor,
  type CheckpointManifest,
  type CompatibilityEnvironment,
} from './checkpoints.ts';
import { ROUTE_SCHEMA_VERSION, type ActionRecord } from './schema.ts';
import { assessReadiness, decideChanceRetry, planPreparationDetour } from './survival.ts';
import {
  compareControlRuns,
  correlateBranchTrace,
  instanceLocalKey,
  verifyDelayedEffectAcrossSaveLoad,
  type StateSnapshot,
} from './trace.ts';

function makeIronworksCampaignGraph(): RawGraph {
  const actions: ActionRecord[] = [
    // Act 2: Traverse iron_gate -> iron_foundry consuming 1 pass
    {
      id: 'act:enter_foundry',
      verb: 'exit',
      targetSelector: 'exit:foundry_gate',
      trigger: 'use_obj_on_p_proc',
      precondition: {
        kind: 'all',
        items: [
          { kind: 'cmp', op: 'eq', left: { kind: 'fact', key: 'location:map', scope: 'location' }, right: { kind: 'literal', value: 'iron_gate' } },
          { kind: 'cmp', op: 'gte', left: { kind: 'fact', key: 'global:10', scope: 'global' }, right: { kind: 'literal', value: 1 } },
          { kind: 'cmp', op: 'gte', left: { kind: 'fact', key: 'item:dude:pass', scope: 'item' }, right: { kind: 'literal', value: 1 } },
        ],
      },
      outcomes: [
        {
          id: 'out:consume_pass_enter',
          guard: { kind: 'const', value: true },
          changes: [
            { factKey: 'item:dude:pass', op: 'delta', delta: -1 },
            { factKey: 'location:map', op: 'set', value: 'iron_foundry' },
          ],
          outcomeClass: 'success',
          evidenceIds: ['ev:foundry_gate'],
        },
      ],
      estimatedCost: 1,
      dependencies: ['map:iron_gate'],
      evidenceIds: ['ev:foundry_gate'],
    },
    // Act 2 prep detour: clinic heal & ammo resupply
    {
      id: 'act:med_bay',
      verb: 'use',
      targetSelector: 'clinic:foundry_medbay',
      trigger: 'use_p_proc',
      precondition: {
        kind: 'all',
        items: [
          { kind: 'cmp', op: 'eq', left: { kind: 'fact', key: 'location:map', scope: 'location' }, right: { kind: 'literal', value: 'iron_foundry' } },
          { kind: 'cmp', op: 'gte', left: { kind: 'fact', key: 'caps:dude', scope: 'caps' }, right: { kind: 'literal', value: 40 } },
        ],
      },
      outcomes: [
        {
          id: 'out:med_heal',
          guard: { kind: 'const', value: true },
          changes: [
            { factKey: 'caps:dude', op: 'delta', delta: -40 },
            { factKey: 'stat:dude:hp', op: 'set', value: 50 },
          ],
          outcomeClass: 'success',
          evidenceIds: ['ev:medbay'],
        },
      ],
      estimatedCost: 2,
      dependencies: ['map:iron_foundry'],
      evidenceIds: ['ev:medbay'],
    },
    {
      id: 'act:ammo_locker',
      verb: 'use',
      targetSelector: 'container:ammo_locker',
      trigger: 'use_p_proc',
      precondition: {
        kind: 'all',
        items: [
          { kind: 'cmp', op: 'eq', left: { kind: 'fact', key: 'location:map', scope: 'location' }, right: { kind: 'literal', value: 'iron_foundry' } },
          { kind: 'cmp', op: 'gte', left: { kind: 'fact', key: 'caps:dude', scope: 'caps' }, right: { kind: 'literal', value: 25 } },
        ],
      },
      outcomes: [
        {
          id: 'out:buy_ammo',
          guard: { kind: 'const', value: true },
          changes: [
            { factKey: 'caps:dude', op: 'delta', delta: -25 },
            { factKey: 'item:dude:ammo', op: 'delta', delta: 20 },
          ],
          outcomeClass: 'success',
          evidenceIds: ['ev:ammo_locker'],
        },
      ],
      estimatedCost: 2,
      dependencies: ['map:iron_foundry'],
      evidenceIds: ['ev:ammo_locker'],
    },
    // Act 2 boss fight (unassisted, requires prepared HP & ammo)
    {
      id: 'act:foundry_boss',
      verb: 'fight',
      targetSelector: 'encounter:overseer_bot',
      trigger: 'combat_p_proc',
      precondition: {
        kind: 'all',
        items: [
          { kind: 'cmp', op: 'eq', left: { kind: 'fact', key: 'location:map', scope: 'location' }, right: { kind: 'literal', value: 'iron_foundry' } },
          { kind: 'cmp', op: 'gte', left: { kind: 'fact', key: 'stat:dude:hp', scope: 'stat' }, right: { kind: 'literal', value: 40 } },
          { kind: 'cmp', op: 'gte', left: { kind: 'fact', key: 'item:dude:ammo', scope: 'item' }, right: { kind: 'literal', value: 15 } },
        ],
      },
      outcomes: [
        {
          id: 'out:boss_defeated',
          guard: { kind: 'const', value: true },
          changes: [
            { factKey: 'stat:dude:hp', op: 'delta', delta: -20 },
            { factKey: 'item:dude:ammo', op: 'delta', delta: -12 },
            { factKey: 'global:20', op: 'set', value: 2 },
            { factKey: 'location:map', op: 'set', value: 'iron_core' },
          ],
          outcomeClass: 'success',
          evidenceIds: ['ev:boss'],
        },
      ],
      estimatedCost: 5,
      dependencies: ['map:iron_foundry'],
      evidenceIds: ['ev:boss'],
    },
    // Act 3 Branch B: Reactor override (writes 7, qualifying for quest >= 5)
    {
      id: 'act:core_override',
      verb: 'use',
      targetSelector: 'console:core_terminal',
      trigger: 'use_p_proc',
      precondition: {
        kind: 'all',
        items: [
          { kind: 'cmp', op: 'eq', left: { kind: 'fact', key: 'location:map', scope: 'location' }, right: { kind: 'literal', value: 'iron_core' } },
          { kind: 'cmp', op: 'gte', left: { kind: 'fact', key: 'global:20', scope: 'global' }, right: { kind: 'literal', value: 2 } },
        ],
      },
      outcomes: [
        {
          id: 'out:override_complete',
          guard: { kind: 'const', value: true },
          changes: [{ factKey: 'global:30', op: 'set', value: 7 }],
          outcomeClass: 'success',
          compiledOffset: 0x0320,
          evidenceIds: ['ev:core_override'],
        },
      ],
      estimatedCost: 1,
      dependencies: ['map:iron_core'],
      evidenceIds: ['ev:core_override'],
    },
  ];

  return {
    project: 'synthetic-ironworks-campaign',
    engine: 'ce',
    nodes: [
      { id: 'map:iron_gate', kind: 'map', label: 'Iron Gate' },
      { id: 'map:iron_foundry', kind: 'map', label: 'Iron Foundry' },
      { id: 'map:iron_core', kind: 'map', label: 'Iron Core' },
      { id: 'variable:10', kind: 'variable', label: 'GVAR_GATE_CLEARED', props: { number: 10, initial: 0 } },
      { id: 'variable:20', kind: 'variable', label: 'GVAR_BOSS_STATE', props: { number: 20, initial: 0 } },
      { id: 'variable:30', kind: 'variable', label: 'GVAR_CORE_OVERRIDE', props: { number: 30, initial: 0 } },
      // Ambiguous duplicate label across two distinct variable owners (must never merge!)
      { id: 'variable:91', kind: 'variable', label: 'GVAR_DUP_IRON', props: { number: 91, initial: 0 } },
      { id: 'variable:92', kind: 'variable', label: 'GVAR_DUP_IRON', props: { number: 92, initial: 1 } },
      {
        id: 'quest:5-100-30',
        kind: 'quest',
        label: 'Stabilize Ironworks Core',
        props: { town: 'Ironworks', shown_when: '>= 1', completed_when: '>= 5' },
      },
      // Act 1 dialogue NPC: IQ >= 8 branch (false on live read), revert-on-exit trap, and working pass branch
      {
        id: 'script:gate_warden',
        kind: 'script',
        label: 'gate_warden',
        props: {
          procedures: {
            talk_p_proc: {
              options: [
                { iq: 8, msg: 100, to: 'NodeGenius', reaction: 'good' },
                { iq: 4, msg: 101, to: 'NodeTrap', reaction: 'neutral' },
                { iq: 4, msg: 102, to: 'NodeGrant', reaction: 'good' },
              ],
            },
            NodeGenius: {
              effects: [{ do: 'set_global_var', args: ['GVAR_GATE_CLEARED', '1'], offset: 0x0110 }],
            },
            NodeTrap: {
              effects: [{ do: 'set_global_var', args: ['GVAR_GATE_CLEARED', '1'], offset: 0x0140 }],
            },
            NodeGrant: {
              options: [{ iq: 4, msg: 103, to: 'NodeIssuePass', reaction: 'good' }],
            },
            NodeIssuePass: {
              effects: [{ do: 'set_global_var', args: ['GVAR_GATE_CLEARED', '1'], offset: 0x0180 }],
            },
          },
        },
      },
      // Act 3 Branch A: Terminal slideshow ending
      {
        id: 'script:core_finale',
        kind: 'script',
        label: 'core_finale',
        props: {
          procedures: {
            use_p_proc: {
              effects: [
                {
                  do: 'endgame_slideshow',
                  args: [],
                  offset: 0x0400,
                  when: ['global_var(GVAR_CORE_OVERRIDE) >= 5'],
                },
              ],
            },
          },
        },
      },
    ],
    edges: [
      { from: 'map:iron_gate', to: 'script:gate_warden', relation: 'has script' },
      { from: 'map:iron_core', to: 'script:core_finale', relation: 'has script' },
      { from: 'quest:5-100-30', to: 'variable:30', relation: 'tracked by' },
    ],
    actions,
  };
}

class IronworksSimulatedCe implements CeSession {
  private rev = 0;
  private state: Record<string, number | string | boolean>;
  private readonly initial: Record<string, number | string | boolean>;
  private interruptGateOnce = true;
  private inReplay = false;
  public exploreLog: string[] = [];
  public replayLog: string[] = [];

  constructor() {
    this.initial = {
      'location:map': 'iron_gate',
      'global:10': 0,
      'global:20': 0,
      'global:30': 0,
      'item:dude:pass': 1,
      'item:dude:ammo': 5,
      'caps:dude': 100,
      'stat:dude:hp': 22,
      'stat:dude:intelligence': 5,
      'perk:dude:smooth_talker': 0,
    };
    this.state = { ...this.initial };
  }

  async hello(): Promise<CeCapabilities> {
    return { version: 2, capabilities: ['gvar', 'mvar', 'stat', 'skill', 'perk', 'read_state'] };
  }

  async readFact(factKey: string): Promise<CeReadResult> {
    if (factKey in this.state) {
      return { factKey, status: 'ok', value: this.state[factKey], revision: ++this.rev };
    }
    return { factKey, status: 'absent', revision: this.rev };
  }

  async executeAction(action: ExecutableAction): Promise<CeExecutionResult> {
    const revBefore = this.rev;
    (this.inReplay ? this.replayLog : this.exploreLog).push(`${action.actionId}:${action.outcomeId}`);
    const msgs = (action.dialogueChoices ?? []).map((c) => c.msg ?? -1);
    const events: CeExecutionResult['events'] = [];

    if (action.actionId === 'act:script:gate_warden:talk_p_proc') {
      if (msgs.includes(101)) {
        // Trap: writes global:10=1 during dialogue, reverts to 0 on exit!
        events.push({ type: 'event', name: 'variable', id: 10, from: 0, to: 1 });
        this.state['global:10'] = 0;
      } else if (msgs.includes(102) && msgs.includes(103)) {
        events.push({ type: 'event', name: 'variable', id: 10, from: 0, to: 1 });
        this.state['global:10'] = 1;
      }
    } else if (action.actionId === 'act:enter_foundry') {
      if (!this.inReplay && this.interruptGateOnce) {
        this.interruptGateOnce = false;
        const reads: Record<string, CeReadResult> = {};
        for (const k of action.expectedFactKeys) reads[k] = await this.readFact(k);
        return {
          accepted: true,
          interrupted: true,
          reason: 'patrol blocked foundry gate',
          revisionBefore: revBefore,
          revisionAfter: ++this.rev,
          events,
          postTransitionReads: reads,
        };
      }
      this.state['item:dude:pass'] = Number(this.state['item:dude:pass']) - 1;
      this.state['location:map'] = 'iron_foundry';
    } else if (action.actionId === 'act:med_bay') {
      this.state['caps:dude'] = Number(this.state['caps:dude']) - 40;
      this.state['stat:dude:hp'] = 50;
    } else if (action.actionId === 'act:ammo_locker') {
      this.state['caps:dude'] = Number(this.state['caps:dude']) - 25;
      this.state['item:dude:ammo'] = Number(this.state['item:dude:ammo']) + 20;
    } else if (action.actionId === 'act:foundry_boss') {
      this.state['stat:dude:hp'] = Number(this.state['stat:dude:hp']) - 20;
      this.state['item:dude:ammo'] = Number(this.state['item:dude:ammo']) - 12;
      this.state['global:20'] = 2;
      this.state['location:map'] = 'iron_core';
    } else if (action.actionId === 'act:core_override') {
      events.push({ type: 'event', name: 'variable', id: 30, from: 0, to: 7 });
      this.state['global:30'] = 7;
    } else if (action.actionId === 'act:script:core_finale:use_p_proc') {
      this.state['ending:endgame_slideshow:script:core_finale:use_p_proc'] = true;
    }

    const reads: Record<string, CeReadResult> = {};
    for (const k of action.expectedFactKeys) reads[k] = await this.readFact(k);
    return { accepted: true, revisionBefore: revBefore, revisionAfter: ++this.rev, events, postTransitionReads: reads };
  }

  async saveCheckpoint() { return { ok: true, revision: ++this.rev }; }
  async loadCheckpoint() { return { ok: true, revision: ++this.rev }; }
  async restartNewGame() {
    this.inReplay = true;
    this.state = { ...this.initial };
    return { ok: true, revision: ++this.rev };
  }
  async close() {}
}

test('Integrated 3-act Ironworks Campaign: full discover -> probe -> repair -> detour -> combat -> checkpoint -> replay -> JSON dossier & findings', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-ironworks-'));
  try {
    const modDir = path.join(dir, 'ironworks-mod');
    fs.mkdirSync(path.join(modDir, 'data'), { recursive: true });
    fs.writeFileSync(path.join(modDir, 'data', 'scripts.lst'), 'obj_dude.int\ngate_warden.int\ncore_finale.int\n');
    // Intentionally omit gate_warden.msg so static gap is caught and recorded in FINDINGS.md.

    const graphPath = path.join(dir, 'ironworks.json');
    fs.writeFileSync(graphPath, JSON.stringify(makeIronworksCampaignGraph()));
    const workDir = path.join(dir, 'work');
    const findingsPath = path.join(dir, 'IRONWORKS-FINDINGS.md');
    const ce = new IronworksSimulatedCe();

    // 1. Run full unattended campaign discovery -> execution -> repair -> replay (omitted goal -> discovers terminal slideshow!).
    const { index, liveResult, report } = await runAutoRegression({
      graphPath,
      modPath: modDir,
      workDir,
      profile: 'ironworks-synthetic',
      ce,
      findingsFile: findingsPath,
      request: {
        version: 1,
        start: {
          state: {
            'location:map': 'iron_gate',
            'global:10': 0,
            'global:20': 0,
            'global:30': 0,
            'item:dude:pass': 1,
            'item:dude:ammo': 5,
            'caps:dude': 100,
            'stat:dude:hp': 22,
          },
        },
        limits: { expansions: 5000, attemptsPerAction: 2 },
      },
    });

    assert.ok(liveResult);
    assert.equal(report.status, 'replayed');
    assert.equal(report.goalId, 'goal:terminal:core_finale:use_p_proc:endgame_slideshow');
    assert.equal(report.metrics.replaySuccess, true);

    // 2. Verify negotiated IQ read pruned IQ>=8, revert-on-exit trap was repaired, and gate interruption retried without repeating Act 1!
    assert.ok(liveResult.probes.some((p) => p.factKey === 'stat:dude:intelligence' && p.value === 5));
    assert.ok(liveResult.divergences.some((d) => d.kind === 'reverted-on-exit' && d.factKey === 'global:10'));
    assert.ok(liveResult.divergences.some((d) => d.kind === 'interrupted' && d.actionId === 'act:enter_foundry'));
    assert.equal(report.metrics.repairs, 1);

    // 3. Verify exported replay spec is clean (no setup/goto/isolated, unassisted fight with sturdy:false).
    assert.ok(liveResult.replaySpec);
    assert.equal(jumpsWithoutSayingSo(liveResult.replaySpec), undefined);
    const fightStep = liveResult.replaySpec.steps.find((s) => s.do === 'fight');
    assert.ok(fightStep && fightStep.sturdy === false);

    // 4. Verify structured JSON dossier (not .txt!) and report.json exist and stay within budget.
    assert.ok(report.dossierPath.endsWith('dossier.json'));
    assert.ok(fs.existsSync(report.dossierPath));
    assert.ok(!fs.existsSync(path.join(workDir, 'dossier.txt')));
    const dossierJson = JSON.parse(fs.readFileSync(report.dossierPath, 'utf8'));
    assert.equal(dossierJson.version, 1);
    assert.ok(dossierJson.budget.estimatedTokens <= 1200);

    // 5. Verify FINDINGS.md recorded static ambiguity (GVAR_DUP_IRON), missing .msg, and live divergences with `- source:` provenance.
    const findingsText = fs.readFileSync(findingsPath, 'utf8');
    assert.match(findingsText, /GVAR_DUP_IRON/);
    assert.match(findingsText, /gate_warden\.msg/);
    assert.match(findingsText, /reverted-on-exit/);
    assert.match(findingsText, /- source: ironworks-mod/);

    // 6. Verify readiness detour calculation, permanent failure stopping retries, branch offset correlation,
    //    instance disambiguation, checkpoint prefix reuse across two branches, delayed timer across save/load, and control run equivalence.
    const readiness = assessReadiness(
      { name: 'iron-scout', hp: 22, ammo: 5, caps: 100 },
      { id: 'encounter:overseer_bot', expectedDamageRange: [14, 20], expectedAmmoRange: [8, 12], reserveHp: 15, reserveAmmo: 4 },
    );
    assert.equal(readiness.ready, false);
    const detour = planPreparationDetour(
      index,
      { 'location:map': 'iron_foundry', 'stat:dude:hp': 22, 'item:dude:ammo': 5, 'caps:dude': 100 },
      { name: 'iron-scout', hp: 22, ammo: 5, caps: 100 },
      { id: 'encounter:overseer_bot', expectedDamageRange: [14, 20], expectedAmmoRange: [8, 12], reserveHp: 15, reserveAmmo: 4 },
      5,
    );
    assert.equal(detour.found, true);
    assert.equal(detour.postDetourReadiness.ready, true);
    assert.equal(decideChanceRetry('permanent-failure', 1, 3, 50, 1).allowRetry, false);

    // Compiled offset correlation & distinct script instances
    const corr = correlateBranchTrace(index, {
      actionId: 'act:script:core_finale:use_p_proc',
      scriptId: 'script:core_finale',
      instanceId: 'inst_core_1',
      procedure: 'use_p_proc',
      offset: 0x0400,
      taken: true,
    });
    assert.equal(corr.matched, true);
    assert.notEqual(
      instanceLocalKey('script:gate_warden', 'inst_1', 0),
      instanceLocalKey('script:gate_warden', 'inst_2', 0),
    );

    // Checkpoint prefix reuse across Branch A (terminal) and Branch B (quest override) + patched/stale rejection
    const env: CompatibilityEnvironment = {
      engineBinaryHash: 'ce-5ec419e1',
      modFingerprint: 'ironworks-v1',
      globalLayoutHash: 'gam-1',
      currentMapHashes: { 'map:iron_gate': 'g1', 'map:iron_foundry': 'f1', 'map:iron_core': 'c1' },
      currentResourceHashes: {},
      characterBuildHash: 'int5',
    };
    const prefix: CheckpointManifest = {
      version: ROUTE_SCHEMA_VERSION,
      id: 'cp:post_boss',
      name: 'post-boss',
      depth: 2,
      saveHash: 's2',
      engineBinaryHash: 'ce-5ec419e1',
      protocolCapabilities: ['gvar', 'stat'],
      modFingerprint: 'ironworks-v1',
      globalLayoutHash: 'gam-1',
      resourceHashes: {},
      visitedMaps: { 'map:iron_gate': 'g1', 'map:iron_foundry': 'f1' },
      characterBuildHash: 'int5',
      selectedOutcomes: [],
      patched: false,
      assistedActions: [],
      isolated: false,
      rngPolicy: 'normal',
      observedFacts: { 'location:map': 'iron_core', 'global:20': 2 },
      pendingTimers: [],
      proofIds: ['proof:1'],
    };
    const patchedCp: CheckpointManifest = { ...prefix, id: 'cp:patched', depth: 3, patched: true };
    const branchEntry = {
      kind: 'cmp' as const,
      op: 'gte' as const,
      left: { kind: 'fact' as const, key: 'global:20', scope: 'global' as const },
      right: { kind: 'literal' as const, value: 2 },
    };
    assert.equal(selectCompatibleAncestor([patchedCp, prefix], env, branchEntry).selected?.id, 'cp:post_boss');
    assert.equal(
      checkCheckpointCompatibility(prefix, { ...env, currentMapHashes: { ...env.currentMapHashes, 'map:iron_foundry': 'f2' } }, branchEntry).compatible,
      false,
    );

    // Delayed timer across save/load & traced vs untraced control run equivalence
    const snapBefore: StateSnapshot = {
      version: ROUTE_SCHEMA_VERSION,
      revision: 1,
      mapId: 'map:iron_core',
      mapGeneration: 1,
      saveLineage: 'slot-1',
      gameTime: 500,
      mode: 'field',
      entries: { 'global:30': { key: 'global:30', status: 'ok', value: 0 } },
      pendingTimers: [{ timerId: 'tmr:core', scriptId: 'script:core_finale', instanceId: 'inst_core_1', param: 1, fireAtGameTime: 520 }],
      droppedEvents: 0,
    };
    const snapLoaded: StateSnapshot = { ...snapBefore, revision: 2, saveLineage: 'slot-1->loaded' };
    const snapFired: StateSnapshot = {
      ...snapLoaded,
      revision: 3,
      gameTime: 525,
      entries: { 'global:30': { key: 'global:30', status: 'ok', value: 7 } },
      pendingTimers: [],
    };
    assert.equal(verifyDelayedEffectAcrossSaveLoad(snapBefore, snapLoaded, snapFired, 'tmr:core', 'global:30', 7).status, 'verified');
    assert.equal(
      compareControlRuns(
        { rngSequence: [7, 42, 19], gameTimeDelta: 25, finalState: { 'global:30': 7 }, outcomeStatus: 'replayed' },
        { rngSequence: [7, 42, 19], gameTimeDelta: 25, finalState: { 'global:30': 7 }, outcomeStatus: 'replayed' },
      ).equivalent,
      true,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
