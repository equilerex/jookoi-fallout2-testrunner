import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resolveProfileGraph } from './graph-cache.ts';

test('profile graph cache reuses matching inputs and detects same-size/same-mtime content edits', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-graph-cache-'));
  const repoRoot = path.join(root, 'repo');
  const gameDir = path.join(repoRoot, 'runtime');
  const builderPath = path.resolve(import.meta.dirname, '../../.agents/skills/jookoi-fallout2-modder/scripts/build-dependency-graph.js');
  const cacheRoot = path.join(root, 'cache');
  const messageFile = path.join(gameDir, 'text', 'english', 'dialog', 'fixture.msg');
  fs.mkdirSync(path.dirname(messageFile), { recursive: true });
  fs.writeFileSync(messageFile, '{100}{}{Gate opens}\n');
  fs.writeFileSync(path.join(gameDir, 'scripts.lst'), 'fixture.int\n');
  fs.writeFileSync(path.join(gameDir, 'master.dat'), 'root archive fixture');
  fs.mkdirSync(path.join(gameDir, 'savegame'), { recursive: true });
  fs.writeFileSync(path.join(gameDir, 'savegame', 'ignored.int'), 'SAVE');
  fs.mkdirSync(path.join(gameDir, 'nested'), { recursive: true });
  fs.writeFileSync(path.join(gameDir, 'nested', 'ignored.dat'), 'nested archive');
  fs.mkdirSync(repoRoot, { recursive: true });
  fs.writeFileSync(path.join(repoRoot, 'f2.local.json'), JSON.stringify({ profiles: { fixture: { gameDir: 'runtime' } } }));

  try {
    const options = { repoRoot, profileName: 'fixture', builderPath, cacheRoot };
    const first = resolveProfileGraph(options);
    assert.equal(first.reused, false);
    const second = resolveProfileGraph(options);
    assert.equal(second.reused, true);
    assert.equal(second.graphPath, first.graphPath);

    const stamp = fs.statSync(messageFile).mtime;
    fs.writeFileSync(messageFile, '{100}{}{Gate shuts}\n');
    fs.utimesSync(messageFile, stamp, stamp);
    const changed = resolveProfileGraph(options);
    assert.equal(changed.reused, false);
    assert.notEqual(changed.key, first.key);

    const manifest = JSON.parse(fs.readFileSync(path.join(path.dirname(changed.graphPath), 'current.json'), 'utf8')).manifest;
    const selected = manifest.source_manifest as Array<{ source: string; path: string }>;
    assert.ok(selected.some((entry) => entry.source === 'game-dir' && entry.path === 'master.dat'));
    assert.ok(selected.some((entry) => entry.path === 'text/english/dialog/fixture.msg'));
    assert.ok(!selected.some((entry) => entry.path === 'savegame/ignored.int'));
    assert.ok(!selected.some((entry) => entry.source === 'game-dir' && entry.path === 'nested/ignored.dat'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
