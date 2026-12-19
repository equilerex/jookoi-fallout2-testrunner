#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const source = path.resolve(
  process.env.F2_ENGINE_BUNDLE_SOURCE ??
    path.join(root, '..', 'jookoi-fallout2-ce-forked', 'out', 'build', 'windows-x64', 'RelWithDebInfo', 'fallout2-ce.exe'),
);
const destination = path.join(root, 'engine', 'fallout2-ce.exe');

if (!fs.existsSync(source)) {
  throw new Error(`engine build not found: ${source}; set F2_ENGINE_BUNDLE_SOURCE to the fork executable`);
}
if (path.resolve(source).toLowerCase() === path.resolve(destination).toLowerCase()) {
  console.log(`Engine bundle is already current: ${destination}`);
} else {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
  console.log(`Bundled ${source} -> ${destination}`);
}
