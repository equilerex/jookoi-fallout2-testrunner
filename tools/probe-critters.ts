// Spatial scripts and the critter heartbeat.
// Usage: node tools/probe-critters.ts

import { f2, install, report, run, start, stop } from './probe-lib.ts';

const objectScript = `
procedure start;
procedure spatial_p_proc;
procedure critter_p_proc;
procedure start begin end
procedure spatial_p_proc begin display_msg("PROBE spatial fired for " + obj_name(source_obj)); end
procedure critter_p_proc begin display_msg("PROBE beat " + tile_num(self_obj)); end
`;

const walkerScript = `
procedure start;
procedure critter_p_proc;
procedure start begin end
procedure critter_p_proc begin
   if get_sfall_global_int("f2walker") == 0 then begin
      set_sfall_global("f2walker", 1);
      display_msg("PROBE walker starts at " + tile_num(self_obj));
      animate_move_obj_to_tile(self_obj, tile_num(self_obj) + 5, 0);
   end
end
`;

const create = (offset: number, sid: number) => `critter := create_object_sid(16777224, tile_num(dude_obj) + ${offset}, elevation(dude_obj), ${sid});`;

try {
  install('Test0', objectScript); // script list row 2, unused by the game
  install('Test1', walkerScript); // row 3
  start('--speed', '100');
  report('start');

  run('display_msg("PROBE radiation resistance " + get_critter_stat(dude_obj, 31));');
  report('player stats');

  // A critter whose own script walks it across a spatial two tiles away.
  run('variable critter; variable s;', 's := create_spatial(2, tile_num(dude_obj) + 4, elevation(dude_obj), 0);', create(2, 3));
  f2('wait', '8');
  report('another critter walks across the spatial');

  run('variable critter;', create(3, 2));
  report('one scripted critter created');
  f2('wait', '5');
  report('5 seconds with one scripted critter');
  run('variable critter;', create(-3, 2), create(-5, 2), create(-7, 2));
  report('three more created');
  f2('wait', '5');
  report('5 seconds with four scripted critters');
  run('variable critter; variable i;', 'for (i := 0; i < 30; i += 1) begin critter := create_object_sid(16777224, tile_num(dude_obj) + 1200 + i * 2, elevation(dude_obj), 2); end');
  report('thirty more created');
  f2('wait', '5');
  report('5 seconds with thirty four scripted critters');
} finally {
  stop();
}
