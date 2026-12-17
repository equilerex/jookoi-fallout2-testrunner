// Checks the sfall parity fixes of the fork against sfall's documented hook arguments and returns.
// Written for vanilla Fallout 2 data (profile "vanilla"). The checks test engine behaviour against sfall's documented hook args.
// Usage: node tools/probe-fork-hooks.ts
// Every check prints PROBE lines. EXPECT lines in this file say what sfall does.

import { f2, install, report, run, start, stop } from './probe-lib.ts';

const hookScript = (letter: string, roll: boolean) => `
procedure start;
procedure gvar_hook;
procedure roll_hook;
procedure poison_hook;
procedure light_hook;
procedure explosion_hook;
procedure deathanim_hook;
variable rolled;
procedure start begin
   if game_loaded then begin
      register_hook_proc(29, gvar_hook);       // HOOK_SETGLOBALVAR
      register_hook_proc(46, roll_hook);       // HOOK_ROLLCHECK
      register_hook_proc(44, poison_hook);     // HOOK_ADJUSTPOISON
      register_hook_proc(38, light_hook);      // HOOK_SETLIGHTING
      register_hook_proc(36, explosion_hook);  // HOOK_ONEXPLOSION
      register_hook_proc(3, deathanim_hook);   // HOOK_DEATHANIM1
${roll ? 'rolled := roll_vs_skill(dude_obj, 0, 0); display_msg("PROBE script roll result " + rolled);' : ''}
   end
end
procedure gvar_hook begin
   variable id; variable value;
   id := get_sfall_arg; value := get_sfall_arg;
   if id == 600 then begin
      display_msg("PROBE ${letter} gvar hook id " + id + " value " + value);
      set_sfall_return(value + 1);
   end
end
procedure roll_hook begin
   variable event; variable roll; variable chance; variable bonus; variable randomchance;
   event := get_sfall_arg; roll := get_sfall_arg; chance := get_sfall_arg; bonus := get_sfall_arg; randomchance := get_sfall_arg;
   display_msg("PROBE ${letter} roll hook event " + event + " roll " + roll + " chance " + chance + " bonus " + bonus + " random " + randomchance + " args " + (chance - randomchance));
end
procedure poison_hook begin
   variable who; variable amount; variable damage;
   who := get_sfall_arg; amount := get_sfall_arg; damage := get_sfall_arg;
   display_msg("PROBE ${letter} poison hook player " + (who == dude_obj) + " amount " + amount + " damage " + damage);
end
procedure light_hook begin
   variable obj; variable intensity; variable radius;
   obj := get_sfall_arg; intensity := get_sfall_arg; radius := get_sfall_arg;
   display_msg("PROBE ${letter} light hook intensity " + intensity + " radius " + radius);
end
procedure explosion_hook begin
   variable event; variable attacker; variable tile; variable checked; variable obj; variable target; variable throwing;
   event := get_sfall_arg; attacker := get_sfall_arg; tile := get_sfall_arg; checked := get_sfall_arg; obj := get_sfall_arg; target := get_sfall_arg; throwing := get_sfall_arg;
   if obj then display_msg("PROBE ${letter} explosion hook event " + event + " explosion tile " + tile + " checked " + checked + " found " + obj_name(obj));
end
procedure deathanim_hook begin
   variable pid; variable attacker; variable target; variable damage; variable unused;
   pid := get_sfall_arg; attacker := get_sfall_arg; target := get_sfall_arg; damage := get_sfall_arg; unused := get_sfall_arg;
   display_msg("PROBE ${letter} deathanim1 hook pid " + pid + " damage " + damage + " arg4 " + unused);
end
`;

// A predefined hook script file: no registration, init_hook is true on the first run only.
const hookScriptFile = `
procedure start begin
   variable id; variable value;
   if init_hook then display_msg("PROBE H init");
   else begin
      id := get_sfall_arg; value := get_sfall_arg;
      if id == 600 then display_msg("PROBE H gvar hook id " + id + " value " + value);
   end
end
`;

try {
  install('hs_setglobalvar', hookScriptFile);
  install('gl_f2fa', hookScript('A', true));
  install('gl_f2fb', hookScript('B', false));
  start();
  report('start');

  // EXPECT: the last registered script runs first (B, then A). The value passed to A is B's return (601).
  run('set_global_var(600, 5);', 'display_msg("PROBE gvar read back " + global_var(600));');
  report('SETGLOBALVAR order and return');

  // EXPECT: event 3 for a skill roll, and (chance - random) is the chance minus a d100 roll, so -99 to chance - 1.
  report('ROLLCHECK from a skill roll');

  // EXPECT: three args, the third is 0. (poison only works on the player)
  run('poison(dude_obj, 5);');
  report('ADJUSTPOISON');

  // EXPECT: intensity and radius as passed to the call.
  run('variable c;', 'c := create_object_sid(16777224, tile_num(dude_obj) + 3, elevation(dude_obj), -1);', 'obj_set_light_level(c, 50, 4);');
  report('SETLIGHTING');

  // EXPECT: event 0, the explosion tile, checked tiles and a found critter with its name, once per script.
  run('variable c;', 'c := create_object_sid(16777224, tile_num(dude_obj) + 3, elevation(dude_obj), -1);', 'explosion(tile_num(dude_obj) + 3, elevation(dude_obj), 20);');
  f2('wait', '3');
  report('ONEXPLOSION');

  // EXPECT: control moves to the critter and back, real_dude_obj stays the player.
  run('variable c;', 'c := create_object_sid(16777224, tile_num(dude_obj) + 3, elevation(dude_obj), -1);',
    'sfall_func1("set_dude_obj", c);',
    'display_msg("PROBE after set_dude_obj: dude is critter " + (dude_obj == c) + ", real dude differs " + (sfall_func0("real_dude_obj") != c));',
    'sfall_func1("set_dude_obj", 0);',
    'display_msg("PROBE after reset: dude is critter " + (dude_obj == c) + ", real dude is dude " + (sfall_func0("real_dude_obj") == dude_obj));');
  report('set_dude_obj and real_dude_obj');

  // EXPECT: a bad trait id returns -1, a valid one is accepted.
  run('display_msg("PROBE add_trait 99 returns " + sfall_func1("add_trait", 99));', 'sfall_func1("add_trait", 0);', 'display_msg("PROBE has_trait 0 " + has_trait(0, dude_obj, 0));');
  report('add_trait', /trait/);
} finally {
  stop();
}
