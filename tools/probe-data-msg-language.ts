// Item 4: on CE, is a message ID missing from a localized .msg file filled from the English file?
// Config language is switched to f2testlang (no such folder in the run folder, so every other file falls back to English).
// Test0 (list row 2) message file: localized has ID 100 only; English has IDs 100 and 101. ID 102 is in neither.
// Usage: node tools/probe-data-msg-language.ts

import path from 'node:path';
import fs from 'node:fs';
import { editFile, f2, gameDir, probeLines, restoreAll, stop, writeFixture } from './probe-data-lib.ts';

const config = path.join(gameDir, 'fallout2.cfg');
const language = 'f2testlang';
const localizedDialog = `data/text/${language}/dialog`;
const englishDialog = 'data/text/english/dialog';

const script = [
  'display_msg("PROBE localized 100 [" + message_str(2, 100) + "]");',
  'display_msg("PROBE english-only 101 [" + message_str(2, 101) + "]");',
  'display_msg("PROBE in-neither 102 [" + message_str(2, 102) + "]");',
];

const localizedFolder = path.join(gameDir, 'data/text', language);
const folderExisted = fs.existsSync(localizedFolder);

try {
  editFile(config, (text) => {
    const line = /^language=english\r?$/m;
    if (text.match(new RegExp(line.source, 'gm'))?.length !== 1) throw new Error('expected exactly one language=english line');
    return text.replace(line, `language=${language}`);
  });
  writeFixture(`${englishDialog}/Test0.msg`, '{100}{}{PROBE english 100}\r\n{101}{}{PROBE english 101}\r\n');
  writeFixture(`${localizedDialog}/Test0.msg`, '{100}{}{PROBE localized 100}\r\n');

  console.log(`=== language=${language}, Test0 row 2`);
  console.log(probeLines(f2('start')));
  console.log(`--- message_str of IDs 100, 101, 102`);
  console.log(probeLines(f2('setup', '--json', JSON.stringify({ script }))));
} finally {
  console.log(`--- stop`);
  console.log(probeLines(stop()));
  console.log(`restore ok: ${restoreAll()}`);
  // Remove the localized folder only if this probe created it.
  if (!folderExisted) fs.rmSync(localizedFolder, { recursive: true, force: true });
  console.log(`localized folder removed: ${!folderExisted && !fs.existsSync(localizedFolder) ? 'yes' : 'not needed'}`);
}
