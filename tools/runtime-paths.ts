import { createHash } from 'node:crypto';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
export const bundledEngine = path.join(root, 'engine', 'fallout2-ce.exe');

// Keep histories separate even when two installations share a folder name.
export function runRoot(gameDir: string) {
  const absolute = path.resolve(gameDir);
  const key = process.platform === 'win32' ? absolute.toLowerCase() : absolute;
  const id = createHash('sha256').update(key).digest('hex').slice(0, 16);
  return path.join(root, '_runs', 'games', id);
}
