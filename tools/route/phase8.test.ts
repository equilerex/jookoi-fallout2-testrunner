// Phase 8 pass-check test suite: unattended end-to-end regression on two independent inputs
// without route-specific code, reporting time, expansions, probes, repairs, checkpoint reuse,
// replay success and dossier size.
// Run: node --test tools/route/phase8.test.ts

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { jumpsWithoutSayingSo } from '../spec.ts';
import type { RawGraph } from './adapter.ts';
import { runAutoRegression } from './auto.ts';
import type { CeCapabilities, CeExecutionResult, CeReadResult, CeSession, ExecutableAction } from './ce-control.ts';

function withTempDir(fn: (dir: string) => Promise<void> | void): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-route-p8-'));
  return Promise.resolve(fn(dir)).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

// Generic simulated CE engine driven purely by a declarative state-transition map (zero route-specific code in runner).
class GenericSimulatedCe implements CeSession {
  private rev = 0;
  private state: Record<string, number | string | boolean>;
  private readonly initial: Record<string, number | string | boolean>;
  private readonly handlers: Record<string, (state: Record<string, number | string | boolean>, msgs: number[]) => CeExecutionResult['events']>;

  constructor(
    initial: Record<string, number | string | boolean>,
    handlers: Record<string, (state: Record<string, number | string | boolean>, msgs: number[]) => CeExecutionResult['events']>,
  ) {
    this.initial = { ...initial };
    this.state = { ...initial };
    this.handlers = handlers;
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
    const msgs = (action.dialogueChoices ?? []).map((c) => c.msg ?? -1);
    const handler = this.handlers[action.actionId];
    const events = handler ? handler(this.state, msgs) : [];
    const reads: Record<string, CeReadResult> = {};
    for (const k of action.expectedFactKeys) reads[k] = await this.readFact(k);
    return { accepted: true, revisionBefore: revBefore, revisionAfter: ++this.rev, events, postTransitionReads: reads };
  }

  async saveCheckpoint() { return { ok: true, revision: ++this.rev }; }
  async loadCheckpoint() { return { ok: true, revision: ++this.rev }; }
  async restartNewGame() {
    this.state = { ...this.initial };
    return { ok: true, revision: ++this.rev };
  }
  async close() {}
}

test('Pass check Phase 8: unattended end-to-end discover -> execute -> verify -> replay on two independent inputs', async () => {
  await withTempDir(async (dir) => {
    // ---------- Independent Input 1: Dialogue-driven terminal finish ("Harbor Finale") ----------
    const mod1 = path.join(dir, 'mod-1');
    fs.mkdirSync(path.join(mod1, 'data'), { recursive: true });
    fs.mkdirSync(path.join(mod1, 'text', 'english', 'dialog'), { recursive: true });
    fs.writeFileSync(path.join(mod1, 'data', 'scripts.lst'), 'obj_dude.int\nhrb_end.int ; Harbor Finale\n');
    fs.writeFileSync(path.join(mod1, 'text', 'english', 'dialog', 'hrb_end.msg'), '{100}{}{Activate the beacon.}\n{101}{}{Confirm broadcast.}\n');

    const graph1: RawGraph = {
      project: 'independent-harbor-finale',
      engine: 'ce',
      nodes: [
        { id: 'variable:21', kind: 'variable', label: 'GVAR_BEACON_READY', props: { number: 21, initial: 0 } },
        {
          id: 'script:hrb_end',
          kind: 'script',
          label: 'hrb_end',
          props: {
            procedures: {
              talk_p_proc: {
                options: [
                  { iq: 4, msg: 100, to: 'NodeReady', reaction: 'good', when: ['global_var(GVAR_BEACON_READY) == 0'] },
                  { iq: 4, msg: 101, to: 'NodeEnd', reaction: 'good', when: ['global_var(GVAR_BEACON_READY) >= 1'] },
                ],
              },
              NodeReady: {
                effects: [{ do: 'set_global_var', args: ['GVAR_BEACON_READY', '1'] }],
              },
              NodeEnd: {
                effects: [{ do: 'endgame_slideshow', args: [] }],
              },
            },
          },
        },
      ],
      edges: [],
    };
    const graph1Path = path.join(dir, 'graph1.json');
    fs.writeFileSync(graph1Path, JSON.stringify(graph1));

    const ce1 = new GenericSimulatedCe(
      { 'global:21': 0, 'stat:dude:intelligence': 5, 'perk:dude:smooth_talker': 0 },
      {
        'act:script:hrb_end:talk_p_proc': (state, msgs) => {
          if (msgs.includes(100)) {
            state['global:21'] = 1;
            return [{ type: 'event', name: 'variable', id: 21, from: 0, to: 1 }];
          }
          if (msgs.includes(101) && Number(state['global:21']) >= 1) {
            state['ending:endgame_slideshow:script:hrb_end:NodeEnd'] = true;
            state['ending:endgame_slideshow'] = true;
          }
          return [];
        },
      },
    );

    const run1 = await runAutoRegression({
      graphPath: graph1Path,
      modPath: mod1,
      workDir: path.join(dir, 'work1'),
      profile: 'synthetic-profile-1',
      ce: ce1,
      // Omitted request: runner automatically discovers the terminal finish!
    });

    assert.equal(run1.report.status, 'replayed');
    assert.equal(run1.report.goalId, 'goal:terminal:hrb_end:NodeEnd:endgame_slideshow');
    assert.equal(run1.report.metrics.replaySuccess, true);
    assert.ok(run1.report.metrics.probes >= 1);
    assert.ok(run1.report.metrics.dossierTokens <= 1200);
    assert.ok(run1.report.replaySpecPath && fs.existsSync(run1.report.replaySpecPath));
    assert.equal(jumpsWithoutSayingSo(JSON.parse(fs.readFileSync(run1.report.replaySpecPath!, 'utf8'))), undefined);

    // ---------- Independent Input 2: No-dialogue quest milestone ("Canyon Reactor") ----------
    const mod2 = path.join(dir, 'mod-2');
    fs.mkdirSync(path.join(mod2, 'data'), { recursive: true });
    fs.writeFileSync(path.join(mod2, 'data', 'scripts.lst'), 'obj_dude.int\ncnv_core.int ; Reactor Core\n');

    const graph2: RawGraph = {
      project: 'independent-canyon-reactor',
      engine: 'ce',
      nodes: [
        { id: 'variable:305', kind: 'variable', label: 'GVAR_REACTOR_ONLINE', props: { number: 305, initial: 0 } },
        {
          id: 'quest:9-400-305',
          kind: 'quest',
          label: 'Bring Canyon Reactor Online',
          props: { completed_when: '>= 2' },
        },
        {
          id: 'script:cnv_core',
          kind: 'script',
          label: 'cnv_core',
          props: {
            procedures: {
              use_p_proc: {
                effects: [{ do: 'set_global_var', args: ['GVAR_REACTOR_ONLINE', '3'] }],
              },
            },
          },
        },
      ],
      edges: [{ from: 'quest:9-400-305', to: 'variable:305', relation: 'tracked by' }],
    };
    const graph2Path = path.join(dir, 'graph2.json');
    fs.writeFileSync(graph2Path, JSON.stringify(graph2));

    const ce2 = new GenericSimulatedCe(
      { 'global:305': 0 },
      {
        'act:script:cnv_core:use_p_proc': (state) => {
          state['global:305'] = 3;
          return [{ type: 'event', name: 'variable', id: 305, from: 0, to: 3 }];
        },
      },
    );

    // Omitted request altogether: runner automatically selects discovered quest finish!
    const run2 = await runAutoRegression({
      graphPath: graph2Path,
      modPath: mod2,
      workDir: path.join(dir, 'work2'),
      profile: 'synthetic-profile-2',
      ce: ce2,
    });

    assert.equal(run2.report.status, 'replayed');
    assert.equal(run2.report.goalId, 'goal:quest:9-400-305');
    assert.equal(run2.report.metrics.replaySuccess, true);
    assert.equal(typeof run2.report.metrics.elapsedMs, 'number');
    assert.equal(typeof run2.report.metrics.expansions, 'number');
    assert.equal(typeof run2.report.metrics.probes, 'number');
    assert.equal(typeof run2.report.metrics.repairs, 'number');
    assert.equal(typeof run2.report.metrics.checkpointReused, 'boolean');
    assert.ok(run2.report.metrics.dossierTokens > 0 && run2.report.metrics.dossierTokens <= 1200);
    assert.ok(fs.existsSync(path.join(dir, 'work2', 'report.json')));

    // Verify CLI `auto` and `replay` subcommands end-to-end.
    const routeTs = path.resolve('tools/route.ts');
    const cliWork = path.join(dir, 'work-cli');
    const autoOut = execFileSync(
      process.execPath,
      [routeTs, 'auto', '--graph', graph2Path, '--mod', mod2, '--profile', 'offline', '--work', cliWork],
      { encoding: 'utf8' },
    );
    assert.match(autoOut, /auto offline-candidate/);
    assert.match(autoOut, /expansions=/);
    assert.match(autoOut, /dossier=~/);

    const replayOut = execFileSync(
      process.execPath,
      [routeTs, 'replay', '--work', cliWork, '--candidate', 'cand:1', '--profile', 'offline'],
      { encoding: 'utf8' },
    );
    assert.match(replayOut, /exported replay spec/);
    assert.ok(fs.existsSync(path.join(cliWork, 'replay-spec.json')));

    // Verify --findings records per-mod findings with source provenance (folder, profile, graph hash)
    // and accumulates sources when seen across two versions/folders.
    const findingsPath = path.join(dir, 'MOD-FINDINGS.md');
    const ambGraph: RawGraph = {
      project: 'prov-test',
      engine: 'ce',
      nodes: [
        { id: 'variable:1', kind: 'variable', label: 'GVAR_DUP', props: { number: 1, initial: 0 } },
        { id: 'variable:2', kind: 'variable', label: 'GVAR_DUP', props: { number: 2, initial: 0 } },
      ],
      edges: [],
    };
    const ambGraphPath = path.join(dir, 'amb.json');
    fs.writeFileSync(ambGraphPath, JSON.stringify(ambGraph));
    execFileSync(
      process.execPath,
      [routeTs, 'index', '--graph', ambGraphPath, '--mod', mod1, '--work', path.join(dir, 'w-f1'), '--findings', findingsPath],
      { encoding: 'utf8' },
    );
    execFileSync(
      process.execPath,
      [routeTs, 'index', '--graph', ambGraphPath, '--mod', mod2, '--work', path.join(dir, 'w-f2'), '--findings', findingsPath],
      { encoding: 'utf8' },
    );
    const findingsText = fs.readFileSync(findingsPath, 'utf8');
    assert.match(findingsText, /Route static ambiguity \(variable-label\):/);
    assert.match(findingsText, /- source: .*mod-1.*mod-2/);
  });
});
