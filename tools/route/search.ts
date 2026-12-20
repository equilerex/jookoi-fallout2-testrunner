// Phase 2: Backward slice, forward relaxed reachability, and bounded best-first route search.

import crypto from 'node:crypto';
import {
  collectUnknowns,
  evaluatePredicate,
  evaluateValue,
  formatPredicate,
  fromJsonPredicate,
  type FactLookup,
} from './predicate.ts';
import {
  ROUTE_SCHEMA_VERSION,
  type ActionRecord,
  type BackwardSlice,
  type CandidateRecord,
  type MissingProducer,
  type OutcomeChange,
  type OutcomeRecord,
  type PlannedActionStep,
  type PredicateExpr,
  type RouteRequest,
  type SearchResult,
  type SearchStats,
  type SearchStatus,
  type SliceThreat,
  type ValueExpr,
  type WorkspaceIndex,
} from './schema.ts';
import { stopsSlice, type RouteMapping } from './mapping.ts';

export interface SearchOptions {
  request?: RouteRequest;
  goalId?: string;
  topK?: number;
  mapping?: RouteMapping;
  onProgress?: (progress: SearchProgress) => void;
}

export interface SearchProgress {
  stage: string;
  processed?: number;
  total?: number;
  queueSize?: number;
  outcomes?: number;
  expansions?: number;
  elapsedMs?: number;
}

type StateMap = Record<string, number | string | boolean>;

class SearchBudgetError extends Error {
  constructor(stage: string) {
    super(`search budget exhausted during ${stage}`);
    this.name = 'SearchBudgetError';
  }
}

function checkSearchTime(deadline: number, stage: string): void {
  if (Date.now() >= deadline) throw new SearchBudgetError(stage);
}

// ---------- Fact & threshold extraction ----------

export function extractPredicateFacts(expr: PredicateExpr, out = new Set<string>()): Set<string> {
  const walkVal = (v: ValueExpr) => {
    if (v.kind === 'fact') out.add(v.key);
    else if (v.kind === 'arith') {
      walkVal(v.left);
      walkVal(v.right);
    } else if (v.kind === 'unary') {
      walkVal(v.operand);
    }
  };
  switch (expr.kind) {
    case 'all':
    case 'any':
      for (const item of expr.items) extractPredicateFacts(item, out);
      break;
    case 'not':
      extractPredicateFacts(expr.item, out);
      break;
    case 'cmp':
      walkVal(expr.left);
      walkVal(expr.right);
      break;
    case 'truthy':
      walkVal(expr.expr);
      break;
    case 'iq_guard':
      out.add(`stat:${expr.actor}:intelligence`);
      out.add(`perk:${expr.actor}:smooth_talker`);
      break;
  }
  return out;
}

function extractNumericThresholds(expr: PredicateExpr, out: Map<string, { min: number; max: number }>): void {
  const record = (key: string, val: number) => {
    const cur = out.get(key);
    if (!cur) out.set(key, { min: val, max: val });
    else {
      if (val < cur.min) cur.min = val;
      if (val > cur.max) cur.max = val;
    }
  };
  switch (expr.kind) {
    case 'all':
    case 'any':
      for (const item of expr.items) extractNumericThresholds(item, out);
      break;
    case 'not':
      extractNumericThresholds(expr.item, out);
      break;
    case 'cmp':
      if (expr.left.kind === 'fact' && expr.right.kind === 'literal' && typeof expr.right.value === 'number') {
        record(expr.left.key, expr.right.value);
      } else if (expr.right.kind === 'fact' && expr.left.kind === 'literal' && typeof expr.left.value === 'number') {
        record(expr.right.key, expr.left.value);
      }
      break;
  }
}

// ---------- Initial state & start fingerprint ----------

export function buildInitialState(index: WorkspaceIndex, request?: RouteRequest): StateMap {
  const state: StateMap = {};
  const isCheckpoint = Boolean(request?.start?.checkpoint);

  if (!isCheckpoint) {
    for (const [key, fact] of Object.entries(index.facts)) {
      if (fact.known && fact.value !== undefined && fact.validity !== 'retired' && fact.validity !== 'stale') {
        state[key] = fact.value;
      }
    }
  }
  if (request?.start?.state) {
    for (const [k, v] of Object.entries(request.start.state)) {
      state[k] = v;
    }
  }
  const ch = request?.start?.character;
  if (ch) {
    if (typeof ch.intelligence === 'number') state['stat:dude:intelligence'] = ch.intelligence;
    if (typeof ch.smoothTalker === 'number') state['perk:dude:smooth_talker'] = ch.smoothTalker;
    for (const [k, v] of Object.entries(ch.stats ?? {})) state[`stat:dude:${k.toLowerCase()}`] = v;
    for (const [k, v] of Object.entries(ch.perks ?? {})) state[`perk:dude:${k.toLowerCase()}`] = v;
    for (const [k, v] of Object.entries(ch.skills ?? {})) state[`skill:dude:${k.toLowerCase()}`] = v;
  }
  return state;
}

function fingerprintStart(request: RouteRequest | undefined, initialState: StateMap): string {
  const payload = {
    checkpoint: request?.start?.checkpoint ?? 'new-game',
    state: Object.keys(initialState).sort().map((k) => [k, initialState[k]]),
  };
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 12);
}

// ---------- Backward slice ----------

export function buildBackwardSlice(
  actions: ActionRecord[],
  goalPredicate: PredicateExpr,
  forbiddenPredicates: PredicateExpr[],
  initialState: StateMap,
  deadline = Number.POSITIVE_INFINITY,
  onProgress?: (progress: SearchProgress) => void,
  mapping?: RouteMapping,
): BackwardSlice {
  const goalFacts = [...extractPredicateFacts(goalPredicate)].sort();
  const forbiddenFacts = new Set<string>();
  for (const f of forbiddenPredicates) extractPredicateFacts(f, forbiddenFacts);

  // Index producers: factKey -> actions that modify that factKey.
  const producersByFact = new Map<string, ActionRecord[]>();
  let producerOutcomes = 0;
  onProgress?.({ stage: 'producer-index:start', total: actions.length });
  for (const [actionIndex, act] of actions.entries()) {
    checkSearchTime(deadline, 'producer indexing');
    const touched = new Set<string>();
    for (const out of act.outcomes) {
      checkSearchTime(deadline, 'producer indexing');
      producerOutcomes++;
      for (const ch of out.changes) {
        if (ch.op !== 'unknown') touched.add(ch.factKey);
      }
    }
    for (const key of touched) {
      if (!producersByFact.has(key)) producersByFact.set(key, []);
      producersByFact.get(key)!.push(act);
    }
    if ((actionIndex + 1) % 1000 === 0 || producerOutcomes % 10000 === 0 || actionIndex + 1 === actions.length) {
      onProgress?.({ stage: 'producer-index', processed: actionIndex + 1, total: actions.length, outcomes: producerOutcomes });
    }
  }

  const relevantFacts = new Set<string>([...goalFacts, ...forbiddenFacts]);
  const sliceActionIds = new Set<string>();
  const factRequiredBy = new Map<string, Set<string>>();
  const factDeps = new Map<string, Set<string>>(); // fact -> prerequisite facts needed to produce it

  for (const gf of goalFacts) {
    if (!factRequiredBy.has(gf)) factRequiredBy.set(gf, new Set());
    factRequiredBy.get(gf)!.add('goal');
  }

  const queue = [...goalFacts];
  const expandedFacts = new Set<string>();
  const queuedFacts = new Set(queue);
  let queueHead = 0;
  const stoppedFacts = new Set<string>();
  const neighborQuests = new Set<string>();
  const goalQuests = new Set(goalFacts.flatMap((fact) => mapping?.cells[fact]?.quests ?? []));
  const writerScripts = (fact: string) =>
    new Set((producersByFact.get(fact) ?? []).map((act) => act.id.slice(0, act.id.lastIndexOf(':')))).size;
  onProgress?.({ stage: 'backward-slice:start', total: undefined, queueSize: queue.length });

  // Avoid Array.shift()'s O(n) reindexing on broad dependency slices.
  while (queueHead < queue.length) {
    checkSearchTime(deadline, 'backward slicing');
    const factKey = queue[queueHead++];
    if (expandedFacts.has(factKey)) continue;
    expandedFacts.add(factKey);

    const producers = producersByFact.get(factKey) ?? [];
    let producerIndex = 0;
    for (const act of producers) {
      checkSearchTime(deadline, 'backward slicing');
      producerIndex++;
      sliceActionIds.add(act.id);
      const preFacts = extractPredicateFacts(act.precondition);
      const actGuardFacts = new Set<string>(preFacts);
      for (const out of act.outcomes) {
        checkSearchTime(deadline, 'backward slicing');
        if (out.changes.some((c) => c.factKey === factKey)) {
          extractPredicateFacts(out.guard, actGuardFacts);
        }
      }
      for (const dep of actGuardFacts) {
        relevantFacts.add(dep);
        if (!factRequiredBy.has(dep)) factRequiredBy.set(dep, new Set());
        factRequiredBy.get(dep)!.add(act.id);
        if (!factDeps.has(factKey)) factDeps.set(factKey, new Set());
        factDeps.get(factKey)!.add(dep);
        if (mapping && !queuedFacts.has(dep)) {
          if (stoppedFacts.has(dep)) continue;
          if (stopsSlice(mapping, dep, writerScripts(dep))) {
            stoppedFacts.add(dep);
            continue;
          }
        }
        if (!expandedFacts.has(dep) && !queuedFacts.has(dep)) {
          queue.push(dep);
          queuedFacts.add(dep);
        }
      }
      // A neighbor is another quest whose tracked variable this goal's own producer reads or writes.
      if (mapping && goalFacts.includes(factKey)) {
        const writes = act.outcomes.flatMap((out) => out.changes.map((change) => change.factKey));
        for (const cellId of [...actGuardFacts, ...writes]) {
          for (const quest of mapping.cells[cellId]?.quests ?? []) {
            if (!goalQuests.has(quest)) neighborQuests.add(quest);
          }
        }
      }
      if (producerIndex % 1000 === 0 || producerIndex === producers.length) {
        onProgress?.({ stage: 'backward-producers', processed: producerIndex, total: producers.length, queueSize: queue.length - queueHead });
      }
    }
    if (expandedFacts.size % 128 === 0 || queueHead === queue.length) {
      onProgress?.({ stage: 'backward-slice', processed: expandedFacts.size, queueSize: queue.length - queueHead });
    }
  }

  // Also include facts changed by any slice action so state deduplication tracks consumed resources / side effects.
  onProgress?.({ stage: 'slice-facts:start', total: actions.length });
  let sliceFactOutcomes = 0;
  for (const [actionIndex, act] of actions.entries()) {
    checkSearchTime(deadline, 'slice fact collection');
    if (!sliceActionIds.has(act.id)) continue;
    for (const out of act.outcomes) {
      checkSearchTime(deadline, 'slice fact collection');
      sliceFactOutcomes++;
      for (const ch of out.changes) {
        if (ch.op !== 'unknown') relevantFacts.add(ch.factKey);
      }
    }
    if ((actionIndex + 1) % 1000 === 0 || sliceFactOutcomes % 10000 === 0 || actionIndex + 1 === actions.length) {
      onProgress?.({ stage: 'slice-facts', processed: actionIndex + 1, total: actions.length, outcomes: sliceFactOutcomes });
    }
  }

  // Identify missing producers: facts required by goal or slice actions that are absent from initialState and have no producer.
  const missingProducers: MissingProducer[] = [];
  for (const [factKey, reqBy] of factRequiredBy.entries()) {
    checkSearchTime(deadline, 'missing producer analysis');
    const hasProducer = (producersByFact.get(factKey)?.length ?? 0) > 0;
    const knownAtStart = Object.prototype.hasOwnProperty.call(initialState, factKey);
    if (!hasProducer) {
      // If it's a goal fact and already satisfied at start, not missing.
      const satisfiedAtStart =
        reqBy.has('goal') && evaluatePredicate(goalPredicate, (k) => initialState[k]) === 'true';
      if (!knownAtStart && !satisfiedAtStart) {
        missingProducers.push({
          factKey,
          requiredBy: [...reqBy].sort(),
          reason: `no action in graph produces ${factKey} and it is absent at start`,
        });
      } else if (knownAtStart && reqBy.has('goal') && !satisfiedAtStart) {
        // Known at start (e.g. global default 0) but does not satisfy goal and nothing writes it!
        missingProducers.push({
          factKey,
          requiredBy: [...reqBy].sort(),
          reason: `no action in graph modifies ${factKey} from its initial value (${String(initialState[factKey])})`,
        });
      }
    }
  }
  missingProducers.sort((a, b) => a.factKey.localeCompare(b.factKey));

  // Identify threats: consumption, overwrites, and lockouts among slice actions.
  const threats: SliceThreat[] = [];
  onProgress?.({ stage: 'threat-analysis:start', total: actions.length });
  let threatOutcomes = 0;
  for (const [actionIndex, act] of actions.entries()) {
    checkSearchTime(deadline, 'threat analysis');
    if (!sliceActionIds.has(act.id)) continue;
    for (const out of act.outcomes) {
      checkSearchTime(deadline, 'threat analysis');
      threatOutcomes++;
      for (const ch of out.changes) {
        if (!relevantFacts.has(ch.factKey)) continue;
        if (ch.op === 'delta' && typeof ch.delta === 'number' && ch.delta < 0) {
          threats.push({
            actionId: act.id,
            outcomeId: out.id,
            factKey: ch.factKey,
            kind: 'consumes',
            detail: `${act.id} consumes ${Math.abs(ch.delta)} of ${ch.factKey}`,
          });
        } else if (out.outcomeClass === 'failure' || out.irreversible) {
          threats.push({
            actionId: act.id,
            outcomeId: out.id,
            factKey: ch.factKey,
            kind: 'lockout',
            detail: `${act.id} (${out.id}) can trigger ${out.outcomeClass}/irreversible change on ${ch.factKey}`,
          });
        }
      }
    }
    if ((actionIndex + 1) % 1000 === 0 || threatOutcomes % 10000 === 0 || actionIndex + 1 === actions.length) {
      onProgress?.({ stage: 'threat-analysis', processed: actionIndex + 1, total: actions.length, outcomes: threatOutcomes });
    }
  }

  // Condense dependency cycles using Tarjan's SCC.
  const cycles = findCycles(factDeps, deadline, onProgress);
  onProgress?.({ stage: 'backward-slice:complete', processed: sliceActionIds.size, total: actions.length, queueSize: 0 });

  return {
    goalFacts,
    relevantFacts: [...relevantFacts].sort(),
    actionIds: [...sliceActionIds].sort(),
    missingProducers,
    threats,
    cycles,
    ...(mapping ? { stoppedFacts: [...stoppedFacts].sort(), neighborQuests: [...neighborQuests].sort() } : {}),
  };
}

function findCycles(
  adj: Map<string, Set<string>>,
  deadline = Number.POSITIVE_INFINITY,
  onProgress?: (progress: SearchProgress) => void,
): string[][] {
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  const nodes = new Set<string>(adj.keys());
  for (const deps of adj.values()) for (const d of deps) nodes.add(d);
  let visitedEdges = 0;

  const strongConnect = (v: string) => {
    checkSearchTime(deadline, 'cycle analysis');
    indices.set(v, index);
    lowlink.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);

    for (const w of adj.get(v) ?? []) {
      checkSearchTime(deadline, 'cycle analysis');
      visitedEdges++;
      if (visitedEdges % 10000 === 0) onProgress?.({ stage: 'dependency-cycles', processed: visitedEdges });
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const scc: string[] = [];
      while (true) {
        const w = stack.pop()!;
        onStack.delete(w);
        scc.push(w);
        if (w === v) break;
      }
      if (scc.length > 1 || (scc.length === 1 && adj.get(v)?.has(v))) {
        cycles.push(scc.sort());
      }
    }
  };

  for (const n of [...nodes].sort()) {
    checkSearchTime(deadline, 'cycle analysis');
    if (!indices.has(n)) strongConnect(n);
  }
  return cycles;
}

// ---------- Forward relaxed reachability ----------

interface RelaxedInfo {
  reachableValues: Map<string, Set<number | string | boolean>>;
  minDepth: Map<string, number>;
}

function computeRelaxedReachability(
  sliceActions: ActionRecord[],
  initialState: StateMap,
  thresholds: Map<string, { min: number; max: number }>,
  deadline = Number.POSITIVE_INFINITY,
  onProgress?: (progress: SearchProgress) => void,
): RelaxedInfo {
  const reachableValues = new Map<string, Set<number | string | boolean>>();
  const minDepth = new Map<string, number>();

  const addVal = (key: string, val: number | string | boolean, depth: number): boolean => {
    let set = reachableValues.get(key);
    if (!set) {
      set = new Set();
      reachableValues.set(key, set);
    }
    // Bound numeric propagation by guard/goal thresholds so repeatable gains converge.
    let boundedVal = val;
    if (typeof val === 'number') {
      const bounds = thresholds.get(key);
      const hi = bounds ? bounds.max + 1 : 100;
      const lo = bounds ? Math.min(0, bounds.min - 1) : -10;
      boundedVal = Math.max(lo, Math.min(hi, val));
    }
    if (set.has(boundedVal)) return false;
    set.add(boundedVal);
    if (!minDepth.has(key) || depth < minDepth.get(key)!) minDepth.set(key, depth);
    return true;
  };

  for (const [k, v] of Object.entries(initialState)) {
    addVal(k, v, 0);
  }

  // Fixed-point propagation (bounded iterations).
  let relaxedActions = 0;
  let relaxedOutcomes = 0;
  for (let iter = 1; iter <= 16; iter++) {
    checkSearchTime(deadline, 'relaxed reachability');
    let changed = false;
    for (const act of sliceActions) {
      checkSearchTime(deadline, 'relaxed reachability');
      relaxedActions++;
      for (const out of act.outcomes) {
        checkSearchTime(deadline, 'relaxed reachability');
        relaxedOutcomes++;
        if (out.outcomeClass === 'failure') continue;
        for (const ch of out.changes) {
          if (ch.op === 'set' && ch.value !== undefined) {
            if (addVal(ch.factKey, ch.value, iter)) changed = true;
          } else if (ch.op === 'trigger') {
            if (addVal(ch.factKey, true, iter)) changed = true;
          } else if (ch.op === 'delta' && typeof ch.delta === 'number') {
            const cur = reachableValues.get(ch.factKey);
            if (cur) {
              for (const v of [...cur]) {
                if (typeof v === 'number') {
                  if (addVal(ch.factKey, v + ch.delta, iter)) changed = true;
                }
              }
            }
          }
        }
      }
      if (relaxedActions % 1000 === 0 || relaxedOutcomes % 10000 === 0) {
        onProgress?.({ stage: 'relaxed-reachability-scan', processed: relaxedActions, total: sliceActions.length * 16, outcomes: relaxedOutcomes });
      }
    }
    onProgress?.({ stage: 'relaxed-reachability', processed: iter, total: 16 });
    if (!changed) break;
  }

  return { reachableValues, minDepth };
}

// ---------- Bounded Best-First State Search ----------

interface SearchNode {
  id: number;
  facts: StateMap;
  assumptions: string[];
  cost: number;
  risk: number;
  heuristic: number;
  steps: PlannedActionStep[];
}

function applyChanges(facts: StateMap, changes: OutcomeChange[]): StateMap {
  const next: StateMap = { ...facts };
  const lookup: FactLookup = (k) => next[k];
  for (const ch of changes) {
    if (ch.op === 'set') {
      const val = ch.valueExpr ? evaluateValue(ch.valueExpr, lookup) : ch.value;
      if (val !== undefined) next[ch.factKey] = val;
      else delete next[ch.factKey];
    } else if (ch.op === 'delta' && typeof ch.delta === 'number') {
      const cur = next[ch.factKey];
      if (typeof cur === 'number') {
        next[ch.factKey] = cur + ch.delta;
      }
    } else if (ch.op === 'trigger') {
      next[ch.factKey] = true;
    }
  }
  return next;
}

function canonicalStateKey(facts: StateMap, relevantKeys: string[], assumptions: string[]): string {
  const fPart = relevantKeys.map((k) => `${k}=${k in facts ? JSON.stringify(facts[k]) : '?'}`).join('|');
  const aPart = assumptions.join('&');
  return `${fPart}##${aPart}`;
}

function scoreTupleLess(
  a: { unresolved: number; risk: number; total: number; id: number },
  b: { unresolved: number; risk: number; total: number; id: number },
): number {
  if (a.unresolved !== b.unresolved) return a.unresolved - b.unresolved;
  if (a.risk !== b.risk) return a.risk - b.risk;
  if (a.total !== b.total) return a.total - b.total;
  return a.id - b.id;
}

function estimateHeuristic(
  goalPredicate: PredicateExpr,
  facts: StateMap,
  goalFacts: string[],
  relaxed: RelaxedInfo,
): number {
  const lookup: FactLookup = (k) => facts[k];
  if (evaluatePredicate(goalPredicate, lookup) === 'true') return 0;
  let h = 0;
  for (const gf of goalFacts) {
    if (!(gf in facts)) {
      h += Math.max(1, relaxed.minDepth.get(gf) ?? 2);
    } else {
      h += 0.5;
    }
  }
  return h;
}

export function searchRoutes(index: WorkspaceIndex, options: SearchOptions = {}): SearchResult {
  const startTime = Date.now();
  const maxMs = (options.request?.limits?.seconds ?? 30) * 1000;
  const deadline = startTime + maxMs;
  const topK = Math.max(1, options.topK ?? 3);
  const request = options.request;

  // Resolve target goal predicate.
  let goalId = options.goalId ?? 'goal:requested';
  let goalPredicate: PredicateExpr;
  if (request?.goal) {
    goalPredicate = fromJsonPredicate(request.goal);
  } else {
    const selectedGoal = options.goalId
      ? index.goals.find((g) => g.id === options.goalId)
      : index.goals[0];
    if (!selectedGoal) {
      throw new Error(options.goalId ? `no goal matching "${options.goalId}"` : 'no goals indexed and no request.goal provided');
    }
    goalId = selectedGoal.id;
    goalPredicate = selectedGoal.predicate;
  }

  const forbiddenPredicates: PredicateExpr[] = (request?.forbidden ?? []).map(fromJsonPredicate);
  const initialState = buildInitialState(index, request);
  const startFp = fingerprintStart(request, initialState);

  const progress = (value: Omit<SearchProgress, 'elapsedMs'>) => options.onProgress?.({ ...value, elapsedMs: Date.now() - startTime });
  progress({ stage: 'backward-slice:start', total: index.actions.length });
  const slice = buildBackwardSlice(index.actions, goalPredicate, forbiddenPredicates, initialState, deadline, progress, options.mapping);
  progress({ stage: 'backward-slice:done', processed: slice.actionIds.length, total: index.actions.length });
  const sliceActionSet = new Set(slice.actionIds);
  const sliceActions = index.actions.filter((a) => sliceActionSet.has(a.id));

  // Collect numeric thresholds from goal and slice action guards for bounded reachability.
  const thresholds = new Map<string, { min: number; max: number }>();
  extractNumericThresholds(goalPredicate, thresholds);
  for (const act of sliceActions) {
    checkSearchTime(deadline, 'threshold extraction');
    extractNumericThresholds(act.precondition, thresholds);
    for (const out of act.outcomes) {
      checkSearchTime(deadline, 'threshold extraction');
      extractNumericThresholds(out.guard, thresholds);
    }
  }

  progress({ stage: 'threshold-extraction:done', processed: sliceActions.length, total: sliceActions.length });
  const relaxed = computeRelaxedReachability(sliceActions, initialState, thresholds, deadline, progress);
  progress({ stage: 'relaxed-reachability:done', processed: relaxed.reachableValues.size });

  const maxExpansions = request?.limits?.expansions ?? 20000;
  const maxFrontier = Math.max(5000, maxExpansions * 2);

  const stats: SearchStats = {
    expansions: 0,
    frontierPeak: 1,
    prunedFalseGuard: 0,
    prunedForbidden: 0,
    prunedVisited: 0,
    elapsedMs: 0,
  };

  // Precompute action-level irreversible hazard risk (e.g., if an action has a failure/lockout outcome).
  const actionHazardRisk = new Map<string, number>();
  let hazardOutcomes = 0;
  for (const act of sliceActions) {
    checkSearchTime(deadline, 'hazard analysis');
    let hasFailureLockout = false;
    for (const out of act.outcomes) {
      checkSearchTime(deadline, 'hazard analysis');
      hazardOutcomes++;
      if (out.outcomeClass === 'failure' && out.irreversible) hasFailureLockout = true;
      if (hazardOutcomes % 10000 === 0) {
        progress({ stage: 'hazard-analysis', processed: actionHazardRisk.size, total: sliceActions.length, outcomes: hazardOutcomes });
      }
    }
    actionHazardRisk.set(act.id, hasFailureLockout ? 1 : 0);
  }
  progress({ stage: 'hazard-analysis:done', processed: actionHazardRisk.size, total: sliceActions.length });

  const candidates: CandidateRecord[] = [];
  const seenSignatures = new Set<string>();

  // Check if already satisfied at start.
  const startLookup: FactLookup = (k) => initialState[k];
  if (evaluatePredicate(goalPredicate, startLookup) === 'true') {
    candidates.push(makeCandidate(1, goalId, goalPredicate, startFp, [], initialState, initialState, [], 0, 0));
    stats.elapsedMs = Date.now() - startTime;
    return {
      version: ROUTE_SCHEMA_VERSION,
      status: 'candidate',
      goalId,
      goalPredicate,
      startFingerprint: startFp,
      candidates,
      slice,
      stats,
      stopReason: 'already-satisfied-at-start',
    };
  }

  let nextNodeId = 1;
  const root: SearchNode = {
    id: nextNodeId++,
    facts: initialState,
    assumptions: [],
    cost: 0,
    risk: 0,
    heuristic: estimateHeuristic(goalPredicate, initialState, slice.goalFacts, relaxed),
    steps: [],
  };

  const frontier: SearchNode[] = [root];
  const visited = new Map<string, { unresolved: number; risk: number; cost: number }>();
  visited.set(canonicalStateKey(root.facts, slice.relevantFacts, root.assumptions), {
    unresolved: 0,
    risk: 0,
    cost: 0,
  });

  let stopReason = 'frontier-exhausted';

  while (frontier.length > 0) {
    if (stats.expansions >= maxExpansions) {
      stopReason = 'expansion-budget';
      break;
    }
    if (Date.now() >= deadline) {
      stopReason = 'time-budget';
      break;
    }
    if (candidates.length >= topK) {
      stopReason = 'top-k-found';
      break;
    }

    // Pop best node from priority queue.
    frontier.sort((a, b) =>
      scoreTupleLess(
        { unresolved: a.assumptions.length, risk: a.risk, total: a.cost + a.heuristic, id: a.id },
        { unresolved: b.assumptions.length, risk: b.risk, total: b.cost + b.heuristic, id: b.id },
      ),
    );
    const cur = frontier.shift()!;
    stats.expansions++;
    if (stats.expansions % 25 === 0) progress({ stage: 'forward-search', processed: stats.expansions, expansions: stats.expansions, queueSize: frontier.length });

    const curLookup: FactLookup = (k) => cur.facts[k];

    let expandedActions = 0;
    let expandedOutcomes = 0;
    for (const act of sliceActions) {
      if (Date.now() - startTime >= maxMs) throw new SearchBudgetError('action expansion');
      expandedActions++;
      const preVal = evaluatePredicate(act.precondition, curLookup);
      if (preVal === 'false') {
        stats.prunedFalseGuard++;
        continue;
      }
      const preAssumptions = preVal === 'unknown' ? collectUnknowns(act.precondition, curLookup) : [];

      for (const out of act.outcomes) {
        if (Date.now() - startTime >= maxMs) throw new SearchBudgetError('outcome expansion');
        expandedOutcomes++;
        if (expandedOutcomes % 10000 === 0) {
          progress({ stage: 'forward-scan', processed: expandedActions, total: sliceActions.length, expansions: stats.expansions, outcomes: expandedOutcomes });
        }
        // Do not intentionally plan a pure failure outcome as a forward step.
        if (out.outcomeClass === 'failure') continue;

        const guardVal = evaluatePredicate(out.guard, curLookup);
        if (guardVal === 'false') {
          stats.prunedFalseGuard++;
          continue;
        }
        const guardAssumptions = guardVal === 'unknown' ? collectUnknowns(out.guard, curLookup) : [];

        const nextFacts = applyChanges(cur.facts, out.changes);

        // Reject forbidden outcomes.
        const nextLookup: FactLookup = (k) => nextFacts[k];
        if (forbiddenPredicates.some((fp) => evaluatePredicate(fp, nextLookup) === 'true')) {
          stats.prunedForbidden++;
          continue;
        }

        const stepAssumptions = [...new Set([...preAssumptions, ...guardAssumptions])].sort();
        const nextAssumptions = [...new Set([...cur.assumptions, ...stepAssumptions])].sort();
        const stepCost = (act.estimatedCost ?? 1) + (out.elapsedTime ?? 0) * 0.1 + (out.outcomeClass === 'refusal' ? 20 : 0);
        const nextCost = Number((cur.cost + stepCost).toFixed(4));
        const nextRisk = cur.risk + (out.irreversible ? 1 : 0) + (actionHazardRisk.get(act.id) ?? 0);

        const step: PlannedActionStep = {
          actionId: act.id,
          outcomeId: out.id,
          verb: act.verb,
          targetSelector: act.targetSelector,
          trigger: act.trigger,
          expectedChanges: out.changes,
          assumedGuards: stepAssumptions,
          cost: stepCost,
          evidenceIds: [...new Set([...act.evidenceIds, ...out.evidenceIds])],
        };
        const nextSteps = [...cur.steps, step];

        // Check goal satisfaction.
        if (evaluatePredicate(goalPredicate, nextLookup) === 'true') {
          // Distinctness signature: set of decisive action+outcome pairs so we find genuinely distinct alternatives.
          const sig = [...new Set(nextSteps.map((s) => `${s.actionId}:${s.outcomeId}`))].sort().join('+');
          if (!seenSignatures.has(sig)) {
            seenSignatures.add(sig);
            candidates.push(
              makeCandidate(
                candidates.length + 1,
                goalId,
                goalPredicate,
                startFp,
                nextSteps,
                initialState,
                nextFacts,
                nextAssumptions,
                nextRisk,
                nextCost,
              ),
            );
            if (candidates.length >= topK) {
              stopReason = 'top-k-found';
              break;
            }
          }
          continue;
        }

        const stateKey = canonicalStateKey(nextFacts, slice.relevantFacts, nextAssumptions);
        const prev = visited.get(stateKey);
        const better =
          !prev ||
          nextAssumptions.length < prev.unresolved ||
          (nextAssumptions.length === prev.unresolved && nextRisk < prev.risk) ||
          (nextAssumptions.length === prev.unresolved && nextRisk === prev.risk && nextCost < prev.cost);

        if (!better) {
          stats.prunedVisited++;
          continue;
        }
        visited.set(stateKey, { unresolved: nextAssumptions.length, risk: nextRisk, cost: nextCost });

        if (frontier.length >= maxFrontier) {
          stopReason = 'frontier-budget';
          break;
        }

        frontier.push({
          id: nextNodeId++,
          facts: nextFacts,
          assumptions: nextAssumptions,
          cost: nextCost,
          risk: nextRisk,
          heuristic: estimateHeuristic(goalPredicate, nextFacts, slice.goalFacts, relaxed),
          steps: nextSteps,
        });
        if (frontier.length > stats.frontierPeak) stats.frontierPeak = frontier.length;
      }
      if (stopReason === 'top-k-found' || stopReason === 'frontier-budget') break;
    }
    if (stopReason === 'top-k-found' || stopReason === 'frontier-budget') break;
  }

  // Sort final candidates deterministically.
  candidates.sort((a, b) =>
    scoreTupleLess(
      { unresolved: a.score.unresolvedCritical, risk: a.score.irreversibleRisk, total: a.score.cost, id: 0 },
      { unresolved: b.score.unresolvedCritical, risk: b.score.irreversibleRisk, total: b.score.cost, id: 0 },
    ) || a.id.localeCompare(b.id),
  );

  let status: SearchStatus;
  if (candidates.length > 0) {
    status = candidates[0].speculative ? 'needs-observation' : 'candidate';
  } else if (stopReason === 'expansion-budget' || stopReason === 'time-budget' || stopReason === 'frontier-budget') {
    status = 'budget-exhausted';
  } else {
    status = 'blocked';
  }

  stats.elapsedMs = Date.now() - startTime;
  progress({ stage: 'search:complete', processed: stats.expansions, expansions: stats.expansions, queueSize: frontier.length });

  return {
    version: ROUTE_SCHEMA_VERSION,
    status,
    goalId,
    goalPredicate,
    startFingerprint: startFp,
    candidates,
    slice,
    stats,
    stopReason,
  };
}

function makeCandidate(
  ordinal: number,
  goalId: string,
  goalPredicate: PredicateExpr,
  startFingerprint: string,
  steps: PlannedActionStep[],
  initialState: StateMap,
  finalState: StateMap,
  assumptions: string[],
  irreversibleRisk: number,
  cost: number,
): CandidateRecord {
  const changedFacts: StateMap = {};
  for (const [k, v] of Object.entries(finalState)) {
    if (initialState[k] !== v) changedFacts[k] = v;
  }
  const evidenceIds = [...new Set(steps.flatMap((s) => s.evidenceIds))];
  const decisiveActions = steps.map((s) => `${s.actionId}(${s.outcomeId})`);

  return {
    version: ROUTE_SCHEMA_VERSION,
    id: `cand:${ordinal}`,
    goalId,
    goalPredicate,
    startFingerprint,
    speculative: assumptions.length > 0,
    sections: [
      {
        id: 'sec:1',
        entryPredicate: { kind: 'const', value: true },
        exitPredicate: goalPredicate,
        steps,
        dependencies: [...new Set(steps.map((s) => s.actionId))],
      },
    ],
    steps,
    score: {
      unresolvedCritical: assumptions.length,
      irreversibleRisk,
      cost,
    },
    decisiveActions,
    assumptions,
    unresolvedFacts: assumptions,
    changedFacts,
    evidenceIds,
  };
}
