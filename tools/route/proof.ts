// Proof ledger, post-transition divergence detection (including writes reverted on exit),
// and replay spec export (normal player actions only, no setup/goto/isolated).

import type { Spec, Step } from '../spec.ts';
import type { CeEvent, CeExecutionResult } from './ce-control.ts';
import {
  ROUTE_SCHEMA_VERSION,
  type DialogueChoiceMeta,
  type OutcomeChange,
  type PlannedActionStep,
  type ValueExpr,
} from './schema.ts';

export type DivergenceKind =
  | 'reverted-on-exit'
  | 'unexpected-value'
  | 'unverified-read'
  | 'refusal'
  | 'interrupted'
  | 'not-accepted';

export interface DivergenceRecord {
  kind: DivergenceKind;
  actionId: string;
  outcomeId: string;
  factKey?: string;
  expected?: number | string | boolean;
  observed?: number | string | boolean;
  duringActionValue?: number | string | boolean;
  detail: string;
}

export interface ProofRecord {
  version: typeof ROUTE_SCHEMA_VERSION;
  id: string;
  phase: 'explore' | 'replay';
  stepIndex: number;
  actionId: string;
  outcomeId: string;
  revisionBefore: number;
  revisionAfter: number;
  preState: Record<string, number | string | boolean>;
  expectedChanges: OutcomeChange[];
  confirmedDialogueHandlers?: string[];
  postTransitionValues: Record<string, number | string | boolean | undefined>;
  verified: boolean;
  divergence?: DivergenceRecord;
  evidenceIds: string[];
}

// Extract the last global variable value written during an action from engine `event:variable` telemetry.
function findDuringActionGlobalWrite(events: CeEvent[], factKey: string): number | undefined {
  if (!factKey.startsWith('global:')) return undefined;
  const gvarId = Number(factKey.slice('global:'.length));
  let last: number | undefined;
  for (const ev of events) {
    if (ev.type === 'event' && ev.name === 'variable' && ev.id === gvarId && typeof ev.to === 'number') {
      last = ev.to;
    }
  }
  return last;
}

function evaluateValue(expr: ValueExpr | undefined, state: Record<string, number | string | boolean>): number | string | boolean | undefined {
  if (!expr) return undefined;
  if (expr.kind === 'literal') return expr.value;
  if (expr.kind === 'fact') return state[expr.key];
  if (expr.kind === 'opaque') return undefined;
  if (expr.kind === 'unary') {
    const operand = evaluateValue(expr.operand, state);
    if (typeof operand !== 'number') return undefined;
    if (expr.op === 'neg') return -operand;
    if (expr.op === 'floor') return Math.floor(operand);
    return ~operand;
  }
  const left = evaluateValue(expr.left, state);
  const right = evaluateValue(expr.right, state);
  if (typeof left !== 'number' || typeof right !== 'number') return undefined;
  switch (expr.op) {
    case 'add': return left + right;
    case 'sub': return left - right;
    case 'mul': return left * right;
    case 'div': return right === 0 ? undefined : Math.trunc(left / right);
    case 'mod': return right === 0 ? undefined : left % right;
    case 'bwand': return left & right;
    case 'bwor': return left | right;
    case 'bwxor': return left ^ right;
  }
}

export function verifyExecutionProof(
  proofId: string,
  phase: 'explore' | 'replay',
  stepIndex: number,
  step: PlannedActionStep,
  preState: Record<string, number | string | boolean>,
  exec: CeExecutionResult,
): ProofRecord {
  const postValues: Record<string, number | string | boolean | undefined> = {};
  for (const [k, r] of Object.entries(exec.postTransitionReads)) {
    postValues[k] = r.status === 'ok' ? r.value : undefined;
  }

  let divergence: DivergenceRecord | undefined;

  if (!exec.accepted) {
    divergence = {
      kind: 'not-accepted',
      actionId: step.actionId,
      outcomeId: step.outcomeId,
      detail: exec.reason ?? 'action not accepted by engine',
    };
  } else if (exec.interrupted) {
    divergence = {
      kind: 'interrupted',
      actionId: step.actionId,
      outcomeId: step.outcomeId,
      detail: exec.reason ?? 'action interrupted before completion',
    };
  } else if (exec.refused) {
    divergence = {
      kind: 'refusal',
      actionId: step.actionId,
      outcomeId: step.outcomeId,
      detail: exec.reason ?? 'engine or NPC refused action',
    };
  } else {
    // Compare every expected change against post-transition readback (after dialogue exit / map settle).
    for (const ch of step.expectedChanges) {
      if (ch.op === 'unknown') continue;
      let expectedVal: number | string | boolean | undefined;
      if (ch.op === 'set') expectedVal = ch.value ?? evaluateValue(ch.valueExpr, preState);
      else if (ch.op === 'trigger') expectedVal = true;
      else if (ch.op === 'delta' && typeof ch.delta === 'number') {
        const prev = preState[ch.factKey];
        if (typeof prev === 'number') expectedVal = prev + ch.delta;
      }
      if (expectedVal === undefined) {
        divergence = {
          kind: 'unverified-read',
          actionId: step.actionId,
          outcomeId: step.outcomeId,
          factKey: ch.factKey,
          detail: `expected value for ${ch.factKey} could not be derived from its expression and live pre-state`,
        };
        break;
      }

      const read = exec.postTransitionReads[ch.factKey];
      if (!read || read.status !== 'ok') {
        divergence = {
          kind: 'unverified-read',
          actionId: step.actionId,
          outcomeId: step.outcomeId,
          factKey: ch.factKey,
          expected: expectedVal,
          detail: `post-transition read of ${ch.factKey} failed (${read?.status ?? 'missing'}: ${read?.detail ?? 'no read'})`,
        };
        break;
      }
      if (read.value !== expectedVal) {
        const duringVal = findDuringActionGlobalWrite(exec.events, ch.factKey);
        const revertedOnExit = duringVal === expectedVal && read.value !== expectedVal;
        divergence = {
          kind: revertedOnExit ? 'reverted-on-exit' : 'unexpected-value',
          actionId: step.actionId,
          outcomeId: step.outcomeId,
          factKey: ch.factKey,
          expected: expectedVal,
          observed: read.value,
          ...(duringVal !== undefined ? { duringActionValue: duringVal } : {}),
          detail: revertedOnExit
            ? `${ch.factKey} was written to ${String(duringVal)} during action but reverted to ${String(read.value)} on exit`
            : `${ch.factKey} expected ${String(expectedVal)} after transition, observed ${String(read.value)}`,
        };
        break;
      }
    }
  }

  return {
    version: ROUTE_SCHEMA_VERSION,
    id: proofId,
    phase,
    stepIndex,
    actionId: step.actionId,
    outcomeId: step.outcomeId,
    revisionBefore: exec.revisionBefore,
    revisionAfter: exec.revisionAfter,
    preState: { ...preState },
    expectedChanges: step.expectedChanges,
    ...(exec.confirmedDialogueHandlers?.length ? { confirmedDialogueHandlers: exec.confirmedDialogueHandlers } : {}),
    postTransitionValues: postValues,
    verified: !divergence,
    ...(divergence ? { divergence } : {}),
    evidenceIds: step.evidenceIds,
  };
}

export interface ExportableStepInfo {
  step: PlannedActionStep;
  scriptListIndex?: number;
  dialogueChoices?: DialogueChoiceMeta[];
}

function escapeOptionPattern(text: string): string {
  return text.trim().slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
}

// Export a verified walkthrough as a clean replayable Spec (no setup, no goto, no isolated:true).
export function exportReplaySpec(
  name: string,
  executed: ExportableStepInfo[],
  startCheckpoint?: string,
): Spec {
  const steps: Step[] = [];

  for (const item of executed) {
    const { step, scriptListIndex, dialogueChoices } = item;
    if (step.verb === 'talk') {
      steps.push({
        do: 'talk',
        ...(scriptListIndex !== undefined ? { script: scriptListIndex } : { who: step.targetSelector }),
        note: `${step.actionId} (${step.outcomeId})`,
      });
      for (const ch of dialogueChoices ?? []) {
        const option = ch.text ? escapeOptionPattern(ch.text) : ch.msg ?? 1;
        steps.push({
          do: 'choose',
          option,
          note: ch.text ? ch.text.slice(0, 50) : `msg:${ch.msg ?? '?'}`,
        });
      }
      steps.push({ do: 'leave', note: `exit dialogue for ${step.actionId}` });
    } else if (step.verb === 'travel') {
      const mapChange = step.expectedChanges.find((c) => c.factKey === 'location:map' && c.op === 'set');
      steps.push({ do: 'exit', to: 'world map', note: `leave for ${step.targetSelector}` });
      steps.push({
        do: 'travel',
        to: step.targetSelector,
        note: step.actionId,
        ...(mapChange?.value !== undefined ? { expect: { map: String(mapChange.value) } } : {}),
      });
    } else if (step.verb === 'use' || step.verb === 'use-item' || step.verb === 'use-skill' || step.verb === 'loot' || step.verb === 'pickup') {
      const mapChange = step.expectedChanges.find((c) => c.factKey === 'location:map' && c.op === 'set');
      steps.push({
        do: 'use',
        name: step.targetSelector,
        note: `${step.verb}: ${step.actionId}`,
        ...(mapChange?.value !== undefined ? { expect: { map: String(mapChange.value) } } : {}),
      });
    } else if (step.verb === 'exit') {
      const mapChange = step.expectedChanges.find((c) => c.factKey === 'location:map' && c.op === 'set');
      steps.push({
        do: 'exit',
        to: step.targetSelector,
        note: step.actionId,
        ...(mapChange?.value !== undefined ? { expect: { map: String(mapChange.value) } } : {}),
      });
    } else if (step.verb === 'fight') {
      // Walkthroughs explicitly disable sturdy combat assistance.
      steps.push({ do: 'fight', sturdy: false, note: step.actionId });
    } else {
      steps.push({ do: 'wait', seconds: 1, note: `${step.verb}: ${step.targetSelector}` });
    }
  }

  return {
    name,
    checkpoints: true,
    start: startCheckpoint ? { checkpoint: startCheckpoint } : {},
    interruptions: { dialog: 'advance', combat: 'fight', sturdy: true, maxStepResumes: 3 },
    steps,
  };
}
