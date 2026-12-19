import fs from 'node:fs';
import path from 'node:path';
import { loadWorkspaceIndex } from './deliveries.ts';
import { searchRoutes } from './search.ts';
import { validateRequest, type RouteRequest, type SearchResult, type WorkspaceIndex } from './schema.ts';

function option(args: string[], name: string, fallback?: string): string | undefined {
  const at = args.indexOf(name);
  return at >= 0 && at + 1 < args.length ? args[at + 1] : fallback;
}

function positiveInt(value: string | undefined, name: string, fallback: number): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) throw new Error(`--${name} must be a positive integer`);
  return parsed;
}

function csv(value: unknown): string {
  const text = Array.isArray(value) ? value.join('; ') : value == null ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function guardFacts(expr: any, output = new Set<string>()): string[] {
  if (!expr || typeof expr !== 'object') return [...output];
  if (expr.kind === 'cmp') {
    for (const value of [expr.left, expr.right]) {
      if (value?.kind === 'fact') output.add(value.key);
      if (value?.kind === 'arith') {
        guardFacts(value.left, output);
        guardFacts(value.right, output);
      }
    }
  } else if (expr.kind === 'all' || expr.kind === 'any') {
    for (const item of expr.items ?? []) guardFacts(item, output);
  } else if (expr.kind === 'not') guardFacts(expr.item, output);
  else if (expr.kind === 'truthy' && expr.expr?.kind === 'fact') output.add(expr.expr.key);
  else if (expr.kind === 'iq_guard') {
    output.add(`stat:${expr.actor}:intelligence`);
    output.add(`perk:${expr.actor}:smooth_talker`);
  }
  return [...output].sort();
}

function summarize(goal: any, result: SearchResult) {
  const candidate = result.candidates[0];
  return {
    goalId: goal.id,
    title: goal.title,
    kind: goal.kind,
    status: result.status,
    stopReason: result.stopReason,
    candidateCount: result.candidates.length,
    expansions: result.stats.expansions,
    elapsedMs: result.stats.elapsedMs,
    sliceActions: result.slice.actionIds.length,
    missingProducerCount: result.slice.missingProducers.length,
    missingProducerFacts: result.slice.missingProducers.map((item) => item.factKey),
    cycleCount: result.slice.cycles.length,
    firstCandidateSteps: candidate?.steps.map((step) => `${step.actionId}(${step.outcomeId})`) ?? [],
    firstCandidateUnknowns: candidate?.unresolvedFacts ?? [],
    firstCandidateAssumptions: candidate?.assumptions ?? [],
  };
}

/** Batch goal searches over one loaded index; each search recursively slices producer/guard links. */
export function runGoalSurvey(args: string[]): void {
  const workDir = option(args, '--work');
  if (!workDir) throw new Error('usage: survey --work <work-dir> [--request <request.json>] [--goals all|id,id] [--out <dir>] [--expansions N] [--seconds N] [--top N]');
  const resolvedWork = path.resolve(workDir);
  const indexPath = path.join(resolvedWork, 'index.json');
  if (!fs.existsSync(indexPath)) throw new Error(`workspace index not found: ${indexPath} (run "index" first)`);
  const index = loadWorkspaceIndex(indexPath) as WorkspaceIndex;

  let request: RouteRequest = { version: 1, start: { newGame: true } };
  const requestPath = option(args, '--request');
  if (requestPath) {
    request = JSON.parse(fs.readFileSync(path.resolve(requestPath), 'utf8')) as RouteRequest;
    const issues = validateRequest(request);
    if (issues.length) throw new Error(`invalid request: ${issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`);
  }
  if (request.goal) throw new Error('survey request must not contain a single goal; select goals with --goals');

  const expansions = positiveInt(option(args, '--expansions'), 'expansions', 600);
  const seconds = positiveInt(option(args, '--seconds'), 'seconds', 1);
  const top = positiveInt(option(args, '--top'), 'top', 1);
  const maxGoals = positiveInt(option(args, '--max-goals'), 'max-goals', 120);
  const selector = option(args, '--goals', 'all')!;
  const requested = selector === 'all' ? undefined : new Set(selector.split(',').map((id) => id.trim()).filter(Boolean));
  const goals = index.goals.filter((goal) => !requested || requested.has(goal.id)).sort((a, b) => a.rank - b.rank);
  if (requested) {
    const found = new Set(goals.map((goal) => goal.id));
    const missing = [...requested].filter((id) => !found.has(id));
    if (missing.length) throw new Error(`unknown goal id(s): ${missing.join(', ')}`);
  }
  if (goals.length === 0) throw new Error('no goals selected');
  if (goals.length > maxGoals) throw new Error(`${goals.length} goals exceed --max-goals ${maxGoals}`);

  const boundedRequest: RouteRequest = {
    ...request,
    limits: { ...request.limits, expansions, seconds },
  };
  const outDir = path.resolve(option(args, '--out') ?? path.join(resolvedWork, 'survey'));
  fs.mkdirSync(outDir, { recursive: true });
  const rows: any[] = [];
  const details: Array<{ goalId: string; title: string; status: string; stopReason: string; candidates: SearchResult['candidates']; missingProducers: SearchResult['slice']['missingProducers']; cycles: SearchResult['slice']['cycles']; threats: SearchResult['slice']['threats'] }> = [];
  const producerRows: any[] = [];
  const blockerRows: any[] = [];
  const goalIdsByFact = new Map<string, string[]>();
  for (const goal of index.goals) {
    for (const fact of guardFacts(goal.predicate)) {
      const ids = goalIdsByFact.get(fact) ?? [];
      ids.push(goal.id);
      goalIdsByFact.set(fact, ids);
    }
  }

  for (const goal of goals) {
    const goalFacts = guardFacts(goal.predicate);
    for (const producer of goal.producers ?? []) {
      const producerId = producer.id;
      const guards = guardFacts(producer.guard);
      producerRows.push({
        goalId: goal.id,
        title: goal.title,
        goalFacts,
        producerId,
        actionId: `act:${producer.scriptId}:${producer.procedure}`,
        scriptId: producer.scriptId,
        scriptLabel: producer.scriptLabel,
        procedure: producer.procedure,
        effect: producer.effect,
        qualifies: producer.qualifies,
        guardStatus: producer.guardStatus,
        guardFacts: guards,
        guard: producer.guard,
        unknownReasons: producer.unknownReasons,
        evidenceIds: producer.evidenceIds,
      });
      for (const requiredFact of guards) {
        blockerRows.push({
          goalId: goal.id,
          goalFacts,
          producerId,
          actionId: `act:${producer.scriptId}:${producer.procedure}`,
          effect: producer.effect,
          requiredFact,
          matchingGoalIds: goalIdsByFact.get(requiredFact) ?? [],
          guardStatus: producer.guardStatus,
          guard: producer.guard,
          qualifies: producer.qualifies,
          evidenceIds: producer.evidenceIds,
        });
      }
    }
  }

  console.log(`surveying ${goals.length} goal(s); per-goal budget ${expansions} expansions / ${seconds}s`);
  for (const [position, goal] of goals.entries()) {
    const result = searchRoutes(index, { request: boundedRequest, goalId: goal.id, topK: top });
    rows.push(summarize(goal, result));
    details.push({
      goalId: goal.id,
      title: goal.title,
      status: result.status,
      stopReason: result.stopReason,
      candidates: result.candidates,
      missingProducers: result.slice.missingProducers,
      cycles: result.slice.cycles,
      threats: result.slice.threats,
    });
    if ((position + 1) % 10 === 0 || position + 1 === goals.length) {
      console.log(`  ${position + 1}/${goals.length} goals processed`);
    }
  }

  const columns = ['goalId', 'title', 'kind', 'status', 'stopReason', 'candidateCount', 'expansions', 'elapsedMs', 'sliceActions', 'missingProducerCount', 'missingProducerFacts', 'cycleCount', 'firstCandidateSteps', 'firstCandidateUnknowns', 'firstCandidateAssumptions'];
  const csvContent = [columns.map(csv).join(','), ...rows.map((row) => columns.map((column) => csv(row[column])).join(','))].join('\n') + '\n';
  const producerColumns = ['goalId', 'title', 'goalFacts', 'producerId', 'actionId', 'scriptId', 'scriptLabel', 'procedure', 'effect', 'qualifies', 'guardStatus', 'guardFacts', 'guard', 'unknownReasons', 'evidenceIds'];
  const producerCsv = [producerColumns.map(csv).join(','), ...producerRows.map((row) => producerColumns.map((column) => csv(typeof row[column] === 'object' ? JSON.stringify(row[column]) : row[column])).join(','))].join('\n') + '\n';
  const blockerColumns = ['goalId', 'goalFacts', 'producerId', 'actionId', 'effect', 'requiredFact', 'matchingGoalIds', 'guardStatus', 'guard', 'qualifies', 'evidenceIds'];
  const blockerCsv = [blockerColumns.map(csv).join(','), ...blockerRows.map((row) => blockerColumns.map((column) => csv(typeof row[column] === 'object' ? JSON.stringify(row[column]) : row[column])).join(','))].join('\n') + '\n';
  const graphHash = index.source.graphHash;
  fs.writeFileSync(path.join(outDir, 'goal-survey.csv'), csvContent, 'utf8');
  fs.writeFileSync(path.join(outDir, 'goal-producers.csv'), producerCsv, 'utf8');
  fs.writeFileSync(path.join(outDir, 'producer-blockers.csv'), blockerCsv, 'utf8');
  fs.writeFileSync(path.join(outDir, 'goal-survey.json'), `${JSON.stringify({ version: 1, createdAt: new Date().toISOString(), graphHash, request: boundedRequest, limits: { expansions, seconds, top }, rows, details }, null, 2)}\n`, 'utf8');

  const counts = rows.reduce((acc, row) => ({ ...acc, [row.status]: (acc[row.status] ?? 0) + 1 }), {} as Record<string, number>);
  console.log(`survey complete: ${rows.length} goal(s), graph=${graphHash}; ${Object.entries(counts).map(([status, count]) => `${status}=${count}`).join(', ')}`);
  console.log(`  ${path.join(outDir, 'goal-survey.csv')}`);
  console.log(`  ${path.join(outDir, 'goal-producers.csv')}`);
  console.log(`  ${path.join(outDir, 'producer-blockers.csv')}`);
}
