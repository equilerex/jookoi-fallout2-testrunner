// Objective indexer: discovers terminal effects, tracked quest thresholds, and explicit requested goals.
// Preserves exact comparison operators, qualifies writes above threshold, keeps unknown locals unknown.

import type { AdaptedGraphData } from './adapter.ts';
import {
  canonicalPredicateKey,
  collectUnknowns,
  evaluatePredicate,
  factLookupFromMap,
  formatPredicate,
  fromJsonPredicate,
  parseComparisonPredicate,
  parseValueExpr,
  parseWhenList,
  valueSatisfiesPredicate,
  type FactLookup,
  type ParseContext,
} from './predicate.ts';
import type {
  EvidenceRecord,
  GoalKind,
  GoalProducer,
  GoalRecord,
  PredicateExpr,
  RouteRequest,
} from './schema.ts';

const TERMINAL_EFFECTS = new Set(['endgame_slideshow', 'endgame_movie', 'signal_end_game']);

export interface IndexObjectivesOptions {
  request?: RouteRequest;
}

export function buildFactLookup(adapted: AdaptedGraphData, request?: RouteRequest): FactLookup {
  const baseLookup = factLookupFromMap(adapted.index.facts);
  const isCheckpoint = Boolean(request?.start?.checkpoint);
  const overrides = new Map<string, number | string | boolean>();

  if (request?.start?.state) {
    for (const [k, v] of Object.entries(request.start.state)) {
      overrides.set(k, v);
    }
  }
  const ch = request?.start?.character;
  if (ch) {
    if (typeof ch.intelligence === 'number') overrides.set('stat:dude:intelligence', ch.intelligence);
    if (typeof ch.smoothTalker === 'number') overrides.set('perk:dude:smooth_talker', ch.smoothTalker);
    for (const [k, v] of Object.entries(ch.stats ?? {})) overrides.set(`stat:dude:${k.toLowerCase()}`, v);
    for (const [k, v] of Object.entries(ch.perks ?? {})) overrides.set(`perk:dude:${k.toLowerCase()}`, v);
    for (const [k, v] of Object.entries(ch.skills ?? {})) overrides.set(`skill:dude:${k.toLowerCase()}`, v);
  }

  return (key: string) => {
    if (overrides.has(key)) return overrides.get(key);
    // On a resumed checkpoint, never fall back to new-game declared defaults.
    if (isCheckpoint) return undefined;
    return baseLookup(key);
  };
}

export function indexObjectives(adapted: AdaptedGraphData, options: IndexObjectivesOptions = {}): GoalRecord[] {
  const { index, rawGraph, resolveGlobal, scriptMaps } = adapted;
  const lookup = buildFactLookup(adapted, options.request);

  let evSeq = Object.keys(index.evidence).length;
  const addEvidence = (rec: Omit<EvidenceRecord, 'id'>): string => {
    const id = `ev:${++evSeq}`;
    index.evidence[id] = { id, graphHash: index.source.graphHash, ...rec };
    return id;
  };

  const rawGoals: GoalRecord[] = [];
  const policyLabel = options.request?.policy?.mode ?? 'walkthrough';

  // Helper: find all scripts/procedures/edges that write a value satisfying a predicate on a target global key.
  const findProducersForGlobal = (
    targetFactKey: string,
    targetNodeId: string,
    predicate: PredicateExpr,
  ): GoalProducer[] => {
    const producers: GoalProducer[] = [];
    const seenKeys = new Set<string>();
    let prodSeq = 0;

    // 1. From compiled procedure effects (richest evidence, includes guards).
    for (const node of rawGraph.nodes) {
      if (node.kind !== 'script' || !node.props?.procedures) continue;
      const maps = scriptMaps.get(node.id) ?? [];
      const uniqueMapId = maps.length === 1 ? maps[0] : undefined;
      const procs = node.props.procedures as Record<string, any>;

      for (const [procName, proc] of Object.entries(procs)) {
        const ctx: ParseContext = {
          scriptId: node.id,
          mapId: uniqueMapId,
          procedure: procName,
          resolveGlobal,
        };
        for (const eff of proc.effects ?? []) {
          if (eff.do !== 'set_global_var' || !Array.isArray(eff.args) || eff.args.length < 2) continue;
          const resolved = resolveGlobal(String(eff.args[0]));
          if (resolved.status !== 'resolved' || resolved.key !== targetFactKey) continue;

          const valExpr = parseValueExpr(String(eff.args[1]), ctx);
          let qualifies: 'proven' | 'possible' | 'no' = 'possible';
          let writtenValue: number | string | undefined = String(eff.args[1]);

          if (valExpr.kind === 'literal' && (typeof valExpr.value === 'number' || typeof valExpr.value === 'boolean' || typeof valExpr.value === 'string')) {
            writtenValue = typeof valExpr.value === 'boolean' ? String(valExpr.value) : valExpr.value;
            const sat = valueSatisfiesPredicate(targetFactKey, valExpr.value, predicate);
            if (sat === 'true') qualifies = 'proven';
            else if (sat === 'false') qualifies = 'no';
          }

          if (qualifies === 'no') continue;

          const guard = parseWhenList(eff.when, ctx);
          const guardStatus = evaluatePredicate(guard, lookup);
          const unknownReasons = collectUnknowns(guard, lookup);
          if (qualifies === 'possible') {
            unknownReasons.push(`computed write value: ${eff.args[1]}`);
          }

          const evId = addEvidence({
            sourceKind: 'procedure-effect',
            scriptId: node.id,
            procedure: procName,
            detail: `set_global_var(${eff.args[0]}, ${eff.args[1]})`,
          });

          const dedupeKey = `${node.id}:${procName}:${String(writtenValue)}`;
          seenKeys.add(dedupeKey);
          seenKeys.add(`${node.id}:*:${String(writtenValue)}`);

          producers.push({
            id: `prod:${targetFactKey}:${++prodSeq}`,
            scriptId: node.id,
            scriptLabel: node.label,
            scriptListIndex: index.owners[node.id]?.scriptListIndex,
            procedure: procName,
            effect: `set_global_var(${eff.args[0]}, ${eff.args[1]})`,
            writtenValue,
            qualifies,
            guard,
            guardStatus,
            unknownReasons,
            evidenceIds: [evId],
          });
        }
      }
    }

    // 2. From graph `sets` edges (covers sparse graphs without props.procedures).
    for (const edge of rawGraph.edges) {
      if (edge.relation !== 'sets' || edge.to !== targetNodeId) continue;
      const scriptOwner = index.owners[edge.from];
      if (!scriptOwner || scriptOwner.kind !== 'script') continue;

      const rawVal = edge.value ?? edge.evidence?.value;
      const procName = edge.procedure ?? edge.evidence?.procedure;
      let qualifies: 'proven' | 'possible' | 'no' = 'possible';
      let writtenValue: number | string | undefined;

      if (typeof rawVal === 'number') {
        writtenValue = rawVal;
        const sat = valueSatisfiesPredicate(targetFactKey, rawVal, predicate);
        if (sat === 'true') qualifies = 'proven';
        else if (sat === 'false') qualifies = 'no';
      } else if (typeof rawVal === 'string' && /^-?\d+$/.test(rawVal.trim())) {
        const num = Number(rawVal.trim());
        writtenValue = num;
        const sat = valueSatisfiesPredicate(targetFactKey, num, predicate);
        if (sat === 'true') qualifies = 'proven';
        else if (sat === 'false') qualifies = 'no';
      } else if (rawVal !== undefined) {
        writtenValue = String(rawVal);
      }

      if (qualifies === 'no') continue;

      const dedupeExact = `${edge.from}:${procName ?? '*'}:${String(writtenValue)}`;
      const dedupeAny = `${edge.from}:*:${String(writtenValue)}`;
      if (seenKeys.has(dedupeExact) || seenKeys.has(dedupeAny)) continue;
      seenKeys.add(dedupeExact);

      const evId = addEvidence({
        sourceKind: 'graph-edge',
        edgeKey: `${edge.from} --sets--> ${edge.to}`,
        scriptId: edge.from,
        procedure: procName,
        detail: `sets ${targetFactKey} = ${String(writtenValue ?? 'unknown')}`,
      });

      const unknownReasons: string[] = [];
      if (!scriptOwner.hasProcedures) {
        unknownReasons.push(`no procedure trace for ${edge.from}; guard unknown`);
      }
      if (qualifies === 'possible') {
        unknownReasons.push(`non-literal edge write (${String(rawVal ?? 'missing')})`);
      }

      producers.push({
        id: `prod:${targetFactKey}:${++prodSeq}`,
        scriptId: edge.from,
        scriptLabel: scriptOwner.label,
        scriptListIndex: scriptOwner.scriptListIndex,
        procedure: procName,
        effect: `sets ${targetFactKey}=${String(writtenValue ?? '?')}`,
        writtenValue,
        qualifies,
        guard: scriptOwner.hasProcedures
          ? { kind: 'const', value: true }
          : { kind: 'opaque', raw: `${edge.from} sets ${targetFactKey}`, reason: 'guard unavailable without procedure trace' },
        guardStatus: scriptOwner.hasProcedures ? 'true' : 'unknown',
        unknownReasons,
        evidenceIds: [evId],
      });
    }

    return producers;
  };

  // A. Explicit requested goal (highest rank).
  if (options.request?.goal) {
    const pred = fromJsonPredicate(options.request.goal);
    const evId = addEvidence({ sourceKind: 'request', detail: formatPredicate(pred) });
    const producers: GoalProducer[] = [];
    if (pred.kind === 'cmp' && pred.left.kind === 'fact' && pred.left.scope === 'global') {
      const varNum = Number(pred.left.key.slice('global:'.length));
      const varNode = rawGraph.nodes.find((n) => n.kind === 'variable' && n.props?.number === varNum);
      if (varNode) {
        producers.push(...findProducersForGlobal(pred.left.key, varNode.id, pred));
      }
    }
    rawGoals.push({
      id: 'goal:requested',
      kind: 'requested',
      rank: 0,
      title: `Requested goal: ${formatPredicate(pred)}`,
      predicate: pred,
      canonicalKey: canonicalPredicateKey(pred),
      verifyWhen: 'post-transition',
      forbiddenOutcomes: [],
      policy: policyLabel,
      observableCondition: formatPredicate(pred),
      producers,
      competingGoalIds: [],
      equivalentSourceIds: ['request'],
      evidenceIds: [evId],
    });
  }

  // B. Terminal effects (endgame_slideshow, endgame_movie, signal_end_game).
  for (const node of rawGraph.nodes) {
    if (node.kind !== 'script' || !node.props?.procedures) continue;
    const maps = scriptMaps.get(node.id) ?? [];
    const uniqueMapId = maps.length === 1 ? maps[0] : undefined;
    const procs = node.props.procedures as Record<string, any>;

    for (const [procName, proc] of Object.entries(procs)) {
      const ctx: ParseContext = {
        scriptId: node.id,
        mapId: uniqueMapId,
        procedure: procName,
        resolveGlobal,
      };
      for (const eff of proc.effects ?? []) {
        if (!TERMINAL_EFFECTS.has(eff.do)) continue;
        const factKey = `ending:${eff.do}:${node.id}:${procName}`;
        const pred: PredicateExpr = {
          kind: 'cmp',
          op: 'eq',
          left: { kind: 'fact', key: factKey, scope: 'ending' },
          right: { kind: 'literal', value: true },
        };
        const guard = parseWhenList(eff.when, ctx);
        const guardStatus = evaluatePredicate(guard, lookup);
        const unknownReasons = collectUnknowns(guard, lookup);
        const evId = addEvidence({
          sourceKind: 'procedure-effect',
          scriptId: node.id,
          procedure: procName,
          detail: `${eff.do}(${(eff.args ?? []).join(', ')})`,
        });

        rawGoals.push({
          id: `goal:terminal:${node.label}:${procName}:${eff.do}`,
          kind: 'terminal-effect',
          rank: 0,
          title: `Terminal ${eff.do} via ${node.label}.${procName}`,
          predicate: pred,
          canonicalKey: canonicalPredicateKey(pred),
          verifyWhen: 'pre-teardown',
          forbiddenOutcomes: [],
          policy: policyLabel,
          observableCondition: `terminal transition ${eff.do} in ${node.id}.${procName}`,
          producers: [
            {
              id: `prod:terminal:${node.label}:${procName}:${eff.do}`,
              scriptId: node.id,
              scriptLabel: node.label,
              scriptListIndex: index.owners[node.id]?.scriptListIndex,
              procedure: procName,
              effect: `${eff.do}(${(eff.args ?? []).join(', ')})`,
              qualifies: 'proven',
              guard,
              guardStatus,
              unknownReasons,
              evidenceIds: [evId],
            },
          ],
          competingGoalIds: [],
          equivalentSourceIds: [`${node.id}.${procName}`],
          evidenceIds: [evId, index.owners[node.id].evidenceId],
        });
      }
    }
  }

  // C. Tracked milestones (quests with tracked-by variable and completed_when comparison).
  for (const node of rawGraph.nodes) {
    if (node.kind !== 'quest') continue;
    const trackedEdge = rawGraph.edges.find((e) => e.from === node.id && e.relation === 'tracked by');
    if (!trackedEdge) continue;
    const varNode = rawGraph.nodes.find((n) => n.id === trackedEdge.to && n.kind === 'variable');
    if (!varNode || typeof varNode.props?.number !== 'number') continue;

    const factKey = `global:${varNode.props.number}`;
    const completedWhen = typeof node.props?.completed_when === 'string' ? node.props.completed_when : '';
    const pred = completedWhen
      ? parseComparisonPredicate(factKey, completedWhen)
      : { kind: 'opaque' as const, raw: `${node.id}.completed_when`, reason: 'missing completed_when threshold' };

    const edgeEvId = addEvidence({
      sourceKind: 'graph-edge',
      edgeKey: `${node.id} --tracked by--> ${varNode.id}`,
      detail: `${node.label} tracked by ${varNode.label} (${completedWhen || 'no threshold'})`,
    });

    const producers = pred.kind === 'opaque' ? [] : findProducersForGlobal(factKey, varNode.id, pred);

    rawGoals.push({
      id: `goal:${node.id}`,
      kind: 'tracked-milestone',
      rank: 0,
      title: `Quest: ${node.label} (${varNode.label} ${completedWhen || '?'})`,
      predicate: pred,
      canonicalKey: canonicalPredicateKey(pred),
      verifyWhen: 'post-transition',
      forbiddenOutcomes: [],
      policy: policyLabel,
      observableCondition: formatPredicate(pred),
      producers,
      competingGoalIds: [],
      equivalentSourceIds: [node.id],
      evidenceIds: [index.owners[node.id].evidenceId, edgeEvId, index.owners[varNode.id].evidenceId],
    });
  }

  // Group equivalent outcomes (same canonicalPredicateKey), keeping distinct kinds/predicates separate.
  const grouped = new Map<string, GoalRecord>();
  for (const goal of rawGoals) {
    const existing = grouped.get(goal.canonicalKey);
    if (!existing) {
      grouped.set(goal.canonicalKey, goal);
    } else {
      // Promote kind if higher priority (e.g. requested overrides tracked-milestone).
      if (kindPriority(goal.kind) < kindPriority(existing.kind)) {
        existing.kind = goal.kind;
        existing.title = goal.title;
      }
      for (const s of goal.equivalentSourceIds) {
        if (!existing.equivalentSourceIds.includes(s)) existing.equivalentSourceIds.push(s);
      }
      for (const ev of goal.evidenceIds) {
        if (!existing.evidenceIds.includes(ev)) existing.evidenceIds.push(ev);
      }
      const existingProdKeys = new Set(existing.producers.map((p) => `${p.scriptId}:${p.procedure}:${p.effect}`));
      for (const p of goal.producers) {
        const pk = `${p.scriptId}:${p.procedure}:${p.effect}`;
        if (!existingProdKeys.has(pk)) {
          existing.producers.push(p);
          existingProdKeys.add(pk);
        }
      }
    }
  }

  const goals = [...grouped.values()];

  // Mark competing outcomes: multiple terminal effects compete with each other,
  // and distinct predicates targeting the same global variable compete.
  const terminals = goals.filter((g) => g.kind === 'terminal-effect');
  if (terminals.length > 1) {
    for (const g of terminals) {
      g.competingGoalIds.push(...terminals.filter((o) => o.id !== g.id).map((o) => o.id));
    }
  }
  const byGlobalTarget = new Map<string, GoalRecord[]>();
  for (const g of goals) {
    if (g.predicate.kind === 'cmp' && g.predicate.left.kind === 'fact' && g.predicate.left.scope === 'global') {
      const k = g.predicate.left.key;
      if (!byGlobalTarget.has(k)) byGlobalTarget.set(k, []);
      byGlobalTarget.get(k)!.push(g);
    }
  }
  for (const list of byGlobalTarget.values()) {
    if (list.length > 1) {
      for (const g of list) {
        for (const o of list) {
          if (o.id !== g.id && !g.competingGoalIds.includes(o.id)) g.competingGoalIds.push(o.id);
        }
      }
    }
  }

  // Deterministic ranking: requested > terminal-effect > tracked-milestone > state-transition,
  // then proven non-false producers, then stable ID.
  goals.sort((a, b) => {
    const kp = kindPriority(a.kind) - kindPriority(b.kind);
    if (kp !== 0) return kp;
    const aSupported = a.producers.some((p) => p.qualifies === 'proven' && p.guardStatus !== 'false') ? 0 : 1;
    const bSupported = b.producers.some((p) => p.qualifies === 'proven' && p.guardStatus !== 'false') ? 0 : 1;
    if (aSupported !== bSupported) return aSupported - bSupported;
    const aKnown = a.producers.some((p) => p.qualifies === 'proven' && p.guardStatus === 'true') ? 0 : 1;
    const bKnown = b.producers.some((p) => p.qualifies === 'proven' && p.guardStatus === 'true') ? 0 : 1;
    if (aKnown !== bKnown) return aKnown - bKnown;
    return a.id.localeCompare(b.id);
  });

  goals.forEach((g, idx) => {
    g.rank = idx + 1;
  });

  index.goals = goals;
  return goals;
}

function kindPriority(kind: GoalKind): number {
  switch (kind) {
    case 'requested': return 0;
    case 'terminal-effect': return 1;
    case 'tracked-milestone': return 2;
    case 'state-transition': return 3;
  }
}
