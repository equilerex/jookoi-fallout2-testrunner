// Checks notes that so far come only from reading engine code, by running them.
// Usage: node tools/probe-facts.ts

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
// Errors are expected here: keep them out of FINDINGS.md.
process.env.F2_FINDINGS = path.join(root, '.probe-findings.md');
const gameDir = path.resolve(root, process.env.F2_GAME_DIR ?? JSON.parse(fs.readFileSync(path.join(root, 'f2.local.json'), 'utf8')).gameDir);
const dialogDir = path.join(gameDir, 'data/text/english/dialog');

const fixtures: Record<string, string> = {
  'Test0.msg': '{0}{}{zero}\r\n{5}{}{earlier}\r\n{5}{}{later}\r\n', // script list row 2
  'Test1.msg': `{100}{}{${'a'.repeat(1023)}}\r\n`, // row 3
  'Test2.msg': `{100}{}{${'a'.repeat(1024)}}\r\n`, // row 4
};
const probes: [string, string[]][] = [
  ['message ID 0', ['display_msg("PROBE " + message_str(2, 0));']],
  ['repeated message ID', ['display_msg("PROBE " + message_str(2, 5));']],
  ['field of 1023 bytes', ['display_msg("PROBE length " + strlen(message_str(3, 100)));']],
  ['field of 1024 bytes', ['variable s;', 's := message_str(4, 100);', 'display_msg("PROBE length " + strlen(s) + " " + substr(s, 0, 5));']],
  ['floor of -1.5 and 1.5', ['display_msg("PROBE " + floor(-1.5) + " " + floor(1.5));']],
  ['variables outside the range', ['display_msg("PROBE map_var(9999)=" + map_var(9999) + " local_var(9999)=" + local_var(9999));']],
  ['sfall global keys', [
    'set_sfall_global("abcdefgh", 11);',
    'set_sfall_global("short", 22);',
    'set_sfall_global("ninechars", 33);',
    'display_msg("PROBE 8=" + get_sfall_global_int("abcdefgh") + " 5=" + get_sfall_global_int("short") + " 9=" + get_sfall_global_int("ninechars"));',
  ]],
  ['reported sfall version', ['display_msg("PROBE " + sfall_ver_major + "." + sfall_ver_minor + "." + sfall_ver_build);']],
  ['function only CE has', ['display_msg("PROBE set_rest_option exists=" + metarule_exist("set_rest_option"));']],
  ['skill_contest and roll_dice', ['display_msg("PROBE " + skill_contest(dude_obj, dude_obj, 0, 0) + " " + roll_dice(2, 6));']],
];

const f2 = (...args: string[]) => {
  try {
    return execFileSync(process.execPath, [path.join(root, 'tools/f2.ts'), ...args], { cwd: root, encoding: 'utf8', windowsHide: true, stdio: 'pipe' });
  } catch (error: any) {
    return `${error.stdout ?? ''}${error.stderr ?? ''}`;
  }
};

const files = Object.keys(fixtures).map((name) => path.join(dialogDir, name));
for (const file of files) if (fs.existsSync(file)) throw new Error(`refusing to overwrite ${file}`);
fs.mkdirSync(dialogDir, { recursive: true });
try {
  for (const [name, content] of Object.entries(fixtures)) fs.writeFileSync(path.join(dialogDir, name), content, 'latin1');
  console.log(f2('start').split('\n')[0]);
  for (const [what, script] of probes) {
    console.log(`--- ${what}`);
    console.log(f2('setup', '--json', JSON.stringify({ script })).split('\n').filter((line) => /PROBE|error|not implemented|out of range/i.test(line)).map((line) => line.slice(0, 220)).join('\n'));
  }
} finally {
  f2('stop');
  for (const file of files) fs.rmSync(file, { force: true });
}
