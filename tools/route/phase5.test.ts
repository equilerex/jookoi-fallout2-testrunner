// Phase 5 pass-check test suite: navigation, inventory transfer & consumption proof,
// recovery from interrupted interaction without repeating confirmed actions, and
// exporting/replaying a section with no dialogue.
// Run: node --test tools/route/phase5.test.ts

import assert from 'node:assert/strict';
import test from 'node:test';
import { jumpsWithoutSayingSo } from '../spec.ts';
import { adaptGraph, type RawGraph } from './adapter.ts';
import type { CeCapabilities, CeExecutionResult, CeReadResult, CeSession, ExecutableAction } from './ce-control.ts';
import { runLiveLoop } from './loop.ts';
import { indexObjectives } from './objectives.ts';
import type { ActionRecord } from './schema.ts';

function makeNoDialogGraph(): RawGraph {
  const actions: ActionRecord[] = [
    {
      id: 'act:loot_keycard',
      verb: 'loot',
      targetSelector: 'container:supply_locker',
      trigger: 'use_p_proc',
      precondition: {
        kind: 'all',
        items: [
          {
            kind: 'cmp',
            op: 'eq',
            left: { kind: 'fact', key: 'location:map', scope: 'location' },
            right: { kind: 'literal', value: 'depot_entry' },
          },
          {
            kind: 'cmp',
            op: 'eq',
            left: { kind: 'fact', key: 'local:locker:looted', scope: 'local' },
            right: { kind: 'literal', value: 0 },
          },
        ],
      },
      outcomes: [
        {
          id: 'out:take_keycard',
          guard: { kind: 'const', value: true },
          changes: [
            { factKey: 'item:dude:501', op: 'delta', delta: 1 },
            { factKey: 'local:locker:looted', op: 'set', value: 1 },
          ],
          outcomeClass: 'success',
          evidenceIds: ['ev:locker'],
        },
      ],
      estimatedCost: 1,
      dependencies: ['map:depot_entry'],
      evidenceIds: ['ev:locker'],
    },
    {
      id: 'act:traverse_gate',
      verb: 'exit',
      targetSelector: 'exit:security_gate',
      trigger: 'use_obj_on_p_proc',
      precondition: {
        kind: 'all',
        items: [
          {
            kind: 'cmp',
            op: 'eq',
            left: { kind: 'fact', key: 'location:map', scope: 'location' },
            right: { kind: 'literal', value: 'depot_entry' },
          },
          {
            kind: 'cmp',
            op: 'gte',
            left: { kind: 'fact', key: 'item:dude:501', scope: 'item' },
            right: { kind: 'literal', value: 1 },
          },
        ],
      },
      outcomes: [
        {
          id: 'out:consume_and_exit',
          guard: { kind: 'const', value: true },
          changes: [
            { factKey: 'item:dude:501', op: 'delta', delta: -1 },
            { factKey: 'location:map', op: 'set', value: 'depot_core' },
          ],
          outcomeClass: 'success',
          evidenceIds: ['ev:gate'],
        },
      ],
      estimatedCost: 1,
      dependencies: ['map:depot_entry'],
      evidenceIds: ['ev:gate'],
    },
  ];

  return {
    project: 'synthetic-depot-nodialog',
    engine: 'ce',
    nodes: [
      { id: 'map:depot_entry', kind: 'map', label: 'Depot Entry' },
      { id: 'map:depot_core', kind: 'map', label: 'Depot Core' },
    ],
    edges: [],
    actions,
  };
}

class SimulatedDepotCe implements CeSession {
  private rev = 0;
  private state: Record<string, number | string | boolean> = {
    'location:map': 'depot_entry',
    'item:dude:501': 0,
    'local:locker:looted': 0,
  };
  private interruptFirstGate = true;
  public exploreActionLog: string[] = [];
  public replayActionLog: string[] = [];
  private inReplay = false;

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
    (this.inReplay ? this.replayActionLog : this.exploreActionLog).push(action.actionId);

    if (action.actionId === 'act:loot_keycard') {
      this.state['item:dude:501'] = Number(this.state['item:dude:501']) + 1;
      this.state['local:locker:looted'] = 1;
    } else if (action.actionId === 'act:traverse_gate') {
      if (!this.inReplay && this.interruptFirstGate) {
        this.interruptFirstGate = false;
        const reads: Record<string, CeReadResult> = {};
        for (const k of action.expectedFactKeys) reads[k] = await this.readFact(k);
        return {
          accepted: true,
          interrupted: true,
          reason: 'patrol bumped player during gate approach',
          revisionBefore: revBefore,
          revisionAfter: ++this.rev,
          events: [],
          postTransitionReads: reads,
        };
      }
      this.state['item:dude:501'] = Number(this.state['item:dude:501']) - 1;
      this.state['location:map'] = 'depot_core';
    }

    const reads: Record<string, CeReadResult> = {};
    for (const k of action.expectedFactKeys) reads[k] = await this.readFact(k);
    return {
      accepted: true,
      revisionBefore: revBefore,
      revisionAfter: ++this.rev,
      events: [],
      postTransitionReads: reads,
    };
  }

  async saveCheckpoint(): Promise<{ ok: boolean; revision: number }> {
    return { ok: true, revision: ++this.rev };
  }
  async loadCheckpoint(): Promise<{ ok: boolean; revision: number }> {
    return { ok: true, revision: ++this.rev };
  }
  async restartNewGame(): Promise<{ ok: boolean; revision: number }> {
    this.inReplay = true;
    this.state = { 'location:map': 'depot_entry', 'item:dude:501': 0, 'local:locker:looted': 0 };
    return { ok: true, revision: ++this.rev };
  }
  async close(): Promise<void> {}
}

test('Pass check Phase 5: earns item, proves transfer & consumption at gate, recovers from interruption without repeating confirmed action, exports & replays no-dialogue section', async () => {
  const adapted = adaptGraph(makeNoDialogGraph(), { graphPath: 'depot.json' });
  indexObjectives(adapted);
  const ce = new SimulatedDepotCe();

  const result = await runLiveLoop(adapted.index, ce, {
    request: {
      version: 1,
      start: {
        state: {
          'location:map': 'depot_entry',
          'item:dude:501': 0,
          'local:locker:looted': 0,
        },
      },
      goal: { eq: ['location:map', 'depot_core'] },
      limits: { attemptsPerAction: 2 },
    },
  });

  // 1. Reached destination and replayed cleanly.
  assert.equal(result.status, 'replayed');

  // 2. Interrupted gate interaction was retried WITHOUT repeating the already-confirmed locker pickup!
  assert.deepEqual(ce.exploreActionLog, ['act:loot_keycard', 'act:traverse_gate', 'act:traverse_gate']);
  assert.equal(result.divergences.length, 1);
  assert.equal(result.divergences[0].kind, 'interrupted');

  // 3. Proofs establish inventory +1 transfer and -1 consumption + map arrival.
  const lootProof = result.proofs.find((p) => p.actionId === 'act:loot_keycard' && p.verified);
  assert.ok(lootProof);
  assert.equal(lootProof.postTransitionValues['item:dude:501'], 1);

  const gateProof = result.proofs.find((p) => p.actionId === 'act:traverse_gate' && p.verified);
  assert.ok(gateProof);
  assert.equal(gateProof.postTransitionValues['item:dude:501'], 0);
  assert.equal(gateProof.postTransitionValues['location:map'], 'depot_core');

  // 4. Exported spec has NO dialogue steps and is a valid non-isolated walkthrough.
  assert.ok(result.replaySpec);
  assert.equal(jumpsWithoutSayingSo(result.replaySpec), undefined);
  assert.ok(!result.replaySpec.steps.some((s) => s.do === 'talk' || s.do === 'choose' || s.do === 'leave'));
  assert.ok(result.replaySpec.steps.some((s) => s.do === 'use'));
  assert.ok(result.replaySpec.steps.some((s) => s.do === 'exit' && s.expect?.map === 'depot_core'));
  assert.deepEqual(ce.replayActionLog, ['act:loot_keycard', 'act:traverse_gate']);
});
