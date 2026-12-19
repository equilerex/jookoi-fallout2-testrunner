import assert from 'node:assert/strict';
import test from 'node:test';
import { isSessionProcessAlive } from './session-liveness.ts';

test('ended descriptors do not claim a PID reused by another process', () => {
  assert.equal(isSessionProcessAlive({ pid: 22792, status: 'ended' }, () => true), false);
  assert.equal(isSessionProcessAlive({ pid: 22792, status: 'ready' }, () => true), true);
  assert.equal(isSessionProcessAlive({ pid: 22792, status: 'ready' }, () => false), false);
  assert.equal(isSessionProcessAlive({ status: 'ready' }, () => true), false);
});
