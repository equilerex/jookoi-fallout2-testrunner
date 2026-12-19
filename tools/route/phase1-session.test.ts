import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { attachRunnerSession, readSessionOrigin, readSessionPatchHistory } from './session-adapter.ts';
import { verifyExecutionProof } from './proof.ts';

test('session patch history retains setup provenance and ignores malformed trailing telemetry', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-route-patches-'));
  const record = path.join(root, 'session.jsonl');
  fs.writeFileSync(record, [
    JSON.stringify({ time: '2026-12-19T00:00:00Z', intent: 'start' }),
    JSON.stringify({ time: '2026-12-19T00:01:00Z', patched: { map: 'arvillag.map' } }),
    JSON.stringify({ time: '2026-12-19T00:02:00Z', patched: { setup: { items: [[7, 1]] } } }),
    '{incomplete',
  ].join('\n'));
  try {
    assert.deepEqual(readSessionPatchHistory(record), [
      { map: 'arvillag.map' },
      { setup: { items: [[7, 1]] } },
    ]);
    assert.deepEqual(readSessionPatchHistory(path.join(root, 'missing.jsonl')), []);
    assert.equal(readSessionOrigin(record).origin, 'patched');
    fs.appendFileSync(record, '\n' + JSON.stringify({ loadedCheckpoint: 'legacy', patched: null }));
    assert.equal(readSessionOrigin(record).origin, 'unknown');
    fs.appendFileSync(record, '\n' + JSON.stringify({ loadedCheckpoint: 'known', patched: false }));
    assert.equal(readSessionOrigin(record).origin, 'checkpoint');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Phase 1: named attach validates descriptor, scopes record windows, and detach leaves the process alone', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-route-session-'));
  const record = path.join(root, 'session.jsonl');
  fs.writeFileSync(record, '{"run":{"session":"one"}}\n');
  let rawRequests = 0;
  let helloCount = 0;
  const server = http.createServer(async (req, res) => {
    if (req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'running', heartbeatAgeMs: 10 }));
      return;
    }
    rawRequests++;
    let body = '';
    for await (const chunk of req) body += chunk;
    const request = JSON.parse(body);
    const payload = JSON.parse(request.options.json);
    res.writeHead(200, { 'content-type': 'application/json' });
    const feed = payload.cmd === 'hello' && ++helloCount === 1
      ? [{ type: 'event', name: 'music', track: 1 }, { type: 'event', name: 'variable', id: 9, to: 1 }, { type: 'event', name: 'hook', hook: 23 }]
      : [];
    res.end(JSON.stringify({ ok: true, result: { type: 'hello', version: 3, capabilities: ['gvar'] }, feed }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as any).port;
  const sessionId = 'phase1test';
  const descriptor = {
    sessionId, pid: process.pid, port, token: 'test-token', status: 'ready',
    gameDir: root, record, profile: 'fixture',
  };
  fs.writeFileSync(path.join(root, `.f2-session-id-${sessionId}.json`), JSON.stringify(descriptor));

  try {
    await assert.rejects(attachRunnerSession({ sessionId, workspaceRoot: root, profile: 'wrong' }), /profile mismatch/);
    assert.equal(rawRequests, 0);
    const attached = await attachRunnerSession({ sessionId, workspaceRoot: root, profile: 'fixture' });
    fs.appendFileSync(record, '{"received":{"type":"event","name":"first"}}\n');
    const firstWindow = attached.readRecordsSince(attached.recordOffset);
    assert.equal(firstWindow.records.length, 1);
    assert.equal(firstWindow.records[0].received.name, 'first');
    attached.detach();
    assert.equal(rawRequests, 1, 'attach only sent hello; detach issued no remote command');
    assert.deepEqual(await attached.session.getEvents(), [{ type: 'event', name: 'variable', id: 9, to: 1 }], 'ambient music and hook noise stay out of focused telemetry');

    const next = await attachRunnerSession({ sessionId, workspaceRoot: root, profile: 'fixture' });
    const currentEvents = await next.session.getEvents();
    assert.equal(currentEvents.length, 0, 'a previous session event is not inherited by a new attempt');
    const missingEventProof = verifyExecutionProof('negative-control', 'explore', 0, {
      actionId: 'act:test', outcomeId: 'out:test', verb: 'use', targetSelector: 'target:test', trigger: 'test',
      expectedChanges: [{ factKey: 'global:9', op: 'set', value: 1 }], assumedGuards: [], cost: 0, evidenceIds: [],
    }, { 'global:9': 0 }, {
      accepted: true, revisionBefore: 0, revisionAfter: 1, events: currentEvents,
      postTransitionReads: { 'global:9': { factKey: 'global:9', status: 'ok', value: 0, revision: 1 } },
    });
    assert.equal(missingEventProof.verified, false, 'the negative control fails with no current-attempt state change');
    const nextWindow = next.readRecordsSince(next.recordOffset);
    assert.equal(nextWindow.records.length, 0, 'a later attempt starts after the earlier record');
    next.detach();
    assert.equal(rawRequests, 2);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('named exit navigation resolves a semantic destination, centers it, and refreshes identity before clicking', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-route-center-target-'));
  const record = path.join(root, 'session.jsonl');
  fs.writeFileSync(record, '');
  const sessionId = 'center-target';
  let actionReads = 0;
  let observationReads = 0;
  const commands: Array<{ command: string; arguments: string[]; payload?: any }> = [];
  const server = http.createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.method === 'GET') {
      res.end(JSON.stringify({ status: 'running', heartbeatAgeMs: 1 }));
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const request = JSON.parse(body);
    commands.push({ command: request.command, arguments: request.arguments ?? [], payload: request.options?.json ? JSON.parse(request.options.json) : undefined });
    if (request.command === 'observe') {
      observationReads++;
      res.end(JSON.stringify({ ok: true, result: { type: 'observe', map: 'fixture.map', objects: [
        { id: 99, toMap: 3, toElevation: 0, to: 'Temple: Foyer', kind: 'exit', tile: 15887, ...(observationReads > 1 ? { at: [320, 240] } : {}) },
      ] }, feed: [] }));
      return;
    }
    if (request.command === 'center') {
      res.end(JSON.stringify({ ok: true, result: { tile: Number(request.arguments[0]) }, feed: [] }));
      return;
    }
    if (request.command === 'click') {
      res.end(JSON.stringify({ ok: true, result: { clicked: request.arguments }, feed: [] }));
      return;
    }
    const payload = JSON.parse(request.options.json);
    if (payload.cmd === 'hello') {
      res.end(JSON.stringify({ ok: true, result: { type: 'hello', version: 3, capabilities: ['list_actions'] }, feed: [] }));
      return;
    }
    if (payload.cmd === 'list_actions') {
      actionReads++;
      res.end(JSON.stringify({ ok: true, result: {
        type: 'actions', ok: true, revision: actionReads, screen: 'field', map: 'fixture.map',
        targetsComplete: true, targetCount: 2, targetLimit: 64,
        targets: [
          { id: 100, kind: 'exit', name: 'Scroll Blocker', tile: 15887, pid: 83886092, steps: 4 },
          { id: 99, toMap: 3, toElevation: 0, kind: 'exit', name: 'Exit Grid', tile: 15887, pid: 83886103, steps: 4, ...(actionReads > 1 ? { at: [320, 240] } : {}) },
        ],
      }, feed: [] }));
      return;
    }
    res.statusCode = 400;
    res.end(JSON.stringify({ ok: false, error: `unexpected command ${payload.cmd ?? request.command}` }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as any).port;
  fs.writeFileSync(path.join(root, `.f2-session-id-${sessionId}.json`), JSON.stringify({
    sessionId, pid: process.pid, port, token: 'test-token', status: 'ready', gameDir: root, record,
  }));

  try {
    const attached = await attachRunnerSession({ sessionId, workspaceRoot: root });
    try {
      const initial = await attached.inspect();
      const mismatched = structuredClone(initial);
      mismatched.observation.objects[0].toElevation = 1;
      await assert.rejects(attached.clickTarget('exit:Temple: Foyer', mismatched), /absent/);
      assert.equal(commands.some((entry) => entry.command === 'click'), false);
      const result = await attached.clickTarget('exit:Temple: Foyer', initial);
      assert.deepEqual(result.target, { id: 99, pid: 83886103, sid: undefined, name: 'Exit Grid', kind: 'exit', tile: 15887 });
      assert.deepEqual(commands.find((entry) => entry.command === 'center')?.arguments, ['15887']);
      assert.deepEqual(commands.find((entry) => entry.command === 'click')?.arguments, ['320', '240']);
      assert.equal(actionReads, 2, 'the target list is refreshed after centering before a click is sent');
    } finally {
      attached.detach();
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Phase 1: stale and unresponsive descriptors are refused before route actions', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-route-stale-'));
  const record = path.join(root, 'session.jsonl');
  fs.writeFileSync(record, '');
  const sessionId = 'stale';
  fs.writeFileSync(path.join(root, `.f2-session-id-${sessionId}.json`), JSON.stringify({
    sessionId, pid: process.pid, port: 1, token: 'x', status: 'ready', gameDir: root, record,
  }));
  try {
    await assert.rejects(attachRunnerSession({ sessionId, workspaceRoot: root }), /stale or unresponsive/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Phase 1: manual takeover aborts the route adapter and detach sends no recovery command', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-route-takeover-'));
  const record = path.join(root, 'session.jsonl');
  fs.writeFileSync(record, '');
  let manual = true;
  const commands: string[] = [];
  const server = http.createServer(async (req, res) => {
    if (req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'running', heartbeatAgeMs: 1, manual }));
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const request = JSON.parse(body);
    const payload = JSON.parse(request.options.json);
    commands.push(payload.cmd);
    res.writeHead(200, { 'content-type': 'application/json' });
    if (payload.cmd === 'hello') res.end(JSON.stringify({ ok: true, result: { type: 'hello', version: 3, capabilities: ['list_actions'] } }));
    else res.end(JSON.stringify({ ok: false, takeover: true, error: 'interrupted: manual takeover' }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const sessionId = 'takeover';
  const descriptor = {
    sessionId, pid: process.pid, port: (server.address() as any).port, token: 'test-token', status: 'ready',
    gameDir: root, record, profile: 'fixture',
  };
  fs.writeFileSync(path.join(root, `.f2-session-id-${sessionId}.json`), JSON.stringify(descriptor));
  try {
    await assert.rejects(attachRunnerSession({ sessionId, workspaceRoot: root }), /manual control/);
    assert.deepEqual(commands, []);
    manual = false;
    const attached = await attachRunnerSession({ sessionId, workspaceRoot: root });
    manual = true;
    await assert.rejects(attached.session.listActions(200), /manual takeover/);
    assert.equal(attached.takenOver, true);
    attached.detach();
    assert.deepEqual(commands, ['hello', 'list_actions']);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
