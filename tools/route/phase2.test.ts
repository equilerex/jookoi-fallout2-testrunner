// Phase 2 pass-check test suite: backward slice, forward reachability, bounded search.
// Run: node --test tools/route/phase2.test.ts

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { adaptGraph, type RawGraph } from './adapter.ts';
import { renderExplanation } from './explain.ts';
import { indexObjectives } from './objectives.ts';
import { searchRoutes } from './search.ts';
import type { ActionRecord, RouteRequest } from './schema.ts';
import { bindLiveDialogueAction, resolveDialogueOption } from './ce-control.ts';
import { indexForLiveDialogueMenu } from './loop.ts';
import { runLiveLoop } from './loop.ts';

test('live menu replanning starts at an already-visible handler and drops stale entry guards', () => {
  const index = {
    owners: { 'script:dialog': { kind: 'script', label: 'dialog' } },
    actions: [{
      id: 'act:script:dialog:talk_p_proc',
      dependencies: ['script:dialog'],
      outcomes: [{
        id: 'out:goal',
        guard: { kind: 'cmp', op: 'eq', left: { kind: 'fact', key: 'local:script:dialog:4', scope: 'local' }, right: { kind: 'literal', value: 0 } },
        changes: [{ factKey: 'global:1', op: 'set', value: 1 }],
        dialogueChoices: [
          { handler: 'NodePrior', sourceScriptId: 'script:dialog', guard: { kind: 'const', value: true } },
          { handler: 'NodeVisible', sourceScriptId: 'script:dialog', guard: { kind: 'const', value: true } },
          { handler: 'NodeGoal', sourceScriptId: 'script:dialog', guard: { kind: 'const', value: true } },
        ],
        postChoiceGuard: { kind: 'cmp', op: 'eq', left: { kind: 'fact', key: 'global:1', scope: 'global' }, right: { kind: 'literal', value: 0 } },
      }],
    }],
  } as any;
  const rebased = indexForLiveDialogueMenu(index, {
    screen: 'dialog',
    scriptName: 'scripts\\dialog.int',
    dialogOptions: [{ procedureName: 'NodeGoal' }],
  } as any);
  assert.equal(rebased.actions.length, 1);
  assert.deepEqual(rebased.actions[0].outcomes[0].dialogueChoices.map((choice: any) => choice.handler), ['NodeGoal']);
  assert.deepEqual(rebased.actions[0].outcomes[0].guard, {
    kind: 'cmp', op: 'eq', left: { kind: 'fact', key: 'global:1', scope: 'global' }, right: { kind: 'literal', value: 0 },
  });
  assert.equal(rebased.actions[0].outcomes[0].changes[0].value, 1);
});

test('renamed and reordered live options retain paths by handler identity', () => {
  const index = {
    owners: { 'script:dialog': { kind: 'script', label: 'dialog' } },
    actions: [{
      id: 'act:script:dialog:talk_p_proc',
      dependencies: ['script:dialog'],
      outcomes: [
        { id: 'out:a', guard: { kind: 'const', value: true }, changes: [], dialogueChoices: [{ handler: 'NodeA' }, { handler: 'NodeGoalA' }], postChoiceGuard: { kind: 'const', value: true } },
        { id: 'out:b', guard: { kind: 'const', value: true }, changes: [], dialogueChoices: [{ handler: 'NodeB' }, { handler: 'NodeGoalB' }], postChoiceGuard: { kind: 'const', value: true } },
      ],
    }],
  } as any;
  const rebased = indexForLiveDialogueMenu(index, {
    screen: 'dialog',
    scriptName: 'scripts\\dialog.int',
    dialogOptions: [
      { procedureName: 'NodeB', text: 'New wording for B' },
      { procedureName: 'NodeA', text: 'New wording for A' },
    ],
  } as any);
  assert.deepEqual(rebased.actions[0].outcomes.map((outcome: any) => [outcome.id, outcome.dialogueChoices.map((choice: any) => choice.handler)]), [
    ['out:a', ['NodeA', 'NodeGoalA']],
    ['out:b', ['NodeB', 'NodeGoalB']],
  ]);
});

test('live goal proof survives changed menu wording and order with stable handlers', async () => {
  const adapted = adaptGraph({
    project: 'renamed-reordered-live-menu',
    engine: 'ce',
    nodes: [
      { id: 'script:dialog', kind: 'script', label: 'dialog', props: { scriptListIndex: 10, procedures: {
        talk_p_proc: { options: [{ to: 'NodeA', msg: 1 }, { to: 'NodeB', msg: 2 }] },
        NodeA: { effects: [{ do: 'set_global_var', args: ['1', '1'] }] },
        NodeB: { effects: [{ do: 'set_global_var', args: ['1', '1'] }] },
      } } },
      { id: 'variable:1', kind: 'variable', label: 'GVAR_TEST', props: { number: 1, initial: 0 } },
    ],
    edges: [],
  }, { graphPath: 'renamed-reordered-live-menu.json' });
  indexObjectives(adapted, { request: { version: 1, goal: { eq: ['global:1', 1] } } });
  const selected: string[][] = [];
  const ce = {
    hello: async () => ({ version: 2, capabilities: ['list_actions', 'perform_action', 'read_state'] }),
    readFact: async (factKey: string) => ({ factKey, status: 'ok', value: 0, revision: 1 }),
    listActions: async () => ({
      ok: true, revision: 1, screen: 'dialog', menuGeneration: 3, speakerId: 504,
      scriptName: 'scripts\\dialog.int', targets: [],
      dialogOptions: [
        { id: 1, index: 1, key: 49, text: 'Renamed B', procedureName: 'NodeB', procedureIndex: 2, messageListId: 7, messageId: 20 },
        { id: 2, index: 2, key: 50, text: 'Renamed A', procedureName: 'NodeA', procedureIndex: 1, messageListId: 7, messageId: 10 },
      ],
    }),
    executeAction: async (action: any) => {
      const handlers = action.dialogueChoices.map((choice: any) => choice.handler);
      selected.push(handlers);
      return {
        accepted: true, revisionBefore: 1, revisionAfter: 2, events: [],
        confirmedDialogueHandlers: handlers,
        postTransitionReads: { 'global:1': { factKey: 'global:1', status: 'ok', value: 1, revision: 2 } },
      };
    },
  } as any;
  const result = await runLiveLoop(adapted.index, ce, {
    request: { version: 1, start: { state: { 'global:1': 0 } }, goal: { eq: ['global:1', 1] } },
    skipReplay: true,
  });
  assert.equal(result.status, 'verified-once');
  assert.ok(selected.length > 0);
  assert.ok(selected[0][0] === 'NodeA' || selected[0][0] === 'NodeB');
  assert.deepEqual(result.proofs[0].confirmedDialogueHandlers, selected[0]);
});

test('live route composes a numeric prerequisite, verified neutral exit, and a second conversation', async () => {
  const adapted = adaptGraph({
    project: 'two-conversation-route', engine: 'ce', edges: [],
    nodes: [
      { id: 'variable:1', kind: 'variable', label: 'GVAR_TWO_CHAT', props: { number: 1, initial: 0 } },
      { id: 'script:dialog', kind: 'script', label: 'dialog', props: { scriptListIndex: 10, procedures: {
        talk_p_proc: { options: [
          { to: 'NodeStart', msg: 1, messageListId: 7, reaction: 'neutral' },
          { to: 'NodeGoal', msg: 4, messageListId: 7, reaction: 'neutral' },
        ] },
        NodeStart: { options: [{ to: 'NodeSetTwo', msg: 2, messageListId: 7, reaction: 'neutral' }] },
        NodeSetTwo: {
          effects: [{ do: 'set_global_var', args: ['GVAR_TWO_CHAT', '2'] }],
          options: [{ to: 'NodeExit', msg: 3, messageListId: 7, reaction: 'neutral' }],
        },
        NodeExit: { blocks: [99] },
        NodeGoal: { effects: [{ do: 'set_global_var', args: ['GVAR_TWO_CHAT', '3'] }] },
      } } },
    ],
  } as RawGraph, { graphPath: 'two-conversation-route.json' });
  indexObjectives(adapted, { request: { version: 1, goal: { gte: ['global:1', 3] } } });

  let value = 0;
  let screen = 'dialog';
  let menu = [{ id: 1, text: 'Start', procedureName: 'NodeStart', procedureIndex: 1, messageListId: 7, messageId: 1 }];
  const invoked: string[][] = [];
  const ce = {
    hello: async () => ({ version: 2, capabilities: ['list_actions', 'perform_action', 'read_state'] }),
    readFact: async (factKey: string) => ({ factKey, status: 'ok', value, revision: value }),
    listActions: async () => ({
      ok: true, revision: value, screen, menuGeneration: screen === 'dialog' ? value + 1 : undefined,
      scriptName: screen === 'dialog' ? 'scripts\\dialog.int' : undefined,
      dialogOptions: menu,
      targets: screen === 'field' ? [{ id: 1, sid: 10, name: 'Broker', tile: 100, at: [10, 10] }] : [],
    }),
    executeAction: async (action: any) => {
      const handlers = action.dialogueChoices?.map((choice: any) => choice.handler) ?? [];
      invoked.push(handlers);
      if (handlers.includes('NodeExit')) screen = 'field';
      if (handlers.includes('NodeSetTwo')) {
        value = 2;
        menu = [{ id: 1, text: 'Goodbye', procedureName: 'NodeExit', procedureIndex: 4, messageListId: 7, messageId: 3 }];
      }
      if (handlers.includes('NodeGoal')) value = 3;
      if (action.targetSelector === 'script-index:10' && !handlers.includes('NodeExit')) {
        screen = 'dialog';
        if (handlers.length === 0) menu = [{ id: 1, text: 'Goal', procedureName: 'NodeGoal', procedureIndex: 5, messageListId: 7, messageId: 4 }];
      }
      const postTransitionReads: Record<string, any> = {};
      for (const factKey of action.expectedFactKeys) postTransitionReads[factKey] = { factKey, status: 'ok', value, revision: value };
      return { accepted: true, revisionBefore: value, revisionAfter: value, events: [], confirmedDialogueHandlers: handlers, postTransitionReads };
    },
  } as any;

  const result = await runLiveLoop(adapted.index, ce, {
    request: { version: 1, start: { state: { 'global:1': 0 } }, goal: { gte: ['global:1', 3] } },
    skipReplay: true,
  });

  assert.equal(result.status, 'verified-once');
  assert.equal(result.stopReason, 'verified-once-skip-replay');
  assert.deepEqual(invoked, [['NodeStart', 'NodeSetTwo'], ['NodeExit'], [], ['NodeGoal']]);
  assert.equal(result.proofs.at(-1)?.postTransitionValues['global:1'], 3);
});

test('only neutral options to empty handlers are eligible as automatic exits', () => {
  const adapted = adaptGraph({
    project: 'safe-neutral-exit-classification', engine: 'ce', edges: [],
    nodes: [{ id: 'script:dialog', kind: 'script', label: 'dialog', props: { procedures: {
      talk_p_proc: { options: [
        { to: 'NodeExit', msg: 1, messageListId: 7, reaction: 'neutral' },
        { to: 'NodeBad', msg: 2, messageListId: 7, reaction: 'bad' },
        { to: 'NodeUnknown', msg: 3, messageListId: 7 },
        { to: 'NodeEffect', msg: 4, messageListId: 7, reaction: 'neutral' },
      ] },
      NodeExit: { blocks: [1] },
      NodeBad: { blocks: [2] },
      NodeUnknown: { blocks: [3] },
      NodeEffect: { effects: [{ do: 'set_global_var', args: ['1', '1'] }] },
    } } }],
  } as RawGraph, { graphPath: 'safe-neutral-exit-classification.json' });

  assert.deepEqual(adapted.index.owners['script:dialog'].safeNeutralExitOptions, [
    { handler: 'NodeExit', messageListId: 7, messageId: 1 },
  ]);
});

test('live dialogue binding accepts unique handlers without message IDs and rejects procedure zero', () => {
  const live = [
    { id: 1, key: 49, text: 'Changed wording', procedureName: 'NodeNext', procedureIndex: 4 },
  ];
  assert.equal(resolveDialogueOption({ handler: 'NodeNext' }, live).option?.id, 1);
  assert.match(resolveDialogueOption({ handler: 'NodeNext', handlerIndex: 0 }, live).reason ?? '', /not dispatchable/);
  assert.match(resolveDialogueOption({ handler: 'NodeNext' }, [
    ...live,
    { id: 2, key: 50, text: 'Another wording', procedureName: 'NodeNext', procedureIndex: 4, messageListId: 7, messageId: 12 },
  ]).reason ?? '', /ambiguous/);
  assert.equal(resolveDialogueOption({ handler: 'NodeNext', messageListId: 7, msg: 12 }, [
    ...live,
    { id: 2, key: 50, text: 'Another wording', procedureName: 'NodeNext', procedureIndex: 4, messageListId: 7, messageId: 12 },
  ]).option?.id, 2);
});

test('operator dialogue action binds the current menu identity and refuses ambiguous dispatch', () => {
  const live = {
    ok: true,
    revision: 42,
    screen: 'dialog',
    menuGeneration: 7,
    speakerId: 504,
    scriptName: 'scripts\\ACMynoc.int',
    dialogOptions: [
      { id: 1, index: 1, key: 49, text: 'Changed wording', procedureName: 'Node003', procedureIndex: 20, messageListId: 10, messageId: 154 },
      { id: 2, index: 2, key: 50, text: 'Other choice', procedureName: 'Node004', procedureIndex: 21, messageListId: 10, messageId: 155 },
    ],
    targets: [],
  };
  const bound = bindLiveDialogueAction(2, live, 'token-1');
  assert.deepEqual(bound.payload, {
    option: 2,
    expectedRevision: 42,
    expectedMenuGeneration: 7,
    expectedSpeakerId: 504,
    expectedScriptName: 'scripts\\ACMynoc.int',
    expectedHandler: 'Node004',
    expectedMessageListId: 10,
    expectedMessageId: 155,
    actionToken: 'token-1',
  });
  const noMessageIds = bindLiveDialogueAction(1, {
    ...live,
    dialogOptions: [{ id: 1, index: 1, key: 49, text: 'Renamed option', procedureName: 'Node003', procedureIndex: 20 }],
  }, 'token-no-msg');
  assert.equal(noMessageIds.payload?.expectedHandler, 'Node003');
  assert.equal(noMessageIds.payload?.expectedMessageId, undefined);
  assert.match(bindLiveDialogueAction(3, live, 'token-2').reason ?? '', /not present/);
  assert.match(bindLiveDialogueAction(1, {
    ...live,
    dialogOptions: [live.dialogOptions[0], { ...live.dialogOptions[1], procedureName: 'Node003', messageListId: 10, messageId: 154 }],
  }, 'token-3').reason ?? '', /ambiguous/);
  assert.match(bindLiveDialogueAction(1, {
    ...live,
    dialogOptions: [{ ...live.dialogOptions[0], procedureIndex: 0 }],
  }, 'token-4').reason ?? '', /not dispatchable/);
});

test('dialogue index keeps every sibling handler path to its effect', () => {
  const adapted = adaptGraph({
    project: 'sibling-dialog-options',
    engine: 'ce',
    nodes: [
      {
        id: 'script:dialog', kind: 'script', label: 'dialog',
        props: { procedures: {
          talk_p_proc: { options: [{ to: 'Node001', msg: 1 }] },
          Node001: { options: [{ to: 'NodeLeft', msg: 2 }, { to: 'NodeRight', msg: 3 }] },
          NodeLeft: { effects: [{ do: 'set_global_var', args: ['1', '1'] }] },
          NodeRight: { effects: [{ do: 'set_global_var', args: ['1', '2'] }] },
        } },
      },
      { id: 'variable:1', kind: 'variable', label: 'GVAR_TEST', props: { number: 1, initial: 0 } },
    ],
    edges: [],
  }, { graphPath: 'sibling-options.json' });
  const action = adapted.index.actions.find((entry) => entry.id === 'act:script:dialog:talk_p_proc');
  assert.ok(action);
  assert.ok(action.outcomes.some((outcome) => outcome.dialogueChoices?.some((choice) => choice.handler === 'NodeRight')
    && outcome.changes.some((change) => change.factKey === 'global:1' && change.value === 2)));
});

function withTempDir(fn: (dir: string) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-route-p2-'));
  try {
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Synthetic Graph 1 (based on the plan's synthetic example):
// Exit A -> B requires `all(at(A), any(pass >= 1, skill >= 60), not(locked))`.
// Pass branch consumes 1 pass. Later Gate B -> C ALSO consumes 1 pass!
// Player starts at A with pass=1, skill=70, locked=false:
//   - Route 1 (skill at A->B, save pass for B->C): FEASIBLE!
//   - Route 2 (earn extra pass at A, then use pass at A->B and pass at B->C): FEASIBLE (distinct alternative)!
//   - Shortcut (use only pass at A->B, then try B->C with pass=0): REJECTED (consumed-item conflict)!
function makeGateGraph(): RawGraph {
  const actions: ActionRecord[] = [
    {
      id: 'act:earn_pass',
      verb: 'talk',
      targetSelector: 'script:quartermaster',
      trigger: 'talk_p_proc',
      precondition: {
        kind: 'cmp',
        op: 'eq',
        left: { kind: 'fact', key: 'location:map', scope: 'location' },
        right: { kind: 'literal', value: 'A' },
      },
      outcomes: [
        {
          id: 'out:grant_pass',
          guard: {
            kind: 'cmp',
            op: 'eq',
            left: { kind: 'fact', key: 'global:10', scope: 'global' },
            right: { kind: 'literal', value: 0 },
          },
          changes: [
            { factKey: 'item:dude:pass', op: 'delta', delta: 1 },
            { factKey: 'global:10', op: 'set', value: 1 },
          ],
          outcomeClass: 'success',
          evidenceIds: ['ev:earn_pass'],
        },
      ],
      estimatedCost: 3,
      dependencies: ['script:quartermaster'],
      evidenceIds: ['ev:earn_pass'],
    },
    {
      id: 'act:exit_ab_pass',
      verb: 'use-item',
      targetSelector: 'exit:A-to-B',
      trigger: 'use_obj_on_p_proc',
      precondition: {
        kind: 'all',
        items: [
          {
            kind: 'cmp',
            op: 'eq',
            left: { kind: 'fact', key: 'location:map', scope: 'location' },
            right: { kind: 'literal', value: 'A' },
          },
          {
            kind: 'cmp',
            op: 'gte',
            left: { kind: 'fact', key: 'item:dude:pass', scope: 'item' },
            right: { kind: 'literal', value: 1 },
          },
          {
            kind: 'not',
            item: {
              kind: 'cmp',
              op: 'eq',
              left: { kind: 'fact', key: 'local:exit_ab:locked', scope: 'local' },
              right: { kind: 'literal', value: true },
            },
          },
        ],
      },
      outcomes: [
        {
          id: 'out:pass_ab',
          guard: { kind: 'const', value: true },
          changes: [
            { factKey: 'item:dude:pass', op: 'delta', delta: -1 },
            { factKey: 'location:map', op: 'set', value: 'B' },
          ],
          outcomeClass: 'success',
          evidenceIds: ['ev:exit_ab_pass'],
        },
      ],
      estimatedCost: 1,
      dependencies: ['map:A'],
      evidenceIds: ['ev:exit_ab_pass'],
    },
    {
      id: 'act:exit_ab_skill',
      verb: 'use-skill',
      targetSelector: 'exit:A-to-B',
      trigger: 'use_skill_on_p_proc',
      precondition: {
        kind: 'all',
        items: [
          {
            kind: 'cmp',
            op: 'eq',
            left: { kind: 'fact', key: 'location:map', scope: 'location' },
            right: { kind: 'literal', value: 'A' },
          },
          {
            kind: 'cmp',
            op: 'gte',
            left: { kind: 'fact', key: 'skill:dude:lockpick', scope: 'skill' },
            right: { kind: 'literal', value: 60 },
          },
          {
            kind: 'not',
            item: {
              kind: 'cmp',
              op: 'eq',
              left: { kind: 'fact', key: 'local:exit_ab:locked', scope: 'local' },
              right: { kind: 'literal', value: true },
            },
          },
        ],
      },
      outcomes: [
        {
          id: 'out:skill_ab',
          guard: { kind: 'const', value: true },
          changes: [{ factKey: 'location:map', op: 'set', value: 'B' }],
          outcomeClass: 'success',
          evidenceIds: ['ev:exit_ab_skill'],
        },
        {
          id: 'out:skill_ab_fail',
          guard: { kind: 'const', value: true },
          changes: [{ factKey: 'local:exit_ab:locked', op: 'set', value: true }],
          outcomeClass: 'failure',
          irreversible: true,
          evidenceIds: ['ev:exit_ab_skill_fail'],
        },
      ],
      estimatedCost: 2,
      dependencies: ['map:A'],
      evidenceIds: ['ev:exit_ab_skill'],
    },
    {
      id: 'act:exit_ab_tunnel',
      verb: 'travel',
      targetSelector: 'exit:A-tunnel-B',
      trigger: 'spatial_p_proc',
      precondition: {
        kind: 'cmp',
        op: 'eq',
        left: { kind: 'fact', key: 'location:map', scope: 'location' },
        right: { kind: 'literal', value: 'A' },
      },
      outcomes: [
        {
          id: 'out:tunnel_ab',
          guard: { kind: 'const', value: true },
          changes: [{ factKey: 'location:map', op: 'set', value: 'B' }],
          outcomeClass: 'success',
          evidenceIds: ['ev:tunnel_ab'],
        },
      ],
      estimatedCost: 6,
      dependencies: ['map:A'],
      evidenceIds: ['ev:tunnel_ab'],
    },
    {
      id: 'act:gate_bc',
      verb: 'use-item',
      targetSelector: 'exit:B-to-C',
      trigger: 'use_obj_on_p_proc',
      precondition: {
        kind: 'all',
        items: [
          {
            kind: 'cmp',
            op: 'eq',
            left: { kind: 'fact', key: 'location:map', scope: 'location' },
            right: { kind: 'literal', value: 'B' },
          },
          {
            kind: 'cmp',
            op: 'gte',
            left: { kind: 'fact', key: 'item:dude:pass', scope: 'item' },
            right: { kind: 'literal', value: 1 },
          },
        ],
      },
      outcomes: [
        {
          id: 'out:pass_bc',
          guard: { kind: 'const', value: true },
          changes: [
            { factKey: 'item:dude:pass', op: 'delta', delta: -1 },
            { factKey: 'location:map', op: 'set', value: 'C' },
          ],
          outcomeClass: 'success',
          evidenceIds: ['ev:gate_bc'],
        },
      ],
      estimatedCost: 1,
      dependencies: ['map:B'],
      evidenceIds: ['ev:gate_bc'],
    },
  ];

  return {
    project: 'synthetic-gate-puzzle',
    engine: 'ce',
    nodes: [
      { id: 'map:A', kind: 'map', label: 'Sector A' },
      { id: 'map:B', kind: 'map', label: 'Sector B' },
      { id: 'variable:10', kind: 'variable', label: 'GVAR_EXTRA_PASS_TAKEN', props: { number: 10, initial: 0 } },
    ],
    edges: [],
    actions,
  };
}

test('Pass check: finds two distinct feasible alternatives and rejects consumed-item conflict', () => {
  const adapted = adaptGraph(makeGateGraph(), { graphPath: 'gate.json' });
  indexObjectives(adapted);

  const request: RouteRequest = {
    version: 1,
    start: {
      checkpoint: 'start-a',
      state: {
        'location:map': 'A',
        'item:dude:pass': 1,
        'skill:dude:lockpick': 70,
        'local:exit_ab:locked': false,
        'global:10': 0,
      },
    },
    goal: { eq: ['location:map', 'C'] },
    limits: { expansions: 500 },
  };

  const result = searchRoutes(adapted.index, { request, topK: 3 });
  assert.equal(result.status, 'candidate');
  assert.ok(result.candidates.length >= 2, `expected at least 2 distinct alternatives, got ${result.candidates.length}`);

  // Verify NO candidate uses exit_ab_pass without first earning an extra pass!
  for (const cand of result.candidates) {
    const ids = cand.steps.map((s) => s.actionId);
    if (ids.includes('act:exit_ab_pass')) {
      assert.ok(
        ids.includes('act:earn_pass') && ids.indexOf('act:earn_pass') < ids.indexOf('act:exit_ab_pass'),
        `consumed-item conflict should have been rejected: ${ids.join(' -> ')}`,
      );
    }
    assert.equal(cand.changedFacts['location:map'], 'C');
  }

  // Verify consumed-item threat was detected in the backward slice.
  assert.ok(result.slice.threats.some((t) => t.kind === 'consumes' && t.factKey === 'item:dude:pass'));
});

test('Pass check: rejects known lockout and routes via unlocked alternative', () => {
  const adapted = adaptGraph(makeGateGraph(), { graphPath: 'gate.json' });
  indexObjectives(adapted);

  // local:exit_ab:locked is TRUE -> both pass and skill exits at A->B are blocked!
  // Search must reject them and find the tunnel route (A -> B via tunnel, then B -> C via pass).
  const request: RouteRequest = {
    version: 1,
    start: {
      checkpoint: 'locked-a',
      state: {
        'location:map': 'A',
        'item:dude:pass': 1,
        'skill:dude:lockpick': 70,
        'local:exit_ab:locked': true,
        'global:10': 0,
      },
    },
    goal: { eq: ['location:map', 'C'] },
    limits: { expansions: 500 },
  };

  const result = searchRoutes(adapted.index, { request, topK: 2 });
  assert.equal(result.status, 'candidate');
  assert.ok(result.candidates.length >= 1);
  assert.ok(result.stats.prunedFalseGuard > 0, 'expected locked exits to be pruned');
  for (const cand of result.candidates) {
    const ids = cand.steps.map((s) => s.actionId);
    assert.ok(!ids.includes('act:exit_ab_pass'), 'locked pass exit must be rejected');
    assert.ok(!ids.includes('act:exit_ab_skill'), 'locked skill exit must be rejected');
    assert.ok(ids.includes('act:exit_ab_tunnel'), 'expected unlocked tunnel fallback');
  }
});

test('Pass check: terminates on a cyclic graph under budget and reports cycles', () => {
  // Cyclic repeatable gain: action increments global:50 by +1 forever, goal requires global:50 == -5 (unreachable)
  // plus mutual dependency cycle between global:50 and global:51.
  const cyclicGraph: RawGraph = {
    project: 'synthetic-cycle',
    engine: 'ce',
    nodes: [
      { id: 'variable:50', kind: 'variable', label: 'GVAR_LOOP_A', props: { number: 50, initial: 0 } },
      { id: 'variable:51', kind: 'variable', label: 'GVAR_LOOP_B', props: { number: 51, initial: 0 } },
    ],
    edges: [],
    actions: [
      {
        id: 'act:inc_a',
        verb: 'use',
        targetSelector: 'obj:wheel_a',
        trigger: 'use_p_proc',
        precondition: {
          kind: 'cmp',
          op: 'gte',
          left: { kind: 'fact', key: 'global:51', scope: 'global' },
          right: { kind: 'literal', value: 0 },
        },
        outcomes: [
          {
            id: 'out:a_plus',
            guard: { kind: 'const', value: true },
            changes: [{ factKey: 'global:50', op: 'delta', delta: 1 }],
            outcomeClass: 'success',
            evidenceIds: ['ev:a'],
          },
        ],
        estimatedCost: 1,
        dependencies: [],
        evidenceIds: ['ev:a'],
      },
      {
        id: 'act:inc_b',
        verb: 'use',
        targetSelector: 'obj:wheel_b',
        trigger: 'use_p_proc',
        precondition: {
          kind: 'cmp',
          op: 'gte',
          left: { kind: 'fact', key: 'global:50', scope: 'global' },
          right: { kind: 'literal', value: 0 },
        },
        outcomes: [
          {
            id: 'out:b_plus',
            guard: { kind: 'const', value: true },
            changes: [{ factKey: 'global:51', op: 'delta', delta: 1 }],
            outcomeClass: 'success',
            evidenceIds: ['ev:b'],
          },
        ],
        estimatedCost: 1,
        dependencies: [],
        evidenceIds: ['ev:b'],
      },
    ],
  };

  const adapted = adaptGraph(cyclicGraph, { graphPath: 'cycle.json' });
  const result = searchRoutes(adapted.index, {
    request: {
      version: 1,
      goal: { eq: ['global:50', -5] },
      limits: { expansions: 40 },
    },
  });

  assert.equal(result.status, 'budget-exhausted');
  assert.equal(result.stopReason, 'expansion-budget');
  assert.equal(result.stats.expansions, 40);
  assert.ok(result.slice.cycles.length >= 1, 'expected dependency cycle between global:50 and global:51');
});

test('Pass check: explains missing producer on a sparse graph via search + explain CLI', () => {
  withTempDir((dir) => {
    const sparseGraph: RawGraph = {
      project: 'synthetic-sparse-vault',
      engine: 'ce',
      nodes: [
        { id: 'variable:99', kind: 'variable', label: 'GVAR_UNPRODUCED', props: { number: 99, initial: 0 } },
        {
          id: 'quest:1-100-99',
          kind: 'quest',
          label: 'Find Lost Keycard',
          props: { completed_when: '>= 1' },
        },
      ],
      edges: [{ from: 'quest:1-100-99', to: 'variable:99', relation: 'tracked by' }],
    };

    const graphPath = path.join(dir, 'sparse.json');
    const workDir = path.join(dir, 'work');
    fs.writeFileSync(graphPath, JSON.stringify(sparseGraph));

    const routeTs = path.resolve('tools/route.ts');
    execFileSync(process.execPath, [routeTs, 'index', '--graph', graphPath, '--work', workDir], { encoding: 'utf8' });
    const searchOut = execFileSync(process.execPath, [routeTs, 'search', '--work', workDir, '--top', '3'], { encoding: 'utf8' });
    assert.match(searchOut, /search blocked/);
    assert.match(searchOut, /1 missing producer/);

    const explainOut = execFileSync(process.execPath, [routeTs, 'explain', '--work', workDir, '--tokens', '400'], { encoding: 'utf8' });
    assert.match(explainOut, /## Critical caveats/);
    assert.match(explainOut, /missing-producer global:99/);
    assert.match(explainOut, /conservative chars\/4 estimate/);
  });
});

test('Derived procedure chains across calls/options work end-to-end in search', () => {
  const dialogGraph: RawGraph = {
    project: 'synthetic-dialog-chain',
    engine: 'ce',
    nodes: [
      { id: 'variable:77', kind: 'variable', label: 'GVAR_STAGE', props: { number: 77, initial: 0 } },
      {
        id: 'script:npc_one',
        kind: 'script',
        label: 'npc_one',
        props: {
          procedures: {
            talk_p_proc: {
              calls: [{ to: 'Node001' }],
            },
            Node001: {
              options: [
                { iq: 4, msg: 100, to: 'Node002', reaction: 'neutral', when: ['global_var(GVAR_STAGE) == 0'] },
                { iq: 4, msg: 101, to: 'Node003', reaction: 'good', when: ['global_var(GVAR_STAGE) == 1'] },
              ],
            },
            Node002: {
              effects: [{ do: 'set_global_var', args: ['GVAR_STAGE', '1'] }],
            },
            Node003: {
              effects: [{ do: 'set_global_var', args: ['GVAR_STAGE', '2'] }],
            },
          },
        },
      },
    ],
    edges: [],
  };

  const adapted = adaptGraph(dialogGraph, { graphPath: 'dialog.json' });
  const result = searchRoutes(adapted.index, {
    request: {
      version: 1,
      start: { character: { intelligence: 5, smoothTalker: 0 } },
      goal: { gte: ['global:77', 2] },
    },
  });

  assert.equal(result.status, 'candidate');
  assert.equal(result.candidates[0].steps.length, 2);
  assert.equal(result.candidates[0].changedFacts['global:77'], 2);

  // Verify renderExplanation formats the dossier cleanly.
  const dossier = renderExplanation(adapted.index, { searchResult: result, tokenBudget: 600 });
  assert.match(dossier.text, /cand:1 \[supported\]/);
  assert.ok(dossier.estimatedTokens <= 600);
});
