// One NPC's dialog tree with its text, to choose route options on purpose.
// Usage: node tools/dialog.ts <graph.json> <script> [--mod <mod folder>]
// graph.json: build-dependency-graph.js <mod folder> --export graph.json

import './profile.ts';
import fs from 'node:fs';
import path from 'node:path';

const [graphFile, script, ...rest] = process.argv.slice(2);
if (!graphFile || !script) throw new Error('usage: node tools/dialog.ts <graph.json> <script> [--mod <folder>]');
const dir = rest[0] === '--mod' ? rest[1] : process.env.F2_GAME_DIR;
if (!dir) throw new Error('Supply --mod <folder> or select a game with F2_PROFILE');
const mod = path.resolve(dir);

const graph = JSON.parse(fs.readFileSync(graphFile, 'utf8'));
const node = graph.nodes.find((candidate: any) => candidate.id === `script:${script.toLowerCase()}`);
if (!node?.props.procedures) throw new Error(`no procedures for script "${script}" in the graph`);
const variables = new Map(graph.nodes.filter((candidate: any) => candidate.kind === 'variable').map((candidate: any) => [candidate.props.number, candidate.label]));

const wanted = `${script}.msg`.toLowerCase();
const messageFile = fs
  .readdirSync(mod, { recursive: true, encoding: 'utf8' })
  .find((file) => path.basename(file).toLowerCase() === wanted && /english/i.test(file));
const text = new Map<number, string>();
if (messageFile) {
  for (const match of fs.readFileSync(path.join(mod, messageFile), 'latin1').matchAll(/\{(\d+)\}\{[^}]*\}\{([^}]*)\}/g)) text.set(Number(match[1]), match[2]);
}

// giq_option: a negative value means "at most", a positive one "at least". 4 is the usual floor.
const intelligence = (value: number | null) => (value === null || value === 4 ? '' : value < 0 ? ` int<=${-value}` : ` int>=${value}`);

const condition = (entry: any) => (entry.when ? `   when ${entry.when.join(' and ')}` : '');
const message = (entry: any) => (entry.msg === null ? entry.msg_expression : (text.get(entry.msg) ?? entry.msg));

for (const [procedure, entry] of Object.entries<any>(node.props.procedures)) {
  console.log(procedure);
  for (const reply of entry.replies ?? []) console.log(`  says: ${message(reply)}${condition(reply)}`);
  for (const call of entry.calls ?? []) console.log(`  calls ${call.to}${condition(call)}`);
  for (const effect of entry.effects ?? []) console.log(`  does ${effect.do}(${effect.args.join(', ')})${condition(effect)}`);
  for (const option of entry.options ?? []) console.log(`  [${option.reaction ?? '?'}${intelligence(option.iq)}] ${message(option)} -> ${option.to ?? '?'}${condition(option)}`);
}
