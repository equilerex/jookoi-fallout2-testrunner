// Phase 3: Live observe-execute-repair-replay loop using CE protocol v2.

import type { Spec } from '../spec.ts';
import type { CeCapabilities, CeReadResult, CeSession, ExecutableAction } from './ce-control.ts';
import { evaluatePredicate, fromJsonPredicate } from './predicate.ts';
import {
  exportReplaySpec,
  verifyExecutionProof,
  type DivergenceRecord,
  type ExportableStepInfo,
  type ProofRecord,
} from './proof.ts';
import {
  ROUTE_SCHEMA_VERSION,
  type ActionRecord,
  type OutcomeRecord,
  type PlannedActionStep,
  type PredicateExpr,
  type RouteRequest,
  type WorkspaceIndex,
} from './schema.ts';
import { buildInitialState, extractPredicateFacts, searchRoutes } from './search.ts';

export type LiveRunStatus =
  | 'replayed'
  | 'verified-once'
  | 'needs-observation'
  | 'blocked'
  | 'budget-exhausted'
  | 'failed';

export interface ProbeRecord {
  factKey: string;
  status: CeReadResult['status'];
  value?: number | string | boolean;
  revision: number;
  detail?: string;
}

export interface LiveRunResult {
  version: typeof ROUTE_SCHEMA_VERSION;
  status: LiveRunStatus;
  goalId: string;
  goalPredicate: PredicateExpr;
  capabilities: CeCapabilities;
  probes: ProbeRecord[];
  proofs: ProofRecord[];
  divergences: DivergenceRecord[];
  repairs: number;
  replaySpec?: Spec;
  replayProofs: ProofRecord[];
  stats: {
    expansions: number;
    elapsedMs: number;
  };
  stopReason: string;
}

export interface LiveLoopOptions {
  request?: RouteRequest;
  goalId?: string;
  maxRepairs?: number;
  maxProbes?: number;
  maxLiveReplans?: number;
  maxElapsedMs?: number;
  skipReplay?: boolean;
}

function extractFactKeysFromAssumptions(assumptions: string[]): string[] {
  const keys = new Set<string>();
  for (const text of assumptions) {
    const m = /^unknown\s+([a-z]+:[^\s,;)]+)/.exec(text.trim());
    if (m) keys.add(m[1]);
  }
  return [...keys];
}

function findActionOutcome(
  index: WorkspaceIndex,
  actionId: string,
  outcomeId: string,
): { action?: ActionRecord; outcome?: OutcomeRecord } {
  const action = index.actions.find((a) => a.id === actionId);
  const outcome = action?.outcomes.find((o) => o.id === outcomeId);
  return { action, outcome };
}

function scriptIndexForAction(index: WorkspaceIndex, action?: ActionRecord): number | undefined {
  if (!action) return undefined;
  if (action.targetSelector.startsWith('script-index:')) {
    const n = Number(action.targetSelector.slice('script-index:'.length));
    return Number.isFinite(n) ? n : undefined;
  }
  return index.owners[action.targetSelector]?.scriptListIndex;
}

function safeNeutralExitForMenu(
  index: WorkspaceIndex,
  menu: Awaited<ReturnType<NonNullable<CeSession['listActions']>>> | undefined,
): { ownerId: string; scriptListIndex?: number; option: NonNullable<typeof menu>['dialogOptions'][number] } | undefined {
  if (!menu || menu.screen !== 'dialog' || !menu.scriptName) return undefined;
  const liveScript = normalizedScriptName(menu.scriptName);
  const owner = Object.values(index.owners).find((candidate) =>
    candidate.kind === 'script' && normalizedScriptName(candidate.label) === liveScript,
  );
  if (!owner?.safeNeutralExitOptions?.length) return undefined;
  for (const option of menu.dialogOptions ?? []) {
    const matches = owner.safeNeutralExitOptions.filter((safe) =>
      safe.handler === option.procedureName
      && safe.messageListId === option.messageListId
      && safe.messageId === option.messageId,
    );
    if (matches.length === 1) return { ownerId: owner.id, scriptListIndex: owner.scriptListIndex, option };
  }
  return undefined;
}

function progressiveThresholdRequest(
  request: RouteRequest | undefined,
  state: Record<string, number | string | boolean>,
): RouteRequest | undefined {
  const goal = request?.goal;
  if (!goal || typeof goal !== 'object') return undefined;
  const threshold = 'gte' in goal
    ? Number(goal.gte[1])
    : 'gt' in goal ? Number(goal.gt[1]) + 1 : Number.NaN;
  const factKey = 'gte' in goal ? goal.gte[0] : 'gt' in goal ? goal.gt[0] : undefined;
  const current = factKey ? state[factKey] : undefined;
  const nextThreshold = threshold - 1;
  if (!factKey || !Number.isFinite(threshold) || typeof current !== 'number' || current >= nextThreshold) return undefined;
  return {
    ...(request ?? { version: ROUTE_SCHEMA_VERSION }),
    goal: { gte: [factKey, nextThreshold] },
  };
}

function goalProducerOwners(index: WorkspaceIndex, factKeys: string[]): Set<string> {
  const owners = new Set<string>();
  for (const action of index.actions) {
    if (!action.outcomes.some((outcome) => outcome.changes.some((change) => factKeys.includes(change.factKey)))) continue;
    for (const dependency of action.dependencies) {
      if (index.owners[dependency]?.kind === 'script') owners.add(dependency);
    }
  }
  return owners;
}

function visibleGoalProducerTarget(
  index: WorkspaceIndex,
  factKeys: string[],
  menu: Awaited<ReturnType<NonNullable<CeSession['listActions']>>>,
): { action: ActionRecord; target: NonNullable<typeof menu.targets>[number] } | undefined {
  if (menu.screen !== 'field') return undefined;
  const producerOwners = goalProducerOwners(index, factKeys);
  const matches = index.actions.flatMap((action) => {
    if (action.verb !== 'talk') return [];
    const ownerId = action.dependencies.find((id) => producerOwners.has(id));
    if (!ownerId) return [];
    const scriptIndex = scriptIndexForAction(index, action);
    const targets = menu.targets.filter((target) => scriptIndex !== undefined && target.sid === scriptIndex);
    return targets.map((target) => ({ action, target }));
  });
  return matches.length === 1 ? matches[0] : undefined;
}

function normalizedScriptName(value: string): string {
  return value.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '').toLowerCase() ?? '';
}

export function indexForLiveDialogueMenu(index: WorkspaceIndex, menu: Awaited<ReturnType<NonNullable<CeSession['listActions']>>>): WorkspaceIndex {
  if (menu.screen !== 'dialog' || !menu.scriptName) return index;
  const liveHandlers = new Set((menu.dialogOptions ?? []).map((option) => option.procedureName).filter((name): name is string => Boolean(name)));
  const liveScript = normalizedScriptName(menu.scriptName);
  const actions = index.actions.map((action) => {
    const sourceId = action.dependencies.find((id) => index.owners[id]?.kind === 'script');
    const owner = sourceId ? index.owners[sourceId] : undefined;
    if (!owner || normalizedScriptName(owner.label) !== liveScript) return { ...action, outcomes: [] };
    return {
      ...action,
      outcomes: action.outcomes.flatMap((outcome) => {
        const choices = outcome.dialogueChoices ?? [];
        const liveChoiceIndex = choices.findIndex((choice) => Boolean(choice.handler && liveHandlers.has(choice.handler)));
        if (liveChoiceIndex < 0) return [];
        const downstreamChoices = choices.slice(liveChoiceIndex + 1);
        const hasSegmentGuards = downstreamChoices.every((choice) => choice.guard !== undefined)
          && outcome.postChoiceGuard !== undefined;
        const downstreamGuards = hasSegmentGuards
          ? [...downstreamChoices.map((choice) => choice.guard!), outcome.postChoiceGuard!]
          : [outcome.guard];
        // The menu itself proves that execution reached this handler. Earlier path
        // guards describe how the prior conversation reached it. Drop only that
        // prefix; preserve guards on remaining choices and the terminal effect.
        // Each remaining choice is also rebound against a fresh menu at dispatch.
        return [{
          ...outcome,
          guard: downstreamGuards.length === 1
            ? downstreamGuards[0]
            : { kind: 'all', items: downstreamGuards } as PredicateExpr,
          dialogueChoices: choices.slice(liveChoiceIndex),
        }];
      }),
    };
  }).filter((action) => action.outcomes.length > 0);
  return { ...index, actions };
}

function stateKeyForTriple(state: Record<string, number | string | boolean>, keys: string[]): string {
  return keys.sort().map((k) => `${k}=${k in state ? JSON.stringify(state[k]) : '?'}`).join('|');
}

export async function runLiveLoop(
  index: WorkspaceIndex,
  ce: CeSession,
  options: LiveLoopOptions = {},
): Promise<LiveRunResult> {
  const startMs = Date.now();
  const maxRepairs = options.maxRepairs ?? 5;
  const maxProbes = options.maxProbes ?? 16;
  const maxLiveReplans = options.maxLiveReplans ?? 12;
  const maxElapsedMs = options.maxElapsedMs ?? 10 * 60 * 1000;

  const capabilities = await ce.hello();

  // Resolve target goal predicate.
  let goalId = options.goalId ?? 'goal:requested';
  let goalPredicate: PredicateExpr;
  if (options.request?.goal) {
    goalPredicate = fromJsonPredicate(options.request.goal);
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

  const goalFactKeys = [...extractPredicateFacts(goalPredicate)];
  const liveState: Record<string, number | string | boolean> = buildInitialState(index, options.request);
  const probedKeys = new Set<string>();
  const probes: ProbeRecord[] = [];
  const proofs: ProofRecord[] = [];
  const divergences: DivergenceRecord[] = [];
  const bannedOutcomes = new Set<string>(); // `${actionId}::${outcomeId}` invalidated by divergence
  const failedTriples = new Set<string>();
  const verifiedSteps: ExportableStepInfo[] = [];

  let totalExpansions = 0;
  let repairs = 0;
  let proofSeq = 0;
  let stopReason = 'in-progress';
  let verifiedOnce = false;
  let liveReplans = 0;
  const seenLiveMenuStates = new Set<string>();

  // A live request's start facts are constraints to verify, not observations. Reconcile
  // them with CE before search so stale setup values cannot license the wrong branch.
  for (const factKey of Object.keys(options.request?.start?.state ?? {})) {
    const read = await ce.readFact(factKey);
    probes.push({ factKey, status: read.status, value: read.value, revision: read.revision, detail: read.detail });
    if (read.status === 'ok' && read.value !== undefined) liveState[factKey] = read.value;
    else delete liveState[factKey];
  }

  // Build a working copy of index with banned outcomes filtered out when replanning.
  const workingIndex = (menu?: Awaited<ReturnType<NonNullable<CeSession['listActions']>>>): WorkspaceIndex => {
    const base = menu?.screen === 'dialog' ? indexForLiveDialogueMenu(index, menu) : index;
    return {
    ...base,
    actions: base.actions.map((a) => ({
      ...a,
      outcomes: a.outcomes.filter((o) => !bannedOutcomes.has(`${a.id}::${o.id}`)),
    })),
  };
  };

  while (repairs <= maxRepairs) {
    if (Date.now() - startMs >= maxElapsedMs) {
      stopReason = 'elapsed-time-budget-exhausted';
      break;
    }
    // Check if goal is already satisfied in live observed state.
    if (evaluatePredicate(goalPredicate, (k) => liveState[k]) === 'true') {
      verifiedOnce = true;
      stopReason = 'goal-verified';
      break;
    }

    const searchReq: RouteRequest = {
      version: ROUTE_SCHEMA_VERSION,
      start: {
        checkpoint: 'live-observed',
        state: { ...liveState },
      },
      goal: options.request?.goal,
      forbidden: options.request?.forbidden,
      policy: options.request?.policy,
      limits: options.request?.limits,
    };

    const liveMenu = ce.listActions ? await ce.listActions(200) : undefined;
    const visibleProducer = liveMenu ? visibleGoalProducerTarget(index, goalFactKeys, liveMenu) : undefined;
    if (visibleProducer && ce.listActions) {
      const ownerId = visibleProducer.action.dependencies.find((id) => index.owners[id]?.kind === 'script')!;
      const signature = JSON.stringify({ state: liveState, producer: ownerId, target: visibleProducer.target.id });
      if (seenLiveMenuStates.has(signature)) {
        stopReason = 'no-progress-live-dialogue-cycle';
        return {
          version: ROUTE_SCHEMA_VERSION, status: 'failed', goalId, goalPredicate, capabilities,
          probes, proofs, divergences, repairs, replayProofs: [],
          stats: { expansions: totalExpansions, elapsedMs: Date.now() - startMs }, stopReason,
        };
      }
      if (++liveReplans > maxLiveReplans) {
        stopReason = 'live-replan-budget-exhausted';
        return {
          version: ROUTE_SCHEMA_VERSION, status: 'budget-exhausted', goalId, goalPredicate, capabilities,
          probes, proofs, divergences, repairs, replayProofs: [],
          stats: { expansions: totalExpansions, elapsedMs: Date.now() - startMs }, stopReason,
        };
      }
      seenLiveMenuStates.add(signature);
      const step: PlannedActionStep = {
        actionId: `act:${ownerId}:open-goal-dialogue`,
        outcomeId: `out:${ownerId}:open-goal-dialogue:${visibleProducer.target.id}`,
        verb: 'talk',
        targetSelector: `script-index:${visibleProducer.target.sid}`,
        trigger: 'talk_p_proc',
        expectedChanges: [],
        assumedGuards: [],
        cost: 1,
        evidenceIds: [index.owners[ownerId]?.evidenceId].filter((id): id is string => Boolean(id)),
      };
      const preState = { ...liveState };
      const execRes = await ce.executeAction({
        actionId: step.actionId,
        outcomeId: step.outcomeId,
        verb: step.verb,
        targetSelector: step.targetSelector,
        scriptListIndex: visibleProducer.target.sid,
        expectedFactKeys: goalFactKeys,
      });
      const proof = verifyExecutionProof(`proof:${++proofSeq}`, 'explore', proofs.length, step, preState, execRes);
      proofs.push(proof);
      for (const [key, read] of Object.entries(execRes.postTransitionReads)) {
        if (read.status === 'ok' && read.value !== undefined) liveState[key] = read.value;
      }
      const afterTalk = await ce.listActions(200);
      if (!proof.verified || afterTalk.screen !== 'dialog') {
        stopReason = proof.divergence?.kind ?? 'goal-producer-dialogue-not-opened';
        if (proof.divergence) divergences.push(proof.divergence);
        return {
          version: ROUTE_SCHEMA_VERSION, status: proof.verified ? 'blocked' : 'failed', goalId, goalPredicate, capabilities,
          probes, proofs, divergences, repairs, replayProofs: [],
          stats: { expansions: totalExpansions, elapsedMs: Date.now() - startMs }, stopReason,
        };
      }
      verifiedSteps.push({ step, scriptListIndex: visibleProducer.target.sid });
      continue;
    }
    let searchRes = searchRoutes(workingIndex(liveMenu), {
      request: searchReq,
      goalId: options.request?.goal ? undefined : goalId,
      topK: 3,
    });
    const primaryExpansions = searchRes.stats.expansions;
    let extraExpansions = 0;
    if (searchRes.candidates.length === 0) {
      const progressRequest = progressiveThresholdRequest(options.request, liveState);
      if (progressRequest) {
        const progressSearch = searchRoutes(workingIndex(liveMenu), {
          request: { ...searchReq, goal: progressRequest.goal },
          topK: 1,
        });
        extraExpansions = progressSearch.stats.expansions;
        if (progressSearch.candidates.length > 0) searchRes = progressSearch;
      }
    }
    if (searchRes.candidates.length === 0) {
      const producerOwners = goalProducerOwners(index, goalFactKeys);
      const liveIndex = workingIndex(liveMenu);
      const focusedIndex = {
        ...liveIndex,
        actions: liveIndex.actions.filter((action) => action.dependencies.some((dependency) => producerOwners.has(dependency))),
      };
      if (focusedIndex.actions.length > 0 && focusedIndex.actions.length < liveIndex.actions.length) {
        const focusedSearch = searchRoutes(focusedIndex, {
          request: searchReq,
          goalId: options.request?.goal ? undefined : goalId,
          topK: 1,
        });
        extraExpansions += focusedSearch.stats.expansions;
        if (focusedSearch.candidates.length > 0) searchRes = focusedSearch;
      }
    }
    totalExpansions += primaryExpansions + extraExpansions;

    if (searchRes.candidates.length === 0) {
      const safeExit = safeNeutralExitForMenu(index, liveMenu);
      if (safeExit && ce.listActions) {
        const exitKey = JSON.stringify({
          state: liveState,
          script: normalizedScriptName(liveMenu!.scriptName!),
          handlers: (liveMenu!.dialogOptions ?? []).map((option) => option.procedureName ?? `#${option.id}`).sort(),
        });
        if (seenLiveMenuStates.has(exitKey)) {
          stopReason = 'no-progress-live-dialogue-cycle';
        } else if (++liveReplans > maxLiveReplans) {
          stopReason = 'live-replan-budget-exhausted';
        } else {
          seenLiveMenuStates.add(exitKey);
          const choice: DialogueChoiceMeta = {
            sourceScriptId: safeExit.ownerId,
            handler: safeExit.option.procedureName,
            to: safeExit.option.procedureName,
            msg: safeExit.option.messageId,
            messageListId: safeExit.option.messageListId,
            text: safeExit.option.text,
            reaction: 'neutral',
          };
          const step: PlannedActionStep = {
            actionId: `act:${safeExit.ownerId}:safe-neutral-exit`,
            outcomeId: `out:${safeExit.ownerId}:safe-neutral-exit:${safeExit.option.messageId}`,
            verb: 'talk',
            targetSelector: safeExit.scriptListIndex === undefined ? safeExit.ownerId : `script-index:${safeExit.scriptListIndex}`,
            trigger: 'dialogue-exit',
            expectedChanges: [],
            assumedGuards: [],
            cost: 1,
            evidenceIds: [index.owners[safeExit.ownerId]?.evidenceId].filter((id): id is string => Boolean(id)),
          };
          const preState = { ...liveState };
          const execRes = await ce.executeAction({
            actionId: step.actionId,
            outcomeId: step.outcomeId,
            verb: step.verb,
            targetSelector: step.targetSelector,
            scriptListIndex: safeExit.scriptListIndex,
            dialogueChoices: [choice],
            expectedFactKeys: goalFactKeys,
          });
          const proof = verifyExecutionProof(`proof:${++proofSeq}`, 'explore', proofs.length, step, preState, execRes);
          proofs.push(proof);
          for (const [key, read] of Object.entries(execRes.postTransitionReads)) {
            if (read.status === 'ok' && read.value !== undefined) liveState[key] = read.value;
          }
          if (!proof.verified) {
            stopReason = proof.divergence?.kind ?? 'safe-exit-not-verified';
            if (proof.divergence) divergences.push(proof.divergence);
            return {
              version: ROUTE_SCHEMA_VERSION, status: 'failed', goalId, goalPredicate, capabilities,
              probes, proofs, divergences, repairs, replayProofs: [],
              stats: { expansions: totalExpansions, elapsedMs: Date.now() - startMs }, stopReason,
            };
          }
          verifiedSteps.push({ step, scriptListIndex: safeExit.scriptListIndex, dialogueChoices: [choice] });
          continue;
        }
        if (stopReason === 'no-progress-live-dialogue-cycle' || stopReason === 'live-replan-budget-exhausted') {
          return {
            version: ROUTE_SCHEMA_VERSION,
            status: stopReason === 'live-replan-budget-exhausted' ? 'budget-exhausted' : 'failed',
            goalId, goalPredicate, capabilities, probes, proofs, divergences, repairs, replayProofs: [],
            stats: { expansions: totalExpansions, elapsedMs: Date.now() - startMs }, stopReason,
          };
        }
      }
      stopReason = searchRes.stopReason;
      return {
        version: ROUTE_SCHEMA_VERSION,
        status: searchRes.status === 'budget-exhausted' ? 'budget-exhausted' : 'blocked',
        goalId,
        goalPredicate,
        capabilities,
        probes,
        proofs,
        divergences,
        repairs,
        replayProofs: [],
        stats: { expansions: totalExpansions, elapsedMs: Date.now() - startMs },
        stopReason,
      };
    }

    const candidate = searchRes.candidates[0];

    // If top candidate has unprobed unknown guards, resolve them via protocol v2 reads before acting!
    if (candidate.speculative && probes.length < maxProbes) {
      const unknownKeys = extractFactKeysFromAssumptions(candidate.assumptions).filter((k) => !probedKeys.has(k));
      if (unknownKeys.length > 0) {
        for (const key of unknownKeys) {
          if (probes.length >= maxProbes) break;
          probedKeys.add(key);
          const read = await ce.readFact(key);
          probes.push({
            factKey: key,
            status: read.status,
            value: read.value,
            revision: read.revision,
            detail: read.detail,
          });
          if (read.status === 'ok' && read.value !== undefined) {
            liveState[key] = read.value;
          }
        }
        // Replan with newly observed values before executing!
        continue;
      }
    }

    // Execute candidate steps one by one, checking post-transition readback proofs.
    let diverged = false;
    let replanForLiveMenu = false;
    for (let i = 0; i < candidate.steps.length; i++) {
      const step = candidate.steps[i];
      // Resolve the executable metadata from the same menu-scoped index used to
      // search. Looking it up in the unfiltered base index would reintroduce the
      // stale prefix choices that live-menu rebasing just removed.
      const { action, outcome } = findActionOutcome(workingIndex(liveMenu), step.actionId, step.outcomeId);
      const expectedKeys = [
        ...new Set([
          ...step.expectedChanges.filter((c) => c.op !== 'unknown').map((c) => c.factKey),
          ...goalFactKeys,
        ]),
      ];

      const execReq: ExecutableAction = {
        actionId: step.actionId,
        outcomeId: step.outcomeId,
        verb: step.verb,
        targetSelector: step.targetSelector,
        scriptListIndex: scriptIndexForAction(index, action),
        dialogueChoices: outcome?.dialogueChoices,
        expectedFactKeys: expectedKeys,
      };

      const preState = { ...liveState };
      const maxAttempts = Math.max(1, options.request?.limits?.attemptsPerAction ?? 2);
      let execRes = await ce.executeAction(execReq);
      let proof = verifyExecutionProof(`proof:${++proofSeq}`, 'explore', i, step, preState, execRes);
      proofs.push(proof);

      // Update live observed state from post-transition readbacks.
      for (const [k, read] of Object.entries(execRes.postTransitionReads)) {
        if (read.status === 'ok' && read.value !== undefined) {
          liveState[k] = read.value;
        }
      }

      // Recover from transient interruption by retrying ONLY the interrupted action (never repeating confirmed earlier steps).
      let attempt = 1;
      while (!proof.verified && proof.divergence?.kind === 'interrupted' && attempt < maxAttempts) {
        divergences.push(proof.divergence);
        attempt++;
        const retryPre = { ...liveState };
        execRes = await ce.executeAction(execReq);
        proof = verifyExecutionProof(`proof:${++proofSeq}`, 'explore', i, step, retryPre, execRes);
        proofs.push(proof);
        for (const [k, read] of Object.entries(execRes.postTransitionReads)) {
          if (read.status === 'ok' && read.value !== undefined) {
            liveState[k] = read.value;
          }
        }
      }

      if (!proof.verified && proof.divergence) {
        divergences.push(proof.divergence);
        const triple = `${stateKeyForTriple(preState, expectedKeys)}::${step.actionId}::${step.outcomeId}`;
        bannedOutcomes.add(`${step.actionId}::${step.outcomeId}`);
        if (failedTriples.has(triple)) {
          stopReason = 'repeated-divergence-triple';
          return {
            version: ROUTE_SCHEMA_VERSION,
            status: 'failed',
            goalId,
            goalPredicate,
            capabilities,
            probes,
            proofs,
            divergences,
            repairs,
            replayProofs: [],
            stats: { expansions: totalExpansions, elapsedMs: Date.now() - startMs },
            stopReason,
          };
        }
        failedTriples.add(triple);
        repairs++;
        diverged = true;
        break;
      }

      verifiedSteps.push({
        step,
        scriptListIndex: execReq.scriptListIndex,
        dialogueChoices: execReq.dialogueChoices,
      });

      // Check goal immediately after each verified step.
      if (evaluatePredicate(goalPredicate, (k) => liveState[k]) === 'true') {
        verifiedOnce = true;
        stopReason = 'goal-verified';
        break;
      }

      // A click can open a conditional live menu. Discard the remainder of a
      // candidate built from a pre-dialogue snapshot and replan against its handlers.
      if (!outcome?.dialogueChoices?.length && ce.listActions) {
        const afterAction = await ce.listActions(200);
        if (afterAction.screen === 'dialog' && afterAction.scriptName) {
          liveReplans++;
          const menuState = JSON.stringify({
            state: liveState,
            script: normalizedScriptName(afterAction.scriptName),
            handlers: (afterAction.dialogOptions ?? []).map((option) => option.procedureName ?? `#${option.id}`).sort(),
          });
          if (seenLiveMenuStates.has(menuState)) {
            stopReason = 'no-progress-live-dialogue-cycle';
            return {
              version: ROUTE_SCHEMA_VERSION, status: 'failed', goalId, goalPredicate, capabilities,
              probes, proofs, divergences, repairs, replayProofs: [],
              stats: { expansions: totalExpansions, elapsedMs: Date.now() - startMs }, stopReason,
            };
          }
          if (liveReplans > maxLiveReplans) {
            stopReason = 'live-replan-budget-exhausted';
            return {
              version: ROUTE_SCHEMA_VERSION, status: 'budget-exhausted', goalId, goalPredicate, capabilities,
              probes, proofs, divergences, repairs, replayProofs: [],
              stats: { expansions: totalExpansions, elapsedMs: Date.now() - startMs }, stopReason,
            };
          }
          seenLiveMenuStates.add(menuState);
          replanForLiveMenu = true;
          break;
        }
      }
    }

    if (verifiedOnce) break;
    if (replanForLiveMenu) continue;
    if (!diverged) {
      // Steps finished without reaching goal despite no individual step divergence.
      repairs++;
      if (repairs > maxRepairs) {
        stopReason = 'repair-budget-exhausted';
        break;
      }
    }
  }

  if (!verifiedOnce) {
    return {
      version: ROUTE_SCHEMA_VERSION,
      status: repairs > maxRepairs || stopReason === 'elapsed-time-budget-exhausted' ? 'budget-exhausted' : 'failed',
      goalId,
      goalPredicate,
      capabilities,
      probes,
      proofs,
      divergences,
      repairs,
      replayProofs: [],
      stats: { expansions: totalExpansions, elapsedMs: Date.now() - startMs },
      stopReason: stopReason === 'in-progress' ? 'repair-budget-exhausted' : stopReason,
    };
  }

  // Export clean replayable spec (no setup, no goto, no isolated:true).
  const startCheckpoint = options.request?.start?.checkpoint;
  const replaySpec = exportReplaySpec(`auto-${goalId}`, verifiedSteps, startCheckpoint);

  if (options.skipReplay) {
    return {
      version: ROUTE_SCHEMA_VERSION,
      status: 'verified-once',
      goalId,
      goalPredicate,
      capabilities,
      probes,
      proofs,
      divergences,
      repairs,
      replaySpec,
      replayProofs: [],
      stats: { expansions: totalExpansions, elapsedMs: Date.now() - startMs },
      stopReason: 'verified-once-skip-replay',
    };
  }

  // Clean replay from new game (or declared start checkpoint) without setup.
  const resetRes = startCheckpoint
    ? await ce.loadCheckpoint(startCheckpoint)
    : await ce.restartNewGame();

  if (!resetRes.ok) {
    return {
      version: ROUTE_SCHEMA_VERSION,
      status: 'verified-once',
      goalId,
      goalPredicate,
      capabilities,
      probes,
      proofs,
      divergences,
      repairs,
      replaySpec,
      replayProofs: [],
      stats: { expansions: totalExpansions, elapsedMs: Date.now() - startMs },
      stopReason: 'replay-reset-failed',
    };
  }

  const replayState: Record<string, number | string | boolean> = buildInitialState(index, options.request);
  const replayProofs: ProofRecord[] = [];
  let replayOk = true;

  for (let i = 0; i < verifiedSteps.length; i++) {
    const item = verifiedSteps[i];
    const expectedKeys = [
      ...new Set([
        ...item.step.expectedChanges.filter((c) => c.op !== 'unknown').map((c) => c.factKey),
        ...goalFactKeys,
      ]),
    ];
    const preState = { ...replayState };
    const execRes = await ce.executeAction({
      actionId: item.step.actionId,
      outcomeId: item.step.outcomeId,
      verb: item.step.verb,
      targetSelector: item.step.targetSelector,
      scriptListIndex: item.scriptListIndex,
      dialogueChoices: item.dialogueChoices,
      expectedFactKeys: expectedKeys,
    });
    const proof = verifyExecutionProof(`replay:${i + 1}`, 'replay', i, item.step, preState, execRes);
    replayProofs.push(proof);

    for (const [k, read] of Object.entries(execRes.postTransitionReads)) {
      if (read.status === 'ok' && read.value !== undefined) {
        replayState[k] = read.value;
      }
    }

    if (!proof.verified) {
      replayOk = false;
      break;
    }
  }

  const replayGoalHolds = replayOk && evaluatePredicate(goalPredicate, (k) => replayState[k]) === 'true';

  return {
    version: ROUTE_SCHEMA_VERSION,
    status: replayGoalHolds ? 'replayed' : 'verified-once',
    goalId,
    goalPredicate,
    capabilities,
    probes,
    proofs,
    divergences,
    repairs,
    replaySpec,
    replayProofs,
    stats: { expansions: totalExpansions, elapsedMs: Date.now() - startMs },
    stopReason: replayGoalHolds ? 'replayed-verified' : 'replay-diverged',
  };
}
