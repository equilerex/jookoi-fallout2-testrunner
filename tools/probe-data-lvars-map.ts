// Item 3: are local variables of a script on a saved=No map reset on the next visit?
// SPECpit.map is saved=No, DAYtown.map is saved (see probe-scripts.ts). Test0 (list row 2, local_vars=8)
// is an object script: each pass it reports local_var(0) as it arrives, then sets it to 4242 if it is 0.
// Phases: SPECpit (object O1), DAYtown (O2), back to SPECpit (any O1 left?), new object O3 on SPECpit,
// back to DAYtown (does O2 keep 4242?).
// Usage: node tools/probe-data-lvars-map.ts

import { f2, install, probeLines, stop } from './probe-data-lib.ts';

const test0 = `
procedure start;
procedure critter_p_proc;
procedure start begin end
procedure critter_p_proc begin
   variable before;
   before := local_var(0);
   display_msg("PROBE LVAR0 read " + before + " on tile " + tile_num(self_obj));
   if before == 0 then set_local_var(0, 4242);
end
`;

const createObject = (offset: number) => ({
  declarations: ['variable critter;'],
  script: [`critter := create_object_sid(16777224, tile_num(dude_obj) + ${offset}, elevation(dude_obj), 2);`],
});
// The object prints every pass: count identical probe lines.
const counted = (output: string) => {
  const counts = new Map<string, number>();
  for (const line of probeLines(output).split('\n').filter(Boolean)) counts.set(line, (counts.get(line) ?? 0) + 1);
  return [...counts].map(([line, times]) => `${line} x${times}`).join('\n') || '(nothing)';
};
const setup = (json: object) => counted(f2('setup', '--json', JSON.stringify(json)));
const go = (map: string) => counted(f2('goto', '--map', map));

try {
  install('Test0', test0);
  console.log(probeLines(f2('start')));

  console.log(`--- phase 1: goto SPECpit.map (saved=No), create O1`);
  console.log(go('SPECpit.map'));
  console.log(setup(createObject(2)));
  console.log(counted(f2('wait', '3')));

  console.log(`--- phase 2: goto DAYtown.map (saved), create O2`);
  console.log(go('DAYtown.map'));
  console.log(setup(createObject(2)));
  console.log(counted(f2('wait', '3')));

  console.log(`--- phase 3: back to SPECpit.map, wait (is O1 still there, with what value?)`);
  console.log(go('SPECpit.map'));
  console.log(counted(f2('wait', '3')));

  console.log(`--- phase 4: new object O3 on SPECpit.map`);
  console.log(setup(createObject(4)));
  console.log(counted(f2('wait', '3')));

  console.log(`--- phase 5: back to DAYtown.map (control: O2 should keep 4242)`);
  console.log(go('DAYtown.map'));
  console.log(counted(f2('wait', '3')));
} finally {
  console.log(`--- stop`);
  console.log(probeLines(stop()));
}
