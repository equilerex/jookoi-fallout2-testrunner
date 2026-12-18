// Runs specs/fork-features/gl_f2features.ssl in a new game and prints its checks as CHECK lines.
// Usage: node tools/probe-fork-features.ts   (profile "vanilla" recommended)

import './profile.ts';
import fs from 'node:fs';
import path from 'node:path';
import { f2, install, recordPath, start, stop } from './probe-lib.ts';

const source = fs.readFileSync(path.join(import.meta.dirname, '../specs/fork-features/gl_f2features.ssl'), 'utf8');
const lines = new Map<string, string>();
const nullProbe = fs.readFileSync(path.join(import.meta.dirname, '../specs/fork-features/gl_f2nullprobe.ssl'), 'utf8');
const scriptErrors: any[] = [];
try {
  install('gl_f2features', source);
  install('gl_f2nullprobe', nullProbe);
  start('--character', '1');
  f2('note', '--json', JSON.stringify({
    'expected-errors': [
      { script: 'gl_f2nullprobe', proc: 'null_probe_target', pattern: 'op_obj_pid: obj is NULL', reason: 'intentional negative test: script_error telemetry probe' },
      { script: 'gl_f2features', pattern: 'add_trait\\(\\) - invalid trait id', reason: 'intentional negative test: invalid trait id returns -1' },
    ],
  }));
  // The script runs once when the game is loaded. Wait for its last line.
  for (let waited = 0; waited < 20; waited++) {
    f2('wait', '2');
    const text = fs.readFileSync(recordPath(), 'utf8');
    if (text.includes('TEST done')) break;
  }
  for (const line of fs.readFileSync(recordPath(), 'utf8').split('\n').filter(Boolean)) {
    const message = JSON.parse(line).received;
    if (message?.name === 'script_error' && message.script?.includes('gl_f2nullprobe')) scriptErrors.push(message);
    const text: string = (message?.text ?? '').trim();
    if (message?.type === 'monitor' && text.startsWith('TEST ')) lines.set(text, text);
    else if (/Error during execution|Script Error|Undefined opcode/.test(text)) lines.set(text, `TEST FAIL script error: ${text}`);
  }
} finally {
  stop();
}

const wanted = scriptErrors[0];
const report = (name: string, ok: boolean, detail: string) => console.log(`CHECK ${ok ? 'pass' : 'fail'} ${name} | ${detail}`);
report('script_error names script and procedure', wanted?.proc === 'null_probe_target', wanted ? `${wanted.script} / ${wanted.proc}` : 'no script_error event from gl_f2nullprobe');
report('script_error carries a bytecode offset', Number.isInteger(wanted?.offset) && wanted.offset > 0 && wanted.procOffset >= 0, wanted ? `offset ${wanted.offset}, ${wanted.procOffset} into the procedure, opcode ${wanted.opcode}` : 'none');
report('script_error names the failing opcode', /obj_pid/.test(wanted?.message ?? ''), wanted?.message ?? 'none');
const counts = scriptErrors.map((event) => event.count);
report('script_error counts repeats (events at 1, 2, 4 of 5)', JSON.stringify(counts) === JSON.stringify([1, 2, 4]), `counts ${JSON.stringify(counts)}`);

if (![...lines.keys()].some((text) => text.startsWith('TEST done'))) console.log('CHECK fail feature script | it never reported "TEST done" (did not compile, did not run, or crashed)');
for (const text of lines.keys()) {
  const ok = text.match(/^TEST ok (.*)$/);
  const fail = text.match(/^TEST FAIL (.*)$/);
  if (ok) console.log(`CHECK pass ${ok[1]} | in game`);
  else if (fail) console.log(`CHECK fail ${fail[1].split(':')[0]} | ${fail[1]}`);
}
