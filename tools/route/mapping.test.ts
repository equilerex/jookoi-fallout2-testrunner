import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRouteMapping, stopsSlice } from './mapping.ts';
import { buildBackwardSlice } from './search.ts';
import type { ActionRecord, PredicateExpr } from './schema.ts';

const nodes = [1, 2, 3, 4, 5].map(number => ({
  kind: 'variable', id: 'v' + number, label: 'GVAR_' + number, props: { number },
}));

test('boolean members keep individual counts and computed writes veto the group', () => {
  const edges = [0, 1].map(value => ({
    from: 'script:a', relation: 'sets', to: 'v' + (value + 1),
    evidence: Array.from({ length: 20 }, (_, i) => ({ procedure: 'p' + i, value })),
  }));
  const mapping = buildRouteMapping({ nodes, edges }, 'test');
  assert.deepEqual(mapping.groups[0].members.map(m => [m.zeroWrites, m.oneWrites]), [[20, 0], [0, 20]]);
  for (const key of ['global:1', 'global:2', 'script:a:1', 'frame:a:1']) assert.ok(stopsSlice(mapping, key, 0));
  const computed = { ...edges[0], evidence: [{ procedure: 'other', value: 'computed' }] };
  assert.deepEqual(buildRouteMapping({ nodes, edges: [...edges, computed] }, 'test').groups, []);
});

test('binary bundles ignore numeric side effects but require complete co-writes', () => {
  const karmaFlags = [1, 2].map(number => ({
    from: 'script:karma', relation: 'sets', to: 'v' + number,
    evidence: Array.from({ length: 20 }, (_, i) => ({ procedure: 'p' + i, value: i % 2 })),
  }));
  const reputation = {
    from: 'script:karma', relation: 'sets', to: 'v3',
    evidence: Array.from({ length: 20 }, (_, i) => ({ procedure: 'p' + i, value: 'computed' })),
  };
  const mapping = buildRouteMapping({ nodes, edges: [...karmaFlags, reputation] }, 'test');
  assert.deepEqual(mapping.groups.map(group => group.members.map(member => member.cellId)), [['global:1', 'global:2']]);
  assert.equal(mapping.cells['global:3'].class, 'ungrouped');
  assert.equal(mapping.cells['global:3'].groupIndex, undefined);

  // Sierra lockout/password-like flags are not a bundle when either has writes outside
  // the common writer set, even if the overlap itself is large.
  const partial = [
    ...Array.from({ length: 20 }, (_, i) => [1, 2].map(number => ({
      from: 'script:sierra', relation: 'sets', to: 'v' + number,
      evidence: [{ procedure: 'joint' + i, value: i % 2 }],
    }))).flat(),
    { from: 'script:sierra', relation: 'sets', to: 'v1', evidence: [{ procedure: 'lockout-only', value: 1 }] },
    { from: 'script:sierra', relation: 'sets', to: 'v2', evidence: [{ procedure: 'password-only', value: 1 }] },
  ];
  assert.deepEqual(buildRouteMapping({ nodes, edges: partial }, 'test').groups, []);
});

test('direct guards and co-writes count as neighbors, transitive writes do not', () => {
  const edges = nodes.map(n => ({ from: 'q' + n.props.number, to: n.id, relation: 'tracked by' }));
  const mapping = buildRouteMapping({ nodes, edges }, 'test');
  const read = (n: number): PredicateExpr => ({ kind: 'truthy', expr: { kind: 'fact', key: 'global:' + n, scope: 'global' } });
  const action = (id: string, guard: PredicateExpr, writes: number[]): ActionRecord => ({
    id, verb: 'talk', trigger: '', targetSelector: '', dependencies: [], evidenceIds: [],
    precondition: { kind: 'const', value: true },
    outcomes: [{ id, guard, outcomeClass: 'success', evidenceIds: [],
      changes: writes.map(n => ({ factKey: 'global:' + n, op: 'set', value: 1 })) }],
  });
  const actions = [action('direct', read(2), [1, 3]), action('indirect', read(4), [2, 5])];
  const slice = buildBackwardSlice(actions, read(1), [], {}, Infinity, undefined, mapping);
  assert.deepEqual(slice.neighborQuests, ['q2', 'q3']);
  assert.deepEqual(slice.actionIds, ['direct', 'indirect']);
});
