import fs from 'node:fs';
import { loadWorkspaceIndex } from './deliveries.ts';
import { buildBackwardSlice, extractPredicateFacts } from './search.ts';
import { loadRouteMapping } from './mapping.ts';
const [indexFile, snapshot] = process.argv.slice(2);
if (!indexFile || !snapshot) throw new Error('Usage: node tools/route/_probe.ts <index.json> <snapshot.json>');
const index: any = loadWorkspaceIndex(indexFile);
const mapping = loadRouteMapping(index.source)!;
const goal = index.goals.find((g: any) => g.id === 'goal:quest:1501-200-100');
const slice = buildBackwardSlice(index.actions, goal.predicate, [], {}, Infinity, undefined, mapping);
const ids = new Set(slice.actionIds);
const stopped = new Set(slice.stoppedFacts);
const expanded = [...slice.goalFacts, ...slice.relevantFacts.filter((f) => !stopped.has(f))];
const writes = (a: any, f: string) => a.outcomes.some((o: any) => o.changes.some((c: any) => c.factKey === f && c.op !== 'unknown'));
// BFS from goal to show what each expanded fact pulls in
const queue = [...slice.goalFacts]; const seen = new Set(queue); const acts = new Set<string>();
while (queue.length) {
  const f = queue.shift()!; const producers = index.actions.filter((a: any) => writes(a, f));
  const fresh = producers.filter((a: any) => !acts.has(a.id)); producers.forEach((a: any) => acts.add(a.id));
  const deps = new Set<string>();
  for (const a of producers) { extractPredicateFacts(a.precondition, deps); for (const o of a.outcomes) if (o.changes.some((c: any) => c.factKey === f)) extractPredicateFacts(o.guard, deps); }
  const next = [...deps].filter((d) => !stopped.has(d) && !seen.has(d)); next.forEach((d) => { seen.add(d); queue.push(d); });
  console.log(f, mapping.cells[f]?.label ?? '', mapping.cells[f]?.class ?? '', 'producers', producers.length, 'new', fresh.length, '->', next.join(' '));
}
const t = mapping.cells;
for (const c of Object.values(t).filter((x) => /KARMA_(DEFENDER|WANDERER)|KARMA_HOLY/.test(x.label))) console.log(c.label, c.writerScripts);
const g: any = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
const karma = new Set(Object.values(t).filter((x) => /GVAR_KARMA_/.test(x.label)).map((x) => x.nodeId));
const procs = new Map<string, Set<string>>(); const values: Record<string, number> = {};
for (const e of g.edges) if (e.relation === 'sets') for (const w of e.evidence) { const k = e.from + '/' + w.procedure; (procs.get(k) ?? procs.set(k, new Set()).get(k)!).add(e.to); if (karma.has(e.to)) values[String(w.value)] = (values[String(w.value)] ?? 0) + 1; }
const sig: Record<string, number> = {};
for (const s of procs.values()) if ([...s].some((v) => karma.has(v))) { const k = [...s].map((v) => v.split(':')[1]).sort().join(','); sig[k] = (sig[k] ?? 0) + 1; }
console.log('karma values', values, 'signatures', Object.entries(sig).sort((a, b) => b[1] - a[1]).slice(0, 8));
const variants: Record<string, (c: any) => boolean> = {
  asWritten: () => false,
  stopComputedCells: (c) => c && c.class === 'ungrouped' && g.edges.some((e: any) => e.to === c.nodeId && e.relation === 'sets' && e.evidence.some((w: any) => w.value === 'computed')),
  stopAllUngroupedGlobals: (c) => c && c.class === 'ungrouped',
  followQuestGlobalsOnly: (c) => !c || c.class !== 'quest-variable',
};
for (const [name, stop] of Object.entries(variants)) {
  const m: any = structuredClone(mapping);
  for (const c of Object.values(m.cells) as any[]) if (name !== 'followQuestGlobalsOnly' && stop(c)) c.class = 'shared-meter';
  if (name === 'followQuestGlobalsOnly') for (const c of Object.values(m.cells) as any[]) if (c.class === 'ungrouped') c.class = 'shared-meter';
  if (name === 'followQuestGlobalsOnly') m.fanoutCutoff = 1;
  console.log('VARIANT', name, buildBackwardSlice(index.actions, goal.predicate, [], {}, Infinity, undefined, m).actionIds.length);
}
