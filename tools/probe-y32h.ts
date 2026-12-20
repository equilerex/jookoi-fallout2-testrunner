// Pass check for y32h: one fight with the shipped hook scripts, one with the recompiled ones.
// Usage: node tools/probe-y32h.ts <folder with gl_ammopa.int and gl_weapon_reload.int>

import { runRoot } from './runtime-paths.ts';
import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { f2, install, report, run, start, stop } from './probe-lib.ts';

const fixed = process.argv[2];
if (!fixed) throw new Error('give the folder with the recompiled scripts');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gameDir = path.resolve(root, process.env.F2_GAME_DIR ?? '_runs/spike');
const modScripts = path.join(gameDir, 'mods/mr/scripts');
const backup = path.join(runRoot(gameDir), 'f2-sessions/probe-build/y32h-backup');
const names = ['gl_ammopa.int', 'gl_weapon_reload.int'];

const fighterScript = `
procedure start;
procedure critter_p_proc;
procedure start begin end
procedure critter_p_proc begin
   if get_sfall_global_int("f2y32h__") == 0 then begin
      set_sfall_global("f2y32h__", 1);
      attack_complex(dude_obj, 0, 1, 0, 0, 30000, 0, 0);
      display_msg("PROBE attack started");
   end
end
`;

const fight = (label: string) => {
  start('--speed', '100');
  report(`${label}: game loaded`);
  run('variable critter;', 'critter := create_object_sid(16777224, tile_num(dude_obj) + 1, elevation(dude_obj), 2);');
  f2('wait', '6');
  f2('key', 'space');
  f2('wait', '4');
  report(`${label}: fight`, /hit|miss/i);
};

mkdirSync(backup, { recursive: true });
for (const name of names) copyFileSync(path.join(modScripts, name), path.join(backup, name));
try {
  install('Test0', fighterScript);
  fight('shipped scripts');
  stop(); // also removes Test0
  for (const name of names) copyFileSync(path.join(fixed, name), path.join(modScripts, name));
  install('Test0', fighterScript);
  fight('recompiled scripts');
} finally {
  stop();
  for (const name of names) copyFileSync(path.join(backup, name), path.join(modScripts, name));
}
