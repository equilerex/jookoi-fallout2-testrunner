import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('f2 --help on start prints help without launching a game', () => {
  const result = spawnSync(process.execPath, ['tools/f2.ts', 'start', '--help'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 5000,
    windowsHide: true,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^node tools\/f2\.ts <command>/);
  assert.doesNotMatch(result.stdout, /session record:|live panel:/);
});

test('f2 -h is an alias for the command reference', () => {
  const result = spawnSync(process.execPath, ['tools/f2.ts', '-h'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 5000,
    windowsHide: true,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^node tools\/f2\.ts <command>/);
});
