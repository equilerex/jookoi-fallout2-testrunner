// Run only the shooting-range stage against the vanilla profile.
// Usage: node tools/test-weapons.ts [--no-build] [--keep] [--reuse]

import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const result = spawnSync(
  process.execPath,
  [path.join(root, 'tools/run-fork-probes.ts'), '--only', 'combat', ...process.argv.slice(2)],
  { cwd: root, windowsHide: true, stdio: 'inherit' },
);

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
