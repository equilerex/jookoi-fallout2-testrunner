import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const { sweepBaseScripts, isExcludedResourcePath } = createRequire(import.meta.url)('../.agents/skills/jookoi-fallout2-modder/assets/dependency-graph/scanner.js');

function fixture() {
  const nodes = new Map<string, any>([
    ['script:global', { id: 'script:global', kind: 'script', props: { base_archive: true, attachment: 'global, hook or player script' } }],
    ['script:assigned', { id: 'script:assigned', kind: 'script', props: { base_archive: true, attachment: 'assigned by a script' } }],
    ['script:unused', { id: 'script:unused', kind: 'script', props: { base_archive: true, attachment: 'no use found' } }],
    ['script:unknown', { id: 'script:unknown', kind: 'script', props: { base_archive: true } }],
    ['script:mod', { id: 'script:mod', kind: 'script', props: { base_archive: false } }],
    ['variable:unused', { id: 'variable:unused', kind: 'variable', props: { number: 10 } }],
    ['variable:quest', { id: 'variable:quest', kind: 'variable', props: { number: 11 } }],
  ]);
  const edges = new Map<string, any>([
    ['unused-read', { from: 'script:unused', to: 'variable:unused', relation: 'reads' }],
    ['quest-track', { from: 'quest:test', to: 'variable:quest', relation: 'tracked by' }],
  ]);
  nodes.set('quest:test', { id: 'quest:test', kind: 'quest', props: {} });
  return { nodes, edges };
}

test('referenced base sweep preserves the full graph and returns only eligible base scripts for Route', () => {
  const graph = fixture();
  const result = sweepBaseScripts(graph, { canClassify: true });
  assert.deepEqual(result, { candidates: 4, kept: 3, omitted: 1, conservative: false, routeScriptIds: ['script:global', 'script:assigned', 'script:unknown'] });
  assert.ok(graph.nodes.has('script:global'));
  assert.ok(graph.nodes.has('script:assigned'));
  assert.ok(graph.nodes.has('script:unknown'));
  assert.ok(graph.nodes.has('script:mod'));
  assert.ok(graph.nodes.has('script:unused'));
  assert.ok(graph.nodes.has('variable:unused'));
  assert.ok(graph.nodes.has('variable:quest'));
});

test('referenced base sweep keeps all candidates when placement evidence is incomplete', () => {
  const graph = fixture();
  const result = sweepBaseScripts(graph, { canClassify: false });
  assert.deepEqual(result, { candidates: 4, kept: 4, omitted: 0, conservative: true, routeScriptIds: ['script:global', 'script:assigned', 'script:unused', 'script:unknown'] });
  assert.ok(graph.nodes.has('script:unused'));
  assert.ok(graph.nodes.has('variable:unused'));
});

test('all-base option preserves unreferenced archive scripts', () => {
  const graph = fixture();
  const result = sweepBaseScripts(graph, { includeAll: true, canClassify: true });
  assert.deepEqual(result, { candidates: 4, kept: 4, omitted: 0, conservative: false, routeScriptIds: ['script:global', 'script:assigned', 'script:unused', 'script:unknown'] });
  assert.ok(graph.nodes.has('script:unused'));
  assert.ok(graph.nodes.has('variable:unused'));
});

test('sweep excludes savegame and runner checkpoint paths before DAT inspection', () => {
  assert.equal(isExcludedResourcePath('data/SAVEGAME/SLOT10/SAVE.DAT'), true);
  assert.equal(isExcludedResourcePath('f2-checkpoints/01-fools-errand/SAVE.DAT'), true);
  assert.equal(isExcludedResourcePath('mods/mr/scripts/quest.int'), false);
});
