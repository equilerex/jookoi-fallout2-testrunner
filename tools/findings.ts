// The lasting list of flaws seen in game: FINDINGS.md. One entry per distinct
// message. Seen again in another session means confirmed.

import fs from 'node:fs';
import path from 'node:path';

// The repository list is for the mod under work. Another run folder names its own file.
const repositoryFile = path.resolve(import.meta.dirname, '..', 'FINDINGS.md');
const header = `# Findings

Flaws seen while running the game. Written by the runner, one entry per distinct message.

Status: \`seen\` (one session) → \`confirmed\` (another session hit it too) → \`fixed\` (set by hand) → \`verified\` (set by hand after a clean rerun of the steps). A \`fixed\` or \`verified\` entry that shows up again becomes \`reopened\`. Edit \`status\` and add \`note\` lines freely, the runner only touches \`status\`, \`sessions\` and \`last\`.
`;

export type Sighting = { message: string; map: string; steps: string[]; session: string };

export function addFinding({ message, map, steps, session }: Sighting, file = repositoryFile): string {
  const title = message.replace(/\s+/g, ' ').trim();
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n') : header;
  const [top, ...entries] = text.split('\n## ');
  const today = new Date().toISOString().slice(0, 10);
  const index = entries.findIndex((entry) => entry.slice(entry.indexOf(' ') + 1, entry.indexOf('\n')) === title);

  let id: string;
  if (index < 0) {
    id = `F${String(entries.length + 1).padStart(3, '0')}`;
    entries.push(
      [`${id} ${title}`, '', '- status: seen', `- sessions: ${session}`, `- first: ${today}`, `- last: ${today}`, `- map: ${map}`, '- steps:', ...steps.map((step) => `  - ${step}`), ''].join('\n'),
    );
  } else {
    id = entries[index].slice(0, entries[index].indexOf(' '));
    const sessions = entries[index].match(/- sessions: (.*)/)?.[1] ?? '';
    if (sessions.split(', ').includes(session)) return id;
    entries[index] = entries[index]
      .replace(/- sessions: .*/, `- sessions: ${sessions}, ${session}`)
      .replace(/- last: .*/, `- last: ${today}`)
      .replace(/- status: (seen)\b/, '- status: confirmed')
      .replace(/- status: (fixed|verified)\b/, '- status: reopened');
  }
  fs.writeFileSync(file, [top.trimEnd() + '\n', ...entries.map((entry) => entry.trimEnd() + '\n')].join('\n## '));
  return id;
}
