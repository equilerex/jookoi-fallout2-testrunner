// A second session needs its own exe, config and saves. The profile folder stays as it is.
// Large .dat archives are hard links. Linking the exe would overwrite the shared binary on the next copy.

import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const skipDirs = new Set(['.agents', 'f2-sessions', 'f2-checkpoints', 'f2-timeouts']);

export function instancePath(source: string, sessionId: string) {
  return path.join(path.resolve(root, '..', '_runs', 'f2-instances'), path.basename(source), sessionId);
}

function copyTree(from: string, to: string) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.toUpperCase() === 'SAVEGAME') {
        fs.mkdirSync(dest, { recursive: true });
        continue;
      }
      copyTree(src, dest);
      continue;
    }
    fs.copyFileSync(src, dest);
  }
}

// Creates the folder once. A later start of the same session id reuses it, including its saves.
export function ensureInstance(source: string, sessionId: string) {
  const from = path.resolve(source);
  const dest = instancePath(from, sessionId);
  const marker = path.join(dest, '.f2-instance.json');
  if (fs.existsSync(marker)) {
    const saved = JSON.parse(fs.readFileSync(marker, 'utf8')) as { source?: string };
    if (path.resolve(saved.source ?? '').toLowerCase() !== from.toLowerCase()) {
      throw new Error(`instance ${dest} was made from ${saved.source}, not ${from}`);
    }
    return dest;
  }
  if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });

  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || skipDirs.has(entry.name)) continue;
    const src = path.join(from, entry.name);
    const target = path.join(dest, entry.name);
    if (entry.name.toLowerCase() === 'findings.md' || entry.name.toLowerCase() === 'runtime-source.txt') continue;
    // In an instance "mods" is already a link, which a directory entry does not report as a directory.
    if (entry.name.toLowerCase() === 'mods' && fs.statSync(src).isDirectory()) {
      fs.symlinkSync(fs.realpathSync(src), target, 'junction');
      continue;
    }
    if (entry.isDirectory()) {
      copyTree(src, target);
      continue;
    }
    const archive = entry.name.toLowerCase().endsWith('.dat');
    if (archive) {
      try {
        fs.linkSync(src, target);
        continue;
      } catch (error: any) {
        if (error?.code !== 'EXDEV' && error?.code !== 'ENOTSUP' && error?.code !== 'EPERM') throw error;
      }
    }
    fs.copyFileSync(src, target);
  }

  fs.writeFileSync(marker, `${JSON.stringify({ source: from, sessionId }, null, 1)}\n`);
  return dest;
}
