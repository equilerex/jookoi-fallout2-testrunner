// Prints where named critters stand on a map. Usage: node tools/probe-where.ts <map> <name part>

import { report, run, start, stop } from './probe-lib.ts';

const [map, wanted] = process.argv.slice(2);
const matching = new RegExp(wanted, "i");
try {
  start('--speed', '100', '--map', map);
  report('start');
  run(
    'variable critters; variable critter; variable index;',
    'critters := list_as_array(0);',
    'display_msg("PROBE critters " + len_array(critters));',
    'for (index := 0; index < len_array(critters); index++) begin',
    '   critter := critters[index];',
    `   if string_pos(obj_name(critter), "${wanted}") >= 0 then display_msg("PROBE " + obj_name(critter) + " tile " + tile_num(critter) + " elevation " + elevation(critter));`,
    'end',
  );
  report("matches", matching);
} finally {
  stop();
}
