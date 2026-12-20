#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');
if (!process.env.F2_ENGINE_BUNDLE_SOURCE) throw new Error('Set F2_ENGINE_BUNDLE_SOURCE to the built executable');
const source = path.resolve(root, process.env.F2_ENGINE_BUNDLE_SOURCE);
const destination = path.join(root, 'engine', 'fallout2-ce.exe');

if (!fs.existsSync(source)) {
  throw new Error(`engine build not found: ${source}; set F2_ENGINE_BUNDLE_SOURCE to the fork executable`);
}
if (path.resolve(source).toLowerCase() !== path.resolve(destination).toLowerCase()) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
  console.log(`Bundled ${source} -> ${destination}`);
}

const hash = createHash('sha256').update(fs.readFileSync(destination)).digest('hex').toUpperCase();
const readme = path.join(root, 'engine', 'README.md');
const readmeText = fs.readFileSync(readme, 'utf8');
const updated = readmeText.replace(/SHA-256 `[A-F0-9]{64}`/, `SHA-256 \`${hash}\``);
if (updated === readmeText && !readmeText.includes(`SHA-256 \`${hash}\``)) {
  throw new Error(`engine/README.md has no SHA-256 field to update: ${readme}`);
}
if (updated !== readmeText) fs.writeFileSync(readme, updated);
console.log(`Engine bundle SHA-256 ${hash}`);
