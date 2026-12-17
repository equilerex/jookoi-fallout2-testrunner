// Phase 7: Survival & progression readiness estimation, preparation detour planning,
// and bounded chance/retry handling without invented win percentages.

import type { CandidateRecord, RouteRequest, WorkspaceIndex } from './schema.ts';
import { searchRoutes } from './search.ts';

export interface BuildSnapshot {
  name?: string;
  hp?: number;
  maxHp?: number;
  ammo?: number;
  healingItems?: number;
  caps?: number;
  level?: number;
  xp?: number;
  difficulty?: 'easy' | 'normal' | 'hard';
}

export interface ObservedCombatSample {
  damageTaken: number;
  ammoUsed: number;
  elapsedSeconds: number;
  survived: boolean;
}

export interface EncounterRequirement {
  id: string;
  expectedDamageRange?: [number, number]; // [low, high]
  expectedAmmoRange?: [number, number]; // [low, high]
  reserveHp: number;
  reserveAmmo?: number;
  observedSamples?: ObservedCombatSample[];
}

export interface ReadinessAssessment {
  encounterId: string;
  ready: boolean;
  lowHpBalance?: number;
  highHpBalance?: number;
  shortfallHp: number;
  shortfallAmmo: number;
  missingEstimates: string[];
  sampleCount: number;
  observedSurvived?: number;
  buildLabel: string;
}

export function assessReadiness(build: BuildSnapshot, enc: EncounterRequirement): ReadinessAssessment {
  const missingEstimates: string[] = [];
  const samples = enc.observedSamples ?? [];

  let minDmg: number | undefined;
  let maxDmg: number | undefined;
  if (samples.length > 0) {
    minDmg = Math.min(...samples.map((s) => s.damageTaken));
    maxDmg = Math.max(...samples.map((s) => s.damageTaken));
  } else if (enc.expectedDamageRange) {
    [minDmg, maxDmg] = enc.expectedDamageRange;
  } else {
    missingEstimates.push('expectedDamageRange');
  }

  let maxAmmo: number | undefined;
  if (samples.length > 0) {
    maxAmmo = Math.max(...samples.map((s) => s.ammoUsed));
  } else if (enc.expectedAmmoRange) {
    maxAmmo = enc.expectedAmmoRange[1];
  } else if (enc.reserveAmmo !== undefined) {
    missingEstimates.push('expectedAmmoRange');
  }

  if (typeof build.hp !== 'number') missingEstimates.push('build.hp');
  if (enc.reserveAmmo !== undefined && typeof build.ammo !== 'number') missingEstimates.push('build.ammo');

  let lowHpBalance: number | undefined;
  let highHpBalance: number | undefined;
  let shortfallHp = 0;
  if (typeof build.hp === 'number' && maxDmg !== undefined && minDmg !== undefined) {
    lowHpBalance = build.hp - maxDmg;
    highHpBalance = build.hp - minDmg;
    shortfallHp = Math.max(0, enc.reserveHp - lowHpBalance);
  }

  let shortfallAmmo = 0;
  if (typeof build.ammo === 'number' && maxAmmo !== undefined) {
    const reserve = enc.reserveAmmo ?? 0;
    const lowAmmo = build.ammo - maxAmmo;
    shortfallAmmo = Math.max(0, reserve - lowAmmo);
  }

  const ready = shortfallHp === 0 && shortfallAmmo === 0 && missingEstimates.length === 0;
  return {
    encounterId: enc.id,
    ready,
    lowHpBalance,
    highHpBalance,
    shortfallHp,
    shortfallAmmo,
    missingEstimates,
    sampleCount: samples.length,
    ...(samples.length > 0 ? { observedSurvived: samples.filter((s) => s.survived).length } : {}),
    buildLabel: build.name ?? `hp=${build.hp ?? '?'},lvl=${build.level ?? '?'}`,
  };
}

export interface DetourPlanResult {
  found: boolean;
  detourCandidate?: CandidateRecord;
  addedCost: number;
  recomputedTotalCost: number;
  postDetourReadiness: ReadinessAssessment;
  reason?: string;
}

// When readiness falls short, search for a preparation detour (healing/resupply/gear),
// charge its cost, and recompute downstream readiness.
export function planPreparationDetour(
  index: WorkspaceIndex,
  currentState: Record<string, number | string | boolean>,
  build: BuildSnapshot,
  enc: EncounterRequirement,
  baseRouteCost: number,
): DetourPlanResult {
  const initial = assessReadiness(build, enc);
  if (initial.ready) {
    return {
      found: true,
      addedCost: 0,
      recomputedTotalCost: baseRouteCost,
      postDetourReadiness: initial,
    };
  }

  const neededHp = (build.hp ?? 0) + initial.shortfallHp;
  const neededAmmo = (build.ammo ?? 0) + initial.shortfallAmmo;

  const goalClauses: NonNullable<RouteRequest['goal']>[] = [];
  if (initial.shortfallHp > 0) goalClauses.push({ gte: ['stat:dude:hp', neededHp] });
  if (initial.shortfallAmmo > 0) goalClauses.push({ gte: ['item:dude:ammo', neededAmmo] });

  if (goalClauses.length === 0) {
    return {
      found: false,
      addedCost: 0,
      recomputedTotalCost: baseRouteCost,
      postDetourReadiness: initial,
      reason: `missing estimates prevent detour planning: ${initial.missingEstimates.join(', ')}`,
    };
  }

  const req: RouteRequest = {
    version: 1,
    start: { checkpoint: 'pre-detour', state: currentState },
    goal: goalClauses.length === 1 ? goalClauses[0] : { all: goalClauses },
    limits: { expansions: 1000 },
  };

  const searchRes = searchRoutes(index, { request: req, topK: 1 });
  if (searchRes.candidates.length === 0) {
    return {
      found: false,
      addedCost: 0,
      recomputedTotalCost: baseRouteCost,
      postDetourReadiness: initial,
      reason: `no preparation detour found (${searchRes.stopReason})`,
    };
  }

  const detour = searchRes.candidates[0];
  const updatedBuild: BuildSnapshot = {
    ...build,
    hp: typeof detour.changedFacts['stat:dude:hp'] === 'number' ? detour.changedFacts['stat:dude:hp'] : build.hp,
    ammo: typeof detour.changedFacts['item:dude:ammo'] === 'number' ? detour.changedFacts['item:dude:ammo'] : build.ammo,
    caps: typeof detour.changedFacts['caps:dude'] === 'number' ? detour.changedFacts['caps:dude'] : build.caps,
  };
  const postDetourReadiness = assessReadiness(updatedBuild, enc);

  return {
    found: true,
    detourCandidate: detour,
    addedCost: detour.score.cost,
    recomputedTotalCost: Number((baseRouteCost + detour.score.cost).toFixed(4)),
    postDetourReadiness,
  };
}

// Bounded chance & retry policy: permanent failure or deterministic refusal immediately stops retries.
export type ChanceOutcomeKind = 'success' | 'transient-failure' | 'permanent-failure' | 'deterministic-refusal' | 'death';

export interface RetryDecision {
  allowRetry: boolean;
  requireStateChange: boolean;
  requireRollback: boolean;
  reason: string;
}

export function decideChanceRetry(
  outcome: ChanceOutcomeKind,
  attemptsUsed: number,
  maxAttempts: number,
  remainingCostBudget: number,
  attemptCost: number,
): RetryDecision {
  if (outcome === 'success') {
    return { allowRetry: false, requireStateChange: false, requireRollback: false, reason: 'already succeeded' };
  }
  if (outcome === 'permanent-failure') {
    return {
      allowRetry: false,
      requireStateChange: true,
      requireRollback: false,
      reason: 'permanent failed check stops retries',
    };
  }
  if (outcome === 'deterministic-refusal') {
    return {
      allowRetry: false,
      requireStateChange: true,
      requireRollback: false,
      reason: 'deterministic refusal requires relevant state change before retrying',
    };
  }
  if (outcome === 'death') {
    return {
      allowRetry: false,
      requireStateChange: true,
      requireRollback: true,
      reason: 'player death requires rollback to compatible checkpoint',
    };
  }
  // Transient repeatable failure: check attempt and cost budget.
  if (attemptsUsed >= maxAttempts) {
    return {
      allowRetry: false,
      requireStateChange: false,
      requireRollback: false,
      reason: `retry limit reached (${attemptsUsed}/${maxAttempts})`,
    };
  }
  if (remainingCostBudget < attemptCost) {
    return {
      allowRetry: false,
      requireStateChange: false,
      requireRollback: false,
      reason: `insufficient remaining budget (${remainingCostBudget} < ${attemptCost})`,
    };
  }
  return {
    allowRetry: true,
    requireStateChange: false,
    requireRollback: false,
    reason: `repeatable transient failure (${attemptsUsed}/${maxAttempts})`,
  };
}
