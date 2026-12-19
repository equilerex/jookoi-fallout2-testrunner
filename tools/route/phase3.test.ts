// Phase 3 pass-check test suite: protocol v2 negotiated reads, dialogue route execution,
// write-reverted-on-exit detection, route repair, and clean replay without setup.
// Run: node --test tools/route/phase3.test.ts

import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';
import { jumpsWithoutSayingSo } from '../spec.ts';
import { adaptGraph, type RawGraph } from './adapter.ts';
import {
  assertInboundFrameSize,
  buildReadCommand,
  resolveLiveActionTarget,
  TcpCeSession,
  type CeCapabilities,
  type CeExecutionResult,
  type CeReadResult,
  type CeSession,
  type ExecutableAction,
} from './ce-control.ts';
import { runLiveLoop } from './loop.ts';
import { indexObjectives } from './objectives.ts';
import { verifyExecutionProof } from './proof.ts';

test('live target resolution refuses duplicate identities and reports truncated enumeration', () => {
  const live = {
    map: 'bridge.map', targetsComplete: true, targetCount: 2, targetLimit: 64,
    targets: [
      { id: 11, kind: 'critter', name: 'Guard', tile: 100, pid: 16777235, sid: 10, steps: 2 },
      { id: 12, kind: 'critter', name: 'Guard', tile: 102, pid: 16777235, sid: 10, steps: 3 },
    ],
  };
  assert.match(resolveLiveActionTarget({ targetSelector: 'script-index:10', scriptListIndex: 10 }, live).reason ?? '', /matches 2 live targets/);
  assert.match(resolveLiveActionTarget({ targetSelector: 'Guard' }, live).reason ?? '', /matches 2 live targets/);
  assert.equal(resolveLiveActionTarget({ targetSelector: 'id:11' }, live).target?.id, 11);
  assert.match(resolveLiveActionTarget({ targetSelector: 'pid:16777235' }, live).reason ?? '', /matches 2 live targets/);
  assert.match(resolveLiveActionTarget({ targetSelector: 'sid:10' }, live).reason ?? '', /matches 2 live targets/);
  assert.equal(resolveLiveActionTarget({ targetSelector: 'script-index:10' }, { ...live, targets: [live.targets[0]] }).target?.id, 11);
  const partial = { ...live, targets: [live.targets[0]], targetsComplete: false, targetCount: 70, targetLimit: 64 };
  assert.match(resolveLiveActionTarget({ targetSelector: 'script-index:11', scriptListIndex: 11 }, partial).reason ?? '', /partial live list \(1\/70; limit 64\)/);
  assert.match(resolveLiveActionTarget({ targetSelector: 'sid:10' }, partial).reason ?? '', /uniqueness cannot be confirmed/);
  assert.equal(resolveLiveActionTarget({ targetSelector: 'id:11' }, partial).target?.id, 11);
  assert.equal(resolveLiveActionTarget({ targetSelector: 'script-index:10', scriptListIndex: 10 }, { ...live, targets: [live.targets[0]] }).target?.pid, 16777235);
});

test('semantic PID and script-index selectors rebind after a target moves to a new tile', () => {
  const first = {
    ok: true, revision: 1, screen: 'field', map: 'temple.map', dialogOptions: [], targetsComplete: true, targetCount: 1, targetLimit: 64,
    targets: [{ id: 11, kind: 'critter', name: 'Guard', tile: 100, pid: 16777235, sid: 10, steps: 12 }],
  };
  const moved = {
    ...first, revision: 2,
    targets: [{ ...first.targets[0], id: 27, tile: 412, steps: 3, at: [420, 211] as [number, number] }],
  };

  assert.equal(resolveLiveActionTarget({ targetSelector: 'pid:16777235' }, moved).target?.id, 27);
  assert.equal(resolveLiveActionTarget({ targetSelector: 'pid:16777235' }, moved).target?.tile, 412);
  assert.equal(resolveLiveActionTarget({ targetSelector: 'script-index:10', scriptListIndex: 10 }, moved).target?.tile, 412);
});

function makePhase3DialogGraph(): RawGraph {
  return {
    project: 'synthetic-broker-dialog',
    engine: 'ce',
    nodes: [
      { id: 'variable:41', kind: 'variable', label: 'GVAR_DEAL_DONE', props: { number: 41, initial: 0 } },
      {
        id: 'quest:2-300-41',
        kind: 'quest',
        label: 'Close the Harbor Deal',
        props: { completed_when: '>= 3' },
      },
      {
        id: 'script:dlg_broker',
        kind: 'script',
        label: 'dlg_broker',
        title: 'Harbor Broker',
        props: {
          procedures: {
            talk_p_proc: {
              options: [
                // Option A: requires IQ >= 7 (cheapest if true, but live negotiated read shows IQ=5, smooth_talker=0 -> false)
                { iq: 7, msg: 201, to: 'NodeGenius', reaction: 'good' },
                // Option B: normal IQ >= 4, writes 3 during dialogue, but engine reverts to 0 on exit!
                { iq: 4, msg: 202, to: 'NodeTrap', reaction: 'neutral' },
                // Option C: normal IQ >= 4 via two steps (slightly higher cost), writes 3 and persists on exit!
                { iq: 4, msg: 203, to: 'NodeVerify', reaction: 'neutral' },
              ],
            },
            NodeGenius: {
              effects: [{ do: 'set_global_var', args: ['GVAR_DEAL_DONE', '3'] }],
            },
            NodeTrap: {
              effects: [{ do: 'set_global_var', args: ['GVAR_DEAL_DONE', '3'] }],
            },
            NodeVerify: {
              options: [{ iq: 4, msg: 204, to: 'NodeCommit', reaction: 'good' }],
            },
            NodeCommit: {
              effects: [{ do: 'set_global_var', args: ['GVAR_DEAL_DONE', '3'] }],
            },
          },
        },
      },
    ],
    edges: [{ from: 'quest:2-300-41', to: 'variable:41', relation: 'tracked by' }],
  };
}

// Deterministic simulated CE session implementing the exact CeSession contract.
class SimulatedBrokerCe implements CeSession {
  private rev = 0;
  private gvars = new Map<number, number>([[41, 0]]);
  private stats = new Map<string, number>([['intelligence', 5]]);
  private perks = new Map<string, number>([['smooth_talker', 0]]);
  public restarts = 0;
  public executedChoices: number[][] = [];

  async hello(): Promise<CeCapabilities> {
    return {
      version: 2,
      capabilities: ['gvar', 'mvar', 'stat', 'skill', 'perk', 'traits', 'seed_rng'],
    };
  }

  async readFact(factKey: string): Promise<CeReadResult> {
    if (factKey.startsWith('global:')) {
      const id = Number(factKey.slice('global:'.length));
      return { factKey, status: 'ok', value: this.gvars.get(id) ?? 0, revision: ++this.rev };
    }
    if (factKey === 'stat:dude:intelligence') {
      return { factKey, status: 'ok', value: this.stats.get('intelligence'), revision: ++this.rev };
    }
    if (factKey === 'perk:dude:smooth_talker') {
      return { factKey, status: 'ok', value: this.perks.get('smooth_talker'), revision: ++this.rev };
    }
    return { factKey, status: 'unsupported', revision: this.rev, detail: `unsupported key ${factKey}` };
  }

  async executeAction(action: ExecutableAction): Promise<CeExecutionResult> {
    const revisionBefore = this.rev;
    const msgs = (action.dialogueChoices ?? []).map((c) => c.msg ?? -1);
    this.executedChoices.push(msgs);

    const events: CeExecutionResult['events'] = [];
    if (msgs.includes(202)) {
      // Option B (NodeTrap): writes global:41 = 3 mid-dialogue, then reverts to 0 on dialogue exit!
      events.push({ type: 'event', name: 'variable', id: 41, from: 0, to: 3 });
      this.gvars.set(41, 0);
    } else if (msgs.includes(203) && msgs.includes(204)) {
      // Option C (NodeVerify -> NodeCommit): writes global:41 = 3 and persists on exit!
      events.push({ type: 'event', name: 'variable', id: 41, from: 0, to: 3 });
      this.gvars.set(41, 3);
    }

    const postTransitionReads: Record<string, CeReadResult> = {};
    for (const key of action.expectedFactKeys) {
      postTransitionReads[key] = await this.readFact(key);
    }
    return {
      accepted: true,
      revisionBefore,
      revisionAfter: ++this.rev,
      events,
      postTransitionReads,
    };
  }

  async saveCheckpoint(): Promise<{ ok: boolean; revision: number }> {
    return { ok: true, revision: ++this.rev };
  }

  async loadCheckpoint(): Promise<{ ok: boolean; revision: number }> {
    return { ok: true, revision: ++this.rev };
  }

  async restartNewGame(): Promise<{ ok: boolean; revision: number }> {
    this.restarts++;
    this.gvars.set(41, 0);
    return { ok: true, revision: ++this.rev };
  }

  async close(): Promise<void> {}
}

test('Pass check Phase 3: negotiates reads to resolve guard, detects write reverted on exit, repairs route and replays without setup', async () => {
  const adapted = adaptGraph(makePhase3DialogGraph(), { graphPath: 'broker.json' });
  indexObjectives(adapted);
  const ce = new SimulatedBrokerCe();

  const result = await runLiveLoop(adapted.index, ce, {
    request: {
      version: 1,
      goal: { gte: ['global:41', 3] },
    },
  });

  // 1. Negotiated protocol v2 and probed intelligence + smooth_talker to resolve IQ guard!
  assert.equal(result.capabilities.version, 2);
  assert.ok(result.probes.some((p) => p.factKey === 'stat:dude:intelligence' && p.value === 5));
  assert.ok(result.probes.some((p) => p.factKey === 'perk:dude:smooth_talker' && p.value === 0));

  // 2. Option A (IQ >= 7) was NEVER executed because negotiated read resolved its guard to false.
  assert.ok(!ce.executedChoices.some((msgs) => msgs.includes(201)), 'IQ>=7 option should be pruned after negotiated read');

  // 3. Option B (msg 202) was executed, detected as `reverted-on-exit`, and repaired!
  assert.equal(result.divergences.length, 1);
  assert.equal(result.divergences[0].kind, 'reverted-on-exit');
  assert.equal(result.divergences[0].factKey, 'global:41');
  assert.equal(result.divergences[0].duringActionValue, 3);
  assert.equal(result.divergences[0].observed, 0);
  assert.equal(result.repairs, 1);

  // 4. Repaired route (Option C: msgs 203 -> 204) succeeded and replayed cleanly from a new game without setup!
  assert.equal(result.status, 'replayed');
  assert.equal(ce.restarts, 1);
  assert.equal(result.replayProofs.length, 1);
  assert.equal(result.replayProofs[0].verified, true);
  assert.equal(result.replayProofs[0].postTransitionValues['global:41'], 3);

  // 5. Exported replay spec is valid non-isolated walkthrough (no setup, no goto, no isolated:true).
  assert.ok(result.replaySpec);
  assert.equal(jumpsWithoutSayingSo(result.replaySpec), undefined);
  assert.ok(result.replaySpec.steps.some((s) => s.do === 'talk'));
  assert.ok(result.replaySpec.steps.some((s) => s.do === 'choose' && s.option === 203));
  assert.ok(result.replaySpec.steps.some((s) => s.do === 'choose' && s.option === 204));
  assert.ok(result.replaySpec.steps.some((s) => s.do === 'leave'));
});

test('live route reconciles declared start facts with CE before searching', async () => {
  const adapted = adaptGraph(makePhase3DialogGraph(), { graphPath: 'broker.json' });
  indexObjectives(adapted);
  const ce = new SimulatedBrokerCe();
  const result = await runLiveLoop(adapted.index, ce, {
    request: {
      version: 1,
      start: { state: { 'global:41': 1 } },
      goal: { gte: ['global:41', 3] },
    },
    skipReplay: true,
  });

  assert.ok(result.probes.some((probe) => probe.factKey === 'global:41' && probe.value === 0));
  assert.equal(result.proofs[0]?.preState['global:41'], 0);
});

test('live route stops with a report when its wall-clock budget is exhausted', async () => {
  const adapted = adaptGraph(makePhase3DialogGraph(), { graphPath: 'broker.json' });
  indexObjectives(adapted);
  const result = await runLiveLoop(adapted.index, new SimulatedBrokerCe(), {
    request: { version: 1, goal: { gte: ['global:41', 3] } },
    maxElapsedMs: 0,
    skipReplay: true,
  });

  assert.equal(result.status, 'budget-exhausted');
  assert.equal(result.stopReason, 'elapsed-time-budget-exhausted');
  assert.equal(result.proofs.length, 0);
});

test('proof evaluates local write expressions and rejects a missing live increment', () => {
  const proof = verifyExecutionProof('local-write-negative-control', 'explore', 0, {
    actionId: 'act:script:acmynoc:talk_p_proc', outcomeId: 'out:local-increment', verb: 'talk',
    targetSelector: 'script-index:10', trigger: 'talk_p_proc',
    expectedChanges: [{
      factKey: 'local:script:acmynoc:4', op: 'set',
      valueExpr: {
        kind: 'arith', op: 'add',
        left: { kind: 'fact', key: 'local:script:acmynoc:4', scope: 'local' },
        right: { kind: 'literal', value: 1 },
      },
    }],
    assumedGuards: [], cost: 1, evidenceIds: [],
  }, { 'local:script:acmynoc:4': 0 }, {
    accepted: true, revisionBefore: 0, revisionAfter: 1, events: [],
    postTransitionReads: {
      'local:script:acmynoc:4': { factKey: 'local:script:acmynoc:4', status: 'ok', value: 0, revision: 1 },
    },
  });

  assert.equal(proof.verified, false);
  assert.equal(proof.divergence?.kind, 'unexpected-value');
  assert.equal(proof.divergence?.expected, 1);
  assert.equal(proof.divergence?.observed, 0);
});

test('TcpCeSession wire protocol v2 handshake, exact read commands, error handling and 4095-byte guard', async () => {
  const received: string[] = [];
  const server = net.createServer((sock) => {
    let buf = '';
    sock.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      let idx: number;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        received.push(line);
        const req = JSON.parse(line);
        if (req.cmd === 'hello') {
          sock.write('{"type":"hello","version":2,"capabilities":["gvar","mvar","stat","skill","perk","traits"]}\n');
        } else if (req.cmd === 'get_gvar') {
          sock.write(`{"type":"gvar","id":${req.id},"value":42}\n`);
        } else if (req.cmd === 'get_mvar') {
          sock.write(`{"type":"mvar","id":${req.id},"value":0,"ok":false}\n`);
        } else if (req.cmd === 'get_stat') {
          sock.write(`{"type":"stat","stat":${req.stat},"value":6,"base":6,"ok":true}\n`);
        } else if (req.cmd === 'get_perk') {
          sock.write(`{"type":"perk","perk":${req.perk},"rank":1,"ok":true}\n`);
        }
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as net.AddressInfo;
  const client = net.createConnection({ host: '127.0.0.1', port: addr.port });
  await new Promise<void>((resolve) => client.once('connect', resolve));

  const session = new TcpCeSession(client);
  try {
    const caps = await session.hello();
    assert.equal(caps.version, 2);
    assert.ok(caps.capabilities.includes('gvar'));

    const gvar = await session.readFact('global:17');
    assert.equal(gvar.status, 'ok');
    assert.equal(gvar.value, 42);

    const stat = await session.readFact('stat:dude:intelligence');
    assert.equal(stat.status, 'ok');
    assert.equal(stat.value, 6);

    const perk = await session.readFact('perk:dude:smooth_talker');
    assert.equal(perk.status, 'ok');
    assert.equal(perk.value, 1);

    // mvar returning ok:false must be reported as error, leaving value unknown!
    const mvar = await session.readFact('map:m1:3');
    assert.equal(mvar.status, 'error');
    assert.equal(mvar.value, undefined);

    // local:* without read_state capability must be unsupported, leaving value unknown!
    const local = await session.readFact('local:script:x:2');
    assert.equal(local.status, 'unsupported');
    assert.equal(local.value, undefined);

    // Exact wire field order check
    assert.ok(received.includes('{"cmd":"get_gvar","id":17}'));
    assert.ok(received.includes('{"cmd":"get_stat","stat":4}'));
    assert.ok(received.includes('{"cmd":"get_perk","perk":40}'));

    // 4095-byte frame limit enforcement
    assert.throws(() => assertInboundFrameSize('x'.repeat(4096)), /exceeds 4095 bytes/);
    const unneg = buildReadCommand('global:1', new Set());
    assert.ok('unsupported' in unneg);
  } finally {
    await session.close();
    server.close();
  }
});
