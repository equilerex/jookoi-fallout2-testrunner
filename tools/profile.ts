// Named setups: which game folder and which engine build a command uses.
// Import this first in a tool (import './profile.ts'). It sets F2_GAME_DIR and F2_ENGINE_EXE from a profile
// unless they are already set, so every tool that reads those variables follows the profile.
//
// f2.local.json (gitignored, paths relative to the repo):
//   { "profiles": { "vanilla": { "gameDir": "../_runs/vanilla", "engineExe": "../my-fork/out/RelWithDebInfo/fallout2-ce.exe" },
//                   "mymod":   { "gameDir": "../_runs/mymod" } },
//     "profile": "vanilla" }
// Pick one with --profile NAME, F2_PROFILE=NAME, or "profile" in f2.local.json. An explicit F2_GAME_DIR, F2_ENGINE_EXE,
// --game-dir or --engine still wins. A profile without engineExe leaves the folder pin or the top-level engineExe in place.

import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const localFile = path.join(root, 'f2.local.json');
const local = fs.existsSync(localFile) ? JSON.parse(fs.readFileSync(localFile, 'utf8')) : {};

// A child process inherits F2_GAME_DIR. Keep a profile-set dir marked as profile so it still gets its own instance.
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
