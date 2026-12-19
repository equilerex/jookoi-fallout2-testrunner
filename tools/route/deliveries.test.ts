import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadWorkspaceIndex, writeWorkspaceIndex } from './deliveries.ts';
import { ROUTE_SCHEMA_VERSION, type WorkspaceIndex } from './schema.ts';

test('outcome deliveries split large indexes and reload every route without loss', () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-route-delivery-'));
  try {
    const index: WorkspaceIndex = {
      version: ROUTE_SCHEMA_VERSION,
      createdAt: new Date().toISOString(),
      source: { graphPath: 'fixture', graphHash: 'a'.repeat(64) },
      owners: {},
      facts: {},
      actions: [{
        id: 'act:fixture', verb: 'talk', targetSelector: 'script:fixture', trigger: 'talk_p_proc',
        precondition: { kind: 'const', value: true },
        outcomes: Array.from({ length: 60 }, (_, i) => ({
          id: `out:${i}`,
          guard: { kind: 'const', value: true },
          changes: [],
          elapsedTime: i,
          outcomeClass: 'success',
          irreversible: false,
          evidenceIds: [],
          dialogueChoices: [{ handler: `Node${i}`, text: `choice-${i}-${'x'.repeat(80)}` }],
        })),
        dependencies: [], evidenceIds: [],
      }],
      goals: [], ambiguities: [], gaps: [], evidence: {},
    };

    writeWorkspaceIndex(workDir, index, 1024);
    const stored = JSON.parse(fs.readFileSync(path.join(workDir, 'index.json'), 'utf8'));
    assert.ok(stored.outcomeDeliveries.files.length > 1);
    assert.equal(stored.actions[0].outcomes.length, 0);
    for (const delivery of stored.outcomeDeliveries.files) {
      const full = fs.readFileSync(path.join(workDir, delivery.file), 'utf8');
      assert.ok(Buffer.byteLength(full) <= 1024, `delivery exceeded target shard size: ${delivery.file}`);
      assert.ok(Buffer.byteLength(full) < 1400, `delivery exceeded expected shard size: ${delivery.file}`);
    }

    const hydrated = loadWorkspaceIndex(path.join(workDir, 'index.json'));
    assert.deepEqual(hydrated.actions[0].outcomes, index.actions[0].outcomes);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('outcome delivery loader rejects a missing or modified shard', () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-route-delivery-'));
  try {
    const index: WorkspaceIndex = {
      version: ROUTE_SCHEMA_VERSION, createdAt: new Date().toISOString(),
      source: { graphPath: 'fixture', graphHash: 'b'.repeat(64) }, owners: {}, facts: {},
      actions: [{ id: 'act:fixture', verb: 'talk', targetSelector: 'fixture', trigger: 'talk_p_proc',
        precondition: { kind: 'const', value: true }, outcomes: [{ id: 'out:one', guard: { kind: 'const', value: true }, changes: [], elapsedTime: 0, outcomeClass: 'success', irreversible: false, evidenceIds: [] }], dependencies: [], evidenceIds: [] }],
      goals: [], ambiguities: [], gaps: [], evidence: {},
    };
    writeWorkspaceIndex(workDir, index);
    const manifest = JSON.parse(fs.readFileSync(path.join(workDir, 'index.json'), 'utf8'));
    const shardPath = path.join(workDir, manifest.outcomeDeliveries.files[0].file);
    fs.appendFileSync(shardPath, 'tampered');
    assert.throws(() => loadWorkspaceIndex(path.join(workDir, 'index.json')), /checksum mismatch/);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('outcome delivery writer rejects a single outcome larger than the shard limit', () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-route-delivery-'));
  try {
    const index: WorkspaceIndex = {
      version: ROUTE_SCHEMA_VERSION, createdAt: new Date().toISOString(),
      source: { graphPath: 'fixture', graphHash: 'c'.repeat(64) }, owners: {}, facts: {},
      actions: [{ id: 'act:fixture', verb: 'talk', targetSelector: 'fixture', trigger: 'talk_p_proc',
        precondition: { kind: 'const', value: true }, outcomes: [{ id: 'out:huge', guard: { kind: 'const', value: true }, changes: [], elapsedTime: 0, outcomeClass: 'success', irreversible: false, evidenceIds: [], dialogueChoices: [{ handler: 'Node', text: 'x'.repeat(1000) }] }], dependencies: [], evidenceIds: [] }],
      goals: [], ambiguities: [], gaps: [], evidence: {},
    };
    assert.throws(() => writeWorkspaceIndex(workDir, index, 512), /out:huge exceeds the 512-byte delivery limit/);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});
