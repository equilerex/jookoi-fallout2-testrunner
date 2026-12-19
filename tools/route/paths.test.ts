import assert from 'node:assert/strict';
import test from 'node:test';
import { walkProcedurePaths } from './paths.ts';

const graph = {
  nodes: [{
    id: 'script:demo', kind: 'script', label: 'demo', props: { procedures: {
      talk_p_proc: { calls: [{ to: 'NodeStart', offset: 2 }] },
      NodeStart: { options: [
        { to: 'NodeFlavor', toProcedureIndex: 2, offset: 10, msg: 100, messageListId: 7, when: ['(global_var(1) == 1)'] },
        { to: 'NodeGoal', toProcedureIndex: 3, offset: 20, msg: 101, messageListId: 7 },
        { to: 'ComputedTarget', toProcedureIndex: 0, offset: 30, messageStatus: 'unresolved' },
      ] },
      NodeFlavor: {},
      NodeGoal: {
        effects: [{ do: 'set_global_var', args: ['1', '1'], offset: 42 }],
        writes: [{ kind: 'global', target: '1', value: '1', offset: 42 }],
      },
    } },
  }],
};

test('procedure paths preserve handler identity, guards, and effects', () => {
  const result = walkProcedurePaths(graph, {
    from: 'script:demo::talk_p_proc', to: 'script:demo::NodeGoal', mode: 'paths',
  });
  assert.equal(result.status, 'partial');
  assert.equal(result.candidates.length, 1);
  assert.deepEqual(result.candidates[0].procedures, ['script:demo::talk_p_proc', 'script:demo::NodeStart', 'script:demo::NodeGoal']);
  assert.equal(result.candidates[0].steps[1].edge.messageListId, 7);
  assert.equal(result.candidates[0].steps[1].edge.messageId, 101);
  assert.deepEqual(result.candidates[0].steps[1].edge.guard, []);
  assert.equal(result.candidates[0].effects[0].effects[0].do, 'set_global_var');
});

test('shortest flavor exit and coverage distinguish static options from unresolved handlers', () => {
  const result = walkProcedurePaths(graph, { from: 'script:demo::talk_p_proc', mode: 'shortest-exit' });
  assert.equal(result.status, 'partial');
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].procedures.at(-1), 'script:demo::NodeFlavor');
  assert.equal(result.candidates[0].flavorOnly, true);
  assert.equal(result.optionCoverage.basis, 'static-reachability');
  assert.equal(result.optionCoverage.reachable, 3);
  assert.equal(result.optionCoverage.unresolvedTargets.length, 1);
  assert.match(result.caveats.join(' '), /not evidence that CE displayed/);
});

test('dialogue setup effects remain in the trace but do not count as consequences or stale later guards', () => {
  const lifecycle = { nodes: [
    { id: 'variable:9', kind: 'variable', label: 'GVAR_READY', props: { number: 9, initial: 1 } },
    { id: 'script:flavor', kind: 'script', label: 'flavor', props: { procedures: {
      talk_p_proc: { effects: [{ do: 'start_gdialog', args: [] }], calls: [{ to: 'Node001', offset: 1 }] },
      Node001: { options: [{ to: 'NodeEnd', toProcedureIndex: 2, offset: 2, when: ['(global_var(9) == 1)'] }] },
      NodeEnd: {},
    } } },
  ] };
  const result = walkProcedurePaths(lifecycle, {
    from: 'script:flavor::talk_p_proc', mode: 'shortest-exit', start: { newGame: true },
  });
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].flavorOnly, true);
  assert.equal(result.candidates[0].steps[1].edge.guardStatus, 'true');
  assert.equal(result.candidates[0].effects[0].effects[0].do, 'start_gdialog');
});

test('coverage mode reports every statically reachable option call site', () => {
  const result = walkProcedurePaths(graph, { from: 'script:demo::talk_p_proc', mode: 'coverage' });
  assert.equal(result.status, 'partial');
  assert.equal(result.candidates.length, 0);
  assert.equal(result.optionCoverage.reachable, 3);
  assert.equal(result.optionCoverage.totalInGraph, 3);
  assert.equal(result.optionCoverage.notReachableFromStart.length, 0);
});

test('goal-effect search finds semantic producers and excludes forbidden effects', () => {
  const result = walkProcedurePaths(graph, {
    from: 'script:demo::talk_p_proc', goalEffect: 'set_global_var', mode: 'goal',
    forbiddenEffects: ['open_barter'],
  });
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].procedures.at(-1), 'script:demo::NodeGoal');
  const excluded = walkProcedurePaths(graph, {
    from: 'script:demo::talk_p_proc', to: 'script:demo::NodeGoal', mode: 'paths',
    forbiddenEffects: ['set_global_var'],
  });
  assert.equal(excluded.candidates.length, 0);
  assert.equal(excluded.status, 'partial');
});

test('procedure paths allow bounded hub revisits', () => {
  const cyclic = { nodes: [{ id: 'script:loop', kind: 'script', label: 'loop', props: { procedures: {
    Start: { calls: [{ to: 'Hub', offset: 1 }] },
    Hub: { calls: [{ to: 'Hub', offset: 2 }, { to: 'End', offset: 3 }] },
    End: {},
  } } }] };
  const result = walkProcedurePaths(cyclic, {
    from: 'script:loop::Start', to: 'script:loop::End', mode: 'paths', procedureVisitLimit: 2,
  });
  assert.ok(result.candidates.some((candidate) => candidate.procedures.filter((ref) => ref === 'script:loop::Hub').length === 2));
  assert.equal(result.stats.procedureVisitLimit, 2);
});

test('IQ, SPECIAL, skill, and quest-state assumptions classify visible and hidden options', () => {
  const guarded = { nodes: [{ id: 'script:guards', kind: 'script', label: 'guards', props: { procedures: {
    Talk: { options: [
      { to: 'HighIQ', toProcedureIndex: 2, offset: 1, iq: 7 },
      { to: 'LowIQ', toProcedureIndex: 3, offset: 2, iq: -7 },
      { to: 'SkillGate', toProcedureIndex: 4, offset: 3, when: ['(has_skill(dude_obj, SKILL_SPEECH) >= 70)'] },
      { to: 'QuestGate', toProcedureIndex: 5, offset: 4, when: ['(global_var(900) == 1)'] },
      { to: 'StatGate', toProcedureIndex: 6, offset: 5, when: ['(get_critter_stat(dude_obj, STAT_INTELLIGENCE) > 5)'] },
      { to: 'UnknownGate', toProcedureIndex: 7, offset: 6, when: ['(local_var(0) == 1)'] },
    ] },
    HighIQ: {}, LowIQ: {}, SkillGate: {}, QuestGate: {}, StatGate: {}, UnknownGate: {},
  } } }] };
  const assumptions = {
    newGame: true,
    state: { 'global:900': 1 },
    character: { intelligence: 6, smoothTalker: 0, skills: { speech: 75 } },
  };
  const result = walkProcedurePaths(guarded, { from: 'script:guards::Talk', mode: 'coverage', start: assumptions });
  assert.equal(result.optionCoverage.totalInGraph, 6);
  assert.equal(result.optionCoverage.reachable, 5);
  assert.equal(result.optionCoverage.visibleGivenAssumptions, 4);
  assert.equal(result.optionCoverage.hiddenByKnownGuard, 1);
  assert.equal(result.optionCoverage.unknownVisibility, 1);
  assert.equal(result.optionCoverage.hiddenByKnownGuardCallSites[0].to?.procedure, 'HighIQ');
  assert.equal(result.optionCoverage.unknownVisibilityCallSites[0].to?.procedure, 'UnknownGate');

  const highIqOnly = walkProcedurePaths(guarded, {
    from: 'script:guards::Talk', to: 'script:guards::HighIQ', mode: 'paths', start: assumptions,
  });
  assert.equal(highIqOnly.candidates.length, 0);
});

test('guards after state-changing procedures remain unknown instead of being pruned from the start snapshot', () => {
  const stateful = { nodes: [{ id: 'script:stateful', kind: 'script', label: 'stateful', props: { procedures: {
    Talk: {
      effects: [{ do: 'set_global_var', args: ['900', '1'], offset: 1 }],
      options: [{ to: 'Gate', toProcedureIndex: 2, offset: 2, when: ['(global_var(900) == 1)'] }],
    },
    Gate: { effects: [{ do: 'set_global_var', args: ['901', '1'], offset: 3 }] },
  } } }] };
  const result = walkProcedurePaths(stateful, {
    from: 'script:stateful::Talk', to: 'script:stateful::Gate', mode: 'paths',
    start: { newGame: true, state: { 'global:900': 0 } },
  });
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].guardStatus, 'unknown');
  assert.match(result.caveats.join(' '), /does not execute procedure effects as state transitions/);
});
