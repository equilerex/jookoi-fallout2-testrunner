import { createGraphGlobalResolver, type RawGraph, type RawGraphNode } from './adapter.ts';
import { evaluatePredicate, iqGuardPredicate, normalizeSkillIdentifier, normalizeStatIdentifier, parseWhenList, type FactLookup } from './predicate.ts';
import type { PredicateExpr, RouteRequest, TriValue } from './schema.ts';

export type ProcedurePathMode = 'paths' | 'goal' | 'shortest-exit' | 'coverage';

interface ProcedureRef {
  scriptId: string;
  procedure: string;
}

interface ProcedureEdge {
  id: string;
  kind: 'call' | 'option';
  from: ProcedureRef;
  to: ProcedureRef | null;
  offset?: number;
  messageListId?: number;
  messageId?: number | null;
  messageStatus?: string;
  handlerStatus?: string;
  handlerIndex?: number;
  guard: string[];
  guardPredicate: PredicateExpr;
  guardStatus: TriValue;
  reaction?: string;
  iq?: number;
  unresolvedTarget?: string;
}

interface ProcedureNode {
  ref: ProcedureRef;
  script: RawGraphNode;
  procedure: Record<string, any>;
  effects: any[];
  edges: ProcedureEdge[];
}

interface PathStep {
  edge: ProcedureEdge;
  effects: any[];
}

// Dialogue setup and UI plumbing do not count as a semantic consequence and do
// not make later guards state-dependent. Keep them in the trace, but classify a
// route containing only these operations as flavor-only.
const DIALOGUE_FLOW_EFFECTS = new Set([
  'start_gdialog', 'gsay_start', 'gsay_end', 'end_dialogue', 'gsay_reply',
  'gsay_option', 'giq_option',
]);

function effectName(effect: any): string | undefined {
  const name = effect?.do ?? effect?.kind;
  return typeof name === 'string' ? name.toLowerCase() : undefined;
}

function hasSemanticEffect(effects: any[]): boolean {
  return effects.some((effect) => {
    const name = effectName(effect);
    return name !== undefined && !DIALOGUE_FLOW_EFFECTS.has(name);
  });
}

export interface ProcedurePathResult {
  version: 1;
  mode: ProcedurePathMode;
  status: 'complete' | 'partial' | 'unresolved';
  from: string;
  to?: string;
  assumptions: {
    newGame?: boolean;
    checkpoint?: string;
    character?: NonNullable<RouteRequest['start']>['character'];
    state: Record<string, number | string | boolean>;
  };
  candidates: Array<{
    id: string;
    procedures: string[];
    steps: PathStep[];
    effects: Array<{ procedure: string; effects: any[] }>;
    flavorOnly: boolean;
    guardStatus: TriValue;
  }>;
  optionCoverage: {
    basis: 'static-reachability';
    reachable: number;
    visibleGivenAssumptions: number;
    hiddenByKnownGuard: number;
    unknownVisibility: number;
    totalInGraph: number;
    reachableCallSites: ProcedureEdge[];
    notReachableFromStart: ProcedureEdge[];
    unresolvedTargets: ProcedureEdge[];
    hiddenByKnownGuardCallSites: ProcedureEdge[];
    unknownVisibilityCallSites: ProcedureEdge[];
  };
  stats: { expandedProcedures: number; expansionLimit: number; pathLimit: number; procedureVisitLimit: number };
  caveats: string[];
}

function refKey(ref: ProcedureRef): string {
  return `${ref.scriptId}::${ref.procedure}`;
}

function parseRef(value: string): ProcedureRef {
  const split = value.indexOf('::');
  if (split <= 0 || split === value.length - 2) throw new Error(`procedure reference must be <script-node-id>::<procedure-name>, got "${value}"`);
  return { scriptId: value.slice(0, split), procedure: value.slice(split + 2) };
}

function intOrUndefined(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function makeInitialState(rawGraph: RawGraph, start?: RouteRequest['start']): Record<string, number | string | boolean> {
  const state: Record<string, number | string | boolean> = {};
  const normalizeKey = (key: string) => {
    const stat = /^stat:dude:(.+)$/i.exec(key);
    if (stat) return `stat:dude:${normalizeStatIdentifier(stat[1])}`;
    const skill = /^skill:dude:(.+)$/i.exec(key);
    if (skill) return `skill:dude:${normalizeSkillIdentifier(skill[1])}`;
    return key;
  };
  if (start?.newGame) {
    const numbered = new Map<number, RawGraphNode[]>();
    for (const node of rawGraph.nodes) {
      if (node.kind !== 'variable' || typeof node.props?.number !== 'number' || typeof node.props?.initial !== 'number') continue;
      const number = node.props.number;
      if (!numbered.has(number)) numbered.set(number, []);
      numbered.get(number)!.push(node);
    }
    for (const [number, nodes] of numbered) if (nodes.length === 1) state[`global:${number}`] = nodes[0].props!.initial as number;
  }
  for (const [key, value] of Object.entries(start?.state ?? {})) state[normalizeKey(key)] = value;
  const character = start?.character;
  if (character) {
    if (typeof character.intelligence === 'number') state['stat:dude:intelligence'] = character.intelligence;
    if (typeof character.smoothTalker === 'number') state['perk:dude:smooth_talker'] = character.smoothTalker;
    for (const [name, value] of Object.entries(character.stats ?? {})) state[`stat:dude:${name.toLowerCase()}`] = value;
    for (const [name, value] of Object.entries(character.perks ?? {})) state[`perk:dude:${name.toLowerCase()}`] = value;
    for (const [name, value] of Object.entries(character.skills ?? {})) state[`skill:dude:${name.toLowerCase()}`] = value;
  }
  return state;
}

function buildProcedureGraph(rawGraph: RawGraph, initialState: Record<string, number | string | boolean>): Map<string, ProcedureNode> {
  const nodes = new Map<string, ProcedureNode>();
  const globalResolver = createGraphGlobalResolver(rawGraph);
  const mapsByScript = new Map<string, string[]>();
  for (const edge of rawGraph.edges ?? []) {
    if (edge.relation === 'has script') {
      if (!mapsByScript.has(edge.to)) mapsByScript.set(edge.to, []);
      mapsByScript.get(edge.to)!.push(edge.from);
    }
  }
  const lookup: FactLookup = (key) => initialState[key];
  for (const script of rawGraph.nodes.filter((node) => node.kind === 'script')) {
    const procedures = script.props?.procedures as Record<string, Record<string, any>> | undefined;
    if (!procedures) continue;
    for (const [procedureName, procedure] of Object.entries(procedures)) {
      const effectList = Array.isArray(procedure.effects) && procedure.effects.length
        ? procedure.effects
        : Array.isArray(procedure.writes) ? procedure.writes : [];
      nodes.set(refKey({ scriptId: script.id, procedure: procedureName }), {
        ref: { scriptId: script.id, procedure: procedureName }, script, procedure,
        effects: effectList, edges: [],
      });
    }
  }

  for (const node of nodes.values()) {
    const appendEdge = (kind: 'call' | 'option', relation: any, index: number) => {
      const targetName = typeof relation.to === 'string' ? relation.to : undefined;
      const target = targetName ? { scriptId: node.ref.scriptId, procedure: targetName } : null;
      const targetKey = target ? refKey(target) : '';
      const resolved = target && nodes.has(targetKey) ? target : null;
      const offset = intOrUndefined(relation.offset);
      const messageListId = intOrUndefined(relation.messageListId);
      const messageId = typeof relation.msg === 'number' ? relation.msg : null;
      const site = [node.ref.scriptId, node.ref.procedure, kind, offset ?? `n${index}`, messageListId ?? '', messageId ?? ''].join('|');
      const when = Array.isArray(relation.when) ? relation.when.filter((value: unknown) => typeof value === 'string') : typeof relation.condition === 'string' ? [relation.condition] : [];
      const extra = kind === 'option' && typeof relation.iq === 'number' ? [iqGuardPredicate(relation.iq)] : [];
      const contexts = mapsByScript.get(node.ref.scriptId) ?? [];
      const guardPredicate = parseWhenList(when, {
        scriptId: node.ref.scriptId,
        mapId: contexts.length === 1 ? contexts[0] : undefined,
        procedure: node.ref.procedure,
        resolveGlobal: globalResolver,
      }, extra);
      node.edges.push({
        id: site,
        kind,
        from: node.ref,
        to: resolved,
        ...(offset !== undefined ? { offset } : {}),
        ...(messageListId !== undefined ? { messageListId } : {}),
        ...(kind === 'option' ? { messageId, messageStatus: relation.messageStatus, handlerStatus: relation.handlerStatus } : {}),
        ...(intOrUndefined(relation.toProcedureIndex) !== undefined ? { handlerIndex: relation.toProcedureIndex } : {}),
        guard: when,
        guardPredicate,
        guardStatus: evaluatePredicate(guardPredicate, lookup),
        ...(typeof relation.reaction === 'string' ? { reaction: relation.reaction } : {}),
        ...(intOrUndefined(relation.iq) !== undefined ? { iq: relation.iq } : {}),
        ...(!resolved && targetName ? { unresolvedTarget: targetName } : {}),
      });
    };
    for (const [index, call] of (node.procedure.calls ?? []).entries()) appendEdge('call', call, index);
    for (const [index, option] of (node.procedure.options ?? []).entries()) appendEdge('option', option, index);
    node.edges.sort((a, b) => (a.offset ?? Number.MAX_SAFE_INTEGER) - (b.offset ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id));
  }
  return nodes;
}

export function walkProcedurePaths(
  raw: unknown,
  options: { from: string; to?: string; goalEffect?: string; forbiddenEffects?: string[]; mode?: ProcedurePathMode; limit?: number; expansionLimit?: number; procedureVisitLimit?: number; start?: RouteRequest['start'] },
): ProcedurePathResult {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as RawGraph).nodes)) throw new Error('path walker requires a dependency graph with nodes');
  const graph = raw as RawGraph;
  const mode = options.mode ?? 'paths';
  const from = parseRef(options.from);
  const to = options.to ? parseRef(options.to) : undefined;
  if ((mode === 'paths' && (!to || options.goalEffect))
    || (mode === 'goal' && (to || !options.goalEffect))
    || ((mode === 'shortest-exit' || mode === 'coverage') && (to || options.goalEffect))) {
    throw new Error('paths mode requires --to, goal mode requires --goal-effect, and shortest-exit/coverage accept neither');
  }
  const pathLimit = options.limit ?? 24;
  const expansionLimit = options.expansionLimit ?? 100_000;
  const procedureVisitLimit = options.procedureVisitLimit ?? 2;
  if (!Number.isSafeInteger(pathLimit) || pathLimit < 1) throw new Error('--limit must be a positive safe integer');
  if (!Number.isSafeInteger(expansionLimit) || expansionLimit < 1) throw new Error('--expansion-limit must be a positive safe integer');
  if (!Number.isSafeInteger(procedureVisitLimit) || procedureVisitLimit < 1) throw new Error('--visits-per-procedure must be a positive safe integer');

  const procedures = buildProcedureGraph(graph, makeInitialState(graph, options.start));
  const start = procedures.get(refKey(from));
  const targetKey = to ? refKey(to) : undefined;
  if (!start || (targetKey && !procedures.has(targetKey))) {
    return {
      version: 1, mode, status: 'unresolved', from: options.from, ...(options.to ? { to: options.to } : {}),
      assumptions: { newGame: options.start?.newGame, checkpoint: options.start?.checkpoint, character: options.start?.character, state: options.start?.state ?? {} },
      candidates: [],
      optionCoverage: { basis: 'static-reachability', reachable: 0, visibleGivenAssumptions: 0, hiddenByKnownGuard: 0, unknownVisibility: 0, totalInGraph: [...procedures.values()].reduce((n, node) => n + node.edges.filter((e) => e.kind === 'option').length, 0), reachableCallSites: [], notReachableFromStart: [], unresolvedTargets: [], hiddenByKnownGuardCallSites: [], unknownVisibilityCallSites: [] },
      stats: { expandedProcedures: 0, expansionLimit, pathLimit, procedureVisitLimit },
      caveats: [!start ? `start procedure not found: ${options.from}` : `target procedure not found: ${options.to}`],
    };
  }

  const queue: Array<{ key: string; path: PathStep[]; visits: Map<string, number> }> = [{ key: refKey(from), path: [], visits: new Map([[refKey(from), 1]]) }];
  const candidates: ProcedurePathResult['candidates'] = [];
  let expandedProcedures = 0;
  let limitHit = false;
  const targetIsExit = (node: ProcedureNode) => node.edges.length === 0 && !hasSemanticEffect(node.effects);
  const forbidden = new Set((options.forbiddenEffects ?? []).map((name) => name.toLowerCase()));
  const hasForbiddenEffect = (node: ProcedureNode) => node.effects.some((effect) => {
    const names = [effect.do, effect.kind].filter((value) => typeof value === 'string').map((value: string) => value.toLowerCase());
    return names.some((name) => forbidden.has(name));
  });

  while (mode !== 'coverage' && queue.length && expandedProcedures < expansionLimit && candidates.length < pathLimit) {
    const current = queue.shift()!;
    const node = procedures.get(current.key)!;
    expandedProcedures++;

    const isGoal = mode === 'paths' && current.key === targetKey
      || mode === 'goal' && node.effects.some((effect) => [effect.do, effect.kind].some((name) => typeof name === 'string' && name.toLowerCase() === options.goalEffect!.toLowerCase()))
      || mode === 'shortest-exit' && targetIsExit(node);
    if (hasForbiddenEffect(node)) continue;
    if (isGoal) {
      const refs = [from, ...current.path.map((step) => step.edge.to).filter((ref): ref is ProcedureRef => Boolean(ref))];
      const effects = refs.flatMap((ref) => {
        const found = procedures.get(refKey(ref));
        return found?.effects.length ? [{ procedure: refKey(ref), effects: found.effects }] : [];
      });
      const guardStatus: TriValue = current.path.some((step) => step.edge.guardStatus === 'unknown') ? 'unknown' : 'true';
      candidates.push({ id: `path:${candidates.length + 1}`, procedures: refs.map(refKey), steps: current.path, effects, flavorOnly: !effects.some((row) => hasSemanticEffect(row.effects)), guardStatus });
      if (mode === 'shortest-exit') break;
      continue;
    }

    for (const edge of node.edges) {
      if (!edge.to) continue;
      const nextKey = refKey(edge.to);
      const priorEffects = current.path.some((step) => hasSemanticEffect(step.effects)) || hasSemanticEffect(node.effects);
      const guardStatus: TriValue = priorEffects && edge.guardStatus !== 'unknown' ? 'unknown' : edge.guardStatus;
      if (guardStatus === 'false' || (current.visits.get(nextKey) ?? 0) >= procedureVisitLimit) continue;
      const visits = new Map(current.visits);
      visits.set(nextKey, (visits.get(nextKey) ?? 0) + 1);
      queue.push({ key: nextKey, path: [...current.path, { edge: { ...edge, guardStatus }, effects: node.effects }], visits });
    }
  }
  if (mode !== 'coverage' && queue.length && (expandedProcedures >= expansionLimit || candidates.length >= pathLimit)) limitHit = true;

  const allOptions = [...procedures.values()].flatMap((node) => node.edges.filter((edge) => edge.kind === 'option'));
  const reachableOptions = new Map<string, ProcedureEdge>();
  const hiddenByKnownGuard = new Map<string, ProcedureEdge>();
  const reachableEdges = new Map<string, ProcedureEdge>();
  const unresolvedTargets = new Map<string, ProcedureEdge>();
  const reached = new Set<string>();
  const coverageQueue: Array<{ key: string; priorEffects: boolean }> = [{ key: refKey(from), priorEffects: false }];
  let coverageExpansions = 0;
  while (coverageQueue.length && coverageExpansions < expansionLimit) {
    const frame = coverageQueue.shift()!;
    const key = `${frame.key}|effects:${frame.priorEffects}`;
    if (reached.has(key)) continue;
    reached.add(key);
    coverageExpansions++;
    const node = procedures.get(frame.key);
    if (!node) continue;
    for (const edge of node.edges) {
      const priorEffects = frame.priorEffects || hasSemanticEffect(node.effects);
      const guardStatus: TriValue = priorEffects && edge.guardStatus !== 'unknown' ? 'unknown' : edge.guardStatus;
      if (guardStatus === 'false') {
        if (edge.kind === 'option') hiddenByKnownGuard.set(edge.id, { ...edge, guardStatus });
        continue;
      }
      const effectiveEdge = { ...edge, guardStatus };
      const previousEdge = reachableEdges.get(edge.id);
      reachableEdges.set(edge.id, previousEdge?.guardStatus === 'unknown' || guardStatus === 'unknown'
        ? { ...effectiveEdge, guardStatus: 'unknown' }
        : effectiveEdge);
      if (edge.kind === 'option') {
        const previousOption = reachableOptions.get(edge.id);
        reachableOptions.set(edge.id, previousOption?.guardStatus === 'unknown' || guardStatus === 'unknown'
          ? { ...effectiveEdge, guardStatus: 'unknown' }
          : effectiveEdge);
        if (!edge.to) unresolvedTargets.set(edge.id, effectiveEdge);
      }
      if (edge.to) {
        const nextKey = refKey(edge.to);
        if (!reached.has(`${nextKey}|effects:${priorEffects}`)) coverageQueue.push({ key: nextKey, priorEffects });
      }
    }
  }
  if (coverageQueue.some(({ key, priorEffects }) => !reached.has(`${key}|effects:${priorEffects}`)) && coverageExpansions >= expansionLimit) limitHit = true;
  const notReachableFromStart = allOptions.filter((edge) => !reachableOptions.has(edge.id));
  const unknownBranchCount = [...reachableEdges.values()].filter((edge) => edge.guardStatus === 'unknown').length;
  const caveats = [
    'Static reachability only: listed options are not evidence that CE displayed or the player chose them.',
    'Guard expressions are preserved as source text; guarded paths are not claimed valid without state evaluation.',
    'The walker follows resolved same-script calls and option handlers; computed or unresolved destinations remain unknown.',
    'It applies supplied start assumptions but does not execute procedure effects as state transitions; branches after effects stay conservative and unknown.',
  ];
  if (limitHit) caveats.push('The configured path or expansion limit was reached; the result is partial.');
  if (unresolvedTargets.size) caveats.push(`${unresolvedTargets.size} reachable option call site(s) have unresolved handler targets.`);
  if (unknownBranchCount) caveats.push(`${unknownBranchCount} reachable call/option branch(es) have guards whose result is unknown from the supplied start assumptions.`);
  if (forbidden.size) caveats.push(`Paths containing exact forbidden effect name(s) were excluded: ${[...forbidden].join(', ')}.`);

  return {
    version: 1,
    mode,
    status: limitHit || unresolvedTargets.size || unknownBranchCount || candidates.some((candidate) => candidate.guardStatus === 'unknown') ? 'partial' : mode === 'coverage' || candidates.length ? 'complete' : 'unresolved',
    from: options.from,
    ...(options.to ? { to: options.to } : {}),
    assumptions: { newGame: options.start?.newGame, checkpoint: options.start?.checkpoint, character: options.start?.character, state: options.start?.state ?? {} },
    candidates,
    optionCoverage: {
      basis: 'static-reachability',
      reachable: reachableOptions.size,
      visibleGivenAssumptions: [...reachableOptions.values()].filter((edge) => edge.guardStatus === 'true').length,
      hiddenByKnownGuard: hiddenByKnownGuard.size,
      unknownVisibility: [...reachableOptions.values()].filter((edge) => edge.guardStatus === 'unknown').length,
      totalInGraph: allOptions.length,
      reachableCallSites: [...reachableOptions.values()],
      notReachableFromStart,
      unresolvedTargets: [...unresolvedTargets.values()],
      hiddenByKnownGuardCallSites: [...hiddenByKnownGuard.values()],
      unknownVisibilityCallSites: [...reachableOptions.values()].filter((edge) => edge.guardStatus === 'unknown'),
    },
    stats: { expandedProcedures, expansionLimit, pathLimit, procedureVisitLimit },
    caveats,
  };
}
