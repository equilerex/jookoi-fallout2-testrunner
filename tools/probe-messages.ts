// How does the engine read unusual .msg files? Writes tiny synthetic ones into the run folder
// (under unused script list rows 2 to 7, Test0 to Test5), reads them back by script, removes them.
// Usage: node tools/probe-messages.ts

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
// Errors are expected here: keep them out of FINDINGS.md.
process.env.F2_FINDINGS = path.join(root, '.probe-findings.md');
const gameDir = path.resolve(root, JSON.parse(fs.readFileSync(path.join(root, 'f2.local.json'), 'utf8')).gameDir);
const dialogDir = path.join(gameDir, 'data/text/english/dialog');

// latin1 writes each code point below 256 as that byte, so CP1251 and CP1252 bytes are spelled out.
const bytes = (text: string) => Buffer.from(text, 'latin1');
const records = (...lines: string[]) => bytes(lines.map((line) => `${line}\r\n`).join(''));
const fixtures: { row: number; name: string; what: string; content: Buffer; ids: number[] }[] = [
  { row: 2, name: 'Test0', what: 'UTF-16LE with BOM', content: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('{100}{}{same words}\r\n', 'utf16le')]), ids: [100] },
  { row: 3, name: 'Test1', what: 'the same as plain CP1252', content: records('{100}{}{same words}'), ids: [100] },
  { row: 4, name: 'Test2', what: 'bad number in the second record', content: records('{100}{}{first record}', '{1x1}{}{bad}', '{102}{}{third}'), ids: [100, 102] },
  { row: 5, name: 'Test3', what: 'stray closing brace between records', content: records('{100}{}{first record}', '}', '{102}{}{third}'), ids: [100, 102] },
  { row: 6, name: 'Test4', what: 'CP1252 quotes, dashes, ellipsis', content: records('{100}{}{\x93double\x94 \x91single\x92 \x96 \x97 \x85}'), ids: [100] },
  // "e" + Cyrillic ha (CP1251 0xF5) + "p", then a Cyrillic word as control.
  { row: 7, name: 'Test5', what: 'CP1251 Cyrillic lookalike and word', content: records('{100}{}{experience e\xf5perience}', '{101}{}{\xcf\xf0\xe8\xe2\xe5\xf2}'), ids: [100, 101] },
];

const f2 = (...args: string[]) => execFileSync(process.execPath, [path.join(root, 'tools/f2.ts'), ...args], { cwd: root, encoding: 'utf8', windowsHide: true });

fs.mkdirSync(dialogDir, { recursive: true });
const written = fixtures.map((fixture) => path.join(dialogDir, `${fixture.name}.msg`));
for (const file of written) if (fs.existsSync(file)) throw new Error(`refusing to overwrite ${file}`);
try {
  fixtures.forEach((fixture, at) => fs.writeFileSync(written[at], fixture.content));
  console.log(f2('start'));
  for (const fixture of fixtures) {
    const script = fixture.ids.map((id) => `display_msg("P${fixture.row} ${id} len " + strlen(message_str(${fixture.row}, ${id})) + " [" + message_str(${fixture.row}, ${id}) + "]");`);
    console.log(`--- ${fixture.name}: ${fixture.what}`);
    console.log(f2('setup', '--json', JSON.stringify({ script })).split('\n').filter((line) => /P\d|error|Error/.test(line)).join('\n'));
  }
  console.log(f2('screenshot', 'f2-probe.png'));
} finally {
  try {
    f2('stop');
  } catch {}
  for (const file of written) fs.rmSync(file, { force: true });
}
