#!/usr/bin/env node
// Quick lookup for the curated vanilla reference. Does not read or extract game archives.
import fs from 'node:fs';
import path from 'node:path';

type Row = { name: string; [key: string]: any };
const root = path.resolve(import.meta.dirname, '..');
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'f2-vanilla-catalog.json'), 'utf8'));
const [command = 'help', ...args] = process.argv.slice(2);
const usage = `node tools/f2-catalog.ts <list items|critters|maps|search> [term]
  list items       curated item names and PIDs
  list critters    curated critter prototype and full PID
  list maps        common map filenames and entry overrides
  search TERM      find matches across all three catalogs`;

function render(kind: string, rows: Row[]) {
  if (!rows.length) { console.log(`No ${kind} found.`); return; }
  for (const row of rows) {
    const pid = row.pid !== undefined ? `PID ${row.pid}` : '';
    const proto = row.proto !== undefined ? `proto ${row.proto} / PID ${16777216 + row.proto}` : '';
    const map = row.file ? `${row.file}${row.index !== undefined ? ` (map ${row.index})` : ''}` : '';
    const entry = row.entry ? `entry elev ${row.entry.elevation}, tile ${row.entry.tile}${row.entry.facing !== undefined ? `, facing ${row.entry.facing}` : ''}` : '';
    const extras = row.ammo ? `ammo ${row.ammo.join('/')}` : row.role ?? '';
    console.log([row.name, pid || proto || map, entry, extras].filter(Boolean).join('\t'));
  }
}

if (command === 'list') {
  const kind = args[0];
  if (!['items', 'critters', 'maps'].includes(kind)) { console.error(usage); process.exitCode = 2; }
  else render(kind, catalog[kind]);
} else if (command === 'search') {
  const term = args.join(' ').trim().toLowerCase();
  if (!term) { console.error(usage); process.exitCode = 2; }
  else {
    let found = 0;
    for (const kind of ['items', 'critters', 'maps']) {
      const rows = (catalog[kind] as Row[]).filter(row => JSON.stringify(row).toLowerCase().includes(term));
      if (rows.length) { console.log(`[${kind}]`); render(kind, rows); found += rows.length; }
    }
    if (!found) console.log(`No catalog matches for "${term}".`);
  }
} else {
  console.log(usage);
}
