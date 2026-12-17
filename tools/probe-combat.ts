// Procedures, timers and the damage hook in a real fight against a test critter.
// The player ends up dead. Usage: node tools/probe-combat.ts

import { f2, install, report, run, start, stop } from './probe-lib.ts';

// The hook takes every hit down to zero damage. Its name sorts after the mod's own hook scripts,
// because the last return value wins.
const hookScript = `
procedure start;
procedure damage;
procedure start begin
   if game_loaded then register_hook_proc(5, damage);   // HOOK_COMBATDAMAGE
end
procedure damage begin
   variable target; variable attacker; variable amount; variable other; variable flags;
   target := get_sfall_arg; attacker := get_sfall_arg; amount := get_sfall_arg; other := get_sfall_arg; flags := get_sfall_arg;
   if target == dude_obj then
      display_msg("PROBE damage hook: computed " + amount + ", dead flag " + ((flags bwand 128) != 0) + ", returning 0");
   set_sfall_return(0);
end
`;

const fighterScript = `
procedure start;
procedure critter_p_proc;
procedure combat_p_proc;
procedure timed_event_p_proc;
procedure combat_is_starting_p_proc;
procedure combat_is_over_p_proc;
procedure start begin end
procedure critter_p_proc begin
   if get_sfall_global_int("f2fight_") == 0 then begin
      set_sfall_global("f2fight_", 1);
      add_timer_event(self_obj, 30, 7);
      display_msg("PROBE attack starts at game time " + game_time);
      attack_complex(dude_obj, 0, 1, 0, 0, 30000, 0, 0);
   end
end
procedure combat_p_proc begin
   if fixed_param == 4 then display_msg("PROBE critter turn at game time " + game_time);
end
procedure timed_event_p_proc begin
   display_msg("PROBE timer " + fixed_param + ", in combat " + combat_is_initialized + ", game time " + game_time);
   add_timer_event(self_obj, 30, 7);
end
procedure combat_is_starting_p_proc begin display_msg("PROBE combat_is_starting ran"); end
procedure combat_is_over_p_proc begin display_msg("PROBE combat_is_over ran"); end
`;

const combatLines = /hit|miss|killed|damage|died/i;
const screen = () => f2('observe').match(/"screen":"([^"]+)"/)?.[1] ?? 'no answer';
const endTurns = (count: number) => {
  for (let turn = 0; turn < count; turn++) {
    f2('key', 'space');
    f2('wait', '2');
  }
};
const createFighter = 'critter := create_object_sid(16777224, tile_num(dude_obj) + 1, elevation(dude_obj), 2);';

try {
  install('glzz_f2', hookScript);
  install('Test0', fighterScript); // script list row 2, unused by the game
  start('--speed', '100');
  report('start');

  run('variable critter;', createFighter);
  f2('wait', '6');
  report('fight one starts', combatLines);
  endTurns(3);
  report(`three player turns ended, screen ${screen()}`, combatLines);
  run('variable critter;', 'critter := tile_contains_pid_obj(tile_num(dude_obj) + 1, elevation(dude_obj), 16777224);', 'kill_critter(critter, 48);', 'display_msg("PROBE player hp " + get_critter_stat(dude_obj, 35));');
  endTurns(2);
  f2('key', 'enter');
  f2('wait', '3');
  report(`critter killed, screen ${screen()}`, combatLines);

  run('variable critter;', 'set_sfall_global("f2fight_", 0);', 'critter_dmg(dude_obj, get_critter_stat(dude_obj, 35) - 1, 0);', 'display_msg("PROBE player hp " + get_critter_stat(dude_obj, 35));', createFighter);
  f2('wait', '6');
  report('fight two, player on 1 hit point', combatLines);
  for (let turn = 0; turn < 10 && screen() === 'combat'; turn++) endTurns(1);
  report(`more turns, screen ${screen()}`, combatLines);
} finally {
  stop();
}
