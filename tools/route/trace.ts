// Phase 4: Scoped state snapshots & diffs, instance-aware local keys, compiled branch offset
// correlation, delayed timer tracking across save/load, and traced vs untraced control comparison.

import { ROUTE_SCHEMA_VERSION, type OutcomeRecord, type WorkspaceIndex } from './schema.ts';

export type ObservationStatus = 'ok' | 'absent' | 'inaccessible' | 'stale' | 'unsupported' | 'dropped';

export interface ScopedReadEntry {
  key: string;
  status: ObservationStatus;
  value?: number | string | boolean;
  instanceId?: string;
  detail?: string;
}

export interface PendingTimerRecord {
  timerId: string;
  scriptId: string;
  instanceId: string;
  param: number;
  fireAtGameTime: number;
  originActionId?: string;
}

export interface StateSnapshot {
  version: typeof ROUTE_SCHEMA_VERSION;
  revision: number;
  mapId: string;
  mapGeneration: number;
  saveLineage: string;
  gameTime: number;
  mode: string;
  entries: Record<string, ScopedReadEntry>;
  pendingTimers: PendingTimerRecord[];
  droppedEvents: number;
}

export interface StateDelta {
  fromRevision: number;
  toRevision: number;
  changed: Record<string, { before?: number | string | boolean; after?: number | string | boolean }>;
  added: Record<string, number | string | boolean>;
  retired: string[];
  unknownOrDropped: Array<{ key: string; status: ObservationStatus; detail?: string }>;
  droppedEvents: number;
}

export interface TraceBranchEvent {
  actionId: string;
  scriptId: string;
  instanceId: string;
  procedure: string;
  offset: number;
  taken: boolean;
  guardOperands?: Record<string, number | string | boolean>;
  writes?: Array<{ factKey: string; value: number | string | boolean }>;
  dropped?: number;
}

export interface BranchCorrelation {
  matched: boolean;
  status: 'matched' | 'unmatched' | 'unknown';
  outcomeId?: string;
  actionId?: string;
  scriptId: string;
  instanceId: string;
  procedure: string;
  offset: number;
  reason?: string;
}

// Construct a distinct instance-scoped local variable key so two instances of one script never collide.
export function instanceLocalKey(scriptId: string, instanceId: string, varIndex: number): string {
  return `local:${scriptId}@${instanceId}:${varIndex}`;
}

export function computeStateDelta(before: StateSnapshot, after: StateSnapshot): StateDelta {
  const changed: StateDelta['changed'] = {};
  const added: StateDelta['added'] = {};
  const retired: string[] = [];
  const unknownOrDropped: StateDelta['unknownOrDropped'] = [];

  const allKeys = new Set([...Object.keys(before.entries), ...Object.keys(after.entries)]);
  for (const key of allKeys) {
    const b = before.entries[key];
    const a = after.entries[key];
    if (!a) {
      if (b && b.status === 'ok') retired.push(key);
      continue;
    }
    if (a.status !== 'ok') {
      // Dropped, unsupported, stale, inaccessible, or absent observations MUST stay unknown.
      unknownOrDropped.push({ key, status: a.status, detail: a.detail });
      continue;
    }
    if (!b || b.status !== 'ok') {
      if (a.value !== undefined) added[key] = a.value;
    } else if (b.value !== a.value) {
      changed[key] = { before: b.value, after: a.value };
    }
  }

  return {
    fromRevision: before.revision,
    toRevision: after.revision,
    changed,
    added,
    retired: retired.sort(),
    unknownOrDropped,
    droppedEvents: after.droppedEvents,
  };
}

// Match a live branch trace event to its compiled offset in the WorkspaceIndex.
export function correlateBranchTrace(index: WorkspaceIndex, event: TraceBranchEvent): BranchCorrelation {
  if (event.dropped && event.dropped > 0) {
    return {
      matched: false,
      status: 'unknown',
      scriptId: event.scriptId,
      instanceId: event.instanceId,
      procedure: event.procedure,
      offset: event.offset,
      reason: `trace had ${event.dropped} dropped event(s); observation treated as unknown`,
    };
  }

  for (const act of index.actions) {
    for (const out of act.outcomes) {
      const hasMatchingOffset = out.compiledOffset === event.offset || out.branchOffset === event.offset;
      if (!hasMatchingOffset) continue;
      // Check script match via evidence or action dependencies.
      const evMatch = out.evidenceIds.some((id) => {
        const ev = index.evidence[id];
        return ev && ev.scriptId === event.scriptId && (!ev.procedure || ev.procedure === event.procedure);
      });
      if (evMatch || act.dependencies.includes(event.scriptId)) {
        return {
          matched: true,
          status: 'matched',
          outcomeId: out.id,
          actionId: act.id,
          scriptId: event.scriptId,
          instanceId: event.instanceId,
          procedure: event.procedure,
          offset: event.offset,
        };
      }
    }
  }

  return {
    matched: false,
    status: 'unmatched',
    scriptId: event.scriptId,
    instanceId: event.instanceId,
    procedure: event.procedure,
    offset: event.offset,
    reason: `no compiled outcome at offset 0x${event.offset.toString(16)} in ${event.scriptId}.${event.procedure}`,
  };
}

// Observe a delayed timer effect across a save/load boundary.
export interface DelayedEffectObservation {
  timerId: string;
  survivedSaveLoad: boolean;
  fired: boolean;
  appliedFacts: Record<string, number | string | boolean>;
  status: 'verified' | 'pending' | 'unknown';
  detail: string;
}

export function verifyDelayedEffectAcrossSaveLoad(
  beforeSave: StateSnapshot,
  afterLoad: StateSnapshot,
  afterFire: StateSnapshot,
  timerId: string,
  expectedFactKey: string,
  expectedValue: number | string | boolean,
): DelayedEffectObservation {
  const scheduledBefore = beforeSave.pendingTimers.find((t) => t.timerId === timerId);
  const presentAfterLoad = afterLoad.pendingTimers.find((t) => t.timerId === timerId);
  if (!scheduledBefore) {
    return {
      timerId,
      survivedSaveLoad: false,
      fired: false,
      appliedFacts: {},
      status: 'unknown',
      detail: `timer ${timerId} was not observed before save`,
    };
  }
  if (!presentAfterLoad) {
    return {
      timerId,
      survivedSaveLoad: false,
      fired: false,
      appliedFacts: {},
      status: 'unknown',
      detail: `timer ${timerId} did not survive save/load (lineage ${beforeSave.saveLineage} -> ${afterLoad.saveLineage})`,
    };
  }
  const entry = afterFire.entries[expectedFactKey];
  if (!entry || entry.status !== 'ok') {
    return {
      timerId,
      survivedSaveLoad: true,
      fired: false,
      appliedFacts: {},
      status: 'unknown',
      detail: `post-timer read of ${expectedFactKey} is ${entry?.status ?? 'absent'} (treated as unknown)`,
    };
  }
  const fired = !afterFire.pendingTimers.some((t) => t.timerId === timerId);
  const matched = entry.value === expectedValue;
  return {
    timerId,
    survivedSaveLoad: true,
    fired,
    appliedFacts: entry.value !== undefined ? { [expectedFactKey]: entry.value } : {},
    status: fired && matched ? 'verified' : 'pending',
    detail:
      fired && matched
        ? `timer ${timerId} survived save/load and set ${expectedFactKey}=${String(entry.value)}`
        : `timer ${timerId} survived save/load but ${expectedFactKey}=${String(entry.value)} (expected ${String(expectedValue)}, fired=${fired})`,
  };
}

// Compare traced run against an untraced control run to prove observation did not perturb RNG, time, or state.
export interface ControlRunSummary {
  rngSequence: number[];
  gameTimeDelta: number;
  finalState: Record<string, number | string | boolean>;
  outcomeStatus: string;
}

export interface ControlComparison {
  equivalent: boolean;
  differences: string[];
}

export function compareControlRuns(traced: ControlRunSummary, untraced: ControlRunSummary): ControlComparison {
  const differences: string[] = [];
  if (traced.outcomeStatus !== untraced.outcomeStatus) {
    differences.push(`outcomeStatus differs: traced=${traced.outcomeStatus}, untraced=${untraced.outcomeStatus}`);
  }
  if (traced.gameTimeDelta !== untraced.gameTimeDelta) {
    differences.push(`gameTimeDelta differs: traced=${traced.gameTimeDelta}, untraced=${untraced.gameTimeDelta}`);
  }
  if (
    traced.rngSequence.length !== untraced.rngSequence.length ||
    traced.rngSequence.some((v, i) => v !== untraced.rngSequence[i])
  ) {
    differences.push(
      `rngSequence differs: traced=[${traced.rngSequence.slice(0, 6).join(',')}] untraced=[${untraced.rngSequence.slice(0, 6).join(',')}]`,
    );
  }
  const allKeys = new Set([...Object.keys(traced.finalState), ...Object.keys(untraced.finalState)]);
  for (const k of allKeys) {
    if (traced.finalState[k] !== untraced.finalState[k]) {
      differences.push(`finalState[${k}] differs: traced=${String(traced.finalState[k])}, untraced=${String(untraced.finalState[k])}`);
    }
  }
  return { equivalent: differences.length === 0, differences };
}

export type { OutcomeRecord };
