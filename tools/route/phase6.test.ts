// Phase 6 pass-check test suite: prefix reuse across branches, patched ancestor & stale visited
// map rejection, non-dialogue dependency invalidation, and compile staging without stale reuse.
// Run: node --test tools/route/phase6.test.ts

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { adaptGraph, type RawGraph } from './adapter.ts';
import {
  checkCheckpointCompatibility,
  findAffectedSections,
  selectCompatibleAncestor,
  stageCompiledOutputs,
  type CheckpointManifest,
  type CompatibilityEnvironment,
} from './checkpoints.ts';
import { ROUTE_SCHEMA_VERSION, type CandidateSection } from './schema.ts';

function baseEnv(): CompatibilityEnvironment {
  return {
    engineBinaryHash: 'eng-hash-1',
    modFingerprint: 'mod-fp-1',
    globalLayoutHash: 'gam-hash-1',
    currentMapHashes: { 'map:hub': 'hub-v1', 'map:vault': 'vault-v1' },
    currentResourceHashes: {},
    characterBuildHash: 'build-int5',
    requireUnassisted: true,
  };
}

function makeManifest(overrides: Partial<CheckpointManifest>): CheckpointManifest {
  return {
    version: ROUTE_SCHEMA_VERSION,
    id: 'cp:root',
    name: 'root',
    depth: 1,
    saveHash: 'save-1',
    engineBinaryHash: 'eng-hash-1',
    protocolCapabilities: ['gvar', 'mvar', 'stat'],
    modFingerprint: 'mod-fp-1',
    globalLayoutHash: 'gam-hash-1',
    resourceHashes: {},
    visitedMaps: { 'map:hub': 'hub-v1' },
    characterBuildHash: 'build-int5',
    selectedOutcomes: [],
    patched: false,
    assistedActions: [],
    isolated: false,
    rngPolicy: 'normal',
    observedFacts: { 'global:10': 1, 'location:map': 'map:hub' },
    pendingTimers: [],
    proofIds: ['proof:1'],
    ...overrides,
  };
}

test('Pass check Phase 6: reuses a compatible prefix across two distinct branches', () => {
  const env = baseEnv();
  const sharedPrefix = makeManifest({
    id: 'cp:prefix',
    name: 'after-unlock',
    depth: 2,
    observedFacts: { 'global:10': 2, 'location:map': 'map:hub' },
  });

  // Branch A enters when global:10 >= 2; Branch B also enters when global:10 >= 2 and location:map == map:hub.
  const branchAEntry = {
    kind: 'cmp' as const,
    op: 'gte' as const,
    left: { kind: 'fact' as const, key: 'global:10', scope: 'global' as const },
    right: { kind: 'literal' as const, value: 2 },
  };
  const branchBEntry = {
    kind: 'all' as const,
    items: [
      branchAEntry,
      {
        kind: 'cmp' as const,
        op: 'eq' as const,
        left: { kind: 'fact' as const, key: 'location:map', scope: 'location' as const },
        right: { kind: 'literal' as const, value: 'map:hub' },
      },
    ],
  };

  const selA = selectCompatibleAncestor([sharedPrefix], env, branchAEntry);
  const selB = selectCompatibleAncestor([sharedPrefix], env, branchBEntry);
  assert.equal(selA.selected?.id, 'cp:prefix');
  assert.equal(selB.selected?.id, 'cp:prefix');
});

test('Pass check Phase 6: rejects a patched ancestor and a stale visited map', () => {
  const env = baseEnv();
  const entry = { kind: 'const' as const, value: true };

  // 1. Child checkpoint looks clean itself, but its ancestor was patched -> MUST be rejected!
  const patchedAncestor = makeManifest({ id: 'cp:patched_parent', depth: 1, patched: true });
  const cleanChild = makeManifest({ id: 'cp:child_of_patched', depth: 2, parentId: 'cp:patched_parent', patched: false });
  const cleanFallback = makeManifest({ id: 'cp:clean_root', depth: 1, patched: false });

  assert.equal(checkCheckpointCompatibility(cleanChild, env, entry).compatible, false);
  assert.equal(checkCheckpointCompatibility({ ...cleanFallback, patched: undefined as any }, env, entry).compatible, false);
  const sel = selectCompatibleAncestor([patchedAncestor, cleanChild, cleanFallback], env, entry);
  assert.equal(sel.selected?.id, 'cp:clean_root');
  assert.ok(sel.rejected.some((r) => r.id === 'cp:child_of_patched' && r.reasons.some((msg) => msg.includes('patched'))));

  // 2. Stale visited map: map:hub changed from hub-v1 to hub-v2 -> save retaining hub-v1 MUST be rejected!
  const envUpdatedMap: CompatibilityEnvironment = {
    ...env,
    currentMapHashes: { ...env.currentMapHashes, 'map:hub': 'hub-v2' },
  };
  const staleCheck = checkCheckpointCompatibility(cleanFallback, envUpdatedMap, entry);
  assert.equal(staleCheck.compatible, false);
  assert.ok(staleCheck.reasons.some((r) => r.includes('stale visited map "map:hub"')));
});

test('Pass check Phase 6: non-dialogue dependency change rebuilds only the affected section', () => {
  const raw: RawGraph = {
    project: 'synthetic-watch',
    engine: 'ce',
    nodes: [
      { id: 'map:entry', kind: 'map', label: 'Entry' },
      { id: 'map:reactor', kind: 'map', label: 'Reactor' },
    ],
    edges: [],
    actions: [
      {
        id: 'act:talk_intro',
        verb: 'talk',
        targetSelector: 'script:intro',
        trigger: 'talk_p_proc',
        precondition: { kind: 'const', value: true },
        outcomes: [],
        dependencies: ['script:intro', 'map:entry'],
        evidenceIds: [],
      },
      {
        id: 'act:use_valve',
        verb: 'use',
        targetSelector: 'obj:cooling_valve',
        trigger: 'use_p_proc',
        precondition: { kind: 'const', value: true },
        outcomes: [],
        dependencies: ['script:valve_obj', 'map:reactor'],
        evidenceIds: [],
      },
    ],
  };

  const adapted = adaptGraph(raw, { graphPath: 'watch.json' });
  const sections: CandidateSection[] = [
    {
      id: 'sec:dialog',
      entryPredicate: { kind: 'const', value: true },
      exitPredicate: { kind: 'const', value: true },
      steps: [
        {
          actionId: 'act:talk_intro',
          outcomeId: 'o1',
          verb: 'talk',
          targetSelector: 'script:intro',
          trigger: 'talk_p_proc',
          expectedChanges: [],
          assumedGuards: [],
          cost: 1,
          evidenceIds: [],
        },
      ],
      dependencies: ['act:talk_intro'],
    },
    {
      id: 'sec:valve_nodialog',
      entryPredicate: { kind: 'const', value: true },
      exitPredicate: { kind: 'const', value: true },
      steps: [
        {
          actionId: 'act:use_valve',
          outcomeId: 'o2',
          verb: 'use',
          targetSelector: 'obj:cooling_valve',
          trigger: 'use_p_proc',
          expectedChanges: [],
          assumedGuards: [],
          cost: 1,
          evidenceIds: [],
        },
      ],
      dependencies: ['act:use_valve'],
    },
  ];

  // Changing non-dialogue script `script:valve_obj` rebuilds `sec:valve_nodialog`, leaving `sec:dialog` untouched.
  const diff = findAffectedSections(
    sections,
    adapted.index,
    { 'script:intro': 'h1', 'script:valve_obj': 'v1', 'map:reactor': 'm1' },
    { 'script:intro': 'h1', 'script:valve_obj': 'v2', 'map:reactor': 'm1' },
  );
  assert.deepEqual(diff.changedDeps, ['script:valve_obj']);
  assert.deepEqual(diff.affectedSectionIds, ['sec:valve_nodialog']);
});

test('Pass check Phase 6: failed compilation cannot reuse old output', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-route-p6-'));
  try {
    const runCopyScripts = path.join(tmp, 'run-copy', 'scripts');

    // First compile succeeds and stages fresh output.
    const okStage = stageCompiledOutputs(
      (stageDir) => {
        fs.writeFileSync(path.join(stageDir, 'valve.int'), 'compiled-v1');
        return { ok: true };
      },
      runCopyScripts,
      tmp,
    );
    assert.equal(okStage.ok, true);
    assert.ok(okStage.outputHashes['valve.int']);

    // Second compile fails -> must return ok:false, reusedOldOutput:false, and NOT report old hashes as valid.
    const failStage = stageCompiledOutputs(
      (stageDir) => {
        fs.writeFileSync(path.join(stageDir, 'valve.int'), 'partial-broken');
        return { ok: false, error: 'sslc syntax error at line 42' };
      },
      runCopyScripts,
      tmp,
    );
    assert.equal(failStage.ok, false);
    assert.equal(failStage.reusedOldOutput, false);
    assert.deepEqual(failStage.outputHashes, {});
    assert.match(failStage.error ?? '', /syntax error/);
    // Run copy was NOT overwritten by broken partial output.
    assert.equal(fs.readFileSync(path.join(runCopyScripts, 'valve.int'), 'utf8'), 'compiled-v1');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
