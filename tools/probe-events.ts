// When do script procedures run? Puts a tiny global script and a tiny object script into the
// run folder, creates a test critter that carries the object script, and reads what ran.
// Jumps between maps, so it is an engine probe and not a playthrough.
// Usage: node tools/probe-events.ts

import { runRoot } from './runtime-paths.ts';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
// Errors are expected here: keep them out of FINDINGS.md.
process.env.F2_FINDINGS = path.join(root, '.probe-findings.md');
const config = JSON.parse(fs.readFileSync(path.join(root, 'f2.local.json'), 'utf8'));
const gameDir = path.resolve(root, process.env.F2_GAME_DIR ?? config.gameDir);
const scriptDir = path.join(gameDir, 'data/scripts');

const globalScript = `
procedure start;
procedure map_enter_p_proc;
procedure start begin
   if game_loaded then display_msg("PROBE global start, game_loaded");
   else display_msg("PROBE global start, other");
end
procedure map_enter_p_proc begin display_msg("PROBE global map_enter map " + cur_map_index); end
`;
// No use_p_proc, look_at_p_proc or description_p_proc on purpose.
const objectScript = `
procedure start;
procedure talk_p_proc;
procedure create_p_proc;
procedure map_enter_p_proc;
procedure start begin display_msg("PROBE object start, script_action " + script_action); end
procedure talk_p_proc begin
   display_msg("PROBE talk source_obj empty " + (source_obj == 0) + ", source_obj is dude " + (source_obj == dude_obj) + ", dude_obj set " + (dude_obj != 0));
end
procedure create_p_proc begin display_msg("PROBE object create_p_proc"); end
procedure map_enter_p_proc begin display_msg("PROBE object map_enter"); end
`;

const f2 = (...args: string[]) => {
  try {
    return execFileSync(process.execPath, [path.join(root, 'tools/f2.ts'), ...args], { cwd: root, encoding: 'utf8', windowsHide: true, stdio: 'pipe' });
  } catch (error: any) {
    return `${error.stdout ?? ''}${error.stderr ?? ''}`;
  }
};

const build = path.join(runRoot(gameDir), 'f2-sessions', 'probe-build');
fs.mkdirSync(build, { recursive: true });
fs.mkdirSync(scriptDir, { recursive: true });
const installed: string[] = [];
const install = (name: string, source: string) => {
  const target = path.join(scriptDir, `${name}.int`);
  if (fs.existsSync(target)) throw new Error(`refusing to overwrite ${target}`);
  fs.writeFileSync(path.join(build, `${name}.ssl`), source);
  execFileSync(path.resolve(root, config.compiler), [`${name}.ssl`, '-o', `${name}.int`], { cwd: build, stdio: 'pipe', windowsHide: true });
  fs.copyFileSync(path.join(build, `${name}.int`), target);
  installed.push(target);
};

let record = '';
let seen = 0;
const report = (what: string) => {
  const lines = fs.readFileSync(record, 'utf8').split('\n').slice(0, -1);
  const found = lines.slice(seen).flatMap((line) => {
    const received = JSON.parse(line).received;
    const text: string = received?.text ?? '';
    return (received?.type === 'monitor' && text.includes('PROBE')) || (received?.type === 'error') ? [text.trim().slice(0, 200)] : [];
  });
  seen = lines.length;
  console.log(`--- ${what}\n${found.join('\n') || '(nothing)'}`);
};
const eval_ = (...script: string[]) => f2('setup', '--json', JSON.stringify({ script }));

try {
  install('gl_f2probe', globalScript);
  install('Test0', objectScript); // script list row 2, unused by the game
  record = f2('start').match(/session record: (.*)/)![1].trim();
  report('new game');

  // Script numbers count from 1, so 2 is Test0. 16777224 is a plain critter prototype.
  eval_('variable critter;', 'critter := create_object_sid(16777224, tile_num(dude_obj) + 3, elevation(dude_obj), 2);', 'display_msg("PROBE created " + obj_name(critter));');
  f2('wait', '3');
  report('critter with the object script created');

  eval_('variable critter;', 'critter := tile_contains_pid_obj(tile_num(dude_obj) + 3, elevation(dude_obj), 16777224);', 'use_obj(critter);');
  f2('wait', '3');
  report('player uses it (no use_p_proc)');

  const view = f2('observe').split('\n').filter((line) => line.startsWith('{"kind":"critter"')).map((line) => JSON.parse(line));
  const created = fs.readFileSync(record, 'utf8').match(/PROBE created ([^"\\]+)/)?.[1];
  console.log(`critter name: ${created}`);
  const spec = path.join(build, 'talk.json');
  fs.writeFileSync(spec, JSON.stringify({ name: 'probe talk', isolated: true, checkpoints: false, start: {}, steps: [{ do: 'talk', who: created }] }));
  console.log(f2('run', spec).split('\n').filter((line) => /^(pass|FAIL|error)/.test(line)).join('\n'), view.length, 'critters on screen');
  report('player talks to it');

  f2('goto', '--map', 'DAYtown.map');
  f2('wait', '3');
  report('jump to a second map');
} finally {
  f2('stop');
  for (const file of installed) fs.rmSync(file, { force: true });
}
