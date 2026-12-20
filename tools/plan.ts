// Turns a route of goal nodes into a test spec, with the steps in between worked out from the
// dependency graph: who to talk to, which dialog options lead to the goal, and where to leave.
//
//   node tools/plan.ts <route.json> --graph <graph.json> --mod <mod folder> [--out <spec.json>]
//
// route.json: { "name": "...", "start": { "checkpoint": "..." , "town": "Elko" }, "nodes": [ ... ], "interruptions": { ... } }
// A node is a string:
//   variable:696=1            reach this game variable value by talking (any script that sets it)
//   variable:696=1 by elkoc3  only that script
//   talk:elkoc6               open the conversation with whoever runs that script
//   town:Elko                 travel there over the world map
// The graph: build-dependency-graph.js <mod folder> --export graph.json

import fs from 'node:fs';
import path from 'node:path';
import type { Spec, Step } from './spec.ts';

const [routeFile, ...rest] = process.argv.slice(2);
const option = (name: string) => rest[rest.indexOf(name) + 1];
if (!routeFile || !rest.includes('--graph')) throw new Error('usage: node tools/plan.ts <route.json> --graph <graph.json> [--mod <folder>] [--out <spec.json>]');
const mod = rest.includes('--mod') ? path.resolve(option('--mod')) : '';
const route = JSON.parse(fs.readFileSync(routeFile, 'utf8'));
const graph = JSON.parse(fs.readFileSync(option('--graph'), 'utf8'));

const files = mod ? fs.readdirSync(mod, { recursive: true, encoding: 'utf8' }) : [];
const listFile = files.filter((file) => path.basename(file).toLowerCase() === 'scripts.lst').sort((a, b) => fs.statSync(path.join(mod, b)).size - fs.statSync(path.join(mod, a)).size)[0];
const listed = listFile ? fs.readFileSync(path.join(mod, listFile), 'latin1').split(/\r?\n/) : [];
const lineOf = (script: string) => !listFile ? Number(scriptNode(script)?.props.scriptListIndex ?? 0) : listed.findIndex((line) => line.toLowerCase().startsWith(`${script.toLowerCase()}.int`)) + 1;

const scriptNode = (script: string) => graph.nodes.find((node: any) => node.id === `script:${script.toLowerCase()}`);
const variableNode = (number: number) => graph.nodes.find((node: any) => node.kind === 'variable' && node.props.number === number);

const messages = (script: string) => {
  const file = files.find((candidate) => path.basename(candidate).toLowerCase() === `${script}.msg`.toLowerCase() && /english/i.test(candidate));
  const embedded = graph.nodes.find((node: any) => node.id === 'message-file:text/english/dialog/' + script.toLowerCase() + '.msg');
  const text = new Map<number, string>(embedded?.lines ?? []);
  if (file) for (const match of fs.readFileSync(path.join(mod, file), 'latin1').matchAll(/\{(\d+)\}\{[^}]*\}\{([^}]*)\}/g)) text.set(Number(match[1]), match[2]);
  return text;
};

// What is known when the route reaches a node: starting values of game variables, then what earlier
// nodes set. Local, map and script variables of an NPC not yet talked to are 0.
const state = new Map<string, number>();
for (const node of graph.nodes) if (node.kind === 'variable' && typeof node.props.initial === 'number') state.set(node.label, node.props.initial);
for (const [number, value] of Object.entries<number>(route.start?.state ?? {})) state.set(variableNode(Number(number))?.label ?? number, value);
const character: Record<string, number> = { intelligence: 5, ...(route.character ?? {}) };

// true, false, or undefined when the condition reads something that is not known here.
const visitedScripts = new Set<string>();
let revisiting = false;
function holds(condition: string): boolean | undefined {
  if (revisiting && /local_var\(/.test(condition)) return undefined;
  let unknown = false;
  const text = condition
    .replace(/global_var\((\w+)\)/g, (_all, name) => (state.has(name) ? String(state.get(name)) : ((unknown = true), '0')))
    .replace(/(?:local_var|map_var)\(\d+\)|script_variable\[\d+\]/g, '0')
    .replace(/get_critter_stat\(dude_obj, (\w+)\)/g, (_all, stat) => (stat in character ? String(character[stat]) : ((unknown = true), '0')))
    .replace(/\bnot\b/g, '!').replace(/\band\b/g, '&&').replace(/\bor\b/g, '||').replace(/\bbwand\b/g, '&');
  if (unknown || /[A-Za-z_]/.test(text)) return undefined;
  try {
    return Boolean(Function(`return (${text})`)());
  } catch {
    return undefined;
  }
}
const blocked = (when?: string[]) => (when ?? []).some((condition) => holds(condition) === false);
const unknownOf = (when?: string[]) => (when ?? []).filter((condition) => holds(condition) === undefined);

type Hop = { from: string; to: string; msg?: number | null; reaction?: string; iq?: number | null; when?: string[]; call?: boolean };

// Cheapest way through a script's dialog from `start` to a procedure that satisfies `done`.
// A dialog option costs 1, a call 0.001, an option that offends 50 (used only when nothing else leads there).
function search(procedures: Record<string, any>, start: string, done: (name: string) => boolean) {
  const cost = new Map<string, number>([[start, 0]]);
  const came = new Map<string, Hop>();
  const queue = [start];
  while (queue.length) {
    queue.sort((a, b) => cost.get(a)! - cost.get(b)!);
    const name = queue.shift()!;
    if (done(name)) {
      const hops: Hop[] = [];
      for (let at = name; came.has(at); at = came.get(at)!.from) hops.unshift(came.get(at)!);
      return hops;
    }
    const entry = procedures[name] ?? {};
    const moves: Hop[] = [
      ...(entry.calls ?? []).filter((call: any) => procedures[call.to] && !blocked(call.when)).map((call: any) => ({ from: name, to: call.to, when: call.when, call: true })),
      // An option that points at nothing in the script is the end of the conversation.
      ...(entry.options ?? []).filter((candidate: any) => !blocked(candidate.when)).map((candidate: any) => ({ from: name, to: procedures[candidate.to] ? candidate.to : END, msg: candidate.msg, reaction: candidate.reaction, iq: candidate.iq, when: candidate.when })),
    ];
    for (const move of moves) {
      const next = cost.get(name)! + (move.call ? 0.001 : move.reaction === 'bad' ? 50 : 1) + (!move.call && move.iq !== 4 ? 20 : 0);
      if (next < (cost.get(move.to) ?? Infinity)) {
        cost.set(move.to, next);
        came.set(move.to, move);
        queue.push(move.to);
      }
    }
  }
  return undefined;
}

const END = '__end';
const sets = (procedure: any, label: string, value?: number) =>
  (procedure?.effects ?? []).some((effect: any) => effect.do === 'set_global_var' && effect.args[0] === label && (value === undefined || Number(effect.args[1]) === value) && !blocked(effect.when));

const steps: Step[] = [];
const notes: string[] = [];
let town: string | undefined = route.start?.town;
let talking: string | undefined;

function converse(script: string, goal: (name: string) => boolean, label: string, expectEvent?: Record<string, number>, stateAfter?: { label: string; value: number }) {
  const node = scriptNode(script)!;
  const procedures = node.props.procedures;
  revisiting = visitedScripts.has(script);
  visitedScripts.add(script);
  const hops = search(procedures, 'talk_p_proc', goal);
  if (!hops) throw new Error(`${label}: no way through the dialog of ${script} (${node.title})`);
  const text = messages(script);
  if (node.town && town && node.town !== town) {
    steps.push({ do: 'exit', to: 'world map', note: `${label}: leave ${town}` }, { do: 'travel', to: node.town.toLowerCase() === node.town ? node.town : node.town, note: `${label}: ${script} is in ${node.town}` });
    town = node.town;
  } else if (node.town && !town) {
    town = node.town;
  }
  if (!lineOf(script)) throw new Error('missing scripts.lst entry for ' + script);
  if (talking !== script) steps.push({ do: 'talk', script: lineOf(script), note: `${label}: ${node.title}, ${script}` });
  talking = script;
  const chosen = hops.filter((hop) => !hop.call);
  chosen.forEach((hop, index) => {
    const line = hop.msg === null || hop.msg === undefined ? undefined : text.get(hop.msg);
    if (!line) throw new Error(`${label}: option of ${script} has no text (message ${hop.msg}), cannot choose it`);
    const pattern = line.trim().slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    steps.push({ do: 'choose', option: pattern, note: `${hop.reaction ?? '?'}${hop.reaction === 'bad' ? ' OFFENDS' : ''}: ${line.trim().slice(0, 50)}`, ...(index === chosen.length - 1 && expectEvent ? { expect: { event: expectEvent } } : {}) });
    for (const condition of unknownOf(hop.when)) notes.push(`${label}: assumes ${condition}`);
    if (hop.reaction === 'bad') notes.push(`${label}: the only way there offends the NPC`);
    if (hop.iq !== null && hop.iq !== undefined && hop.iq !== 4) notes.push(`${label}: option needs intelligence ${hop.iq < 0 ? `<= ${-hop.iq}` : `>= ${hop.iq}`}`);
  });
  for (const hop of hops) if (hop.call) for (const condition of unknownOf(hop.when)) notes.push(`${label}: assumes ${condition}`);
  // The rest of the conversation, to the end.
  const out = search(procedures, hops.at(-1)?.to ?? 'talk_p_proc', (name) => name === END || !(procedures[name].options ?? []).length);
  const tail = (out ?? []).filter((hop) => !hop.call);
  for (const hop of tail) {
    const line = hop.msg === null || hop.msg === undefined ? undefined : text.get(hop.msg);
    if (!line) break;
    steps.push({ do: 'choose', option: line.trim().slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), note: `leave: ${line.trim().slice(0, 50)}` });
  }
  steps.push({ do: 'leave' });
  talking = undefined;
  if (stateAfter) state.set(stateAfter.label, stateAfter.value);
}

for (const entry of route.nodes as (string | { save: string } | Step | { procedure: string; state?: Record<string, number>; expect?: Step['expect'] })[]) {
  if (typeof entry === 'object' && 'do' in entry) {
    steps.push(entry);
    continue;
  }
  if (typeof entry === 'object' && 'procedure' in entry) {
    const [script, target] = entry.procedure.split('::');
    const procedures = scriptNode(script)?.props.procedures;
    if (!procedures?.[target]) throw new Error('missing graph procedure ' + entry.procedure);
    // Incoming facts from physical actions guide search only. Never patch the game.
    for (const [id, value] of Object.entries(entry.state ?? {})) {
      const variable = variableNode(Number(id));
      if (!variable) throw new Error('missing graph variable ' + id);
      state.set(variable.label, value);
    }
    const first = steps.length;
    converse(script, (name) => name === target, entry.procedure);
    if (entry.expect) {
      const action = steps.slice(first).filter(step => step.do !== 'leave' && !step.note?.startsWith('leave:')).at(-1)!;
      action.expect = entry.expect;
    }
    continue;
  }
  // { "save": "name" }: a milestone here. Later specs start from it with start.checkpoint.
  if (typeof entry === 'object') {
    if (!/^[\w.-]+$/.test(entry.save ?? '')) throw new Error(`a save node needs a name of letters, digits, dot, dash: ${JSON.stringify(entry)}`);
    steps.push({ do: 'save', name: entry.save, note: `milestone ${entry.save}` });
    continue;
  }
  const raw = entry;
  const [goal, by] = raw.split(/\s+by\s+/);
  const [kind, argument] = [goal.slice(0, goal.indexOf(':')), goal.slice(goal.indexOf(':') + 1)];
  if (kind === 'town') {
    steps.push({ do: 'exit', to: 'world map', note: raw }, { do: 'travel', to: argument });
    town = argument;
  } else if (kind === 'talk') {
    const node = scriptNode(argument);
    if (!node) throw new Error(`${raw}: script ${argument} is not in the graph`);
    steps.push({ do: 'talk', script: lineOf(argument), note: `${raw}: ${node.title}` });
  } else if (kind === 'variable') {
    const [number, value] = argument.split('=').map(Number);
    const variable = variableNode(number);
    if (!variable) throw new Error(`${raw}: no variable ${number} in the graph`);
    const candidates = graph.edges
      .filter((edge: any) => edge.relation === 'sets' && edge.to === `variable:${number}` && edge.from.startsWith('script:') && (!by || edge.from === `script:${by.toLowerCase()}`))
      .map((edge: any) => edge.from.slice(7))
      .filter((script: string) => scriptNode(script)?.props.procedures?.talk_p_proc && lineOf(script) > 0);
    let best: { script: string; length: number } | undefined;
    for (const script of candidates) {
      const procedures = scriptNode(script)!.props.procedures;
      const hops = search(procedures, 'talk_p_proc', (name) => sets(procedures[name], variable.label, value));
      const sameTown = !route.start?.town || scriptNode(script)!.town === town;
      const length = hops ? hops.filter((hop) => !hop.call).length + (sameTown ? 0 : 10) : Infinity;
      if (hops && (!best || length < best.length)) best = { script, length };
    }
    if (!best) throw new Error(`${raw}: no script that is talked to sets ${variable.label} to ${value}. Candidates: ${candidates.join(', ') || 'none'}`);
    notes.push(`${raw}: ${best.script} (${scriptNode(best.script)!.title}), ${candidates.length} script(s) set it`);
    converse(best.script, (name) => sets(scriptNode(best!.script)!.props.procedures[name], variable.label, value), raw, { name: 'variable', id: number, to: value }, { label: variable.label, value });
  } else if (kind === 'quest') {
    const quest = graph.nodes.find((node: any) => node.kind === 'quest' && (node.id === `quest:${argument}` || node.label.toLowerCase() === argument.toLowerCase()));
    if (!quest) throw new Error(`${raw}: no quest matching id or title ${JSON.stringify(argument)}`);
    const link = graph.edges.find((edge: any) => edge.from === quest.id && edge.relation === 'tracked by');
    if (!link) throw new Error(`${raw}: the quest has no tracked-by variable in the graph`);
    const variable = graph.nodes.find((node: any) => node.id === link.to);
    const completion = /(?:>=|>)\s*(\d+)/.exec(quest.props.completed_when ?? '');
    if (!variable || !completion) throw new Error(`${raw}: quest completion threshold is missing from the graph`);
    const number = Number(variable.props.number);
    const value = Number(completion[1]);
    const goal = `variable:${number}=${value}`;
    const candidates = graph.edges
      .filter((edge: any) => edge.relation === 'sets' && edge.to === variable.id && edge.from.startsWith('script:'))
      .map((edge: any) => edge.from.slice(7))
      .filter((script: string) => scriptNode(script)?.props.procedures?.talk_p_proc && lineOf(script) > 0);
    let best: { script: string; length: number } | undefined;
    for (const script of candidates) {
      const procedures = scriptNode(script)!.props.procedures;
      const hops = search(procedures, 'talk_p_proc', (name) => sets(procedures[name], variable.label, value));
      const sameTown = !route.start?.town || scriptNode(script)!.town === town;
      const length = hops ? hops.filter((hop) => !hop.call).length + (sameTown ? 0 : 10) : Infinity;
      if (hops && (!best || length < best.length)) best = { script, length };
    }
    if (!best) throw new Error(`${raw}: completion threshold ${goal} is not reached directly by a dialog script; the graph identifies ${variable.label} but the required gameplay steps are not planned yet`);
    notes.push(`${raw}: ${quest.label} is tracked by ${variable.label}; planner uses ${best.script} (${scriptNode(best.script)!.title})`);
    converse(best.script, (name) => sets(scriptNode(best!.script)!.props.procedures[name], variable.label, value), raw, { name: 'variable', id: number, to: value }, { label: variable.label, value });
  } else {
    throw new Error(`unknown node kind "${kind}" in "${raw}"`);
  }
}

const spec: Spec = {
  name: route.name ?? path.basename(routeFile),
  profile: route.profile,
  picker: route.picker,
  leveling: route.leveling,
  checkpoints: route.checkpoints,
  start: route.start,
  interruptions: route.interruptions ?? { dialog: 'advance', combat: 'fight', maxStepResumes: 3 },
  steps,
} as Spec;
for (const key of ['town', 'state']) delete (spec.start as any)?.[key];
const out = rest.includes('--out') ? option('--out') : undefined;
if (out) fs.writeFileSync(out, `${JSON.stringify(spec, null, 2)}\n`);
console.log(`${steps.length} steps${out ? ` written to ${out}` : ''}`);
for (const step of steps) console.log(`  ${step.do} ${step.script ?? step.option ?? step.to ?? ''}   ${step.note ?? ''}`);
if (notes.length) console.log(`\nassumed and chosen:\n${[...new Set(notes)].map((note) => `  ${note}`).join('\n')}`);
