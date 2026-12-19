import assert from 'node:assert/strict';
import test from 'node:test';
import { DurableRecordPolicy } from './telemetry-policy.ts';
import {
  defaultAgentFeedFields,
  defaultAgentFeedTypes,
  createAgentFeedPage,
  maxAgentFeedBatchSize,
  parseAgentFeedList,
  projectAgentFeedPage,
} from './agent-feed.ts';

const records = [
  { time: 't0', run: { label: 'fixture' } },
  { time: 't1', heartbeat: { screen: 'field', ms: 10, count: 1 } },
  { time: 't2', received: { type: 'event', name: 'music', track: 4 } },
  { time: 't3', received: { type: 'event', name: 'door-opened', id: 7, to: 0 } },
  { time: 't4', received: { type: 'dialog', reply: 'Hello', options: ['Leave', 'Ask about work'], speaker: 'Guard' } },
  { time: 't5', received: { type: 'observe', map: 'ARCAVES', player: { tile: 44, hp: 18 }, objects: [{ name: 'Door', pid: 3, tile: 45 }] } },
  { time: 't6', received: { type: 'log', text: 'Gsound: playing wind' } },
  { time: 't7', received: { type: 'log', text: 'ERROR: invalid script state' } },
  { time: 't8', sent: { cmd: 'inventory_use', pid: 85 } },
];

const serialized = records.map((record) => JSON.stringify(record));

test('one live record source supports full viewing, filtered persistence and a compact default agent feed', () => {
  const viewer = serialized.map((line) => JSON.parse(line));
  const durable = new DurableRecordPolicy(false);
  const persisted = records.filter((entry) => durable.shouldPersist(entry));
  const page = createAgentFeedPage(serialized, 'start');
  assert.equal(page.status, 200);
  const agent = page.body.entries;

  assert.equal(viewer.length, records.length);
  assert.equal(viewer.some((entry) => entry.received?.name === 'music'), true);
  assert.equal(persisted.some((entry) => entry.received?.name === 'music'), false);
  assert.equal(persisted.some((entry) => entry.received?.type === 'observe'), false);
  assert.equal(agent.some((entry) => entry.name === 'music'), false);
  assert.deepEqual(agent.find((entry) => entry.type === 'dialog'), {
    time: 't4', type: 'dialog', reply: 'Hello', options: ['Leave', 'Ask about work'],
  });
  assert.equal(agent.some((entry) => entry.type === 'issue' && entry.text === 'ERROR: invalid script state'), true);
  assert.equal(agent.some((entry) => entry.type === 'heartbeat'), true);
  assert.equal(agent.some((entry) => entry.type === 'sent'), false);
});

test('selected state paths emit only requested fields, including projected arrays', () => {
  const output = projectAgentFeedPage(serialized, ['observe'], ['map', 'player.tile', 'objects[].name']);
  assert.deepEqual(output, [{
    time: 't5', type: 'observe', map: 'ARCAVES', 'player.tile': 44, 'objects[].name': ['Door'],
  }]);
});

test('explicit selectors opt into noisy events and individual sent commands', () => {
  const output = projectAgentFeedPage(serialized, ['event:music', 'sent:inventory_use'], ['name', 'cmd', 'pid']);
  assert.deepEqual(output, [
    { time: 't2', type: 'event', name: 'music' },
    { time: 't8', type: 'sent', cmd: 'inventory_use', pid: 85 },
  ]);
});

test('feed option parsing rejects malformed selectors and paths', () => {
  assert.throws(() => parseAgentFeedList('event:bad name', defaultAgentFeedTypes, 'type'), /invalid agent feed type list/);
  assert.throws(() => parseAgentFeedList('player..tile', defaultAgentFeedFields, 'field'), /invalid agent feed field list/);
});

test('feed cursor defaults to now and pages large replays without dropping records', () => {
  const tail = createAgentFeedPage(serialized, 'now');
  assert.equal(tail.status, 200);
  assert.deepEqual(tail.body, { cursor: records.length, more: false, ended: false, entries: [] });

  const many = Array.from({ length: maxAgentFeedBatchSize + 1 }, (_, index) => JSON.stringify({
    time: `t${index}`, received: { type: 'dialog', reply: `reply-${index}` },
  }));
  const first = createAgentFeedPage(many, 'start', 'dialog', 'reply');
  assert.equal(first.status, 200);
  assert.equal(first.body.entries.length, maxAgentFeedBatchSize);
  assert.equal(first.body.more, true);
  const second = createAgentFeedPage(many, String(first.body.cursor), 'dialog', 'reply');
  assert.equal(second.status, 200);
  assert.equal(second.body.more, false);
  assert.deepEqual(second.body.entries, [{ time: 't500', type: 'dialog', reply: 'reply-500' }]);
  assert.deepEqual(createAgentFeedPage(many, 'bad', 'dialog', 'reply'), { status: 400, body: { error: 'invalid feed cursor' } });
  const ended = createAgentFeedPage(serialized, 'start', undefined, undefined, true);
  assert.equal(ended.status, 200);
  assert.equal(ended.body.ended, true);
});
