// Thin CLI adapter for automated route discovery and replay.
// Phase 1 commands:
//   node tools/route.ts index   --graph <graph.json> [--mod <mod-dir>] --work <work-dir> [--lang <lang>] [--request <request.json>]
//   node tools/route.ts goals   --work <work-dir> [--limit <n>] [--json]
//   node tools/route.ts explain --work <work-dir> [--goal <id>] [--expand <id>] [--tokens <n>]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { adaptGraph } from './route/adapter.ts';
import { recordIndexAndRunFindings, runAutoRegression } from './route/auto.ts';
import { launchLiveCeSession, type TcpCeSession } from './route/ce-control.ts';
import { renderExplanation } from './route/explain.ts';
import { indexObjectives } from './route/objectives.ts';
import { formatPredicate } from './route/predicate.ts';
import { exportReplaySpec } from './route/proof.ts';
import { searchRoutes } from './route/search.ts';
import {
  validateRequest,
  validateWorkspaceIndex,
  type RouteRequest,
  type SearchResult,
  type WorkspaceIndex,
} from './route/schema.ts';

function getOption(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx < 0 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function loadIndex(workDir: string): WorkspaceIndex {
  const indexPath = path.join(path.resolve(workDir), 'index.json');
  if (!fs.existsSync(indexPath)) {
    throw new Error(`workspace index not found: ${indexPath} (run "index" first)`);
  }
  const raw = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  const issues = validateWorkspaceIndex(raw);
  if (issues.length) {
    throw new Error(`invalid workspace index: ${issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`);
  }
  return raw as WorkspaceIndex;
}

export function cmdIndex(args: string[]): WorkspaceIndex {
  const graphPath = getOption(args, '--graph');
  const workDir = getOption(args, '--work');
  const modPath = getOption(args, '--mod');
  const language = getOption(args, '--lang') ?? 'english';
  const requestPath = getOption(args, '--request');
  const findingsFile = getOption(args, '--findings');

  if (!graphPath || !workDir) {
    throw new Error('usage: node tools/route.ts index --graph <graph.json> [--mod <mod-dir>] --work <work-dir> [--lang <lang>] [--request <request.json>]');
  }

  const rawGraph = JSON.parse(fs.readFileSync(path.resolve(graphPath), 'utf8'));
  let request: RouteRequest | undefined;
  if (requestPath) {
    const rawReq = JSON.parse(fs.readFileSync(path.resolve(requestPath), 'utf8'));
    const reqIssues = validateRequest(rawReq);
    if (reqIssues.length) {
      throw new Error(`invalid request: ${reqIssues.map((i) => `${i.path}: ${i.message}`).join('; ')}`);
    }
    request = rawReq as RouteRequest;
  }

  const adapted = adaptGraph(rawGraph, { graphPath, modPath, language });
  indexObjectives(adapted, { request });

  const resolvedWork = path.resolve(workDir);
  fs.mkdirSync(resolvedWork, { recursive: true });
  fs.writeFileSync(path.join(resolvedWork, 'index.json'), `${JSON.stringify(adapted.index, null, 2)}\n`);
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
    }));
  } else {
    console.log(
      `indexed ${Object.keys(adapted.index.owners).length} owners, ${adapted.index.goals.length} goals, ${adapted.index.ambiguities.length} ambiguities, ${adapted.index.gaps.length} gaps -> ${resolvedWork}`,
    );
  }
  return adapted.index;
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
  const result = searchRoutes(index, { request, goalId, topK });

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
  const graphPath = getOption(args, '--graph');
  const workDir = getOption(args, '--work');
  if (!graphPath || !workDir) {
    throw new Error('usage: node tools/route.ts auto --graph <graph.json> [--mod <mod-dir>] [--profile <name>] --work <work-dir> [--request <request.json>] [--tokens <n>] [--json]');
  }
  const modPath = getOption(args, '--mod');
  const gameDir = getOption(args, '--game-dir') ?? modPath;
  const live = args.includes('--live');
  const profile = getOption(args, '--profile') ?? (live ? 'live' : 'offline');
  const requestPath = getOption(args, '--request');
  const findingsFile = getOption(args, '--findings');
  const tokensRaw = getOption(args, '--tokens');
  const tokenBudget = tokensRaw ? Number(tokensRaw) : 1200;

  let request: RouteRequest | undefined;
  if (requestPath) {
    request = JSON.parse(fs.readFileSync(path.resolve(requestPath), 'utf8')) as RouteRequest;
  }

  let liveCe: TcpCeSession | undefined;
  if (live) {
    if (!gameDir) throw new Error('--live requires --game-dir <dir> or --mod <dir>');
    const windowMode = getOption(args, '--window') === 'hidden' ? 'hidden' : 'shown';
    liveCe = await launchLiveCeSession({ gameDir, windowMode });
  }

  try {
    const { report } = await runAutoRegression({
      graphPath,
      modPath,
      workDir,
      profile,
      request,
      tokenBudget,
      ...(liveCe ? { ce: liveCe } : {}),
      ...(findingsFile ? { findingsFile: path.resolve(findingsFile) } : {}),
    });

    if (args.includes('--json')) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      const m = report.metrics;
      console.log(
        `auto ${report.status} (profile=${report.profile}, goal=${report.goalId}): time=${m.elapsedMs}ms expansions=${m.expansions} probes=${m.probes} repairs=${m.repairs} checkpointReused=${m.checkpointReused} replaySuccess=${m.replaySuccess} dossier=~${m.dossierTokens}/${m.dossierBudget} tokens`,
      );
    }
  } finally {
    await liveCe?.close();
  }
}

export function cmdReplay(args: string[]): void {
  const workDir = getOption(args, '--work');
  const candidateId = getOption(args, '--candidate') ?? 'cand:1';
  const profile = getOption(args, '--profile') ?? 'offline';
  if (!workDir) {
    throw new Error('usage: node tools/route.ts replay --work <work-dir> [--candidate <id>] [--profile <name>] [--out <spec.json>]');
  }

  const resolvedWork = path.resolve(workDir);
  const searchPath = path.join(resolvedWork, 'search-result.json');
  const existingReplay = path.join(resolvedWork, 'replay-spec.json');

  if (fs.existsSync(existingReplay) && !getOption(args, '--candidate')) {
    const spec = JSON.parse(fs.readFileSync(existingReplay, 'utf8'));
    console.log(`replay spec ready (${spec.steps.length} steps, profile=${profile}): ${existingReplay}`);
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
  console.log(`exported replay spec (${spec.steps.length} steps, profile=${profile}) -> ${path.resolve(outPath)}`);
}

export async function runCli(argv: string[]): Promise<void> {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === '-h') {
    console.log([
      'usage: node tools/route.ts <command> [options]',
      '  index   --graph <graph.json> [--mod <mod-dir>] --work <work-dir> [--lang <lang>] [--request <request.json>]',
      '  goals   --work <work-dir> [--limit <n>] [--json]',
      '  search  --work <work-dir> [--request <request.json>] [--goal <id>] [--top <n>] [--json]',
      '  explain --work <work-dir> [--goal <id>] [--candidate <id>] [--expand <id>] [--tokens <n>]',
      '  auto    --graph <graph.json> [--mod <mod-dir>] [--profile <name>] --work <work-dir> [--request <request.json>] [--json]',
      '  replay  --work <work-dir> [--candidate <id>] [--profile <name>] [--out <spec.json>]',
    ].join('\n'));
    return;
  }
  if (command === 'index') cmdIndex(rest);
  else if (command === 'goals') cmdGoals(rest);
  else if (command === 'search') cmdSearch(rest);
  else if (command === 'explain') cmdExplain(rest);
  else if (command === 'auto') await cmdAuto(rest);
  else if (command === 'replay') cmdReplay(rest);
  else throw new Error(`unknown command "${command}" (expected: index, goals, search, explain, auto, replay)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli(process.argv.slice(2)).catch((error: any) => {
    console.error(error?.message ?? String(error));
    process.exit(1);
  });
}
