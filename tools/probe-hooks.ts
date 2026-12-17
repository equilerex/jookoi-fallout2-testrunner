// Hook order and hook arguments, using hooks a script can trigger.
// Usage: node tools/probe-hooks.ts

import { f2, install, report, run, start, stop } from './probe-lib.ts';

// Two global scripts register the same hooks. Loading order is a, then b.
const hookScript = (letter: string, rads: number) => `
procedure start;
procedure radiation;
procedure use_on;
procedure start begin
   if game_loaded then begin
      register_hook_proc(45, radiation);   // HOOK_ADJUSTRADS
      register_hook_proc(8, use_on);       // HOOK_USEOBJON
   end
end
procedure radiation begin
   variable who; variable amount;
   who := get_sfall_arg; amount := get_sfall_arg;
   display_msg("PROBE ${letter} radiation hook, player " + (who == dude_obj) + ", amount " + amount);
   set_sfall_return(${rads});
end
procedure use_on begin
   variable target; variable user; variable used;
   target := get_sfall_arg; user := get_sfall_arg; used := get_sfall_arg;
   display_msg("PROBE ${letter} use-on hook, target " + obj_name(target) + ", user " + obj_name(user) + ", used " + obj_name(used));
end
`;

try {
  install('gl_f2a', hookScript('A', 100));
  install('gl_f2b', hookScript('B', 200));
  start();
  report('start');

  run('radiation_inc(dude_obj, 50);', 'display_msg("PROBE player radiation now " + get_critter_stat(dude_obj, 37));');
  report('radiation on the player');

  run('variable critter;', 'critter := create_object_sid(16777224, tile_num(dude_obj) + 3, elevation(dude_obj), -1);', 'radiation_inc(critter, 50);', 'display_msg("PROBE other critter radiation now " + get_critter_stat(critter, 37));');
  report('radiation on another critter');

  run('variable item;', 'item := create_object_sid(40, 0, 0, -1);', 'add_obj_to_inven(dude_obj, item);', 'use_obj_on_obj(item, dude_obj);');
  f2('wait', '3');
  report('player uses a stimpak on self');
} finally {
  stop();
}
