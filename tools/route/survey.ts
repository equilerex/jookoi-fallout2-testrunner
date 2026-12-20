import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { loadWorkspaceIndex } from './deliveries.ts';
import { searchRoutes } from './search.ts';
import { loadRouteMapping, stopsSlice } from './mapping.ts';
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

const SURVEY_COLUMNS = ['goalId', 'title', 'kind', 'status', 'graphStatus', 'producerCount', 'provenProducerCount', 'possibleProducerCount', 'unknownGuardFactCount', 'stopReason', 'searchError', 'candidateCount', 'expansions', 'elapsedMs', 'sliceActions', 'missingProducerCount', 'missingProducerFacts', 'cycleCount', 'firstCandidateSteps', 'firstCandidateUnknowns', 'firstCandidateAssumptions'];

function atomicWrite(filePath: string, content: string): void {
  const tempPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tempPath, content, 'utf8');
  fs.renameSync(tempPath, filePath);
}

function surveyOutputDir(args: string[]): string {
  const workDir = option(args, '--work');
  if (!workDir) throw new Error('survey needs --work to supervise its child process');
  const resolvedWork = path.resolve(workDir);
  return path.resolve(option(args, '--out') ?? path.join(resolvedWork, 'survey'));
}

function markSurveyInterrupted(outDir: string, reason: string): void {
  const reportPath = path.join(outDir, 'goal-survey.json');
  fs.mkdirSync(outDir, { recursive: true });
  let report: any = { version: 1, rows: [], details: [], searchedGoalIds: [] };
  if (fs.existsSync(reportPath)) {
    try { report = JSON.parse(fs.readFileSync(reportPath, 'utf8')); } catch { /* Preserve a minimal interruption record if a write was interrupted. */ }
  }
  report.runStatus = 'watchdog-stopped';
  report.stopReason = reason;
  for (const row of report.rows ?? []) {
    if (row.status === 'search-pending') {
      row.status = 'not-searched';
      row.stopReason = reason;
    }
  }
  atomicWrite(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  const csvContent = [
    SURVEY_COLUMNS.map(csv).join(','),
    ...(report.rows ?? []).map((row: any) => SURVEY_COLUMNS.map((column) => csv(row[column])).join(',')),
  ].join('\n') + '\n';
  atomicWrite(path.join(outDir, 'goal-survey.csv'), csvContent);
  fs.appendFileSync(path.join(outDir, 'survey-telemetry.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), event: 'watchdog-stop', reason })}\n`);
}

/** Run survey in a child so a blocked synchronous loop can be killed by an independent watchdog. */
export async function runGoalSurveySupervised(args: string[]): Promise<void> {
  if (process.env.JOOKOI_ROUTE_SURVEY_CHILD === '1') {
    runGoalSurvey(args);
    return;
  }
  const outDir = surveyOutputDir(args);
  const maxSeconds = positiveInt(option(args, '--max-seconds'), 'max-seconds', 300);
  const stallSeconds = positiveInt(option(args, '--stall-seconds'), 'stall-seconds', 60);
  const entry = process.argv[1];
  if (!entry) throw new Error('cannot supervise survey without a CLI entry path');
  const child = spawn(process.execPath, [path.resolve(entry), 'survey', ...args], {
    cwd: process.cwd(),
    env: { ...process.env, JOOKOI_ROUTE_SURVEY_CHILD: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let lastOutputAt = Date.now();
  let stopReason: string | undefined;
  const forward = (stream: NodeJS.ReadableStream, destination: NodeJS.WriteStream) => {
    stream.on('data', (chunk: Buffer | string) => {
      lastOutputAt = Date.now();
      destination.write(chunk);
    });
  };
  forward(child.stdout, process.stdout);
  forward(child.stderr, process.stderr);
  const watchdog = setInterval(() => {
    if (stopReason) return;
    const now = Date.now();
    if (now - lastOutputAt >= stallSeconds * 1000) stopReason = `no-progress-for-${stallSeconds}s`;
    else if (now - startedAt >= maxSeconds * 1000) stopReason = `overall-time-cap-${maxSeconds}s`;
    if (stopReason) child.kill();
  }, 1000);
  const startedAt = Date.now();
  await new Promise<void>((resolve, reject) => {
    child.once('error', (error) => reject(error));
    child.once('close', (code) => {
      clearInterval(watchdog);
      if (stopReason) {
        markSurveyInterrupted(outDir, stopReason);
        console.error(`survey watchdog stopped the child (${stopReason}); partial report preserved at ${outDir}`);
      }
      if (code && code !== 0) process.exitCode = code;
      resolve();
    });
  });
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

/** Graph-first bulk report; route search is opt-in because it repeats expensive goal-specific slicing. */
export function runGoalSurvey(args: string[]): void {
  const startedAt = Date.now();
  console.log('survey starting: reading compact workspace manifest');
  const workDir = option(args, '--work');
  if (!workDir) throw new Error('usage: survey --work <work-dir> [--request <request.json>] [--goals all|id,id] [--search-goals all|id,id | --graph-only] [--out <dir>] [--expansions N] [--max-seconds N] [--top N]');
  const resolvedWork = path.resolve(workDir);
  const indexPath = path.join(resolvedWork, 'index.json');
  if (!fs.existsSync(indexPath)) throw new Error(`workspace index not found: ${indexPath} (run "index" first)`);
  // The compact manifest already contains goal/producer metadata. Avoid loading every
  // outcome delivery for the common graph-only bulk report.
  let index = JSON.parse(fs.readFileSync(indexPath, 'utf8')) as WorkspaceIndex;

  let request: RouteRequest = { version: 1, start: { newGame: true } };
  const requestPath = option(args, '--request');
  if (requestPath) {
    request = JSON.parse(fs.readFileSync(path.resolve(requestPath), 'utf8')) as RouteRequest;
    const issues = validateRequest(request);
    if (issues.length) throw new Error(`invalid request: ${issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`);
  }
  if (request.goal) throw new Error('survey request must not contain a single goal; select goals with --goals');

  const expansions = positiveInt(option(args, '--expansions'), 'expansions', request.limits?.expansions ?? 20000);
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

  const searchSelector = option(args, '--search-goals');
  if (args.includes('--graph-only') && searchSelector !== undefined) throw new Error('--graph-only cannot be combined with --search-goals');
  const searchRequested = args.includes('--graph-only')
    ? new Set<string>()
    : searchSelector === undefined || searchSelector === 'all'
    ? new Set(goals.map((goal) => goal.id))
    : searchSelector
      ? new Set(searchSelector.split(',').map((id) => id.trim()).filter(Boolean))
      : new Set<string>();
  const selectedIds = new Set(goals.map((goal) => goal.id));
  const missingSearchIds = [...searchRequested].filter((id) => !selectedIds.has(id));
  if (missingSearchIds.length) throw new Error(`search goal(s) must be selected by --goals: ${missingSearchIds.join(', ')}`);
  const maxRunSeconds = positiveInt(option(args, '--max-seconds'), 'max-seconds', 300);
  const maxRunDeadline = startedAt + maxRunSeconds * 1000;
  const baseRequest: RouteRequest = { ...request, limits: { ...request.limits, expansions } };
  const outDir = path.resolve(option(args, '--out') ?? path.join(resolvedWork, 'survey'));
  fs.mkdirSync(outDir, { recursive: true });
  const telemetryPath = path.join(outDir, 'survey-telemetry.jsonl');
  fs.writeFileSync(telemetryPath, '', 'utf8');
  const recordTelemetry = (event: Record<string, unknown>) => {
    const memory = process.memoryUsage();
    fs.appendFileSync(telemetryPath, `${JSON.stringify({
      at: new Date().toISOString(),
      rssMb: Math.round(memory.rss / 1048576),
      heapUsedMb: Math.round(memory.heapUsed / 1048576),
      heapTotalMb: Math.round(memory.heapTotal / 1048576),
      externalMb: Math.round(memory.external / 1048576),
      elapsedMs: Date.now() - startedAt,
      ...event,
    })}\n`, 'utf8');
  };
  let runStatus = 'running';
  const rows: any[] = [];
  const details: Array<{ goalId: string; title: string; status: string; stopReason: string; candidates: SearchResult['candidates']; missingProducers: SearchResult['slice']['missingProducers']; cycles: SearchResult['slice']['cycles']; threats: SearchResult['slice']['threats']; stoppedFacts?: string[]; neighborQuests?: string[] }> = [];
  const producerRows: any[] = [];
  const blockerRows: any[] = [];
  let producerReportsWritten = false;
  const mapping = loadRouteMapping(index.source);
  if (!mapping) console.log('no route mapping for this graph: slice runs unfiltered and neighbor quests are not reported');
  const neighborRows: any[] = [];

  for (const goal of goals) {
    const goalFacts = guardFacts(goal.predicate);
    const goalQuests = new Set(goalFacts.flatMap((fact) => mapping?.cells[fact]?.quests ?? []));
    for (const producer of goal.producers ?? []) {
      const producerId = producer.id;
      const guards = guardFacts(producer.guard);
      const writes = mapping?.questWrites[`${producer.scriptId}/${producer.procedure}`] ?? [];
      for (const [via, cells] of [['guard', guards], ['write', writes]] as const) {
        for (const cellId of cells) {
          for (const quest of mapping?.cells[cellId]?.quests ?? []) {
            if (!goalQuests.has(quest)) neighborRows.push({ goalId: goal.id, producerId, cellId, neighborQuest: quest, via });
          }
        }
      }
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
          // Fan-out of facts without a variable node is only known once outcomes are loaded.
          sliceStopped: mapping ? stopsSlice(mapping, requiredFact, 0) : '',
          guardStatus: producer.guardStatus,
          guard: producer.guard,
          qualifies: producer.qualifies,
          evidenceIds: producer.evidenceIds,
        });
      }
    }
  }

  // Persist the shared graph analysis before optional searches. A single difficult goal
  // must not prevent the bulk producer/blocker report from being available.
  for (const goal of goals) {
    const goalFacts = guardFacts(goal.predicate);
    const producers = goal.producers ?? [];
    const guards = producers.flatMap((producer) => guardFacts(producer.guard));
    const hasProven = producers.some((producer) => producer.qualifies === 'proven');
    rows.push({
      goalId: goal.id, title: goal.title, kind: goal.kind,
      status: searchRequested.has(goal.id) ? 'search-pending' : 'graph-derived',
      stopReason: '', candidateCount: 0, expansions: 0, elapsedMs: 0,
      sliceActions: [...new Set(producers.map((producer) => `act:${producer.scriptId}:${producer.procedure}`))].length,
      missingProducerCount: producers.length ? 0 : goalFacts.length,
      missingProducerFacts: producers.length ? [] : goalFacts,
      cycleCount: 0, firstCandidateSteps: [], firstCandidateUnknowns: [], firstCandidateAssumptions: [], searchError: '',
      producerCount: producers.length, provenProducerCount: producers.filter((producer) => producer.qualifies === 'proven').length,
      possibleProducerCount: producers.filter((producer) => producer.qualifies === 'possible').length,
      unknownGuardFactCount: new Set(guards).size,
      graphStatus: producers.length ? (hasProven ? 'has-proven-producer' : 'possible-producers-only') : 'no-indexed-producer',
    });
  }

  const writeGraphReports = () => {
    const csvContent = [SURVEY_COLUMNS.map(csv).join(','), ...rows.map((row) => SURVEY_COLUMNS.map((column) => csv(row[column])).join(','))].join('\n') + '\n';
    const producerColumns = ['goalId', 'title', 'goalFacts', 'producerId', 'actionId', 'scriptId', 'scriptLabel', 'procedure', 'effect', 'qualifies', 'guardStatus', 'guardFacts', 'guard', 'unknownReasons', 'evidenceIds'];
    const producerCsv = [producerColumns.map(csv).join(','), ...producerRows.map((row) => producerColumns.map((column) => csv(typeof row[column] === 'object' ? JSON.stringify(row[column]) : row[column])).join(','))].join('\n') + '\n';
    const blockerColumns = ['goalId', 'goalFacts', 'producerId', 'actionId', 'effect', 'requiredFact', 'sliceStopped', 'guardStatus', 'guard', 'qualifies', 'evidenceIds'];
    const blockerCsv = [blockerColumns.map(csv).join(','), ...blockerRows.map((row) => blockerColumns.map((column) => csv(typeof row[column] === 'object' ? JSON.stringify(row[column]) : row[column])).join(','))].join('\n') + '\n';
    const graphHash = index.source.graphHash;
    fs.mkdirSync(outDir, { recursive: true });
    atomicWrite(path.join(outDir, 'goal-survey.csv'), csvContent);
    if (!producerReportsWritten) {
      atomicWrite(path.join(outDir, 'goal-producers.csv'), producerCsv);
      atomicWrite(path.join(outDir, 'producer-blockers.csv'), blockerCsv);
      const neighborColumns = ['goalId', 'producerId', 'cellId', 'neighborQuest', 'via'];
      atomicWrite(path.join(outDir, 'neighbor-quests.csv'), [neighborColumns, ...neighborRows.map((row) => neighborColumns.map((column) => row[column]))].map((line) => line.map(csv).join(',')).join('\n') + '\n');
      producerReportsWritten = true;
    }
    atomicWrite(path.join(outDir, 'goal-survey.json'), `${JSON.stringify({ version: 1, createdAt: new Date().toISOString(), runStatus, telemetryPath: 'survey-telemetry.jsonl', graphHash, request: baseRequest, limits: { expansions, maxRunSeconds, top }, searchedGoalIds: [...searchRequested], rows, details }, null, 2)}\n`);
  };
  recordTelemetry({ event: 'graph-report-ready', goals: goals.length, searchGoals: searchRequested.size, graphHash: index.source.graphHash });
  writeGraphReports();

  console.log(`surveying ${goals.length} goal(s) from graph; ${searchRequested.size} selected search(es), overall cap ${maxRunSeconds}s`);
  let searchLoadFailed = false;
  if (searchRequested.size) {
    try {
      console.log('loading indexed route outcomes');
      recordTelemetry({ event: 'outcome-load-start' });
      let lastLoadLog = 0;
      index = loadWorkspaceIndex(indexPath, (progress) => {
        recordTelemetry({ event: 'outcome-load', ...progress });
        if (progress.processedFiles - lastLoadLog >= 10 || progress.processedFiles === progress.totalFiles) {
          lastLoadLog = progress.processedFiles;
          console.log(`  outcome load ${progress.processedFiles}/${progress.totalFiles}, ${progress.loadedOutcomes} outcomes, ${progress.elapsedMs}ms`);
        }
      }) as WorkspaceIndex;
      recordTelemetry({ event: 'outcome-load-complete', actions: index.actions.length });
    } catch (error) {
      const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      for (const id of searchRequested) {
        const row = rows.find((item) => item.goalId === id)!;
        row.status = 'search-error';
        row.stopReason = 'index-load-failed';
        row.searchError = message;
        details.push({ goalId: id, title: row.title, status: 'search-error', stopReason: message, candidates: [], missingProducers: [], cycles: [], threats: [] });
      }
      writeGraphReports();
      searchLoadFailed = true;
      console.error(`route outcomes could not be loaded; graph report preserved: ${message}`);
    }
  }
  let searchPosition = 0;
  let timeBudgetExhausted = false;
  for (const goal of goals) {
    if (!searchRequested.has(goal.id)) continue;
    if (searchLoadFailed) continue;
    searchPosition++;
    const row = rows.find((item) => item.goalId === goal.id)!;
    if (timeBudgetExhausted || Date.now() >= maxRunDeadline) {
      timeBudgetExhausted = true;
      row.status = 'budget-exhausted';
      row.stopReason = 'overall-survey-budget-exhausted';
      writeGraphReports();
      continue;
    }
    console.log(`  search ${searchPosition}/${searchRequested.size} started: ${goal.id}`);
    recordTelemetry({ event: 'goal-search-start', goalId: goal.id, position: searchPosition, total: searchRequested.size });
    try {
      const remainingSeconds = Math.max(1, Math.ceil((maxRunDeadline - Date.now()) / 1000));
      const requestForSearch: RouteRequest = {
        ...baseRequest,
        limits: { ...baseRequest.limits, seconds: remainingSeconds },
      };
      let lastProgressAt = 0;
      let lastProgressStage = '';
      const result = searchRoutes(index, {
        request: requestForSearch,
        goalId: goal.id,
        topK: top,
        mapping,
        onProgress: (progress) => {
          const now = Date.now();
          const stageChanged = progress.stage !== lastProgressStage;
          if (!stageChanged && now - lastProgressAt < 10000) return;
          lastProgressAt = now;
          lastProgressStage = progress.stage;
          recordTelemetry({ event: 'search-progress', goalId: goal.id, ...progress });
          console.log(`    ${goal.id}: ${progress.stage}${progress.processed !== undefined ? ` ${progress.processed}/${progress.total ?? '?'}` : ''} (${progress.elapsedMs ?? 0}ms)`);
        },
      });
      Object.assign(row, summarize(goal, result), {
        producerCount: row.producerCount,
        provenProducerCount: row.provenProducerCount,
        possibleProducerCount: row.possibleProducerCount,
        unknownGuardFactCount: row.unknownGuardFactCount,
        graphStatus: row.graphStatus,
      });
      details.push({
        goalId: goal.id,
        title: goal.title,
        status: result.status,
        stopReason: result.stopReason,
        candidates: result.candidates,
        missingProducers: result.slice.missingProducers,
        cycles: result.slice.cycles,
        threats: result.slice.threats,
        stoppedFacts: result.slice.stoppedFacts,
        neighborQuests: result.slice.neighborQuests,
      });
      console.log(`  search ${searchPosition}/${searchRequested.size} finished: ${goal.id} (${result.status}, ${result.stats.elapsedMs}ms)`);
      recordTelemetry({ event: 'goal-search-finish', goalId: goal.id, status: result.status, elapsedMs: result.stats.elapsedMs, expansions: result.stats.expansions });
    } catch (error) {
      const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      const budgetError = error instanceof Error && error.name === 'SearchBudgetError';
      row.status = budgetError ? 'budget-exhausted' : 'search-error';
      row.stopReason = budgetError ? 'search-budget-exhausted' : 'search-threw';
      row.searchError = message;
      details.push({ goalId: goal.id, title: goal.title, status: budgetError ? 'budget-exhausted' : 'search-error', stopReason: message, candidates: [], missingProducers: [], cycles: [], threats: [] });
      console.error(`  search ${searchPosition}/${searchRequested.size} failed: ${goal.id}: ${message}`);
      recordTelemetry({ event: 'goal-search-error', goalId: goal.id, budgetError, message });
      if (budgetError) timeBudgetExhausted = true;
    }
    writeGraphReports();
  }
  runStatus = rows.some((row) => row.status === 'search-error' || row.status === 'budget-exhausted' || row.status === 'search-pending') ? 'partial' : 'completed';
  const graphHash = index.source.graphHash;
  writeGraphReports();
  recordTelemetry({ event: 'survey-finished', runStatus, completedSearches: searchPosition, elapsedMs: Date.now() - startedAt });

  const counts = rows.reduce((acc, row) => ({ ...acc, [row.status]: (acc[row.status] ?? 0) + 1 }), {} as Record<string, number>);
  console.log(`survey complete: ${rows.length} goal(s), searched=${searchRequested.size}, graph=${graphHash}; ${Object.entries(counts).map(([status, count]) => `${status}=${count}`).join(', ')}`);
  console.log(`  ${path.join(outDir, 'goal-survey.csv')}`);
  console.log(`  ${path.join(outDir, 'goal-producers.csv')}`);
  console.log(`  ${path.join(outDir, 'producer-blockers.csv')}`);
  console.log(`  ${path.join(outDir, 'neighbor-quests.csv')}`);
}
