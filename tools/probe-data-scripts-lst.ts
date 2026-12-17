// Item 1: does a scripts.lst name over 13 characters stop the list there?
// Rows 2 to 7 are the unused Test0 to Test5 rows. Row 8 gets a name of 13 characters (control)
// or 14 characters, row 9 gets Test6. Each row's message file answers which rows the engine still reads.
// Usage: node tools/probe-data-scripts-lst.ts

import path from 'node:path';
import { editFile, f2, gameDir, probeLines, restoreAll, setLine, stop, writeFixture } from './probe-data-lib.ts';

const list = path.join(gameDir, 'mods/mr/scripts/scripts.lst');
const messages = 'data/text/english/dialog';
const cases = [
  { label: '13 characters before .int (control)', name: 'Abcdefghijklm' },
  { label: '14 characters before .int', name: 'Abcdefghijklmn' },
];

// Optional argument: only the case whose label starts with it, e.g. "node tools/probe-data-scripts-lst.ts 14".
const only = process.argv[2];

for (const { label, name } of cases.filter((item) => only === undefined || item.label.startsWith(only))) {
  console.log(`=== row 8 name of ${label}: ${name}`);
  try {
    editFile(list, (text) => setLine(setLine(text, 8, `${name}.int ; probe row 8  # local_vars=8`), 9, 'Test6.int ; probe row 9  # local_vars=8'));
    for (const row of [7, 8, 9]) {
      const fileName = row === 7 ? 'Test5' : row === 8 ? name : 'Test6';
      writeFixture(`${messages}/${fileName}.msg`, `{100}{}{PROBE row ${row} text}\r\n`);
    }
    const script = [7, 8, 9].map((row) => `display_msg("PROBE row ${row} [" + message_str(${row}, 100) + "]");`);
    console.log(`--- start`);
    const startOutput = f2('start');
    console.log(probeLines(startOutput));
    console.log(`last start lines: ${startOutput.trim().split('\n').slice(-2).join(' | ').slice(0, 300)}`);
    console.log(`--- message of rows 7, 8, 9`);
    console.log(probeLines(f2('setup', '--json', JSON.stringify({ script }))));
  } finally {
    console.log(`--- stop`);
    console.log(probeLines(stop()));
    console.log(`restore ok: ${restoreAll()}`);
  }
}
