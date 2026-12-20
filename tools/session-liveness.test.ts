import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { isSessionProcessAlive, removeOwnedSession } from './session-liveness.ts';

test('ended descriptors do not claim a PID reused by another process', () => {
  assert.equal(isSessionProcessAlive({ pid: 22792, status: 'ended' }, () => true), false);
  assert.equal(isSessionProcessAlive({ pid: 22792, status: 'ready' }, () => true), true);
  assert.equal(isSessionProcessAlive({ pid: 22792, status: 'ready' }, () => false), false);
  assert.equal(isSessionProcessAlive({ status: 'ready' }, () => true), false);
});

test('delayed shutdown leaves a replacement with the same session ID intact', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-session-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'manual.json');
  fs.writeFileSync(file, JSON.stringify({ sessionId: 'manual', token: 'new' }));
  removeOwnedSession(file, 'old');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).token, 'new');
  removeOwnedSession(file, 'new');
  assert.equal(fs.existsSync(file), false);
  removeOwnedSession(file, 'old');
});
