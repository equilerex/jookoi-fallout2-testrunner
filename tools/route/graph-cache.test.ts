import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resolveProfileGraph } from './graph-cache.ts';
import { createRequire } from 'node:module';

test('spatial records preserve elevation, radius and disabled state without rotation bits', () => {
  const { parseMapScripts } = createRequire(import.meta.url)('../../.agents/skills/jookoi-fallout2-modder/assets/dependency-graph/story.js');
  const bytes = Buffer.alloc(236 + 5 * 4 + 16 * 72 + 8);
  bytes.writeInt32BE(20, 0);
  bytes.writeInt32BE(14, 40); // no floor blocks
  bytes.writeInt32BE(2, 240); // two spatial records in one extent
  for (let i = 0; i < 16; i++) {
    const offset = 244 + i * 72;
    bytes.writeUInt32BE(0x1000000 + i, offset);
    bytes.writeUInt32BE((2 << 29) | (4 << 26) | (905 + i), offset + 8);
    bytes.writeInt32BE(i, offset + 12);
    bytes.writeInt32BE(i === 1 ? 2 : 0, offset + 16);
    bytes.writeInt32BE(87, offset + 20);
  }
  assert.deepEqual(parseMapScripts(bytes).map((s: any) => s.spatial), [
    { tile: 905, elevation: 2, radius: 0, disabled: false, valid: true },
    { tile: 906, elevation: 2, radius: 1, disabled: true, valid: true },
  ]);
});

test('profile graph cache reuses matching inputs and detects same-size/same-mtime content edits', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-graph-cache-'));
  const repoRoot = path.join(root, 'repo');
  const gameDir = path.join(repoRoot, 'runtime');
  const builderPath = path.resolve(import.meta.dirname, '../../.agents/skills/jookoi-fallout2-modder/scripts/build-dependency-graph.js');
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
  fs.writeFileSync(path.join(repoRoot, 'f2.local.json'), JSON.stringify({ profiles: { vanilla: { gameDir: 'runtime' } } }));

  try {
    const options = { repoRoot, profileName: 'vanilla', builderPath };
    const first = resolveProfileGraph(options);
    assert.equal(first.reused, false);
    assert.equal(path.dirname(path.dirname(first.graphPath)), path.join(repoRoot, '_runs', 'f2-graph-cache'));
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
