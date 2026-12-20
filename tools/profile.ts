// Named setups: which game folder and which engine build a command uses.
// Import this first in a tool (import './profile.ts'). It sets F2_GAME_DIR and F2_ENGINE_EXE from a profile
// unless they are already set, so every tool that reads those variables follows the profile.
//
// f2.local.json (gitignored, paths relative to the repo):
//   { "profiles": { "vanilla": { "gameDir": "_runs/vanilla", "engineExe": "engine/fallout2-ce.exe" },
//                   "mymod":   { "gameDir": "_runs/mymod" } },
//     "profile": "vanilla" }
// Pick one with --profile NAME, F2_PROFILE=NAME, or "profile" in f2.local.json. An explicit F2_GAME_DIR, F2_ENGINE_EXE,
// --game-dir or --engine still wins. A profile without engineExe leaves the folder pin or the top-level engineExe in place.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const localFile = path.join(root, 'f2.local.json');
// The viewer validates the selected game and creates the ignored config on Save.
if (!fs.existsSync(localFile) && process.stdin.isTTY && process.stdout.isTTY &&
    path.basename(process.argv[1] ?? '') === 'f2.ts' && ['start', 'run'].includes(process.argv[2]) &&
    !process.env.F2_GAME_DIR && !process.argv.some(arg => ['--game-dir', '--help', '-h'].includes(arg))) {
  const flag = process.argv.indexOf('--profile');
  const target = (flag >= 0 ? process.argv[flag + 1] : process.env.F2_PROFILE) ?? 'vanilla';
  spawnSync('python', [path.join(root, 'tools/f2-viewer.py'), '--workspace', root, '--setup', target], { stdio: 'inherit' });
}
const local = fs.existsSync(localFile) ? JSON.parse(fs.readFileSync(localFile, 'utf8')) : {};

// A child process inherits F2_GAME_DIR. Keep its origin marked so option precedence remains stable.
if (process.env.F2_GAME_DIR && process.env.F2_GAME_DIR_SOURCE !== 'profile') process.env.F2_GAME_DIR_SOURCE = 'env';

const flag = process.argv.indexOf('--profile');
const name: string | undefined = (flag >= 0 ? process.argv[flag + 1] : undefined) ?? process.env.F2_PROFILE ?? local.profile;

if (name) {
  const profile = local.profiles?.[name];
  if (!profile) throw new Error(`unknown profile "${name}". Known: ${Object.keys(local.profiles ?? {}).join(', ') || '(none, add "profiles" to f2.local.json)'}`);
  process.env.F2_PROFILE = name;
  if (profile.gameDir && !process.env.F2_GAME_DIR) {
    process.env.F2_GAME_DIR = path.resolve(root, profile.gameDir);
    process.env.F2_GAME_DIR_SOURCE = 'profile';
  }
  if (profile.engineExe && !process.env.F2_ENGINE_EXE) process.env.F2_ENGINE_EXE = path.resolve(root, profile.engineExe);
}

export const defaultGameDir = local.gameDir ? path.resolve(root, local.gameDir) : undefined;
