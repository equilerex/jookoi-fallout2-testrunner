// Prints what each Tough Thug holds in its right hand while specs/fork-combat.json plays.
// Usage: node tools/probe-hands.ts   (profile "vanilla")

import './profile.ts';
import fs from 'node:fs';
import path from 'node:path';
import { f2, install, stop } from './probe-lib.ts';

const watcher = `
#include "sfall.h"
#include "define_lite.h"
procedure start begin
   variable list; variable i; variable obj; variable hand; variable pid;
   if game_loaded then set_global_script_repeat(20);
   list := list_as_array(0);
   for (i := 0; i < len_array(list); i++) begin
      obj := list[i];
      if (obj_pid(obj) == 16777246) then begin
         hand := critter_inven_obj(obj, 1);
         pid := 0;
         if (hand) then pid := obj_pid(hand);
         display_msg("HAND right pid " + pid + " art weapon code " + ((obj_art_fid(obj) / 4096) % 16));
      end
   end
end
`;

let record = '';
try {
  install('gl_f2handwatch', watcher);
  const output = f2('run', 'specs/fork-combat.json', '--keep', 'yes');
  record = output.match(/session record: (.*)/)?.[1].trim() ?? '';
  if (!record) console.log(`no session record:\n${output.slice(0, 800)}`);
} finally {
  stop();
}
const seen: string[] = [];
if (record) {
  for (const line of fs.readFileSync(record, 'utf8').split('\n').filter(Boolean)) {
    const text: string = JSON.parse(line).received?.text ?? '';
    if (text.startsWith('HAND ') && seen[seen.length - 1] !== text) seen.push(text);
  }
}
console.log(seen.join('\n') || 'no HAND lines');
