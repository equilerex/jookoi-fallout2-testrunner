// Token-bounded dossier renderer for indexed objectives, caveats, guards, and evidence.
// Preserves critical caveats (absent inputs, ambiguities, unknown guards) even under tight budgets.

import { formatPredicate } from './predicate.ts';
import {
  ROUTE_SCHEMA_VERSION,
  type CandidateRecord,
  type GoalRecord,
  type SearchResult,
  type WorkspaceIndex,
} from './schema.ts';

export interface ExplainOptions {
  goalId?: string;
  candidateId?: string;
  expandId?: string;
  tokenBudget?: number;
  searchResult?: SearchResult;
}

export interface DossierJson {
  version: typeof ROUTE_SCHEMA_VERSION;
  kind: 'index' | 'search' | 'expand';
  source: WorkspaceIndex['source'];
  summary: Record<string, unknown>;
  caveats: {
    missingProducers?: Array<{ factKey: string; requiredBy: string[]; reason: string }>;
    omittedMissingProducers?: number;
    cycles?: string[][];
    omittedCycles?: number;
    threats?: string[];
    omittedThreats?: number;
    gaps: Array<{ id: string; domain: string; status: string; detail: string; evidenceIds: string[] }>;
    omittedGaps: number;
    ambiguities: Array<{ id: string; kind: string; label: string; candidates: string[]; evidenceIds: string[] }>;
    omittedAmbiguities: number;
  };
  objectives?: Array<{
    rank: number;
    id: string;
    kind: string;
    title: string;
    predicate: string;
    verifyWhen: string;
    competingGoalIds: string[];
    producers: Array<{
      scriptLabel: string;
      scriptListIndex?: number;
      procedure?: string;
      effect: string;
      qualifies: string;
      guardStatus: string;
      unknownReasons: string[];
      evidenceIds: string[];
    }>;
    omittedProducers: number;
    evidenceIds: string[];
  }>;
  candidates?: Array<{
    id: string;
    speculative: boolean;
    score: CandidateRecord['score'];
    steps: Array<{ actionId: string; outcomeId: string; verb: string; targetSelector: string }>;
    changedFacts: Record<string, number | string | boolean>;
    assumptions: string[];
    evidenceIds: string[];
  }>;
  expanded?: unknown;
  budget: {
    estimatedTokens: number;
    tokenBudget: number;
    estimateMethod: 'chars/4';
    truncated: boolean;
    omittedItems: number;
  };
}

export interface ExplainResult {
  text: string;
  json: DossierJson;
  estimatedTokens: number;
  tokenBudget: number;
  truncated: boolean;
  omittedGoals: number;
}

// Conservative character estimate (~4 chars per token, rounded up).
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function renderExplanation(index: WorkspaceIndex, options: ExplainOptions = {}): ExplainResult {
  const tokenBudget = Math.max(120, options.tokenBudget ?? 1200);

  if (options.expandId) {
    const { text: expanded, data } = renderExpandedItem(index, options.expandId, options.searchResult);
    const est = estimateTokens(expanded);
    const json: DossierJson = {
      version: ROUTE_SCHEMA_VERSION,
      kind: 'expand',
      source: index.source,
      summary: { expandId: options.expandId },
      caveats: { gaps: [], omittedGaps: 0, ambiguities: [], omittedAmbiguities: 0 },
      expanded: data,
      budget: { estimatedTokens: est, tokenBudget, estimateMethod: 'chars/4', truncated: false, omittedItems: 0 },
    };
    return {
      text: expanded,
      json,
      estimatedTokens: est,
      tokenBudget,
      truncated: false,
      omittedGoals: 0,
    };
  }

  if (options.searchResult) {
    return renderSearchDossier(index, options.searchResult, options.candidateId, tokenBudget);
  }

  const headerLines = [
    `# Route Index Dossier (${index.source.project ?? 'unnamed'}, engine=${index.source.engine ?? 'unknown'})`,
    `owners=${Object.keys(index.owners).length} goals=${index.goals.length} ambiguities=${index.ambiguities.length} gaps=${index.gaps.length} schema=v${index.version}`,
  ];

  // Critical caveats are always preserved even when goals are paged/omitted.
  const caveatLines: string[] = [];
  if (index.gaps.length > 0 || index.ambiguities.length > 0) {
    caveatLines.push('', '## Critical caveats');
    for (const gap of index.gaps) {
      const ev = gap.evidenceIds.length ? ` [${gap.evidenceIds.slice(0, 2).join(', ')}]` : '';
      caveatLines.push(`- gap(${gap.id}) ${gap.domain} [${gap.status}]: ${gap.detail}${ev}`);
    }
    for (const amb of index.ambiguities) {
      const ev = amb.evidenceIds.length ? ` [${amb.evidenceIds.slice(0, 2).join(', ')}]` : '';
      caveatLines.push(`- ambiguity(${amb.id}) ${amb.kind} "${amb.label}": ${amb.candidates.join(', ')}${ev}`);
    }
  }

  const targetGoals: GoalRecord[] = options.goalId
    ? index.goals.filter((g) => g.id === options.goalId)
    : index.goals;

  const lines = [...headerLines, ...caveatLines, '', '## Ranked objectives'];

  if (targetGoals.length === 0) {
    lines.push(options.goalId ? `- no goal matching "${options.goalId}"` : '- no objectives discovered');
  }

  let includedGoals = 0;
  let truncated = false;
  const charLimit = tokenBudget * 4;
  // Reserve space for the footer line.
  const footerReserve = 120;
  const jsonObjectives: NonNullable<DossierJson['objectives']> = [];

  for (const goal of targetGoals) {
    const block = renderGoalSummary(goal);
    const candidateText = [...lines, ...block].join('\n');
    if (candidateText.length + footerReserve > charLimit && includedGoals > 0) {
      truncated = true;
      break;
    }
    lines.push(...block);
    includedGoals++;
    jsonObjectives.push({
      rank: goal.rank,
      id: goal.id,
      kind: goal.kind,
      title: goal.title,
      predicate: formatPredicate(goal.predicate),
      verifyWhen: goal.verifyWhen,
      competingGoalIds: goal.competingGoalIds,
      producers: goal.producers.slice(0, 3).map((p) => ({
        scriptLabel: p.scriptLabel,
        scriptListIndex: p.scriptListIndex,
        procedure: p.procedure,
        effect: p.effect,
        qualifies: p.qualifies,
        guardStatus: p.guardStatus,
        unknownReasons: p.unknownReasons,
        evidenceIds: p.evidenceIds,
      })),
      omittedProducers: Math.max(0, goal.producers.length - 3),
      evidenceIds: goal.evidenceIds.slice(0, 3),
    });
  }

  const omittedGoals = targetGoals.length - includedGoals;
  if (omittedGoals > 0) {
    lines.push(`... (${omittedGoals} additional objective(s) omitted to stay within token budget)`);
  }

  const draft = lines.join('\n');
  const approxTokens = estimateTokens(draft + '\n[budget: ~0000/0000 tokens (conservative chars/4 estimate)]');
  lines.push('', `[budget: ~${approxTokens}/${tokenBudget} tokens (conservative chars/4 estimate)]`);

  const text = lines.join('\n') + '\n';
  const est = estimateTokens(text);
  const json: DossierJson = {
    version: ROUTE_SCHEMA_VERSION,
    kind: 'index',
    source: index.source,
    summary: {
      owners: Object.keys(index.owners).length,
      goals: index.goals.length,
      ambiguities: index.ambiguities.length,
      gaps: index.gaps.length,
    },
    caveats: {
      gaps: index.gaps.slice(0, 10),
      omittedGaps: Math.max(0, index.gaps.length - 10),
      ambiguities: index.ambiguities.slice(0, 10),
      omittedAmbiguities: Math.max(0, index.ambiguities.length - 10),
    },
    objectives: jsonObjectives,
    budget: {
      estimatedTokens: est,
      tokenBudget,
      estimateMethod: 'chars/4',
      truncated,
      omittedItems: omittedGoals,
    },
  };
  return {
    text,
    json,
    estimatedTokens: est,
    tokenBudget,
    truncated,
    omittedGoals,
  };
}

function renderGoalSummary(goal: GoalRecord): string[] {
  const out: string[] = [];
  const ev = goal.evidenceIds.slice(0, 3).join(', ');
  out.push(`${goal.rank}. [${goal.kind}] ${goal.id} — ${goal.title}`);
  out.push(`   predicate: ${formatPredicate(goal.predicate)} (verify=${goal.verifyWhen}, ev=[${ev}])`);
  if (goal.competingGoalIds.length) {
    out.push(`   competing: ${goal.competingGoalIds.join(', ')}`);
  }
  if (goal.producers.length === 0) {
    out.push(`   producers: none found in scan`);
  } else {
    const shown = goal.producers.slice(0, 3);
    for (const p of shown) {
      const idx = p.scriptListIndex !== undefined ? `#${p.scriptListIndex}` : 'no-index';
      const unknowns = p.unknownReasons.length ? ` | unknowns: ${p.unknownReasons.join('; ')}` : '';
      out.push(
        `   producer: ${p.scriptLabel}(${idx}).${p.procedure ?? '?'} -> ${p.effect} [${p.qualifies}, guard=${p.guardStatus}${unknowns}] (${p.evidenceIds.join(', ')})`,
      );
    }
    if (goal.producers.length > shown.length) {
      out.push(`   ... (${goal.producers.length - shown.length} more producer(s) collapsed)`);
    }
  }
  return out;
}

function renderSearchDossier(
  index: WorkspaceIndex,
  result: SearchResult,
  candidateId: string | undefined,
  tokenBudget: number,
): ExplainResult {
  const lines: string[] = [
    `# Route Search Dossier (${result.status}, stop=${result.stopReason})`,
    `goal=${result.goalId} predicate=${formatPredicate(result.goalPredicate)} start=${result.startFingerprint}`,
    `expansions=${result.stats.expansions} pruned(guard=${result.stats.prunedFalseGuard}, forbidden=${result.stats.prunedForbidden}, visited=${result.stats.prunedVisited}) candidates=${result.candidates.length}`,
  ];

  // Critical caveats always preserved: missing producers, threats, cycles, index gaps/ambiguities.
  const hasCaveats =
    result.slice.missingProducers.length > 0 ||
    result.slice.cycles.length > 0 ||
    result.slice.threats.length > 0 ||
    index.ambiguities.length > 0 ||
    index.gaps.length > 0;
  const goalFactSet = new Set(result.slice.goalFacts);
  const sortedMp = [...result.slice.missingProducers].sort((a, b) => {
    const ag = goalFactSet.has(a.factKey) ? 0 : 1;
    const bg = goalFactSet.has(b.factKey) ? 0 : 1;
    if (ag !== bg) return ag - bg;
    return b.requiredBy.length - a.requiredBy.length || a.factKey.localeCompare(b.factKey);
  });
  const uniqueThreats = [...new Set(result.slice.threats.map((th) => `threat(${th.kind}): ${th.detail}`))];

  if (hasCaveats) {
    lines.push('', '## Critical caveats');
    const maxMp = 5;
    for (const mp of sortedMp.slice(0, maxMp)) {
      const reqPreview = mp.requiredBy.length > 3
        ? `${mp.requiredBy.slice(0, 3).join(', ')} (+${mp.requiredBy.length - 3} more)`
        : mp.requiredBy.join(', ');
      lines.push(`- missing-producer ${mp.factKey} (required by ${reqPreview}): ${mp.reason}`);
    }
    if (sortedMp.length > maxMp) {
      lines.push(`- ... (${sortedMp.length - maxMp} more missing producer(s) collapsed)`);
    }

    const maxCycles = 3;
    for (const cyc of result.slice.cycles.slice(0, maxCycles)) {
      const preview = cyc.length > 6 ? `${cyc.slice(0, 5).join(' -> ')} -> ... (+${cyc.length - 5} more)` : cyc.join(' -> ');
      lines.push(`- cycle (${cyc.length}): ${preview}`);
    }
    if (result.slice.cycles.length > maxCycles) {
      lines.push(`- ... (${result.slice.cycles.length - maxCycles} more cycle(s) collapsed)`);
    }

    for (const th of uniqueThreats.slice(0, 3)) {
      lines.push(`- ${th}`);
    }
    if (uniqueThreats.length > 3) {
      lines.push(`- ... (${uniqueThreats.length - 3} more unique threat(s) collapsed)`);
    }

    for (const gap of index.gaps.slice(0, 3)) {
      lines.push(`- gap(${gap.id}) ${gap.domain} [${gap.status}]: ${gap.detail}`);
    }
    if (index.gaps.length > 3) {
      lines.push(`- ... (${index.gaps.length - 3} more gap(s) collapsed)`);
    }
    for (const amb of index.ambiguities.slice(0, 3)) {
      lines.push(`- ambiguity(${amb.id}) "${amb.label}": ${amb.candidates.join(', ')}`);
    }
    if (index.ambiguities.length > 3) {
      lines.push(`- ... (${index.ambiguities.length - 3} more ambiguity record(s) collapsed)`);
    }
  }

  const targets: CandidateRecord[] = candidateId
    ? result.candidates.filter((c) => c.id === candidateId)
    : result.candidates;

  lines.push('', '## Ranked candidates');
  if (targets.length === 0) {
    lines.push(candidateId ? `- no candidate matching "${candidateId}"` : '- no feasible candidate found');
  }

  let included = 0;
  let truncated = false;
  const charLimit = tokenBudget * 4;
  const footerReserve = 120;
  const jsonCandidates: NonNullable<DossierJson['candidates']> = [];

  for (const cand of targets) {
    const block: string[] = [
      `${cand.id} [${cand.speculative ? 'speculative' : 'supported'}] score(unknowns=${cand.score.unresolvedCritical}, risk=${cand.score.irreversibleRisk}, cost=${cand.score.cost})`,
      `  steps (${cand.steps.length}): ${cand.steps.map((s) => `${s.verb}:${s.targetSelector}#${s.outcomeId}`).join(' -> ') || 'none'}`,
      `  changed: ${Object.entries(cand.changedFacts).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ') || 'none'}`,
    ];
    if (cand.assumptions.length) {
      block.push(`  assumptions: ${cand.assumptions.join('; ')}`);
    }
    if (cand.evidenceIds.length) {
      block.push(`  evidence: ${cand.evidenceIds.slice(0, 4).join(', ')}`);
    }
    if ([...lines, ...block].join('\n').length + footerReserve > charLimit && included > 0) {
      truncated = true;
      break;
    }
    lines.push(...block);
    included++;
    jsonCandidates.push({
      id: cand.id,
      speculative: cand.speculative,
      score: cand.score,
      steps: cand.steps.map((s) => ({
        actionId: s.actionId,
        outcomeId: s.outcomeId,
        verb: s.verb,
        targetSelector: s.targetSelector,
      })),
      changedFacts: cand.changedFacts,
      assumptions: cand.assumptions,
      evidenceIds: cand.evidenceIds.slice(0, 4),
    });
  }

  const omitted = targets.length - included;
  if (omitted > 0) {
    lines.push(`... (${omitted} additional candidate(s) omitted to stay within token budget)`);
  }

  const draft = lines.join('\n');
  const approxTokens = estimateTokens(draft + '\n[budget: ~0000/0000 tokens (conservative chars/4 estimate)]');
  lines.push('', `[budget: ~${approxTokens}/${tokenBudget} tokens (conservative chars/4 estimate)]`);
  const text = lines.join('\n') + '\n';
  const est = estimateTokens(text);
  const json: DossierJson = {
    version: ROUTE_SCHEMA_VERSION,
    kind: 'search',
    source: index.source,
    summary: {
      status: result.status,
      stopReason: result.stopReason,
      goalId: result.goalId,
      predicate: formatPredicate(result.goalPredicate),
      startFingerprint: result.startFingerprint,
      stats: result.stats,
    },
    caveats: {
      missingProducers: sortedMp.slice(0, 5),
      omittedMissingProducers: Math.max(0, sortedMp.length - 5),
      cycles: result.slice.cycles.slice(0, 3),
      omittedCycles: Math.max(0, result.slice.cycles.length - 3),
      threats: uniqueThreats.slice(0, 3),
      omittedThreats: Math.max(0, uniqueThreats.length - 3),
      gaps: index.gaps.slice(0, 3),
      omittedGaps: Math.max(0, index.gaps.length - 3),
      ambiguities: index.ambiguities.slice(0, 3),
      omittedAmbiguities: Math.max(0, index.ambiguities.length - 3),
    },
    candidates: jsonCandidates,
    budget: {
      estimatedTokens: est,
      tokenBudget,
      estimateMethod: 'chars/4',
      truncated,
      omittedItems: omitted,
    },
  };
  return { text, json, estimatedTokens: est, tokenBudget, truncated, omittedGoals: omitted };
}

function renderExpandedItem(index: WorkspaceIndex, id: string, searchResult?: SearchResult): { text: string; data: unknown } {
  const cand = searchResult?.candidates.find((c) => c.id === id);
  if (cand) {
    return { text: `# Candidate Detail: ${cand.id}\n${JSON.stringify(cand, null, 2)}\n`, data: cand };
  }
  const goal = index.goals.find((g) => g.id === id);
  if (goal) {
    const lines = [
      `# Goal Detail: ${goal.id}`,
      `kind: ${goal.kind} | rank: ${goal.rank} | verify: ${goal.verifyWhen}`,
      `title: ${goal.title}`,
      `predicate: ${formatPredicate(goal.predicate)}`,
      `observable: ${goal.observableCondition}`,
      `evidence: ${goal.evidenceIds.join(', ')}`,
      '',
      `## Producers (${goal.producers.length})`,
    ];
    for (const p of goal.producers) {
      lines.push(`- ${p.id}: ${p.scriptId}.${p.procedure ?? '?'} -> ${p.effect}`);
      lines.push(`  qualifies: ${p.qualifies} | guardStatus: ${p.guardStatus} | guard: ${formatPredicate(p.guard)}`);
      if (p.unknownReasons.length) lines.push(`  unknowns: ${p.unknownReasons.join('; ')}`);
      lines.push(`  evidence: ${p.evidenceIds.join(', ')}`);
    }
    return { text: lines.join('\n') + '\n', data: goal };
  }

  const ev = index.evidence[id];
  if (ev) {
    return { text: `# Evidence Detail: ${ev.id}\n${JSON.stringify(ev, null, 2)}\n`, data: ev };
  }

  const amb = index.ambiguities.find((a) => a.id === id);
  if (amb) {
    return { text: `# Ambiguity Detail: ${amb.id}\n${JSON.stringify(amb, null, 2)}\n`, data: amb };
  }

  const gap = index.gaps.find((g) => g.id === id);
  if (gap) {
    return { text: `# Gap Detail: ${gap.id}\n${JSON.stringify(gap, null, 2)}\n`, data: gap };
  }

  return { text: `No record found with id "${id}".\n`, data: null };
}
