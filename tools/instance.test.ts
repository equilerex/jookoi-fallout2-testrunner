import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { bundledEngine, runRoot } from './runtime-paths.ts';
import { instancePath, resolveSessionGameDir } from './instance.ts';

test('default sessions use the configured folder and refuse a busy folder', () => {
  const gameDir = path.join(os.tmpdir(), `f2-game-${process.pid}`);
  assert.equal(resolveSessionGameDir(gameDir, undefined, false, false), path.resolve(gameDir));
  assert.throws(() => resolveSessionGameDir(gameDir, undefined, true, false), /game folder is already in use/);
  assert.throws(() => resolveSessionGameDir(gameDir, undefined, false, true), /requires --session/);
});

test('explicit instance start refuses an existing unmarked folder without deleting its contents', () => {
  const source = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-instance-source-'));
  const sessionId = `review-${process.pid}-${Date.now()}`;
  const destination = instancePath(source, sessionId);
  const expectedRoot = path.resolve(path.dirname(path.dirname(path.dirname(destination))));
  fs.mkdirSync(destination, { recursive: true });
  const sentinel = path.join(destination, 'keep.txt');
  fs.writeFileSync(sentinel, 'preserve');
  try {
    assert.ok(path.resolve(destination).startsWith(expectedRoot + path.sep));
    assert.throws(() => resolveSessionGameDir(source, sessionId, false, true), /already exists without a valid marker/);
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'preserve');
  } finally {
    fs.rmSync(destination, { recursive: true, force: true });
    try { fs.rmdirSync(path.dirname(destination)); } catch { /* Parent may contain other named sessions. */ }
    fs.rmSync(source, { recursive: true, force: true });
  }
});

test('runtime defaults stay in the checkout and separate same-name installs', () => {
  const root = path.resolve(import.meta.dirname, '..');
  assert.equal(bundledEngine, path.join(root, 'engine', 'fallout2-ce.exe'));
  assert.ok(fs.statSync(bundledEngine).isFile());
  assert.equal(path.dirname(runRoot('one/game')), path.join(root, '_runs', 'games'));
  assert.notEqual(runRoot('one/game'), runRoot('two/game'));
  assert.equal(instancePath('one/game', 'demo'), path.join(root, '_runs', 'f2-instances', 'game', 'demo'));
  assert.throws(() => instancePath('one/game', '..'), /invalid/);
});
