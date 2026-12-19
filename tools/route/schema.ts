// Versioned records and shared validation for automated route discovery.

export const ROUTE_SCHEMA_VERSION = 1 as const;

export type TriValue = 'true' | 'false' | 'unknown';

export type FactScope =
  | 'global'
  | 'map'
  | 'local'
  | 'script'
  | 'frame'
  | 'stat'
  | 'perk'
  | 'skill'
  | 'trait'
  | 'item'
  | 'caps'
  | 'location'
  | 'ending'
  | 'custom';

export type ComparisonOp = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte';
export type ArithOp = 'add' | 'sub' | 'mul' | 'div' | 'mod' | 'bwand' | 'bwor' | 'bwxor';
export type UnaryOp = 'neg' | 'bwnot' | 'floor';

export type ValueExpr =
  | { kind: 'literal'; value: number | string | boolean }
  | { kind: 'fact'; key: string; scope: FactScope; raw?: string }
  | { kind: 'arith'; op: ArithOp; left: ValueExpr; right: ValueExpr }
  | { kind: 'unary'; op: UnaryOp; operand: ValueExpr }
  | { kind: 'opaque'; raw: string; reason: string; candidates?: string[] };

export type PredicateExpr =
  | { kind: 'const'; value: boolean }
  | { kind: 'all'; items: PredicateExpr[] }
  | { kind: 'any'; items: PredicateExpr[] }
  | { kind: 'not'; item: PredicateExpr }
  | { kind: 'cmp'; op: ComparisonOp; left: ValueExpr; right: ValueExpr }
  | { kind: 'iq_guard'; bound: number; actor: string; raw?: string }
  | { kind: 'truthy'; expr: ValueExpr }
  | { kind: 'opaque'; raw: string; reason: string; candidates?: string[] };

export type EvidenceSourceKind =
  | 'graph-node'
  | 'graph-edge'
  | 'procedure-effect'
  | 'procedure-option'
  | 'procedure-call'
  | 'mod-file'
  | 'coverage'
  | 'request';

export interface EvidenceRecord {
  id: string;
  sourceKind: EvidenceSourceKind;
  graphHash?: string;
  resourceHash?: string;
  nodeId?: string;
  edgeKey?: string;
  scriptId?: string;
  procedure?: string;
  offset?: number;
  file?: string;
  detail?: string;
}

export type FactOrigin = 'declared-default' | 'checkpoint' | 'observed' | 'derived' | 'unknown';

export interface FactRecord {
  key: string;
  scope: FactScope;
  ownerId: string;
  label?: string;
  known: boolean;
  value?: number | string | boolean;
  interval?: { min?: number; max?: number };
  origin: FactOrigin;
  observedRevision?: number;
  validity: 'live' | 'predicted' | 'stale' | 'retired';
  evidenceIds: string[];
}

export type OutcomeClass = 'success' | 'refusal' | 'failure' | 'terminal';

export interface OutcomeChange {
  factKey: string;
  op: 'set' | 'delta' | 'trigger' | 'unknown';
  value?: number | string | boolean;
  delta?: number;
  valueExpr?: ValueExpr;
  raw?: string;
}

export interface DialogueChoiceMeta {
  sourceScriptId?: string;
  handlerIndex?: number | null;
  /** Builder callsite identity; required for semantic live selection. */
  messageListId?: number | null;
  msg?: number | null;
  offset?: number | null;
  text?: string;
  /** Reply procedure reached by selecting this option. */
  handler?: string | null;
  to?: string | null;
  /** Guards crossed since the preceding dialogue option, including this option. */
  guard?: PredicateExpr;
  reaction?: string | null;
  iq?: number | null;
}

export interface OutcomeRecord {
  id: string;
  guard: PredicateExpr;
  changes: OutcomeChange[];
  resourceDeltas?: Record<string, number>;
  elapsedTime?: number;
  outcomeClass: OutcomeClass;
  irreversible?: boolean;
  compiledOffset?: number;
  branchOffset?: number;
  instanceId?: string;
  delayedCallback?: { param: number; delayTicks?: number };
  dialogueChoices?: DialogueChoiceMeta[];
  /** Calls and effect guard after the final dialogue choice. */
  postChoiceGuard?: PredicateExpr;
  probability?: { value: number; source: string };
  evidenceIds: string[];
}

export interface ActionRecord {
  id: string;
  verb: string;
  targetSelector: string;
  trigger: string;
  precondition: PredicateExpr;
  outcomes: OutcomeRecord[];
  estimatedCost?: number;
  retryLimit?: number;
  proofRequest?: PredicateExpr;
  dependencies: string[];
  evidenceIds: string[];
}

export type GoalKind = 'requested' | 'terminal-effect' | 'tracked-milestone' | 'state-transition';

export interface GoalProducer {
  id: string;
  scriptId: string;
  scriptLabel: string;
  scriptListIndex?: number;
  procedure?: string;
  effect: string;
  writtenValue?: number | string;
  qualifies: 'proven' | 'possible';
  guard: PredicateExpr;
  guardStatus: TriValue;
  unknownReasons: string[];
  evidenceIds: string[];
}

export interface GoalRecord {
  id: string;
  kind: GoalKind;
  rank: number;
  title: string;
  predicate: PredicateExpr;
  canonicalKey: string;
  verifyWhen: 'immediate' | 'post-transition' | 'pre-teardown';
  forbiddenOutcomes: PredicateExpr[];
  policy: string;
  observableCondition: string;
  producers: GoalProducer[];
  competingGoalIds: string[];
  equivalentSourceIds: string[];
  evidenceIds: string[];
}

export interface AmbiguityRecord {
  id: string;
  kind: 'variable-label' | 'script-label' | 'quest-label' | 'scripts-lst' | 'msg-file' | 'binding';
  label: string;
  candidates: string[];
  detail: string;
  evidenceIds: string[];
}

export interface GapRecord {
  id: string;
  domain: string;
  status: 'absent' | 'partial' | 'unreadable' | 'ambiguous' | 'unsupported';
  detail: string;
  evidenceIds: string[];
}

export interface NormalizedOwner {
  id: string;
  kind: string;
  label: string;
  title?: string;
  town?: string;
  originalId: string;
  number?: number;
  initial?: number;
  scriptListIndex?: number;
  msgFile?: string;
  hasProcedures: boolean;
  safeNeutralExitOptions?: Array<{ handler: string; messageListId: number; messageId: number }>;
  evidenceId: string;
}

export interface WorkspaceIndex {
  version: typeof ROUTE_SCHEMA_VERSION;
  createdAt: string;
  source: {
    graphPath: string;
    graphHash: string;
    graphSchemaVersion?: number;
    builderVersion?: string;
    language?: string;
    includeBase?: boolean;
    sourceManifest?: Array<{ source: string; path: string; size: number; modified: number }>;
    modPath?: string;
    project?: string;
    engine?: string;
  };
  owners: Record<string, NormalizedOwner>;
  facts: Record<string, FactRecord>;
  actions: ActionRecord[];
  goals: GoalRecord[];
  ambiguities: AmbiguityRecord[];
  gaps: GapRecord[];
  evidence: Record<string, EvidenceRecord>;
}

export type SearchStatus =
  | 'candidate'
  | 'needs-observation'
  | 'blocked'
  | 'budget-exhausted';

export interface PlannedActionStep {
  actionId: string;
  outcomeId: string;
  verb: string;
  targetSelector: string;
  trigger: string;
  expectedChanges: OutcomeChange[];
  assumedGuards: string[];
  cost: number;
  evidenceIds: string[];
}

export interface CandidateSection {
  id: string;
  entryPredicate: PredicateExpr;
  exitPredicate: PredicateExpr;
  steps: PlannedActionStep[];
  dependencies: string[];
}

export interface CandidateRecord {
  version: typeof ROUTE_SCHEMA_VERSION;
  id: string;
  goalId: string;
  goalPredicate: PredicateExpr;
  startFingerprint: string;
  speculative: boolean;
  sections: CandidateSection[];
  steps: PlannedActionStep[];
  score: {
    unresolvedCritical: number;
    irreversibleRisk: number;
    cost: number;
  };
  decisiveActions: string[];
  assumptions: string[];
  unresolvedFacts: string[];
  changedFacts: Record<string, number | string | boolean>;
  evidenceIds: string[];
}

export interface MissingProducer {
  factKey: string;
  requiredBy: string[];
  reason: string;
}

export interface SliceThreat {
  actionId: string;
  outcomeId: string;
  factKey: string;
  kind: 'consumes' | 'overwrites' | 'lockout';
  detail: string;
}

export interface BackwardSlice {
  goalFacts: string[];
  relevantFacts: string[];
  actionIds: string[];
  missingProducers: MissingProducer[];
  threats: SliceThreat[];
  cycles: string[][];
  /** Guard facts kept on their action but not searched for writers (route mapping). */
  stoppedFacts?: string[];
  /** Other quests whose tracked variable the slice followed. */
  neighborQuests?: string[];
}

export interface SearchStats {
  expansions: number;
  frontierPeak: number;
  prunedFalseGuard: number;
  prunedForbidden: number;
  prunedVisited: number;
  elapsedMs: number;
}

export interface SearchResult {
  version: typeof ROUTE_SCHEMA_VERSION;
  status: SearchStatus;
  goalId: string;
  goalPredicate: PredicateExpr;
  startFingerprint: string;
  candidates: CandidateRecord[];
  slice: BackwardSlice;
  stats: SearchStats;
  stopReason: string;
}

export interface RouteRequest {
  version: typeof ROUTE_SCHEMA_VERSION;
  start?: {
    checkpoint?: string;
    newGame?: boolean;
    state?: Record<string, number | string | boolean>;
    character?: {
      intelligence?: number;
      smoothTalker?: number;
      stats?: Record<string, number>;
      perks?: Record<string, number>;
      skills?: Record<string, number>;
    };
  };
  goal?: JsonPredicate;
  forbidden?: JsonPredicate[];
  policy?: {
    mode?: 'walkthrough' | 'regression' | 'explore';
    prefer?: 'low-risk' | 'fast' | 'untested';
  };
  limits?: {
    expansions?: number;
    seconds?: number;
    attemptsPerAction?: number;
  };
}

export type JsonPredicate =
  | { all: JsonPredicate[] }
  | { any: JsonPredicate[] }
  | { not: JsonPredicate }
  | { eq: [string, number | string | boolean] }
  | { neq: [string, number | string | boolean] }
  | { gt: [string, number] }
  | { gte: [string, number] }
  | { lt: [string, number] }
  | { lte: [string, number] };

export interface ValidationIssue {
  path: string;
  message: string;
}

export function validateRawGraph(raw: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return [{ path: '$', message: 'graph must be a JSON object' }];
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version !== undefined && obj.version !== ROUTE_SCHEMA_VERSION) {
    issues.push({ path: '$.version', message: `unsupported graph schema version ${String(obj.version)}` });
  }
  if (!Array.isArray(obj.nodes)) {
    issues.push({ path: '$.nodes', message: 'graph.nodes must be an array' });
  }
  if (!Array.isArray(obj.edges)) {
    issues.push({ path: '$.edges', message: 'graph.edges must be an array' });
  }
  if (issues.length) return issues;

  const nodeIds = new Set<string>();
  const nodes = obj.nodes as unknown[];
  nodes.forEach((node, i) => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) {
      issues.push({ path: `$.nodes[${i}]`, message: 'node must be an object' });
      return;
    }
    const n = node as Record<string, unknown>;
    if (typeof n.id !== 'string' || !n.id.trim()) {
      issues.push({ path: `$.nodes[${i}].id`, message: 'node.id must be a non-empty string' });
      return;
    }
    if (nodeIds.has(n.id)) {
      issues.push({ path: `$.nodes[${i}].id`, message: `duplicate node id "${n.id}"` });
    } else {
      nodeIds.add(n.id);
    }
    if (typeof n.kind !== 'string' || !n.kind.trim()) {
      issues.push({ path: `$.nodes[${i}].kind`, message: `node "${n.id}" missing string kind` });
    }
    if (typeof n.label !== 'string') {
      issues.push({ path: `$.nodes[${i}].label`, message: `node "${n.id}" missing string label` });
    }
  });

  const edges = obj.edges as unknown[];
  edges.forEach((edge, i) => {
    if (!edge || typeof edge !== 'object' || Array.isArray(edge)) {
      issues.push({ path: `$.edges[${i}]`, message: 'edge must be an object' });
      return;
    }
    const e = edge as Record<string, unknown>;
    if (typeof e.from !== 'string' || !nodeIds.has(e.from)) {
      issues.push({ path: `$.edges[${i}].from`, message: `edge.from "${String(e.from)}" does not reference a known node id` });
    }
    if (typeof e.to !== 'string' || !nodeIds.has(e.to)) {
      issues.push({ path: `$.edges[${i}].to`, message: `edge.to "${String(e.to)}" does not reference a known node id` });
    }
    if (typeof e.relation !== 'string' || !e.relation.trim()) {
      issues.push({ path: `$.edges[${i}].relation`, message: 'edge.relation must be a non-empty string' });
    }
  });

  if (obj.coverage !== undefined && !Array.isArray(obj.coverage)) {
    issues.push({ path: '$.coverage', message: 'graph.coverage must be an array when present' });
  }

  return issues;
}

export function validateRequest(raw: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return [{ path: '$', message: 'request must be a JSON object' }];
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version !== ROUTE_SCHEMA_VERSION) {
    issues.push({ path: '$.version', message: `request.version must be ${ROUTE_SCHEMA_VERSION}` });
  }
  if (obj.goal !== undefined) {
    validateJsonPredicate(obj.goal, '$.goal', issues);
  }
  if (obj.forbidden !== undefined) {
    if (!Array.isArray(obj.forbidden)) {
      issues.push({ path: '$.forbidden', message: 'forbidden must be an array of predicates' });
    } else {
      (obj.forbidden as unknown[]).forEach((f, idx) => validateJsonPredicate(f, `$.forbidden[${idx}]`, issues));
    }
  }
  if (obj.limits !== undefined) {
    if (!obj.limits || typeof obj.limits !== 'object' || Array.isArray(obj.limits)) {
      issues.push({ path: '$.limits', message: 'limits must be an object' });
    } else {
      const lim = obj.limits as Record<string, unknown>;
      for (const field of ['expansions', 'seconds', 'attemptsPerAction']) {
        if (lim[field] !== undefined && (typeof lim[field] !== 'number' || !Number.isFinite(lim[field]) || (lim[field] as number) <= 0)) {
          issues.push({ path: `$.limits.${field}`, message: `${field} must be a positive finite number` });
        }
      }
    }
  }
  return issues;
}

function validateJsonPredicate(node: unknown, path: string, issues: ValidationIssue[]): void {
  if (!node || typeof node !== 'object' || Array.isArray(node)) {
    issues.push({ path, message: 'predicate must be an object' });
    return;
  }
  const obj = node as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length !== 1) {
    issues.push({ path, message: 'predicate object must have exactly one operator key' });
    return;
  }
  const op = keys[0];
  if (op === 'all' || op === 'any') {
    if (!Array.isArray(obj[op])) {
      issues.push({ path: `${path}.${op}`, message: `${op} must be an array` });
      return;
    }
    (obj[op] as unknown[]).forEach((child, idx) => validateJsonPredicate(child, `${path}.${op}[${idx}]`, issues));
  } else if (op === 'not') {
    validateJsonPredicate(obj.not, `${path}.not`, issues);
  } else if (op === 'eq' || op === 'neq' || op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') {
    const pair = obj[op];
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string') {
      issues.push({ path: `${path}.${op}`, message: `${op} must be a [factKey, value] tuple` });
    } else if ((op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') && typeof pair[1] !== 'number') {
      issues.push({ path: `${path}.${op}[1]`, message: `${op} requires a numeric right-hand side` });
    }
  } else {
    issues.push({ path, message: `unsupported predicate operator "${op}"` });
  }
}

export function validateWorkspaceIndex(raw: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return [{ path: '$', message: 'workspace index must be an object' }];
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version !== ROUTE_SCHEMA_VERSION) {
    issues.push({ path: '$.version', message: `workspace index version must be ${ROUTE_SCHEMA_VERSION}` });
  }
  for (const field of ['owners', 'facts', 'evidence']) {
    if (!obj[field] || typeof obj[field] !== 'object' || Array.isArray(obj[field])) {
      issues.push({ path: `$.${field}`, message: `${field} must be an object map` });
    }
  }
  for (const field of ['actions', 'goals', 'ambiguities', 'gaps']) {
    if (!Array.isArray(obj[field])) {
      issues.push({ path: `$.${field}`, message: `${field} must be an array` });
    }
  }
  return issues;
}
