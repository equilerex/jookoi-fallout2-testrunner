// Open script behavior questions, answered by running tiny scripts in the game.
// Jumps between maps, so it is an engine probe and not a playthrough.
// Usage: node tools/probe-scripts.ts

import { execFileSync } from 'node:child_process';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
// Errors are expected here: keep them out of FINDINGS.md.
process.env.F2_FINDINGS = path.join(root, '.probe-findings.md');
const f2 = (...args: string[]) => {
  try {
    return execFileSync(process.execPath, [path.join(root, 'tools/f2.ts'), ...args], { cwd: root, encoding: 'utf8', windowsHide: true, stdio: 'pipe' });
  } catch (error: any) {
    return `${error.stdout ?? ''}${error.stderr ?? ''}`;
  }
};
const lines = (output: string) => output.split('\n').filter((line) => /PROBE|error|Error|fatal|does not exist/i.test(line)).map((line) => line.slice(0, 200)).join('\n');
const run = (what: string, script: string[], declarations: string[] = []) => {
  console.log(`--- ${what}`);
  console.log(lines(f2('setup', '--json', JSON.stringify({ declarations, script }))));
};
const go = (map: string) => console.log(`--- go to ${map}\n${lines(f2('goto', '--map', map))}`);

console.log(f2('start').split('\n')[0]);
try {
  run('switch on a parenthesized constant', ['variable x;', 'x := 91;', 'switch x begin', 'case (91): display_msg("PROBE switch (91) matched");', 'default: display_msg("PROBE switch default");', 'end']);

  for (const length of [200, 1000, 5000, 32000, 40000]) {
    run(`string of ${length} characters`, [
      'variable s; variable i;',
      's := "";',
      `for (i := 0; i < ${length / 10}; i += 1) begin s := s + "0123456789"; end`,
      'display_msg("PROBE strlen " + strlen(s) + " end [" + substr(s, strlen(s) - 10, 10) + "]");',
    ]);
  }

  go('SPECpit.map');
  run('SPECpit (not saved): read then write map variable 1', ['display_msg("PROBE before " + map_var(1));', 'set_map_var(1, 77);', 'display_msg("PROBE written " + map_var(1));']);
  go('DAYtown.map');
  run('DAYtown (saved): write map variable 48', ['set_map_var(48, 77);', 'display_msg("PROBE written " + map_var(48));']);
  go('SPECpit.map');
  run('SPECpit again', ['display_msg("PROBE after return " + map_var(1));']);
  go('DAYtown.map');
  run('DAYtown again (control)', ['display_msg("PROBE after return " + map_var(48));']);

  // Last: a fatal script error is expected here.
  run('import of a variable nobody exported', ['display_msg("PROBE value " + f2_probe_missing);', 'display_msg("PROBE still running");'], ['import variable f2_probe_missing;']);
} finally {
  f2('stop');
}
