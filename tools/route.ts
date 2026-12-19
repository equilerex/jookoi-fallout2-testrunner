// Thin CLI adapter for automated route discovery and replay.
// Phase 1 commands:
//   node tools/route.ts index   --graph <graph.json> [--mod <mod-dir>] --work <work-dir> [--lang <lang>] [--request <request.json>]
//   node tools/route.ts goals   --work <work-dir> [--limit <n>] [--json]
//   node tools/route.ts explain --work <work-dir> [--goal <id>] [--expand <id>] [--tokens <n>]

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { adaptGraph } from './route/adapter.ts';
import { recordIndexAndRunFindings, runAutoRegression } from './route/auto.ts';
import { bindLiveDialogueAction, type TcpCeSession } from './route/ce-control.ts';
import { renderExplanation } from './route/explain.ts';
import { indexObjectives } from './route/objectives.ts';
import { formatPredicate } from './route/predicate.ts';
import { exportReplaySpec } from './route/proof.ts';
import { searchRoutes } from './route/search.ts';
import { loadRouteMapping, writeRouteMapping } from './route/mapping.ts';
import { runGoalSurveySupervised } from './route/survey.ts';
import { attachRunnerSession, isUsefulTelemetryMessage, readSessionOrigin, type AttachedRunnerSession } from './route/session-adapter.ts';
import { resolveProfileGraph } from './route/graph-cache.ts';
import { loadWorkspaceIndex, writeWorkspaceIndex } from './route/deliveries.ts';
import { walkProcedurePaths, type ProcedurePathMode } from './route/paths.ts';
import {
  validateRequest,
  validateWorkspaceIndex,
  type RouteRequest,
  type SearchResult,
  type WorkspaceIndex,
} from './route/schema.ts';

const repoRoot = path.resolve(import.meta.dirname, '..');

function getOption(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx < 0 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function attemptEvidence(records: any[], attemptId: string) {
  return records.filter((row) => [
    'event', 'action-done', 'dialog', 'action_result', 'state', 'gvar', 'mvar', 'stat', 'skill', 'perk',
  ].includes(row.received?.type) && isUsefulTelemetryMessage(row.received)).map((row, index) => {
    const message = row.received;
    const summary = message.text ?? message.reason ?? (message.accepted !== undefined
      ? `accepted=${message.accepted} revision=${message.revision ?? '?'}`
      : message.value !== undefined ? `value=${message.value}` : '');
    return {
      evidenceId: `${attemptId}:evidence:${index + 1}`,
      record: row,
      summary: { type: message.type, name: message.name, text: String(summary).slice(0, 100) },
    };
  });
}

function loadIndex(workDir: string): WorkspaceIndex {
  const indexPath = path.join(path.resolve(workDir), 'index.json');
  if (!fs.existsSync(indexPath)) {
    throw new Error(`workspace index not found: ${indexPath} (run "index" first)`);
  }
  const raw = loadWorkspaceIndex(indexPath);
  const issues = validateWorkspaceIndex(raw);
  if (issues.length) {
    throw new Error(`invalid workspace index: ${issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`);
  }
  return raw as WorkspaceIndex;
}

export function cmdIndex(args: string[]): WorkspaceIndex {
  const graphArg = getOption(args, '--graph');
  const profileName = getOption(args, '--profile');
  const refresh = args.includes('--refresh');
  const workDir = getOption(args, '--work');
  const modPath = getOption(args, '--mod');
  const language = getOption(args, '--lang') ?? 'english';
  const requestPath = getOption(args, '--request');
  const findingsFile = getOption(args, '--findings');

  if ((!graphArg && !profileName) || (graphArg && profileName) || !workDir) {
    throw new Error('usage: node tools/route.ts index (--graph <graph.json> [--mod <mod-dir>] | --profile <name> [--refresh]) --work <work-dir> [--lang <lang>] [--request <request.json>]');
  }

  const cached = profileName ? resolveProfileGraph({ repoRoot, profileName, language, refresh }) : undefined;
  const graphPath = graphArg ? path.resolve(graphArg) : cached!.graphPath;
  const rawGraph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
  let request: RouteRequest | undefined;
  if (requestPath) {
    const rawReq = JSON.parse(fs.readFileSync(path.resolve(requestPath), 'utf8'));
    const reqIssues = validateRequest(rawReq);
    if (reqIssues.length) {
      throw new Error(`invalid request: ${reqIssues.map((i) => `${i.path}: ${i.message}`).join('; ')}`);
    }
    request = rawReq as RouteRequest;
  }

  const adapted = adaptGraph(rawGraph, { graphPath, graphLabel: cached?.graphLabel, modPath: cached ? undefined : modPath, language });
  indexObjectives(adapted, { request });

  const resolvedWork = path.resolve(workDir);
  fs.mkdirSync(resolvedWork, { recursive: true });
  const deliveries = writeWorkspaceIndex(resolvedWork, adapted.index);
  // Derived beside a cached snapshot, or in the work dir for an explicit --graph file.
  writeRouteMapping(cached ? path.dirname(graphPath) : resolvedWork, rawGraph, adapted.index.source.graphHash);
  fs.writeFileSync(path.join(resolvedWork, 'goals.json'), `${JSON.stringify(adapted.index.goals, null, 2)}\n`);
  if (findingsFile) {
    recordIndexAndRunFindings(adapted.index, path.resolve(findingsFile), {
      modPath,
      sessionId: `route-index-${adapted.index.source.graphHash}`,
    });
  }

  if (args.includes('--json')) {
    console.log(JSON.stringify({
      work: resolvedWork,
      owners: Object.keys(adapted.index.owners).length,
      goals: adapted.index.goals.length,
      ambiguities: adapted.index.ambiguities.length,
      gaps: adapted.index.gaps.length,
      outcomeDeliveries: deliveries,
      ...(cached ? { graphCache: { reused: cached.reused, reason: cached.reason } } : {}),
    }));
  } else {
    console.log(
      `indexed ${Object.keys(adapted.index.owners).length} owners, ${adapted.index.goals.length} goals, ${adapted.index.ambiguities.length} ambiguities, ${adapted.index.gaps.length} gaps -> ${resolvedWork}`,
    );
    console.log(`delivered ${deliveries.outcomes} route outcomes in ${deliveries.parts} outcome part(s)`);
    if (cached) console.log(`graph cache ${cached.reused ? 'reused' : 'refreshed'}: ${cached.reason}`);
  }
  return adapted.index;
}

export function cmdPaths(args: string[]): void {
  const graphArg = getOption(args, '--graph');
  const profileName = getOption(args, '--profile');
  const refresh = args.includes('--refresh');
  const from = getOption(args, '--from');
  const to = getOption(args, '--to');
  const requestPath = getOption(args, '--request');
  const goalEffect = getOption(args, '--goal-effect');
  const forbiddenEffects = args.flatMap((arg, index) => arg === '--forbid-effect' && args[index + 1] ? [args[index + 1]] : []);
  const mode = (getOption(args, '--mode') ?? (to ? 'paths' : goalEffect ? 'goal' : 'coverage')) as ProcedurePathMode;
  const workDir = getOption(args, '--work');
  const limitRaw = getOption(args, '--limit');
  const expansionLimitRaw = getOption(args, '--expansion-limit');
  const visitsRaw = getOption(args, '--visits-per-procedure');
  const limit = limitRaw ? Number(limitRaw) : 24;
  const expansionLimit = expansionLimitRaw ? Number(expansionLimitRaw) : 100_000;
  const procedureVisitLimit = visitsRaw ? Number(visitsRaw) : 2;
  if ((!graphArg && !profileName) || (graphArg && profileName) || !from || !workDir || !['paths', 'goal', 'shortest-exit', 'coverage'].includes(mode)) {
    throw new Error('usage: node tools/route.ts paths (--graph <graph.json> | --profile <name> [--refresh]) --from <script-node-id::procedure> [--to <script-node-id::procedure> | --goal-effect <effect-name> | --mode shortest-exit|coverage] [--forbid-effect <effect-name>] [--request <request.json>] --work <work-dir> [--limit N] [--expansion-limit N] [--visits-per-procedure N] [--json]');
  }
  const cached = profileName ? resolveProfileGraph({ repoRoot, profileName, refresh }) : undefined;
  const graphPath = graphArg ? path.resolve(graphArg) : cached!.graphPath;
  const graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
  let request: RouteRequest | undefined;
  if (requestPath) {
    const rawRequest = JSON.parse(fs.readFileSync(path.resolve(requestPath), 'utf8'));
    const issues = validateRequest(rawRequest);
    if (issues.length) throw new Error(`invalid request: ${issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`);
    request = rawRequest as RouteRequest;
  }
  const result = walkProcedurePaths(graph, { from, to, goalEffect, forbiddenEffects, mode, limit, expansionLimit, procedureVisitLimit, start: request?.start });
  const resolvedWork = path.resolve(workDir);
  fs.mkdirSync(resolvedWork, { recursive: true });
  fs.writeFileSync(path.join(resolvedWork, 'paths.json'), `${JSON.stringify(result, null, 2)}\n`);
  if (args.includes('--json')) console.log(JSON.stringify(result));
  else console.log(`paths ${result.status}: ${result.candidates.length} candidate(s), ${result.optionCoverage.reachable}/${result.optionCoverage.totalInGraph} static option call sites reachable -> ${path.join(resolvedWork, 'paths.json')}`);
}

export function cmdGoals(args: string[]): void {
  const workDir = getOption(args, '--work');
  if (!workDir) {
    throw new Error('usage: node tools/route.ts goals --work <work-dir> [--limit <n>] [--json]');
  }
  const limitRaw = getOption(args, '--limit');
  const limit = limitRaw ? Number(limitRaw) : 10;
  if (!Number.isFinite(limit) || limit <= 0) throw new Error(`--limit must be a positive number, got "${limitRaw}"`);

  const index = loadIndex(workDir);
  const slice = index.goals.slice(0, limit);

  if (args.includes('--json')) {
    console.log(JSON.stringify(slice, null, 2));
    return;
  }
  if (slice.length === 0) {
    console.log('no goals indexed');
    return;
  }
  for (const goal of slice) {
    const proven = goal.producers.filter((p) => p.qualifies === 'proven').length;
    console.log(
      `${goal.rank}. [${goal.kind}] ${goal.id}  predicate=${formatPredicate(goal.predicate)}  producers=${goal.producers.length} (proven=${proven})  ev=[${goal.evidenceIds.slice(0, 3).join(',')}]`,
    );
  }
  if (index.goals.length > slice.length) {
    console.log(`... (${index.goals.length - slice.length} more; pass --limit to show more)`);
  }
}

export function cmdSearch(args: string[]): SearchResult {
  const workDir = getOption(args, '--work');
  if (!workDir) {
    throw new Error('usage: node tools/route.ts search --work <work-dir> [--request <request.json>] [--goal <id>] [--top <n>] [--json]');
  }
  const requestPath = getOption(args, '--request');
  const goalId = getOption(args, '--goal');
  const topRaw = getOption(args, '--top');
  const topK = topRaw ? Number(topRaw) : 3;
  if (!Number.isFinite(topK) || topK <= 0) throw new Error(`--top must be a positive number, got "${topRaw}"`);

  let request: RouteRequest | undefined;
  if (requestPath) {
    const rawReq = JSON.parse(fs.readFileSync(path.resolve(requestPath), 'utf8'));
    const reqIssues = validateRequest(rawReq);
    if (reqIssues.length) {
      throw new Error(`invalid request: ${reqIssues.map((i) => `${i.path}: ${i.message}`).join('; ')}`);
    }
    request = rawReq as RouteRequest;
  }

  const index = loadIndex(workDir);
  const result = searchRoutes(index, { request, goalId, topK, mapping: loadRouteMapping(index.source) });

  const resolvedWork = path.resolve(workDir);
  fs.writeFileSync(path.join(resolvedWork, 'search-result.json'), `${JSON.stringify(result, null, 2)}\n`);
  const candDir = path.join(resolvedWork, 'candidates');
  fs.mkdirSync(candDir, { recursive: true });
  for (const cand of result.candidates) {
    fs.writeFileSync(path.join(candDir, `${cand.id.replace(/:/g, '_')}.json`), `${JSON.stringify(cand, null, 2)}\n`);
  }

  if (args.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(
      `search ${result.status} (${result.stopReason}): ${result.candidates.length} candidate(s), ${result.stats.expansions} expansions, ${result.slice.missingProducers.length} missing producer(s)`,
    );
    for (const c of result.candidates) {
      console.log(
        `  ${c.id} [${c.speculative ? 'speculative' : 'supported'}] cost=${c.score.cost} risk=${c.score.irreversibleRisk} unknowns=${c.score.unresolvedCritical} steps=${c.steps.length}`,
      );
    }
  }
  return result;
}

export function cmdExplain(args: string[]): void {
  const workDir = getOption(args, '--work');
  if (!workDir) {
    throw new Error('usage: node tools/route.ts explain --work <work-dir> [--goal <id>] [--candidate <id>] [--expand <id>] [--tokens <n>]');
  }
  const goalId = getOption(args, '--goal');
  const candidateId = getOption(args, '--candidate');
  const expandId = getOption(args, '--expand');
  const tokensRaw = getOption(args, '--tokens');
  const tokenBudget = tokensRaw ? Number(tokensRaw) : 1200;
  if (!Number.isFinite(tokenBudget) || tokenBudget <= 0) {
    throw new Error(`--tokens must be a positive number, got "${tokensRaw}"`);
  }

  const index = loadIndex(workDir);
  const searchPath = path.join(path.resolve(workDir), 'search-result.json');
  const searchResult: SearchResult | undefined =
    (candidateId || (!goalId && fs.existsSync(searchPath))) && fs.existsSync(searchPath)
      ? (JSON.parse(fs.readFileSync(searchPath, 'utf8')) as SearchResult)
      : undefined;

  const result = renderExplanation(index, { goalId, candidateId, expandId, tokenBudget, searchResult });
  if (args.includes('--json')) {
    console.log(JSON.stringify(result.json, null, 2));
  } else {
    process.stdout.write(result.text);
  }
}

export async function cmdAuto(args: string[]): Promise<void> {
  const graphArg = getOption(args, '--graph');
  const workDir = getOption(args, '--work');
  const modPath = getOption(args, '--mod');
  const live = args.includes('--live');
  const requestedProfile = getOption(args, '--profile');
  const refresh = args.includes('--refresh');
  if ((!graphArg && !requestedProfile) || (graphArg && refresh) || !workDir) {
    throw new Error('usage: node tools/route.ts auto (--graph <graph.json> [--mod <mod-dir>] | --profile <name> [--refresh]) --work <work-dir> [--request <request.json>] [--tokens <n>] [--live --session <id>] [--json]');
  }
  const cached = graphArg ? undefined : resolveProfileGraph({ repoRoot, profileName: requestedProfile!, refresh });
  const graphPath = graphArg ? path.resolve(graphArg) : cached!.graphPath;
  const sessionId = getOption(args, '--session');
  if (live && !sessionId) throw new Error('--live requires --session <id>; attach never starts a game. Use f2.ts start explicitly before route auto.');
  if (!live && sessionId) throw new Error('--session is only valid with --live');
  if (live && getOption(args, '--game-dir')) throw new Error('--game-dir cannot select a live route session; use its named --session descriptor');
  const profile = requestedProfile ?? (live ? 'attached-session' : 'offline');
  const requestPath = getOption(args, '--request');
  const findingsFile = getOption(args, '--findings');
  const tokensRaw = getOption(args, '--tokens');
  const tokenBudget = tokensRaw ? Number(tokensRaw) : 1200;

  let request: RouteRequest | undefined;
  if (requestPath) {
    request = JSON.parse(fs.readFileSync(path.resolve(requestPath), 'utf8')) as RouteRequest;
    const issues = validateRequest(request);
    if (issues.length) throw new Error(`invalid request: ${issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`);
  }

  let attached: AttachedRunnerSession | undefined;
  let liveCe: TcpCeSession | undefined;
  if (live) {
    attached = await attachRunnerSession({ sessionId: sessionId!, profile: requestedProfile });
    liveCe = attached.session;
  }

  const startedAt = Date.now();
  const attemptId = live ? `att_${new Date().toISOString().replaceAll(/[-:.TZ]/g, '')}_${randomUUID().slice(0, 8)}` : undefined;
  const resolvedWork = path.resolve(workDir);
  let report: Awaited<ReturnType<typeof runAutoRegression>>['report'] | undefined;
  let autoResult: Awaited<ReturnType<typeof runAutoRegression>> | undefined;
  let failure: unknown;
  try {
    autoResult = await runAutoRegression({
      graphPath,
      graphLabel: cached?.graphLabel,
      modPath: cached ? undefined : modPath,
      workDir,
      profile: attached?.descriptor.profile ?? profile,
      request,
      tokenBudget,
      ...(liveCe ? { ce: liveCe } : {}),
      ...(live ? { skipReplay: true } : {}),
      ...(findingsFile ? { findingsFile: path.resolve(findingsFile) } : {}),
    });
    report = autoResult.report;
  } catch (error) {
    failure = error;
  } finally {
    attached?.detach();
  }

  let records: any[] = [];
  let recordOffsetEnd: number | undefined;
  if (attached) {
    const read = attached.readRecordsSince(attached.recordOffset);
    records = read.records;
    recordOffsetEnd = read.nextOffset;
  }
  if (attemptId && attached) {
    const dir = path.join(resolvedWork, 'attempts');
    fs.mkdirSync(dir, { recursive: true });
    const { origin, assistance } = readSessionOrigin(attached.descriptor.record);
    const liveResult = autoResult?.liveResult;
    const actionIds = [...new Set((liveResult?.proofs ?? []).map((proof) => proof.actionId))];
    const actionDetails = actionIds.map((id) => autoResult!.index.actions.find((action) => action.id === id)).filter(Boolean);
    const targetIds = [...new Set(actionDetails.map((action) => action!.targetSelector))];
    const detailData = {
      actions: actionDetails.map((action) => ({
        action,
        proofs: liveResult?.proofs.filter((proof) => proof.actionId === action!.id) ?? [],
      })),
      targets: targetIds.map((id) => ({ id, owner: autoResult!.index.owners[id], actions: actionDetails.filter((action) => action!.targetSelector === id) })),
      goal: autoResult?.index.goals.find((goal) => goal.id === report?.goalId),
    };
    const attemptEvidenceDetails = attemptEvidence(records, attemptId);
    const attempt = {
      id: attemptId,
      sessionId: attached.descriptor.sessionId,
      profile: attached.descriptor.profile ?? 'unlabeled',
      purpose: 'ai-investigation',
      stateOrigin: origin,
      assistance: assistance.length ? assistance : undefined,
      startedAt: new Date(startedAt).toISOString(),
      elapsedMs: Date.now() - startedAt,
      recordOffsetStart: attached.recordOffset,
      recordOffsetEnd,
      status: report?.status ?? (attached.takenOver ? 'interrupted' : 'failed'),
      goalId: report?.goalId,
      goalPredicate: report?.goalPredicate,
      stopReason: report?.stopReason ?? (failure instanceof Error ? failure.message : String(failure ?? 'unknown')),
      details: { graph: `${attemptId}.details.json`, evidence: `${attemptId}.evidence.json` },
      evidence: attemptEvidenceDetails.map(({ evidenceId, summary }) => ({
        evidenceId,
        ...summary,
      })),
      relaunches: 0,
    };
    const attemptFile = path.join(dir, `${attemptId}.json`);
    fs.writeFileSync(attemptFile, `${JSON.stringify(attempt, null, 2)}\n`);
    fs.writeFileSync(path.join(dir, `${attemptId}.evidence.json`), `${JSON.stringify(attemptEvidenceDetails.map(({ evidenceId, record }) => ({ evidenceId, record })), null, 2)}\n`);
    fs.writeFileSync(path.join(dir, `${attemptId}.details.json`), `${JSON.stringify(detailData, null, 2)}\n`);
    if (attached.takenOver) {
      console.error(`interrupted: manual takeover; session left running. Attempt: ${attemptId}`);
      process.exitCode = 75;
      return;
    }
    if (failure) throw failure;
    if (args.includes('--json')) console.log(JSON.stringify({ ...report, attemptId, attemptPath: attemptFile }, null, 2));
    else {
      const m = report!.metrics;
      console.log(`auto ${report!.status} (session=${attached.descriptor.sessionId}, goal=${report!.goalId}): time=${m.elapsedMs}ms expansions=${m.expansions} probes=${m.probes} repairs=${m.repairs} relaunches=0 attempt=${attemptId}`);
    }
    return;
  }

  if (failure) throw failure;
  if (args.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else {
    const m = report!.metrics;
    console.log(`auto ${report!.status} (profile=${report!.profile}, goal=${report!.goalId}): time=${m.elapsedMs}ms expansions=${m.expansions} probes=${m.probes} repairs=${m.repairs} checkpointReused=${m.checkpointReused} replaySuccess=${m.replaySuccess} dossier=~${m.dossierTokens}/${m.dossierBudget} tokens`);
  }
}

export function cmdExport(args: string[]): void {
  const workDir = getOption(args, '--work');
  const candidateId = getOption(args, '--candidate') ?? 'cand:1';
  const profile = getOption(args, '--profile') ?? 'offline';
  if (!workDir) {
    throw new Error('usage: node tools/route.ts export --work <work-dir> [--candidate <id>] [--profile <name>] [--out <spec.json>]');
  }

  const resolvedWork = path.resolve(workDir);
  const searchPath = path.join(resolvedWork, 'search-result.json');
  const existingReplay = path.join(resolvedWork, 'replay-spec.json');

  if (fs.existsSync(existingReplay) && !getOption(args, '--candidate')) {
    const spec = JSON.parse(fs.readFileSync(existingReplay, 'utf8'));
    console.log(`route spec ready (${spec.steps.length} steps, profile=${profile}): ${existingReplay}`);
    return;
  }
  if (!fs.existsSync(searchPath)) {
    throw new Error(`no search-result.json or replay-spec.json in ${resolvedWork} (run "search" or "auto" first)`);
  }

  const index = loadIndex(resolvedWork);
  const searchRes = JSON.parse(fs.readFileSync(searchPath, 'utf8')) as SearchResult;
  const cand = searchRes.candidates.find((c) => c.id === candidateId);
  if (!cand) throw new Error(`no candidate "${candidateId}" in ${searchPath}`);

  const exportable = cand.steps.map((step) => {
    const action = index.actions.find((a) => a.id === step.actionId);
    const outcome = action?.outcomes.find((o) => o.id === step.outcomeId);
    const scriptListIndex = action?.targetSelector.startsWith('script-index:')
      ? Number(action.targetSelector.slice('script-index:'.length))
      : index.owners[step.targetSelector]?.scriptListIndex;
    return { step, scriptListIndex, dialogueChoices: outcome?.dialogueChoices };
  });

  const spec = exportReplaySpec(`replay-${cand.id}`, exportable);
  const outPath = getOption(args, '--out') ?? path.join(resolvedWork, 'replay-spec.json');
  fs.writeFileSync(path.resolve(outPath), `${JSON.stringify(spec, null, 2)}\n`);
  console.log(`exported route spec (${spec.steps.length} steps, profile=${profile}) -> ${path.resolve(outPath)}`);
}

export function cmdAttempt(args: string[]): void {
  const workDir = getOption(args, '--work');
  const attemptId = getOption(args, '--id');
  if (!workDir || !attemptId || !/^att_[\w-]+$/.test(attemptId)) throw new Error('usage: node tools/route.ts attempt --work <work-dir> --id <attempt-id>');
  const file = path.join(path.resolve(workDir), 'attempts', `${attemptId}.json`);
  if (!fs.existsSync(file)) throw new Error(`attempt not found: ${attemptId}`);
  const attempt = JSON.parse(fs.readFileSync(file, 'utf8'));
  const actionId = getOption(args, '--action');
  const targetId = getOption(args, '--target');
  const goalId = getOption(args, '--goal');
  const evidenceId = getOption(args, '--evidence');
  if ([actionId, targetId, goalId, evidenceId].filter(Boolean).length > 1) throw new Error('choose one of --action, --target, --goal or --evidence');
  if (actionId || targetId || goalId || evidenceId) {
    const detailsPath = path.join(path.dirname(file), attempt.details?.graph ?? `${attemptId}.details.json`);
    const graphDetails = fs.existsSync(detailsPath) ? JSON.parse(fs.readFileSync(detailsPath, 'utf8')) : {};
    let detail: any;
    if (actionId) {
      if (attempt.action?.id === actionId) {
        console.log(JSON.stringify({ attemptId, detail: attempt.action }, null, 2));
        return;
      }
      detail = graphDetails.actions?.find((row: any) => row.action.id === actionId);
    } else if (targetId) {
      detail = graphDetails.targets?.find((row: any) => row.id === targetId);
    } else if (goalId) {
      detail = graphDetails.goal?.id === goalId ? graphDetails.goal : undefined;
    } else {
      const evidencePath = path.join(path.dirname(file), attempt.details?.evidence ?? `${attemptId}.evidence.json`);
      const evidence = fs.existsSync(evidencePath) ? JSON.parse(fs.readFileSync(evidencePath, 'utf8')) : [];
      detail = evidence.find((row: any) => row.evidenceId === evidenceId || row.record?.received?.id === evidenceId);
    }
    if (!detail) throw new Error(`no attempt detail found for the requested ID`);
    console.log(JSON.stringify({ attemptId, detail }, null, 2));
    return;
  }
  process.stdout.write(JSON.stringify(attempt, null, 2) + '\n');
}

export async function cmdInspect(args: string[]): Promise<void> {
  const sessionId = getOption(args, '--session');
  if (!sessionId) throw new Error('usage: node tools/route.ts inspect --session <id> [--profile <name>] [--json]');
  const attached = await attachRunnerSession({ sessionId, profile: getOption(args, '--profile') });
  try {
    const data = await attached.inspect();
    const result = {
      sessionId: attached.descriptor.sessionId,
      profile: attached.descriptor.profile ?? 'unlabeled',
      pid: attached.descriptor.pid,
      status: data.status.status,
      screen: data.status.screen,
      heartbeatAgeMs: data.status.heartbeatAgeMs,
      map: data.observation.map,
      player: data.observation.player,
      liveMenu: {
        menuGeneration: data.actions.menuGeneration,
        speakerId: data.actions.speakerId,
        scriptName: data.actions.scriptName,
        options: data.actions.dialogOptions.map((option: any) => ({
          id: option.id,
          text: option.text,
          procedureName: option.procedureName,
          procedureIndex: option.procedureIndex,
          messageListId: option.messageListId,
          messageId: option.messageId,
        })),
      },
      targetEnumeration: {
        complete: data.actions.targetsComplete,
        count: data.actions.targetCount ?? data.actions.targets.length,
        limit: data.actions.targetLimit,
        returned: data.actions.targets.length,
      },
      targets: data.actions.targets.slice(0, 40).map((target: any) => ({
        id: target.id, pid: target.pid, sid: target.sid,
        name: target.name, to: target.to, kind: target.kind, tile: target.tile, steps: target.steps, at: target.at,
      })),
      nearbyObjects: (data.observation.objects ?? []).slice(0, 40).map((target: any) => ({
        name: target.name, to: target.to, kind: target.kind, tile: target.tile, at: target.at,
      })),
      targetCount: data.actions.targetCount ?? data.actions.targets.length,
    };
    if (args.includes('--json')) console.log(JSON.stringify(result, null, 2));
    else console.log(`session ${result.sessionId} (${result.profile}) ${result.status}, screen=${result.screen}, map=${result.map ?? 'unknown'}, targets=${result.targetCount}`);
  } finally { attached.detach(); }
}

export async function cmdAct(args: string[]): Promise<void> {
  const sessionId = getOption(args, '--session');
  const workDir = getOption(args, '--work');
  const verb = getOption(args, '--verb');
  const targetSelector = getOption(args, '--target');
  const profile = getOption(args, '--profile');
  if (!sessionId || !workDir || !verb) throw new Error('usage: node tools/route.ts act --session <id> --verb <verb> --work <work-dir> [--profile <name>] [--target <name|exit:destination|tile:N|id:N|pid:N|sid:N>] [--option N|--code N]');
  if (targetSelector && (getOption(args, '--option') || getOption(args, '--code'))) throw new Error('target actions do not accept --option or --code');
  if (getOption(args, '--option') && getOption(args, '--code')) throw new Error('choose either --option or --code');
  const option = getOption(args, '--option');
  const code = getOption(args, '--code');
  if ([option, code].some((value) => value !== undefined && !Number.isInteger(Number(value)))) throw new Error('--option and --code must be integers');
  if (verb === 'dialog_option' && (option === undefined || Number(option) < 1)) throw new Error('dialog_option requires a positive --option number from the current live menu');
  const attached = await attachRunnerSession({ sessionId, profile });
  const startedAt = Date.now();
  const attemptId = `att_${new Date().toISOString().replaceAll(/[-:.TZ]/g, '')}_${randomUUID().slice(0, 8)}`;
  const initialOffset = attached.recordOffset;
  let actionResult: any;
  let revisionBefore: number | undefined;
  let readback: any;
  let failure: unknown;
  let initialWorld: any;
  let dialogueActionToken: string | undefined;
  let dialogueExpectedHandler: string | undefined;
  try {
    initialWorld = await attached.inspect();
    if (!initialWorld.actions.ok) throw new Error(`cannot inspect named session before action (screen=${initialWorld.actions.screen})`);
    revisionBefore = initialWorld.actions.revision;
    if (targetSelector) {
      actionResult = await attached.clickTarget(targetSelector, initialWorld);
    } else if (verb === 'dialog_option') {
      dialogueActionToken = `route-act-${process.pid}-${Date.now()}-${randomUUID().slice(0, 8)}`;
      const binding = bindLiveDialogueAction(Number(option), initialWorld.actions, dialogueActionToken);
      dialogueExpectedHandler = binding.payload?.expectedHandler;
      actionResult = binding.payload
        ? await attached.session.performAction({ verb, ...binding.payload })
        : { ok: false, refused: true, reason: binding.reason, revision: initialWorld.actions.revision };
    } else {
      actionResult = await attached.session.performAction({
        verb,
        ...(option === undefined ? {} : { option: Number(option) }),
        ...(code === undefined ? {} : { code: Number(code) }),
        expectedRevision: initialWorld.actions.revision,
      });
    }
    readback = await attached.inspect();
    if (dialogueActionToken && actionResult?.accepted) {
      const deadline = Date.now() + 5000;
      while (readback.actions.lastDialogChoiceToken !== dialogueActionToken && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        readback = await attached.inspect();
      }
      const dispatchConfirmed = readback.actions.lastDialogChoiceToken === dialogueActionToken
        && readback.actions.lastDialogChoiceStatus === 'invoked'
        && readback.actions.lastInvokedHandler === dialogueExpectedHandler;
      if (!dispatchConfirmed) {
        actionResult = {
          ...actionResult,
          ok: false,
          refused: true,
          reason: readback.actions.lastDialogChoiceToken === dialogueActionToken
            ? readback.actions.lastDialogChoiceReason ?? 'CE did not confirm the requested handler invocation'
            : 'CE accepted the dialogue choice but did not confirm dispatch before timeout',
        };
      } else {
        actionResult = {
          ...actionResult,
          dispatchConfirmed: true,
          invokedHandler: readback.actions.lastInvokedHandler,
          menuGenerationAfter: readback.actions.menuGeneration,
        };
      }
    }
  } catch (error) { failure = error; }
  const records = attached.readRecordsSince(initialOffset);
  const { origin, assistance } = readSessionOrigin(attached.descriptor.record);
  const attemptEvidenceDetails = attemptEvidence(records.records, attemptId);
  const stateChanged = Boolean(readback && initialWorld && (
    initialWorld.observation.map !== readback.observation.map ||
    initialWorld.observation.player?.tile !== readback.observation.player?.tile ||
    initialWorld.observation.screen !== readback.observation.screen ||
    initialWorld.actions.menuGeneration !== readback.actions.menuGeneration ||
    actionResult?.dispatchConfirmed === true
  ));
  const actionAccepted = targetSelector
    ? actionResult?.result?.type === 'action-done'
    : actionResult?.accepted === true || actionResult?.ok === true;
  const storedActionResult = targetSelector ? {
    target: actionResult?.target,
    result: actionResult?.result,
    events: (actionResult?.feed ?? []).filter((message: any) => message.type === 'event').map((message: any) => ({
      name: message.name, id: message.id, from: message.from, to: message.to,
    })),
  } : actionResult;
  const attempt = {
    id: attemptId,
    sessionId: attached.descriptor.sessionId,
    profile: attached.descriptor.profile ?? 'unlabeled',
    purpose: 'ai-investigation',
    stateOrigin: origin,
    assistance: assistance.length ? assistance : undefined,
    startedAt: new Date(startedAt).toISOString(),
    elapsedMs: Date.now() - startedAt,
    recordOffsetStart: initialOffset,
    recordOffsetEnd: records.nextOffset,
    action: { id: `${attemptId}:action:1`, verb, targetSelector, option: option === undefined ? undefined : Number(option), code: code === undefined ? undefined : Number(code), revisionBefore, revisionAfter: actionResult?.revisionAfter ?? actionResult?.revision, result: storedActionResult },
    readback: readback ? {
      status: readback.status.status, screen: readback.status.screen,
      map: readback.observation.map, player: readback.observation.player,
      liveMenu: {
        menuGenerationBefore: initialWorld?.actions.menuGeneration,
        menuGenerationAfter: readback.actions.menuGeneration,
        speakerId: readback.actions.speakerId,
        scriptName: readback.actions.scriptName,
        lastChoiceToken: readback.actions.lastDialogChoiceToken,
        lastChoiceStatus: readback.actions.lastDialogChoiceStatus,
        lastInvokedHandler: readback.actions.lastInvokedHandler,
      },
      changes: {
        screen: initialWorld?.observation.screen !== readback.observation.screen,
        map: initialWorld?.observation.map !== readback.observation.map,
        tile: initialWorld?.observation.player?.tile !== readback.observation.player?.tile,
        menu: initialWorld?.actions.menuGeneration !== readback.actions.menuGeneration,
        handlerInvoked: actionResult?.dispatchConfirmed === true,
      },
    } : undefined,
    status: attached.takenOver ? 'interrupted' : failure ? 'failed' : !actionAccepted ? 'refused' : stateChanged ? 'observed' : 'accepted-no-visible-delta',
    stopReason: failure instanceof Error ? failure.message : undefined,
    details: { evidence: `${attemptId}.evidence.json` },
    evidence: attemptEvidenceDetails.map(({ evidenceId, summary }) => ({ evidenceId, ...summary })),
    relaunches: 0,
  };
  attached.detach();
  const dir = path.join(path.resolve(workDir), 'attempts');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${attemptId}.json`), `${JSON.stringify(attempt, null, 2)}\n`);
  fs.writeFileSync(path.join(dir, `${attemptId}.evidence.json`), `${JSON.stringify(attemptEvidenceDetails.map(({ evidenceId, record }) => ({ evidenceId, record })), null, 2)}\n`);
  if (attached.takenOver) {
    console.error(`interrupted: manual takeover; session left running. Attempt: ${attemptId}`);
    process.exitCode = 75;
    return;
  }
  if (failure) throw failure;
  console.log(JSON.stringify(attempt, null, 2));
}

export async function runCli(argv: string[]): Promise<void> {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === '-h') {
    console.log([
      'usage: node tools/route.ts <command> [options]',
      '  index   --graph <graph.json> [--mod <mod-dir>] | --profile <name> [--refresh] --work <work-dir> [--lang <lang>] [--request <request.json>]',
      '  paths   --graph <graph.json> | --profile <name> [--refresh] --from <script-node-id::procedure> [--to <script-node-id::procedure> | --goal-effect <effect-name> | --mode shortest-exit|coverage] [--forbid-effect <effect-name>] [--request <request.json>] --work <work-dir> [--limit N] [--visits-per-procedure N] [--json]',
      '  goals   --work <work-dir> [--limit <n>] [--json]',
      '  search  --work <work-dir> [--request <request.json>] [--goal <id>] [--top <n>] [--json]',
      '  survey  --work <work-dir> [--request <request.json>] [--goals all|id,id] [--search-goals all|id,id | --graph-only] [--expansions N] [--max-seconds 300] [--stall-seconds 60] [--top N] [--out <dir>]',
      '  explain --work <work-dir> [--goal <id>] [--candidate <id>] [--expand <id>] [--tokens <n>]',
      '  auto    --graph <graph.json> [--mod <mod-dir>] | --profile <name> [--refresh] --work <work-dir> [--request <request.json>] [--json]',
      '  auto    ... --live --session <id> [--profile <name>]  attach and run one attempt; never launches or resets',
      '  inspect --session <id> [--profile <name>] [--json]  read status, targets and live dialogue options/handlers',
      '  act     --session <id> --verb <verb> --work <work-dir> [--target <name|tile:N>] [--option N|--code N]  act and read back',
      '  export  --work <work-dir> [--candidate <id>] [--profile <name>] [--out <spec.json>]',
      '  attempt --work <work-dir> --id <attempt-id> [--action <id>|--target <id>|--goal <id>|--evidence <id>]',
    ].join('\n'));
    return;
  }
  if (command === 'index') cmdIndex(rest);
  else if (command === 'paths') cmdPaths(rest);
  else if (command === 'goals') cmdGoals(rest);
  else if (command === 'search') cmdSearch(rest);
  else if (command === 'survey') await runGoalSurveySupervised(rest);
  else if (command === 'explain') cmdExplain(rest);
  else if (command === 'auto') await cmdAuto(rest);
  else if (command === 'export') cmdExport(rest);
  else if (command === 'attempt') cmdAttempt(rest);
  else if (command === 'inspect') await cmdInspect(rest);
  else if (command === 'act') await cmdAct(rest);
  else if (command === 'replay') throw new Error('"replay" was a route-spec export alias; use "export". Live route execution is "auto --live --session <id>".');
  else throw new Error(`unknown command "${command}" (expected: index, goals, search, survey, explain, auto, replay)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli(process.argv.slice(2)).catch((error: any) => {
    console.error(error?.message ?? String(error));
    process.exit(1);
  });
}
