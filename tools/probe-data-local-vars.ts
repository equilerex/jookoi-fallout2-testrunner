// Item 2: does a wrong local_vars count let one script read or write another script's variable?
// Test0 (list row 2) uses two local variables, Test1 (row 3) uses one. Their values live in one shared
// array; a script gets its slots at its first local_var access, in order. Test0 is started first, so
// Test0 gets slots 0 and Test1 gets the slots after it.
// Wrong config: Test0 declares local_vars=1, so its local_var(1) is Test1's local_var(0).
// Control: Test0 declares local_vars=2.
// The steps run in sfall global f2lvstep, each script acting on its own step.
// Usage: node tools/probe-data-local-vars.ts

import path from 'node:path';
import { editFile, f2, gameDir, install, probeLines, restoreAll, setLine, stop } from './probe-data-lib.ts';

const list = path.join(gameDir, 'mods/mr/scripts/scripts.lst');
const step = 'f2lvstep'; // sfall global keys need exactly 8 characters

const test0 = `
procedure start;
procedure critter_p_proc;
procedure start begin end
procedure critter_p_proc begin
   variable now;
   now := get_sfall_global_int("${step}");
   if now == 1 then begin
      set_local_var(0, 1);
      set_sfall_global("${step}", 2);
   end else if now == 3 then begin
      set_local_var(1, 999);
      set_sfall_global("${step}", 4);
      display_msg("PROBE Test0 wrote local_var(1) = 999");
   end else if now == 5 then begin
      display_msg("PROBE Test0 reads local_var(1) = " + local_var(1));
      set_sfall_global("${step}", 6);
   end
end
`;

const test1 = `
procedure start;
procedure critter_p_proc;
procedure start begin end
procedure critter_p_proc begin
   variable now;
   now := get_sfall_global_int("${step}");
   if now == 2 then begin
      set_local_var(0, 111);
      set_sfall_global("${step}", 3);
      display_msg("PROBE Test1 wrote local_var(0) = 111");
   end else if now == 4 then begin
      display_msg("PROBE Test1 reads local_var(0) = " + local_var(0));
      set_local_var(0, 222);
      set_sfall_global("${step}", 5);
   end
end
`;

const createCritter = (sid: number, offset: number) => `critter := create_object_sid(16777224, tile_num(dude_obj) + ${offset}, elevation(dude_obj), ${sid});`;

const configs = [
  { label: 'wrong count: Test0 local_vars=1 (Test1 local_vars=2)', test0Count: 1 },
  { label: 'control: Test0 local_vars=2 (Test1 local_vars=2)', test0Count: 2 },
];

for (const { label, test0Count } of configs) {
  console.log(`=== ${label}`);
  try {
    editFile(list, (text) => setLine(setLine(text, 2, `Test0.int ; probe item 2  # local_vars=${test0Count}`), 3, 'Test1.int ; probe item 2  # local_vars=2'));
    install('Test0', test0);
    install('Test1', test1);
    console.log(probeLines(f2('start')));
    console.log(`--- Test0 first, then Test1`);
    console.log(probeLines(f2('setup', '--json', JSON.stringify({ declarations: ['variable critter;'], script: [`set_sfall_global("${step}", 1);`, createCritter(2, 2)] }))));
    console.log(probeLines(f2('wait', '2')));
    console.log(probeLines(f2('setup', '--json', JSON.stringify({ declarations: ['variable critter;'], script: [createCritter(3, 4)] }))));
    console.log(probeLines(f2('wait', '4')));
  } finally {
    console.log(`--- stop`);
    console.log(probeLines(stop()));
    console.log(`restore ok: ${restoreAll()}`);
  }
}
