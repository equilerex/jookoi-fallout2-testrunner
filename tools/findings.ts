// The lasting list of flaws seen in game: FINDINGS.md. One entry per distinct
// message. Seen again in another session means confirmed.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// The repository list is for the mod under work. Another run folder names its own file.
const repositoryFile = path.resolve(import.meta.dirname, '..', 'FINDINGS.md');
const header = `# Findings

Flaws seen while running the game. Written by the runner, one entry per distinct message.

Status: \`seen\` (one session) → \`confirmed\` (another session hit it too) → \`fixed\` (set by hand) → \`verified\` (set by hand after a clean rerun of the steps). A \`fixed\` or \`verified\` entry that shows up again becomes \`reopened\`. Edit \`status\` and add \`note\` lines freely, the runner only touches \`status\`, \`sessions\`, \`last\` and \`source\`.
`;

export type Sighting = { message: string; map: string; steps: string[]; session: string; source?: string };

const sourceCache = new Map<string, string>();

// Build a compact source provenance string (folder + RUNTIME-SOURCE or git describe when available).
export function describeSource(targetPath?: string, extra?: string): string | undefined {
  const parts: string[] = [];
  if (targetPath) {
    const resolved = path.resolve(targetPath);
    let base = sourceCache.get(resolved);
    if (!base) {
      const baseParts = [path.basename(resolved)];
      const runtimeSource = path.join(resolved, 'RUNTIME-SOURCE.txt');
      if (fs.existsSync(runtimeSource)) {
        const line = fs
          .readFileSync(runtimeSource, 'utf8')
          .split(/\r?\n/)
          .find((l) => l.startsWith('source_commit='));
        if (line) baseParts.push(`rev:${line.slice('source_commit='.length).trim()}`);
      } else if (fs.existsSync(path.join(resolved, '.git'))) {
        try {
          const rev = execFileSync('git', ['-C', resolved, 'describe', '--tags', '--always', '--dirty'], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
            windowsHide: true,
          }).trim();
          if (rev) baseParts.push(`git:${rev}`);
        } catch {
          // Ignore git errors; folder name + path suffices.
        }
      }
      baseParts.push(`path:${resolved}`);
      base = baseParts.join(' | ');
      sourceCache.set(resolved, base);
    }
    parts.push(base);
  }
  if (extra) parts.push(extra);
  return parts.length ? parts.join(' | ') : undefined;
}

export function addFinding({ message, map, steps, session, source }: Sighting, file = repositoryFile): string {
  const title = message.replace(/\s+/g, ' ').trim();
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n') : header;
  const [top, ...entries] = text.split('\n## ');
  const today = new Date().toISOString().slice(0, 10);
  const index = entries.findIndex((entry) => entry.slice(entry.indexOf(' ') + 1, entry.indexOf('\n')) === title);

  let id: string;
  if (index < 0) {
    id = `F${String(entries.length + 1).padStart(3, '0')}`;
    const lines = [
      `${id} ${title}`,
      '',
      '- status: seen',
      `- sessions: ${session}`,
      `- first: ${today}`,
      `- last: ${today}`,
      ...(source ? [`- source: ${source}`] : []),
      `- map: ${map}`,
      '- steps:',
      ...steps.map((step) => `  - ${step}`),
      '',
    ];
    entries.push(lines.join('\n'));
  } else {
    id = entries[index].slice(0, entries[index].indexOf(' '));
    const sessions = entries[index].match(/- sessions: (.*)/)?.[1] ?? '';
    const alreadySession = sessions.split(', ').includes(session);
    if (!alreadySession) {
      entries[index] = entries[index]
        .replace(/- sessions: .*/, `- sessions: ${sessions}, ${session}`)
        .replace(/- last: .*/, `- last: ${today}`)
        .replace(/- status: (seen)\b/, '- status: confirmed')
        .replace(/- status: (fixed|verified)\b/, '- status: reopened');
    }
    if (source) {
      const existingSource = entries[index].match(/- source: (.*)/)?.[1];
      if (existingSource === undefined) {
        entries[index] = entries[index].replace(/- last: .*/, (m) => `${m}\n- source: ${source}`);
      } else if (!existingSource.split('; ').includes(source)) {
        entries[index] = entries[index].replace(/- source: .*/, `- source: ${existingSource}; ${source}`);
      }
    }
    if (alreadySession && !source) return id;
  }
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, [top.trimEnd() + '\n', ...entries.map((entry) => entry.trimEnd() + '\n')].join('\n## '));
  return id;
}
