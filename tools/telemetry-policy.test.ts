import assert from 'node:assert/strict';
import test from 'node:test';
import { DurableRecordPolicy, isMeaningfulMessage } from './telemetry-policy.ts';

test('default telemetry keeps meaningful outcomes and errors while dropping ambient and protocol noise', () => {
  assert.equal(isMeaningfulMessage({ type: 'event', name: 'music' }), false);
  assert.equal(isMeaningfulMessage({ type: 'event', name: 'hook' }), false);
  assert.equal(isMeaningfulMessage({ type: 'float', text: 'ambient line' }), false);
  assert.equal(isMeaningfulMessage({ type: 'observe', objects: [] }), false);
  assert.equal(isMeaningfulMessage({ type: 'event', name: 'variable', id: 9, to: 1 }), true);
  assert.equal(isMeaningfulMessage({ type: 'dialog', reply: 'answer' }), true);
  assert.equal(isMeaningfulMessage({ type: 'log', text: 'engine exception' }), true);

  const policy = new DurableRecordPolicy(false);
  assert.equal(policy.shouldPersist({ unreadable: '{"type":"log","text":"\\nGsound: playing ambient map sfx: gntlwind"}' }), false);
  assert.equal(policy.shouldPersist({ unreadable: '{"type":"log","text":"ERROR: invalid script state"}' }), true);
  assert.equal(policy.shouldPersist({ unreadable: '{"type":"event","name":"script_error","message":"failed"}' }), true);
  assert.equal(policy.shouldPersist({ unreadable: 'not JSON' }), true);
  assert.equal(policy.shouldPersist({ intent: 'click exit' }), true);
  assert.equal(policy.shouldPersist({ sent: { cmd: 'observe' } }), false);
  assert.equal(policy.shouldPersist({ sent: { cmd: 'click', x: 10, y: 20 } }), true);
  assert.equal(policy.shouldPersist({ heartbeat: { screen: 'field', count: 1 } }), true);
  assert.equal(policy.shouldPersist({ heartbeat: { screen: 'field', count: 2 } }), false);
  assert.equal(policy.shouldPersist({ heartbeat: { screen: 'field', count: 12 } }), true);
  assert.equal(policy.shouldPersist({ heartbeat: { screen: 'dialog', count: 13 } }), true);
});

test('verbose telemetry persists every message and record entry', () => {
  const policy = new DurableRecordPolicy(true);
  assert.equal(policy.shouldPersist({ received: { type: 'event', name: 'music' } }), true);
  assert.equal(policy.shouldPersist({ received: { type: 'float', text: 'ambient line' } }), true);
  assert.equal(policy.shouldPersist({ sent: { cmd: 'observe' } }), true);
  assert.equal(policy.shouldPersist({ heartbeat: { screen: 'field', count: 2 } }), true);
});
