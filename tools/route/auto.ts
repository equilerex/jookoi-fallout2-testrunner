// Phase 8: Unattended end-to-end route discovery, execution, verification, replay and reporting.

import fs from 'node:fs';
import path from 'node:path';
import { addFinding, describeSource } from '../findings.ts';
import { adaptGraph } from './adapter.ts';
import type { CeSession } from './ce-control.ts';
import { estimateTokens, renderExplanation } from './explain.ts';
import { runLiveLoop, type LiveRunResult } from './loop.ts';
import { indexObjectives } from './objectives.ts';
import { writeWorkspaceIndex } from './deliveries.ts';
import { formatPredicate } from './predicate.ts';
import {
  ROUTE_SCHEMA_VERSION,
  validateRequest,
  type RouteRequest,
  type WorkspaceIndex,
} from './schema.ts';
import { searchRoutes } from './search.ts';
import { buildRouteMapping } from './mapping.ts';

export interface RegressionReport {
  version: typeof ROUTE_SCHEMA_VERSION;
  status: LiveRunResult['status'] | 'offline-candidate';
  profile: string;
  goalId: string;
  goalPredicate: string;
  metrics: {
    elapsedMs: number;
    expansions: number;
    probes: number;
    repairs: number;
    checkpointReused: boolean;
    replaySuccess: boolean;
    dossierTokens: number;
    dossierBudget: number;
  };
  replaySpecPath?: string;
  dossierPath: string;
  stopReason: string;
}

export interface AutoRunOptions {
  graphPath: string;
  graphLabel?: string;
  modPath?: string;
  workDir: string;
  profile?: string;
  language?: string;
  request?: RouteRequest;
  ce?: CeSession;
  checkpointReused?: boolean;
  tokenBudget?: number;
  findingsFile?: string;
  skipReplay?: boolean;
}

export function recordIndexAndRunFindings(
  index: WorkspaceIndex,
  findingsFile: string,
  options: { modPath?: string; profile?: string; sessionId: string; liveResult?: LiveRunResult },
): string[] {
  const source = describeSource(
    options.modPath ?? index.source.modPath ?? index.source.project ?? index.source.graphPath,
    [options.profile ? `profile:${options.profile}` : '', `graph:${index.source.graphHash}`].filter(Boolean).join(' | '),
  );
  const recorded: string[] = [];

  for (const amb of index.ambiguities) {
    recorded.push(
      addFinding(
        {
          message: `Route static ambiguity (${amb.kind}): ${amb.detail}`,
          map: 'static-index',
          steps: [`index graph=${index.source.graphPath}`],
          session: options.sessionId,
          source,
        },
        findingsFile,
      ),
    );
  }
  for (const gap of index.gaps) {
    if (gap.status === 'absent' && gap.domain === 'dialog-msg') {
      recorded.push(
        addFinding(
          {
            message: `Route static gap (${gap.domain}): ${gap.detail}`,
            map: 'static-index',
            steps: [`index graph=${index.source.graphPath}`],
            session: options.sessionId,
            source,
          },
          findingsFile,
        ),
      );
    }
  }
  for (const div of options.liveResult?.divergences ?? []) {
    recorded.push(
      addFinding(
        {
          message: `Route divergence (${div.kind}): ${div.detail}`,
          map: options.liveResult?.goalId ?? 'live-route',
          steps: [`action ${div.actionId} (${div.outcomeId})`],
          session: options.sessionId,
          source,
        },
        findingsFile,
      ),
    );
  }
  return recorded;
}

export async function runAutoRegression(options: AutoRunOptions): Promise<{
  index: WorkspaceIndex;
  liveResult?: LiveRunResult;
  report: RegressionReport;
}> {
  const startedAt = Date.now();
  const tokenBudget = options.tokenBudget ?? 1200;
  const profile = options.profile ?? 'offline';
  const workDir = path.resolve(options.workDir);
  fs.mkdirSync(workDir, { recursive: true });

  if (options.request) {
    const reqIssues = validateRequest(options.request);
    if (reqIssues.length) {
      throw new Error(`invalid request: ${reqIssues.map((i) => `${i.path}: ${i.message}`).join('; ')}`);
    }
  }

  const rawGraph = JSON.parse(fs.readFileSync(path.resolve(options.graphPath), 'utf8'));
  const adapted = adaptGraph(rawGraph, {
    graphPath: options.graphPath,
    graphLabel: options.graphLabel,
    modPath: options.modPath,
    language: options.language ?? 'english',
  });
  indexObjectives(adapted, { request: options.request });

  writeWorkspaceIndex(workDir, adapted.index);
  fs.writeFileSync(path.join(workDir, 'goals.json'), `${JSON.stringify(adapted.index.goals, null, 2)}\n`);

  const dossierPath = path.join(workDir, 'dossier.json');

  // If no live CE session is provided, run offline search + JSON dossier generation cleanly.
  if (!options.ce) {
    const searchRes = searchRoutes(adapted.index, { request: options.request, topK: 3, mapping: buildRouteMapping(rawGraph, adapted.index.source.graphHash) });
    fs.writeFileSync(path.join(workDir, 'search-result.json'), `${JSON.stringify(searchRes, null, 2)}\n`);
    const dossier = renderExplanation(adapted.index, { searchResult: searchRes, tokenBudget });
    fs.writeFileSync(dossierPath, `${JSON.stringify(dossier.json, null, 2)}\n`);

    const report: RegressionReport = {
      version: ROUTE_SCHEMA_VERSION,
      status: searchRes.candidates.length > 0 ? 'offline-candidate' : searchRes.status === 'budget-exhausted' ? 'budget-exhausted' : 'blocked',
      profile,
      goalId: searchRes.goalId,
      goalPredicate: formatPredicate(searchRes.goalPredicate),
      metrics: {
        elapsedMs: Date.now() - startedAt,
        expansions: searchRes.stats.expansions,
        probes: 0,
        repairs: 0,
        checkpointReused: Boolean(options.checkpointReused),
        replaySuccess: false,
        dossierTokens: estimateTokens(dossier.text),
        dossierBudget: tokenBudget,
      },
      dossierPath,
      stopReason: searchRes.stopReason,
    };
    fs.writeFileSync(path.join(workDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
    if (options.findingsFile) {
      recordIndexAndRunFindings(adapted.index, options.findingsFile, {
        modPath: options.modPath,
        profile,
        sessionId: `route-auto-${adapted.index.source.graphHash}`,
      });
    }
    return { index: adapted.index, report };
  }

  // Live unattended loop: discover finish -> execute -> verify -> repair -> replay from clean start.
  const liveResult = await runLiveLoop(adapted.index, options.ce, {
    request: options.request,
    skipReplay: options.skipReplay,
  });

  fs.writeFileSync(path.join(workDir, 'run-result.json'), `${JSON.stringify(liveResult, null, 2)}\n`);

  let replaySpecPath: string | undefined;
  if (liveResult.replaySpec) {
    replaySpecPath = path.join(workDir, 'replay-spec.json');
    fs.writeFileSync(replaySpecPath, `${JSON.stringify(liveResult.replaySpec, null, 2)}\n`);
  }

  const dossier = renderExplanation(adapted.index, { goalId: liveResult.goalId, tokenBudget });
  fs.writeFileSync(dossierPath, `${JSON.stringify(dossier.json, null, 2)}\n`);

  const report: RegressionReport = {
    version: ROUTE_SCHEMA_VERSION,
    status: liveResult.status,
    profile,
    goalId: liveResult.goalId,
    goalPredicate: formatPredicate(liveResult.goalPredicate),
    metrics: {
      elapsedMs: Date.now() - startedAt,
      expansions: liveResult.stats.expansions,
      probes: liveResult.probes.length,
      repairs: liveResult.repairs,
      checkpointReused: Boolean(options.checkpointReused),
      replaySuccess: liveResult.status === 'replayed',
      dossierTokens: dossier.estimatedTokens,
      dossierBudget: tokenBudget,
    },
    ...(replaySpecPath ? { replaySpecPath } : {}),
    dossierPath,
    stopReason: liveResult.stopReason,
  };

  fs.writeFileSync(path.join(workDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  if (options.findingsFile) {
    recordIndexAndRunFindings(adapted.index, options.findingsFile, {
      modPath: options.modPath,
      profile,
      sessionId: `route-auto-${adapted.index.source.graphHash}`,
      liveResult,
    });
  }
  return { index: adapted.index, liveResult, report };
}
