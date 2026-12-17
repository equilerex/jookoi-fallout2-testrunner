// Phase 1 pass-check test suite using two unrelated synthetic graphs and mod layouts.
// Run: node --test tools/route/phase1.test.ts

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { adaptGraph, decodePackedObjectScriptRef, type RawGraph } from './adapter.ts';
import { renderExplanation } from './explain.ts';
import { buildFactLookup, indexObjectives } from './objectives.ts';
import {
  evaluatePredicate,
  iqGuardPredicate,
  parseCondition,
  type ParseContext,
} from './predicate.ts';
import { validateRawGraph, validateRequest } from './schema.ts';

// ---------- Synthetic Graph A: "Harbor Relay" ----------
// Uses standard mod layout (data/scripts.lst + text/english/dialog/<script>.msg),
// tracked quest with `>= 3` satisfied by a write above threshold (`5`),
// terminal `endgame_slideshow` guarded by unknown `local_var(2) == 1`,
// and two distinct variable owners sharing the same label `GVAR_DUP_FLAG`.
function makeHarborGraph(): RawGraph {
  return {
    project: 'synthetic-harbor-relay',
    engine: 'ce',
    coverage: [
      { domain: 'scripts', status: 'ok', detail: '2 compiled scripts scanned' },
      { domain: 'maps', status: 'partial', detail: '1 map unreadable', notice: true },
    ],
    nodes: [
      { id: 'map:harbor_pier', kind: 'map', label: 'Harbor Pier', town: 'Harbor' },
      { id: 'variable:41', kind: 'variable', label: 'GVAR_RELAY_STATE', props: { number: 41, initial: 0 } },
      { id: 'variable:42', kind: 'variable', label: 'GVAR_DUP_FLAG', props: { number: 42, initial: 0 } },
      { id: 'variable:43', kind: 'variable', label: 'GVAR_DUP_FLAG', props: { number: 43, initial: 1 } },
      {
        id: 'quest:10-200-41',
        kind: 'quest',
        label: 'Restore Harbor Relay',
        town: 'Harbor',
        props: { town: 'Harbor', shown_when: '>= 1', completed_when: '>= 3' },
      },
      {
        id: 'script:hrb_dock',
        kind: 'script',
        label: 'hrb_dock',
        title: 'Dock Master',
        town: 'Harbor',
        props: {
          procedures: {
            talk_p_proc: {
              options: [
                { iq: 7, msg: 101, to: 'NodeBoost', reaction: 'good', when: ['local_var(2) == 1'] },
                { iq: -3, msg: 102, to: 'NodeDumb', reaction: 'neutral' },
              ],
              effects: [
                // Write ABOVE threshold (5 >= 3) must qualify!
                { do: 'set_global_var', args: ['GVAR_RELAY_STATE', '5'], when: ['local_var(2) == 1'] },
                // Write below threshold (2 < 3) must NOT qualify.
                { do: 'set_global_var', args: ['GVAR_RELAY_STATE', '2'] },
              ],
            },
            NodeFinish: {
              effects: [
                {
                  do: 'endgame_slideshow',
                  args: [],
                  when: ['global_var(GVAR_RELAY_STATE) >= 3', 'local_var(2) == 1'],
                },
                {
                  do: 'set_global_var',
                  args: ['GVAR_DUP_FLAG', '1'],
                  when: ['global_var(GVAR_DUP_FLAG) == 0'],
                },
              ],
            },
          },
        },
      },
      {
        id: 'script:hrb_radio',
        kind: 'script',
        label: 'hrb_radio',
        title: 'Relay Console',
        town: 'Harbor',
        props: {}, // Sparse: no procedures
      },
    ],
    edges: [
      { from: 'map:harbor_pier', to: 'script:hrb_dock', relation: 'has script' },
      { from: 'quest:10-200-41', to: 'variable:41', relation: 'tracked by' },
      { from: 'script:hrb_dock', to: 'variable:41', relation: 'sets', value: 5 },
      { from: 'script:hrb_radio', to: 'variable:41', relation: 'sets', value: 4 },
    ],
  };
}

// ---------- Synthetic Graph B: "Canyon Vault" ----------
// Completely unrelated IDs and layout:
// strict inequality quest `> 4` (write of `4` must NOT qualify, write of `6` MUST qualify),
// terminal `endgame_movie` guarded by unknown `map_var(1) == 2` and `script_variable[0] != 0`,
// absent `coverage` metadata, and a mod folder with ambiguous duplicate `scripts.lst` and `.msg` files.
function makeCanyonGraph(): RawGraph {
  return {
    project: 'synthetic-canyon-vault',
    engine: 'ce',
    nodes: [
      { id: 'map:cnv_sublevel', kind: 'map', label: 'Canyon Sublevel', town: 'Canyon' },
      { id: 'variable:108', kind: 'variable', label: 'GVAR_CORE_LEVEL', props: { number: 108, initial: 1 } },
      {
        id: 'quest:4-510-108',
        kind: 'quest',
        label: 'Overcharge Core',
        town: 'Canyon',
        props: { town: 'Canyon', shown_when: '>= 1', completed_when: '> 4' },
      },
      {
        id: 'script:cnv_gate',
        kind: 'script',
        label: 'cnv_gate',
        title: 'Vault Gatekeeper',
        town: 'Canyon',
        props: {
          procedures: {
            use_p_proc: {
              effects: [
                // Strict inequality `> 4`: 4 does NOT qualify, 6 DOES qualify.
                { do: 'set_global_var', args: ['108', '4'] },
                { do: 'set_global_var', args: ['108', '6'], when: ['map_var(1) == 2'] },
              ],
            },
            map_update_p_proc: {
              effects: [
                {
                  do: 'endgame_movie',
                  args: ['1'],
                  when: ['global_var(108) > 4', 'script_variable[0] != 0'],
                },
              ],
            },
          },
        },
      },
    ],
    edges: [
      { from: 'map:cnv_sublevel', to: 'script:cnv_gate', relation: 'has script' },
      { from: 'quest:4-510-108', to: 'variable:108', relation: 'tracked by' },
      { from: 'script:cnv_gate', to: 'variable:108', relation: 'sets', value: 4 },
      { from: 'script:cnv_gate', to: 'variable:108', relation: 'sets', value: 6 },
    ],
  };
}

function withTempDir(fn: (dir: string) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-route-p1-'));
  try {
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('Pass check 1 & 2: Harbor Relay (Graph A) discovers terminal effect, >= threshold write above target, unknown locals, and preserves ambiguous owners', () => {
  withTempDir((dir) => {
    const modDir = path.join(dir, 'mod-a');
    fs.mkdirSync(path.join(modDir, 'data'), { recursive: true });
    fs.mkdirSync(path.join(modDir, 'text', 'english', 'dialog'), { recursive: true });
    fs.writeFileSync(path.join(modDir, 'data', 'scripts.lst'), 'obj_dude.int ; Player\nhrb_dock.int ; Dock Master\nhrb_radio.int ; Relay\n');
    // Intentionally omit hrb_dock.msg to verify absent dialog-msg reporting.

    const graphPath = path.join(dir, 'harbor.json');
    const raw = makeHarborGraph();
    fs.writeFileSync(graphPath, JSON.stringify(raw));

    const adapted = adaptGraph(raw, { graphPath, modPath: modDir });
    const goals = indexObjectives(adapted);

    // 1. Discovers terminal effect and tracked milestone.
    const terminal = goals.find((g) => g.kind === 'terminal-effect');
    const quest = goals.find((g) => g.kind === 'tracked-milestone');
    assert.ok(terminal, 'expected terminal effect goal on Graph A');
    assert.ok(quest, 'expected tracked milestone goal on Graph A');
    assert.equal(terminal.verifyWhen, 'pre-teardown');
    assert.equal(quest.predicate.kind, 'cmp');
    if (quest.predicate.kind === 'cmp') {
      assert.equal(quest.predicate.op, 'gte');
    }

    // 2. Write above threshold (5 >= 3 from procedure, 4 >= 3 from sparse edge) qualifies; write of 2 does not.
    const writtenValues = quest.producers.map((p) => p.writtenValue);
    assert.ok(writtenValues.includes(5), 'write of 5 should qualify for >= 3');
    assert.ok(writtenValues.includes(4), 'sparse edge write of 4 should qualify for >= 3');
    assert.ok(!writtenValues.includes(2), 'write of 2 must not qualify for >= 3');

    // 3. Unknown local_var(2) stays unknown (never substituted with 0).
    const dockProducer = quest.producers.find((p) => p.scriptId === 'script:hrb_dock');
    assert.ok(dockProducer);
    assert.equal(dockProducer.guardStatus, 'unknown');
    assert.ok(
      dockProducer.unknownReasons.some((r) => r.includes('local:script:hrb_dock:2')),
      `expected scoped local unknown reason, got: ${dockProducer.unknownReasons.join(', ')}`,
    );

    // 4. 1-based script list index resolved cleanly.
    assert.equal(adapted.index.owners['script:hrb_dock'].scriptListIndex, 2);
    assert.equal(adapted.index.owners['script:hrb_radio'].scriptListIndex, 3);

    // 5. Ambiguous variable label GVAR_DUP_FLAG NEVER merges owners variable:42 and variable:43.
    assert.ok(adapted.index.owners['variable:42']);
    assert.ok(adapted.index.owners['variable:43']);
    assert.notEqual(adapted.index.owners['variable:42'].id, adapted.index.owners['variable:43'].id);
    assert.ok(
      adapted.index.ambiguities.some((a) => a.kind === 'variable-label' && a.label === 'GVAR_DUP_FLAG' && a.candidates.length === 2),
      'expected variable-label ambiguity record for GVAR_DUP_FLAG',
    );
    const dupRes = adapted.resolveGlobal('GVAR_DUP_FLAG');
    assert.equal(dupRes.status, 'ambiguous');

    // 6. Absent inputs reported: missing hrb_dock.msg and sparse script without procedures.
    assert.ok(adapted.index.gaps.some((g) => g.domain === 'dialog-msg' && g.status === 'absent'));
    assert.ok(adapted.index.gaps.some((g) => g.domain === 'procedures' && g.status === 'partial'));
  });
});

test('Pass check 1 & 2: Canyon Vault (Graph B) handles strict > threshold, unknown map_var/script_variable, absent coverage, and ambiguous mod files', () => {
  withTempDir((dir) => {
    const modDir = path.join(dir, 'mod-b');
    fs.mkdirSync(path.join(modDir, 'data'), { recursive: true });
    fs.mkdirSync(path.join(modDir, 'patch', 'data'), { recursive: true });
    fs.mkdirSync(path.join(modDir, 'text', 'english', 'dialog'), { recursive: true });
    fs.mkdirSync(path.join(modDir, 'alt', 'english', 'dialog'), { recursive: true });
    // Two scripts.lst files -> must record ambiguity instead of picking largest!
    fs.writeFileSync(path.join(modDir, 'data', 'scripts.lst'), 'cnv_gate.int ; Gate\n');
    fs.writeFileSync(path.join(modDir, 'patch', 'data', 'scripts.lst'), 'obj_dude.int\ncnv_gate.int ; Gate\nother.int\n');
    // Two .msg files for cnv_gate -> must record ambiguity instead of picking first!
    fs.writeFileSync(path.join(modDir, 'text', 'english', 'dialog', 'cnv_gate.msg'), '{100}{}{Gate A}\n');
    fs.writeFileSync(path.join(modDir, 'alt', 'english', 'dialog', 'cnv_gate.msg'), '{100}{}{Gate B}\n');

    const graphPath = path.join(dir, 'canyon.json');
    const raw = makeCanyonGraph();
    fs.writeFileSync(graphPath, JSON.stringify(raw));

    const adapted = adaptGraph(raw, { graphPath, modPath: modDir });
    const goals = indexObjectives(adapted);

    // 1. Discovers terminal effect (endgame_movie) and tracked milestone (> 4).
    const terminal = goals.find((g) => g.kind === 'terminal-effect');
    const quest = goals.find((g) => g.kind === 'tracked-milestone');
    assert.ok(terminal, 'expected endgame_movie terminal goal on Graph B');
    assert.ok(quest, 'expected tracked milestone goal on Graph B');
    assert.equal(quest.predicate.kind, 'cmp');
    if (quest.predicate.kind === 'cmp') {
      assert.equal(quest.predicate.op, 'gt');
    }

    // 2. Strict inequality `> 4`: write of 6 qualifies, write of 4 does NOT qualify!
    const writtenValues = quest.producers.map((p) => p.writtenValue);
    assert.ok(writtenValues.includes(6), 'write of 6 must qualify for > 4');
    assert.ok(!writtenValues.includes(4), 'write of 4 must NOT qualify for strict > 4');

    // 3. Unknown map_var(1) and script_variable[0] stay unknown.
    const gateQuestProd = quest.producers.find((p) => p.writtenValue === 6);
    assert.ok(gateQuestProd);
    assert.equal(gateQuestProd.guardStatus, 'unknown');
    assert.ok(gateQuestProd.unknownReasons.some((r) => r.includes('map:map:cnv_sublevel:1')));

    // Terminal guard is `all(global:108 > 4, script_variable[0] != 0)`:
    // global:108 has initial 1 -> `1 > 4` is false -> false decides AND -> guardStatus is 'false'.
    // On a resumed checkpoint (no declared defaults), both sides are unknown -> guardStatus is 'unknown'!
    assert.equal(terminal.producers[0].guardStatus, 'false');

    const adaptedCheckpoint = adaptGraph(raw, { graphPath });
    const checkpointGoals = indexObjectives(adaptedCheckpoint, {
      request: { version: 1, start: { checkpoint: 'fork-b' } },
    });
    const cpTerminal = checkpointGoals.find((g) => g.kind === 'terminal-effect')!;
    assert.equal(cpTerminal.producers[0].guardStatus, 'unknown');
    assert.ok(cpTerminal.producers[0].unknownReasons.some((r) => r.includes('script:script:cnv_gate:0')));
    assert.ok(cpTerminal.producers[0].unknownReasons.some((r) => r.includes('global:108')));

    // 4. Ambiguous scripts.lst and .msg files are recorded and NOT guessed.
    assert.ok(adapted.index.ambiguities.some((a) => a.kind === 'scripts-lst'));
    assert.ok(adapted.index.ambiguities.some((a) => a.kind === 'msg-file'));
    assert.equal(adapted.index.owners['script:cnv_gate'].scriptListIndex, undefined);
    assert.equal(adapted.index.owners['script:cnv_gate'].msgFile, undefined);

    // 5. Absent coverage metadata is reported; absent --mod on checkpoint run is reported.
    assert.ok(adapted.index.gaps.some((g) => g.domain === 'scanner-coverage' && g.status === 'absent'));
    assert.ok(adaptedCheckpoint.index.gaps.some((g) => g.domain === 'mod-folder' && g.status === 'absent'));
  });
});

test('Three-valued predicate logic and Smooth Talker IQ guards (positive and negative bounds)', () => {
  const ctx: ParseContext = {
    scriptId: 'script:test',
    mapId: 'map:test',
    procedure: 'talk_p_proc',
    resolveGlobal: (n) => (n === 'GVAR_A' ? { status: 'resolved', key: 'global:1' } : { status: 'unresolved', reason: 'unknown' }),
  };

  // False decides AND; True decides OR; not(unknown) === unknown.
  const andExpr = parseCondition('(global_var(GVAR_A) == 1) and (local_var(0) == 1)', ctx);
  assert.equal(evaluatePredicate(andExpr, (k) => (k === 'global:1' ? 0 : undefined)), 'false');
  assert.equal(evaluatePredicate(andExpr, (k) => (k === 'global:1' ? 1 : undefined)), 'unknown');

  const orExpr = parseCondition('(global_var(GVAR_A) == 1) or (local_var(0) == 1)', ctx);
  assert.equal(evaluatePredicate(orExpr, (k) => (k === 'global:1' ? 1 : undefined)), 'true');
  assert.equal(evaluatePredicate(orExpr, (k) => (k === 'global:1' ? 0 : undefined)), 'unknown');

  const notLocal = parseCondition('not (local_var(5) == 1)', ctx);
  assert.equal(evaluatePredicate(notLocal, () => undefined), 'unknown');

  // Truncated / unknown scanner expression becomes opaque -> unknown.
  const truncated = parseCondition('(global_var(GVAR_A) == 1) and foo(…', ctx);
  assert.equal(truncated.kind, 'opaque');
  assert.equal(evaluatePredicate(truncated, () => 1), 'unknown');

  // IQ guard with Smooth Talker: positive bound (>= 7) and negative upper bound (<= 3).
  const highIq = iqGuardPredicate(7);
  assert.equal(evaluatePredicate(highIq, (k) => (k === 'stat:dude:intelligence' ? 6 : k === 'perk:dude:smooth_talker' ? 1 : undefined)), 'true');
  assert.equal(evaluatePredicate(highIq, (k) => (k === 'stat:dude:intelligence' ? 6 : k === 'perk:dude:smooth_talker' ? 0 : undefined)), 'false');
  assert.equal(evaluatePredicate(highIq, (k) => (k === 'stat:dude:intelligence' ? 6 : undefined)), 'unknown'); // smooth_talker could raise it
  assert.equal(evaluatePredicate(highIq, (k) => (k === 'stat:dude:intelligence' ? 7 : undefined)), 'true'); // already >= 7 regardless of perk

  const lowIq = iqGuardPredicate(-3);
  assert.equal(evaluatePredicate(lowIq, (k) => (k === 'stat:dude:intelligence' ? 3 : k === 'perk:dude:smooth_talker' ? 0 : undefined)), 'true');
  assert.equal(evaluatePredicate(lowIq, (k) => (k === 'stat:dude:intelligence' ? 3 : k === 'perk:dude:smooth_talker' ? 1 : undefined)), 'false');
  assert.equal(evaluatePredicate(lowIq, (k) => (k === 'stat:dude:intelligence' ? 4 : undefined)), 'false'); // already > 3 regardless of perk
  assert.equal(evaluatePredicate(lowIq, (k) => (k === 'stat:dude:intelligence' ? 3 : undefined)), 'unknown'); // smooth_talker could push over 3

  // Packed object script ref decoding (1-based list number vs 0-based index).
  const decoded = decodePackedObjectScriptRef((4 << 24) | 12);
  assert.deepEqual(decoded, { kind: 4, zeroBasedIndex: 11, oneBasedListNumber: 12 });
  assert.equal(decodePackedObjectScriptRef(-1), null);
});

test('Validation rejects duplicate IDs, dangling edges, and unsupported schema versions', () => {
  const dupIssues = validateRawGraph({
    nodes: [
      { id: 'script:a', kind: 'script', label: 'a' },
      { id: 'script:a', kind: 'script', label: 'a2' },
    ],
    edges: [],
  });
  assert.ok(dupIssues.some((i) => i.message.includes('duplicate node id')));

  const edgeIssues = validateRawGraph({
    nodes: [{ id: 'script:a', kind: 'script', label: 'a' }],
    edges: [{ from: 'script:a', to: 'variable:999', relation: 'sets' }],
  });
  assert.ok(edgeIssues.some((i) => i.message.includes('does not reference a known node id')));

  const versionIssues = validateRawGraph({ version: 99, nodes: [], edges: [] });
  assert.ok(versionIssues.some((i) => i.message.includes('unsupported graph schema version')));

  const reqIssues = validateRequest({ version: 1, goal: { gte: ['global:17', 3] }, limits: { expansions: 500 } });
  assert.equal(reqIssues.length, 0);
  const badReqIssues = validateRequest({ version: 2, goal: { badOp: ['global:17', 3] } });
  assert.ok(badReqIssues.length >= 2);
});

test('CLI end-to-end (index, goals, explain) and token-bounded caveat preservation', () => {
  withTempDir((dir) => {
    const graphPath = path.join(dir, 'harbor.json');
    const workDir = path.join(dir, 'work');
    fs.writeFileSync(graphPath, JSON.stringify(makeHarborGraph()));

    const routeTs = path.resolve('tools/route.ts');
    const idxOut = execFileSync(process.execPath, [routeTs, 'index', '--graph', graphPath, '--work', workDir], { encoding: 'utf8' });
    assert.match(idxOut, /indexed \d+ owners, \d+ goals/);
    assert.ok(fs.existsSync(path.join(workDir, 'index.json')));
    assert.ok(fs.existsSync(path.join(workDir, 'goals.json')));

    const goalsOut = execFileSync(process.execPath, [routeTs, 'goals', '--work', workDir, '--limit', '5'], { encoding: 'utf8' });
    assert.match(goalsOut, /\[terminal-effect\]/);
    assert.match(goalsOut, /\[tracked-milestone\]/);

    // Tight token budget must still preserve Critical caveats (gaps + ambiguities) and report conservative estimate.
    const explainOut = execFileSync(process.execPath, [routeTs, 'explain', '--work', workDir, '--tokens', '250'], { encoding: 'utf8' });
    assert.match(explainOut, /## Critical caveats/);
    assert.match(explainOut, /GVAR_DUP_FLAG/);
    assert.match(explainOut, /mod-folder \[absent\]/);
    assert.match(explainOut, /conservative chars\/4 estimate/);

    // Expand a specific ambiguity record by ID.
    const expandOut = execFileSync(process.execPath, [routeTs, 'explain', '--work', workDir, '--expand', 'amb:1'], { encoding: 'utf8' });
    assert.match(expandOut, /# Ambiguity Detail: amb:1/);
    assert.match(expandOut, /variable:42/);
    assert.match(expandOut, /variable:43/);

    // Also verify buildFactLookup respects request state overrides.
    const adapted = adaptGraph(makeHarborGraph(), { graphPath });
    const lookup = buildFactLookup(adapted, { version: 1, start: { checkpoint: 'cp-1', state: { 'local:script:hrb_dock:2': 1 } } });
    assert.equal(lookup('local:script:hrb_dock:2'), 1);
    assert.equal(lookup('global:41'), undefined); // checkpoint does NOT seed new-game default 0
  });
});
