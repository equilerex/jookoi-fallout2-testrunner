// Offline graph & mod adapter: validates input, normalizes owners/facts/actions,
// preserves original IDs, records absent inputs and ambiguous bindings without merging owners.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  canonicalPredicateKey,
  iqGuardPredicate,
  parseValueExpr,
  parseWhenList,
  type GlobalResolution,
  type ParseContext,
} from './predicate.ts';
import {
  ROUTE_SCHEMA_VERSION,
  validateRawGraph,
  type ActionRecord,
  type AmbiguityRecord,
  type EvidenceRecord,
  type FactRecord,
  type GapRecord,
  type NormalizedOwner,
  type OutcomeChange,
  type OutcomeClass,
  type OutcomeRecord,
  type PredicateExpr,
  type WorkspaceIndex,
} from './schema.ts';

export interface RawGraphNode {
  id: string;
  kind: string;
  label: string;
  title?: string;
  town?: string;
  props?: Record<string, any>;
}

export interface RawGraphEdge {
  from: string;
  to: string;
  relation: string;
  evidence?: any;
  [key: string]: any;
}

export interface RawGraph {
  version?: number;
  graph_schema_version?: number;
  builder_version?: string;
  language?: string;
  include_base?: boolean;
  source_manifest?: Array<{ source: string; path: string; size: number; modified: number; sha256?: string }>;
  project?: string;
  engine?: string;
  coverage?: Array<{ domain: string; status: string; detail?: string; notice?: boolean }>;
  nodes: RawGraphNode[];
  edges: RawGraphEdge[];
  actions?: ActionRecord[];
}

export interface AdapterOptions {
  graphPath: string;
  graphLabel?: string;
  modPath?: string;
  language?: string;
}

export interface AdaptedGraphData {
  index: WorkspaceIndex;
  rawGraph: RawGraph;
  resolveGlobal: (nameOrNumber: string) => GlobalResolution;
  scriptMaps: Map<string, string[]>;
  messages: Map<string, Map<number, string>>;
}

// Decode a packed Fallout 2 object script ID (type << 24 | 1-based-line) into 0-based index & 1-based list number.
export function decodePackedObjectScriptRef(packed: number): { kind: number; zeroBasedIndex: number; oneBasedListNumber: number } | null {
  if (packed === -1 || (packed & 0xffffff) === 0) return null;
  const kind = (packed >>> 24) & 0xff;
  const oneBasedListNumber = packed & 0xffffff;
  return { kind, zeroBasedIndex: oneBasedListNumber - 1, oneBasedListNumber };
}

const TERMINAL_EFFECTS = new Set(['endgame_slideshow', 'endgame_movie', 'signal_end_game']);

const TRIGGER_VERBS: Record<string, string> = {
  talk_p_proc: 'talk',
  use_p_proc: 'use',
  use_obj_on_p_proc: 'use-item',
  use_skill_on_p_proc: 'use-skill',
  map_enter_p_proc: 'map-enter',
  map_exit_p_proc: 'exit',
  map_update_p_proc: 'map-update',
  spatial_p_proc: 'spatial',
  timed_event_p_proc: 'timer',
  destroy_p_proc: 'destroy',
  combat_p_proc: 'combat',
};

function sha256(content: string | Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex').slice(0, 16);
}

function makeGlobalResolver(varsByLabel: Map<string, RawGraphNode[]>, varsByNumber: Map<number, RawGraphNode[]>): (nameOrNumber: string) => GlobalResolution {
  return (nameOrNumber: string): GlobalResolution => {
    const trimmed = nameOrNumber.trim();
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      const byNum = varsByNumber.get(num);
      if (byNum && byNum.length > 1) {
        return { status: 'ambiguous', candidates: byNum.map((node) => node.id), reason: `ambiguous global number ${num}` };
      }
      return { status: 'resolved', key: `global:${num}` };
    }
    const matches = varsByLabel.get(trimmed.toLowerCase());
    if (!matches || matches.length === 0) return { status: 'unresolved', reason: `unknown global variable label "${trimmed}"` };
    if (matches.length > 1) {
      return {
        status: 'ambiguous',
        candidates: matches.map((node) => (typeof node.props?.number === 'number' ? `global:${node.props.number}` : node.id)),
        reason: `ambiguous global variable label "${trimmed}"`,
      };
    }
    const num = matches[0].props?.number;
    if (typeof num !== 'number') return { status: 'unresolved', reason: `variable "${trimmed}" has no numeric index` };
    return { status: 'resolved', key: `global:${num}` };
  };
}

export function createGraphGlobalResolver(graph: RawGraph): (nameOrNumber: string) => GlobalResolution {
  const varsByLabel = new Map<string, RawGraphNode[]>();
  const varsByNumber = new Map<number, RawGraphNode[]>();
  for (const node of graph.nodes) {
    if (node.kind !== 'variable') continue;
    const label = node.label.toLowerCase();
    if (!varsByLabel.has(label)) varsByLabel.set(label, []);
    varsByLabel.get(label)!.push(node);
    const number = node.props?.number;
    if (typeof number === 'number') {
      if (!varsByNumber.has(number)) varsByNumber.set(number, []);
      varsByNumber.get(number)!.push(node);
    }
  }
  return makeGlobalResolver(varsByLabel, varsByNumber);
}

function parseMsgFile(filePath: string): Map<number, string> {
  const text = fs.readFileSync(filePath, 'utf8');
  const map = new Map<number, string>();
  for (const match of text.matchAll(/\{(\d+)\}\{[^}]*\}\{([^}]*)\}/g)) {
    map.set(Number(match[1]), match[2].replace(/\s+/g, ' ').trim());
  }
  return map;
}

function listRelevantModFiles(rootDir: string): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    const abs = rel ? path.join(rootDir, rel) : rootDir;
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const nextRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (entry.name !== '.git' && entry.name.toLowerCase() !== 'art' && entry.name.toLowerCase() !== 'sound') {
          walk(nextRel);
        }
      } else if (/^(scripts\.lst)$/i.test(entry.name) || /\.msg$/i.test(entry.name)) {
        out.push(nextRel);
      }
    }
  };
  walk('');
  return out;
}

export function adaptGraph(raw: unknown, options: AdapterOptions): AdaptedGraphData {
  const issues = validateRawGraph(raw);
  if (issues.length) {
    const summary = issues.slice(0, 5).map((i) => `${i.path}: ${i.message}`).join('; ');
    throw new Error(`Invalid dependency graph: ${summary}`);
  }
  const graph = raw as RawGraph;
  const graphHash = sha256(JSON.stringify(graph));
  const language = (options.language ?? graph.language ?? 'english').toLowerCase();

  const evidence: Record<string, EvidenceRecord> = {};
  let evSeq = 0;
  const addEvidence = (rec: Omit<EvidenceRecord, 'id'>): string => {
    const id = `ev:${++evSeq}`;
    evidence[id] = { id, graphHash, ...rec };
    return id;
  };

  const owners: Record<string, NormalizedOwner> = {};
  const facts: Record<string, FactRecord> = {};
  const ambiguities: AmbiguityRecord[] = [];
  const gaps: GapRecord[] = [];
  let ambSeq = 0;
  let gapSeq = 0;

  const addAmbiguity = (rec: Omit<AmbiguityRecord, 'id'>) => {
    ambiguities.push({ id: `amb:${++ambSeq}`, ...rec });
  };
  const addGap = (rec: Omit<GapRecord, 'id'>) => {
    gaps.push({ id: `gap:${++gapSeq}`, ...rec });
  };

  // 1. Index all nodes as distinct owners keyed by their unique ID (never merged by label).
  const varsByLabel = new Map<string, RawGraphNode[]>();
  const varsByNumber = new Map<number, RawGraphNode[]>();
  const scriptsByLabel = new Map<string, RawGraphNode[]>();
  const questsByLabel = new Map<string, RawGraphNode[]>();

  for (const node of graph.nodes) {
    const evId = addEvidence({ sourceKind: 'graph-node', nodeId: node.id, detail: `${node.kind} ${node.label}` });
    const props = node.props ?? {};
    const num = typeof props.number === 'number' ? props.number : undefined;
    const initial = typeof props.initial === 'number' ? props.initial : undefined;
    const procedures = props.procedures && typeof props.procedures === 'object'
      ? props.procedures as Record<string, any>
      : undefined;
    const safeNeutralExitOptions = procedures
      ? Object.values(procedures).flatMap((sourceProc: any) => (sourceProc.options ?? []).flatMap((option: any) => {
        const handler = typeof option.to === 'string' ? procedures[option.to] : undefined;
        if (
          option.reaction !== 'neutral'
          || typeof option.messageListId !== 'number'
          || typeof option.msg !== 'number'
          || !handler
          || (handler.effects?.length ?? 0) > 0
          || (handler.calls?.length ?? 0) > 0
          || (handler.options?.length ?? 0) > 0
        ) return [];
        return [{ handler: option.to, messageListId: option.messageListId, messageId: option.msg }];
      }))
      : [];

    owners[node.id] = {
      id: node.id,
      kind: node.kind,
      label: node.label,
      title: node.title,
      town: node.town ?? props.town,
      originalId: node.id,
      number: num,
      initial,
      hasProcedures: Boolean(props.procedures && typeof props.procedures === 'object' && Object.keys(props.procedures).length > 0),
      ...(safeNeutralExitOptions.length ? { safeNeutralExitOptions } : {}),
      ...(Array.isArray(props.scriptListIndices) && props.scriptListIndices.length === 1
        ? { scriptListIndex: props.scriptListIndices[0] }
        : typeof props.scriptListIndex === 'number' ? { scriptListIndex: props.scriptListIndex } : {}),
      evidenceId: evId,
    };

    if (node.kind === 'variable') {
      const labelKey = node.label.toLowerCase();
      if (!varsByLabel.has(labelKey)) varsByLabel.set(labelKey, []);
      varsByLabel.get(labelKey)!.push(node);

      if (num !== undefined) {
        if (!varsByNumber.has(num)) varsByNumber.set(num, []);
        varsByNumber.get(num)!.push(node);
        const factKey = `global:${num}`;
        if (!facts[factKey]) {
          facts[factKey] = {
            key: factKey,
            scope: 'global',
            ownerId: node.id,
            label: node.label,
            known: initial !== undefined,
            value: initial,
            origin: initial !== undefined ? 'declared-default' : 'unknown',
            validity: 'predicted',
            evidenceIds: [evId],
          };
        }
      }
    } else if (node.kind === 'script') {
      const labelKey = node.label.toLowerCase();
      if (!scriptsByLabel.has(labelKey)) scriptsByLabel.set(labelKey, []);
      scriptsByLabel.get(labelKey)!.push(node);
    } else if (node.kind === 'quest') {
      const labelKey = node.label.toLowerCase();
      if (!questsByLabel.has(labelKey)) questsByLabel.set(labelKey, []);
      questsByLabel.get(labelKey)!.push(node);
    }
  }

  // Record ambiguous labels without merging owners.
  for (const [, list] of varsByLabel) {
    if (list.length > 1) {
      addAmbiguity({
        kind: 'variable-label',
        label: list[0].label,
        candidates: list.map((n) => n.id),
        detail: `variable label "${list[0].label}" matches ${list.length} distinct owners: ${list.map((n) => n.id).join(', ')}`,
        evidenceIds: list.map((n) => owners[n.id].evidenceId),
      });
    }
  }
  for (const [num, list] of varsByNumber) {
    if (list.length > 1) {
      addAmbiguity({
        kind: 'binding',
        label: `global:${num}`,
        candidates: list.map((n) => n.id),
        detail: `global variable number ${num} is claimed by ${list.length} variable nodes`,
        evidenceIds: list.map((n) => owners[n.id].evidenceId),
      });
    }
  }
  for (const [, list] of scriptsByLabel) {
    if (list.length > 1) {
      addAmbiguity({
        kind: 'script-label',
        label: list[0].label,
        candidates: list.map((n) => n.id),
        detail: `script label "${list[0].label}" matches ${list.length} distinct script nodes`,
        evidenceIds: list.map((n) => owners[n.id].evidenceId),
      });
    }
  }
  for (const [, list] of questsByLabel) {
    if (list.length > 1) {
      addAmbiguity({
        kind: 'quest-label',
        label: list[0].label,
        candidates: list.map((n) => n.id),
        detail: `quest label "${list[0].label}" matches ${list.length} distinct quest nodes`,
        evidenceIds: list.map((n) => owners[n.id].evidenceId),
      });
    }
  }

  // Global variable resolution respects ambiguous labels (never silently picks one).
  const resolveGlobal = makeGlobalResolver(varsByLabel, varsByNumber);

  // Map-to-script attachments from edges.
  const scriptMaps = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (edge.relation === 'has script') {
      if (!scriptMaps.has(edge.to)) scriptMaps.set(edge.to, []);
      scriptMaps.get(edge.to)!.push(edge.from);
    }
  }

  // 2. Import coverage notices & report absent scanner inputs.
  if (!graph.coverage || graph.coverage.length === 0) {
    const evId = addEvidence({ sourceKind: 'coverage', detail: 'graph.coverage absent' });
    addGap({
      domain: 'scanner-coverage',
      status: 'absent',
      detail: 'graph has no coverage metadata; scan completeness is unknown',
      evidenceIds: [evId],
    });
  } else {
    for (const cov of graph.coverage) {
      if (cov.notice || /partial|unreadable|skipped|needs|missing|absent/i.test(cov.status)) {
        const evId = addEvidence({ sourceKind: 'coverage', detail: `${cov.domain}: ${cov.status}` });
        addGap({
          domain: cov.domain,
          status: /unreadable/i.test(cov.status) ? 'unreadable' : /missing|absent|skipped/i.test(cov.status) ? 'absent' : 'partial',
          detail: cov.detail ?? cov.status,
          evidenceIds: [evId],
        });
      }
    }
  }

  const scriptNodes = graph.nodes.filter((n) => n.kind === 'script');
  const scriptsWithoutProcs = scriptNodes.filter((n) => !owners[n.id].hasProcedures);
  if (scriptNodes.length > 0 && scriptsWithoutProcs.length > 0) {
    addGap({
      domain: 'procedures',
      status: scriptsWithoutProcs.length === scriptNodes.length ? 'absent' : 'partial',
      detail: `${scriptsWithoutProcs.length} of ${scriptNodes.length} script(s) have no compiled procedure trace`,
      evidenceIds: scriptsWithoutProcs.slice(0, 5).map((n) => owners[n.id].evidenceId),
    });
  }

  // 3. Mod folder enrichment (scripts.lst & .msg files) without silently picking largest/first.
  const messages = new Map<string, Map<number, string>>();
  const dialogueMessageEvidence = new Map<string, string>();
  if (graph.graph_schema_version && graph.graph_schema_version >= 2) {
    // Builder output already resolves effective archive/mod layering and joins message
    // references to script callsites. Never rescan an arbitrary loose folder for facts.
    for (const edge of graph.edges) {
      if (edge.relation !== 'uses message file') continue;
      const owner = owners[edge.from];
      if (owner && edge.to.startsWith('message-file:')) owner.msgFile ??= edge.to.slice('message-file:'.length);
      for (const ref of edge.evidence ?? []) {
        if (typeof ref.message_id !== 'number' || typeof ref.message_list_id !== 'number'
          || typeof ref.procedure !== 'string' || typeof ref.offset !== 'number' || typeof ref.text !== 'string') continue;
        const key = [edge.from, ref.procedure, ref.offset, ref.message_list_id, ref.message_id].join('|');
        dialogueMessageEvidence.set(key, ref.text);
        if (!messages.has(edge.from)) messages.set(edge.from, new Map());
        messages.get(edge.from)!.set(ref.message_id, ref.text);
      }
    }
    for (const sNode of scriptNodes) {
      const indices = sNode.props?.scriptListIndices;
      if (Array.isArray(indices) && indices.length > 1) {
        addAmbiguity({
          kind: 'binding', label: sNode.label, candidates: indices.map((n: number) => `scripts.lst:${n}`),
          detail: `script "${sNode.label}" appears multiple times in the builder-resolved script list`,
          evidenceIds: [owners[sNode.id].evidenceId],
        });
      }
    }
  } else if (!options.modPath) {
    addGap({
      domain: 'mod-folder',
      status: 'absent',
      detail: 'no --mod folder supplied; script list indices and dialog message text are absent',
      evidenceIds: [],
    });
  } else if (!fs.existsSync(options.modPath)) {
    addGap({
      domain: 'mod-folder',
      status: 'absent',
      detail: `mod folder not found: ${options.modPath}`,
      evidenceIds: [],
    });
  } else {
    const modRoot = path.resolve(options.modPath);
    const modFiles = listRelevantModFiles(modRoot);

    // scripts.lst resolution
    const scriptLists = modFiles.filter((f) => path.basename(f).toLowerCase() === 'scripts.lst');
    if (scriptLists.length === 0) {
      addGap({
        domain: 'scripts.lst',
        status: 'absent',
        detail: `no scripts.lst found under ${modRoot}`,
        evidenceIds: [],
      });
    } else if (scriptLists.length > 1) {
      const evIds = scriptLists.map((f) => addEvidence({ sourceKind: 'mod-file', file: f, detail: 'ambiguous scripts.lst candidate' }));
      addAmbiguity({
        kind: 'scripts-lst',
        label: 'scripts.lst',
        candidates: scriptLists,
        detail: `found ${scriptLists.length} scripts.lst files; refusing to guess largest or first`,
        evidenceIds: evIds,
      });
      addGap({
        domain: 'scripts.lst',
        status: 'ambiguous',
        detail: `multiple scripts.lst files (${scriptLists.join(', ')}); 1-based script indices left unresolved`,
        evidenceIds: evIds,
      });
    } else {
      const listPath = path.join(modRoot, scriptLists[0]);
      const rawList = fs.readFileSync(listPath, 'latin1');
      const lines = rawList.split(/\r?\n/);
      const lineIndexByScript = new Map<string, number[]>();
      lines.forEach((line, idx) => {
        const name = line.split(/[;#]/)[0].trim().replace(/\.int$/i, '').toLowerCase();
        if (!name) return;
        if (!lineIndexByScript.has(name)) lineIndexByScript.set(name, []);
        lineIndexByScript.get(name)!.push(idx + 1); // 1-based script list number
      });
      for (const sNode of scriptNodes) {
        const indices = lineIndexByScript.get(sNode.label.toLowerCase());
        if (!indices || indices.length === 0) continue;
        if (indices.length > 1) {
          addAmbiguity({
            kind: 'binding',
            label: sNode.label,
            candidates: indices.map((n) => `scripts.lst:${n}`),
            detail: `script "${sNode.label}" appears multiple times in ${scriptLists[0]}`,
            evidenceIds: [owners[sNode.id].evidenceId],
          });
        } else {
          owners[sNode.id].scriptListIndex = indices[0];
        }
      }
    }

    // .msg resolution for scripts
    const msgFiles = modFiles.filter((f) => f.toLowerCase().endsWith('.msg'));
    for (const sNode of scriptNodes) {
      const targetName = `${sNode.label.toLowerCase()}.msg`;
      const langMatches = msgFiles.filter(
        (f) => path.basename(f).toLowerCase() === targetName && f.toLowerCase().includes(`/${language}/`),
      );
      const anyMatches = langMatches.length
        ? langMatches
        : msgFiles.filter((f) => path.basename(f).toLowerCase() === targetName);

      if (anyMatches.length > 1) {
        const evIds = anyMatches.map((f) => addEvidence({ sourceKind: 'mod-file', file: f, scriptId: sNode.id, detail: 'ambiguous .msg candidate' }));
        addAmbiguity({
          kind: 'msg-file',
          label: `${sNode.label}.msg`,
          candidates: anyMatches,
          detail: `found ${anyMatches.length} .msg files for ${sNode.id}; refusing to pick first`,
          evidenceIds: evIds,
        });
      } else if (anyMatches.length === 1) {
        const full = path.join(modRoot, anyMatches[0]);
        owners[sNode.id].msgFile = anyMatches[0];
        messages.set(sNode.id, parseMsgFile(full));
      } else if (owners[sNode.id].hasProcedures) {
        const procs = sNode.props?.procedures ?? {};
        const hasDialog = Object.values(procs).some(
          (p: any) => (p.options?.length ?? 0) > 0 || (p.replies?.length ?? 0) > 0,
        );
        if (hasDialog) {
          addGap({
            domain: 'dialog-msg',
            status: 'absent',
            detail: `no ${sNode.label}.msg found for dialogue script ${sNode.id}`,
            evidenceIds: [owners[sNode.id].evidenceId],
          });
        }
      }
    }
  }

  // 4. Derive ActionRecords from procedure triggers & reachable chains, plus any pre-normalized actions.
  const actions: ActionRecord[] = [];
  let totalRouteFrames = 0;
  let totalRouteOutcomes = 0;
  let boundedBranchCount = 0;
  if (Array.isArray(graph.actions)) {
    for (const act of graph.actions) {
      const evId = addEvidence({ sourceKind: 'graph-node', nodeId: act.id, detail: `action ${act.verb} ${act.targetSelector}` });
      actions.push({
        ...act,
        evidenceIds: act.evidenceIds?.length ? act.evidenceIds : [evId],
      });
    }
  }

  for (const sNode of scriptNodes) {
    const procs = sNode.props?.procedures as Record<string, any> | undefined;
    if (!procs) continue;
    const maps = scriptMaps.get(sNode.id) ?? [];
    const uniqueMapId = maps.length === 1 ? maps[0] : undefined;

    for (const [procName] of Object.entries(procs)) {
      const verb = TRIGGER_VERBS[procName];
      if (!verb) continue;
      const outcomes: OutcomeRecord[] = [];
      let outIdx = 0;

      // Deterministic BFS from a trigger procedure. Bound repeated traversal of the
      // same callsite per target, while giving every distinct sibling callsite a turn.
      // Persisted outcomes are delivered in separate index shards.
      const MAX_CONTEXTS_PER_CALLSITE = 2;
      const seenOutcomes = new Set<string>();
      const scheduledCallsites = new Map<string, number>();
      let boundedBranchesForTrigger = 0;

      interface BfsFrame {
        procName: string;
        pathGuards: PredicateExpr[];
        pendingChoiceGuards: PredicateExpr[];
        visitedInPath: Set<string>;
        optionSteps: number;
        depth: number;
        offended: boolean;
        pathTrace: string[];
        choices: Array<{ sourceScriptId?: string; handlerIndex?: number | null; msg?: number | null; messageListId?: number | null; offset?: number | null; text?: string; handler?: string | null; to?: string | null; reaction?: string | null; iq?: number | null; guard?: PredicateExpr }>;
      }

      const queue: BfsFrame[] = [
        {
          procName,
          pathGuards: [],
          pendingChoiceGuards: [],
          visitedInPath: new Set([procName]),
          optionSteps: 0,
          depth: 0,
          offended: false,
          pathTrace: [procName],
          choices: [],
        },
      ];
      while (queue.length > 0) {
        const frame = queue.shift()!;
        const proc = procs[frame.procName];
        if (!proc) continue;
        totalRouteFrames++;

        const ctx: ParseContext = {
          scriptId: sNode.id,
          mapId: uniqueMapId,
          procedure: frame.procName,
          resolveGlobal,
        };

        for (const eff of proc.effects ?? []) {
          const effGuard = parseWhenList(eff.when, ctx);
          const combinedGuard = combineGuards([...frame.pathGuards, effGuard]);
          const { change, outcomeClass } = normalizeEffect(eff, ctx);
          const dedupeKey = `${change.factKey}|${change.raw ?? ''}|${canonicalPredicateKey(combinedGuard)}|${frame.choices.map((c) => `${c.to ?? '?'}:${c.messageListId ?? '?'}:${c.msg ?? '?'}:${c.offset ?? '?'}`).join(',')}`;
          if (seenOutcomes.has(dedupeKey)) continue;
          seenOutcomes.add(dedupeKey);

          const evId = addEvidence({
            sourceKind: 'procedure-effect',
            scriptId: sNode.id,
            procedure: frame.procName,
            ...(typeof eff.offset === 'number' ? { offset: eff.offset } : {}),
            detail: `${eff.do}(${(eff.args ?? []).join(', ')}) via ${frame.pathTrace.join('->')}`,
          });
          outcomes.push({
            id: `out:${sNode.id}:${procName}:${++outIdx}`,
            guard: combinedGuard,
            changes: [change],
            elapsedTime: frame.optionSteps + 1,
            outcomeClass: frame.offended && outcomeClass === 'success' ? 'refusal' : outcomeClass,
            irreversible: outcomeClass === 'terminal',
            ...(typeof eff.offset === 'number' ? { compiledOffset: eff.offset } : {}),
            ...(typeof eff.branchOffset === 'number' ? { branchOffset: eff.branchOffset } : {}),
            ...(eff.do === 'add_timer_event' && eff.args?.length >= 3
              ? { delayedCallback: { delayTicks: Number(eff.args[1]) || 0, param: Number(eff.args[2]) || 0 } }
              : {}),
            ...(frame.choices.length ? { dialogueChoices: frame.choices } : {}),
            postChoiceGuard: combineGuards([...frame.pendingChoiceGuards, effGuard]),
            evidenceIds: [evId],
          });
          totalRouteOutcomes++;
        }

        // Follow calls to other procedures within the same script.
        for (const [callIndex, call] of (proc.calls ?? []).entries()) {
          const target = call.to;
          if (!target || !procs[target] || frame.visitedInPath.has(target)) continue;
          const callsiteKey = `call:${frame.procName}:${call.offset ?? callIndex}:${target}`;
          const scheduled = scheduledCallsites.get(callsiteKey) ?? 0;
          if (scheduled >= MAX_CONTEXTS_PER_CALLSITE) { boundedBranchesForTrigger++; continue; }
          scheduledCallsites.set(callsiteKey, scheduled + 1);
          const callGuard = parseWhenList(call.when, ctx);
          const nextVisited = new Set(frame.visitedInPath);
          nextVisited.add(target);
          queue.push({
            procName: target,
            pathGuards: [...frame.pathGuards, callGuard],
            pendingChoiceGuards: [...frame.pendingChoiceGuards, callGuard],
            visitedInPath: nextVisited,
            optionSteps: frame.optionSteps,
            depth: frame.depth + 1,
            offended: frame.offended,
            pathTrace: [...frame.pathTrace, target],
            choices: frame.choices,
          });
        }

        // Follow dialogue options to target procedures.
        for (const [optionIndex, opt] of (proc.options ?? []).entries()) {
          const target = opt.to;
          if (!target || !procs[target] || frame.visitedInPath.has(target)) continue;
          const callsiteKey = `option:${frame.procName}:${opt.offset ?? optionIndex}:${target}`;
          const scheduled = scheduledCallsites.get(callsiteKey) ?? 0;
          if (scheduled >= MAX_CONTEXTS_PER_CALLSITE) { boundedBranchesForTrigger++; continue; }
          scheduledCallsites.set(callsiteKey, scheduled + 1);
          const extra: PredicateExpr[] = [];
          if (typeof opt.iq === 'number') extra.push(iqGuardPredicate(opt.iq));
          const optGuard = parseWhenList(opt.when, ctx, extra);
          const nextVisited = new Set(frame.visitedInPath);
          nextVisited.add(target);
          const msgId = typeof opt.msg === 'number' ? opt.msg : null;
          const messageListId = typeof opt.messageListId === 'number' ? opt.messageListId : null;
          const offset = typeof opt.offset === 'number' ? opt.offset : null;
          const handlerIndex = typeof opt.toProcedureIndex === 'number' ? opt.toProcedureIndex : null;
          const exactKey = messageListId !== null && offset !== null && msgId !== null
            ? [sNode.id, frame.procName, offset, messageListId, msgId].join('|') : '';
          const msgText = exactKey ? dialogueMessageEvidence.get(exactKey) : undefined;
          queue.push({
            procName: target,
            pathGuards: [...frame.pathGuards, optGuard],
            pendingChoiceGuards: [],
            visitedInPath: nextVisited,
            optionSteps: frame.optionSteps + 1,
            depth: frame.depth + 1,
            offended: frame.offended || opt.reaction === 'bad',
            pathTrace: [...frame.pathTrace, `opt(${opt.msg ?? '?'})->${target}`],
            choices: [...frame.choices, { sourceScriptId: sNode.id, handlerIndex, msg: msgId, messageListId, offset, text: msgText, handler: target, to: target, reaction: opt.reaction ?? null, iq: opt.iq ?? null, guard: combineGuards([...frame.pendingChoiceGuards, optGuard]) }],
          });
        }
      }

      boundedBranchCount += boundedBranchesForTrigger;

      if (outcomes.length > 0) {
        actions.push({
          id: `act:${sNode.id}:${procName}`,
          verb,
          targetSelector: owners[sNode.id].scriptListIndex
            ? `script-index:${owners[sNode.id].scriptListIndex}`
            : sNode.id,
          trigger: procName,
          precondition: { kind: 'const', value: true },
          outcomes,
          estimatedCost: 1,
          dependencies: [sNode.id, ...maps],
          evidenceIds: [owners[sNode.id].evidenceId],
        });
      }
    }
  }

  if (boundedBranchCount) {
    addGap({
      domain: 'route-expansion',
      status: 'partial',
      detail: `route traversal visited ${totalRouteFrames} procedure frames and produced ${totalRouteOutcomes} outcomes; ${boundedBranchCount} repeated callsite contexts were not expanded after the per-callsite visit limit`,
      evidenceIds: scriptNodes.slice(0, 8).map((node) => owners[node.id].evidenceId),
    });
  }

  const index: WorkspaceIndex = {
    version: ROUTE_SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    source: {
      graphPath: options.graphLabel ?? path.resolve(options.graphPath),
      graphHash,
      graphSchemaVersion: graph.graph_schema_version,
      builderVersion: graph.builder_version,
      language,
      includeBase: graph.include_base,
      sourceManifest: graph.source_manifest,
      modPath: options.modPath ? path.resolve(options.modPath) : undefined,
      project: graph.project,
      engine: graph.engine,
    },
    owners,
    facts,
    actions,
    goals: [],
    ambiguities,
    gaps,
    evidence,
  };

  return { index, rawGraph: graph, resolveGlobal, scriptMaps, messages };
}

function combineGuards(guards: PredicateExpr[]): PredicateExpr {
  const flat: PredicateExpr[] = [];
  for (const g of guards) {
    if (g.kind === 'const' && g.value === true) continue;
    if (g.kind === 'all') flat.push(...g.items);
    else flat.push(g);
  }
  if (flat.length === 0) return { kind: 'const', value: true };
  if (flat.length === 1) return flat[0];
  return { kind: 'all', items: flat };
}

function normalizeEffect(
  eff: { do: string; args?: string[] },
  ctx: ParseContext,
): { change: OutcomeChange; outcomeClass: OutcomeClass } {
  const args = eff.args ?? [];
  if (TERMINAL_EFFECTS.has(eff.do)) {
    const scopedEnding = `ending:${eff.do}:${ctx.scriptId}:${ctx.procedure ?? 'unknown'}`;
    return {
      change: { factKey: scopedEnding, op: 'trigger', value: true, raw: `${eff.do}(${args.join(', ')})` },
      outcomeClass: 'terminal',
    };
  }
  if (eff.do === 'set_global_var' && args.length >= 2) {
    const res = ctx.resolveGlobal(args[0]);
    const valExpr = parseValueExpr(args[1], ctx);
    const factKey = res.status === 'resolved' ? res.key : `global:unresolved(${args[0]})`;
    return {
      change: {
        factKey,
        op: 'set',
        value: valExpr.kind === 'literal' ? valExpr.value : undefined,
        valueExpr: valExpr,
        raw: `set_global_var(${args[0]}, ${args[1]})`,
      },
      outcomeClass: 'success',
    };
  }
  if (eff.do === 'set_local_var' && args.length >= 2) {
    const valExpr = parseValueExpr(args[1], ctx);
    return {
      change: {
        factKey: `local:${ctx.scriptId}:${args[0]}`,
        op: 'set',
        value: valExpr.kind === 'literal' ? valExpr.value : undefined,
        valueExpr: valExpr,
        raw: `set_local_var(${args[0]}, ${args[1]})`,
      },
      outcomeClass: 'success',
    };
  }
  if (eff.do === 'set_map_var' && args.length >= 2) {
    const mapScope = ctx.mapId ?? `unscoped(${ctx.scriptId})`;
    const valExpr = parseValueExpr(args[1], ctx);
    return {
      change: {
        factKey: `map:${mapScope}:${args[0]}`,
        op: 'set',
        value: valExpr.kind === 'literal' ? valExpr.value : undefined,
        valueExpr: valExpr,
        raw: `set_map_var(${args[0]}, ${args[1]})`,
      },
      outcomeClass: 'success',
    };
  }
  if (eff.do === 'item_caps_adjust' && args.length >= 2) {
    const actor = args[0] === 'dude_obj' ? 'dude' : args[0];
    const delta = Number(args[1]);
    return {
      change: {
        factKey: `caps:${actor}`,
        op: Number.isFinite(delta) ? 'delta' : 'unknown',
        delta: Number.isFinite(delta) ? delta : undefined,
        raw: `item_caps_adjust(${args[0]}, ${args[1]})`,
      },
      outcomeClass: 'success',
    };
  }
  if ((eff.do === 'add_mult_objs_to_inven' || eff.do === 'rm_mult_objs_from_inven') && args.length >= 3) {
    const actor = args[0] === 'dude_obj' ? 'dude' : args[0];
    const count = Number(args[2]);
    const sign = eff.do.startsWith('rm_') ? -1 : 1;
    return {
      change: {
        factKey: `item:${actor}:${args[1]}`,
        op: Number.isFinite(count) ? 'delta' : 'unknown',
        delta: Number.isFinite(count) ? sign * count : undefined,
        raw: `${eff.do}(${args.join(', ')})`,
      },
      outcomeClass: 'success',
    };
  }
  if (eff.do === 'load_map' && args.length >= 1) {
    return {
      change: {
        factKey: 'location:map',
        op: 'set',
        value: args[0].replace(/^"|"$/g, ''),
        raw: `load_map(${args.join(', ')})`,
      },
      outcomeClass: 'success',
    };
  }
  return {
    change: {
      factKey: `effect:${eff.do}`,
      op: 'unknown',
      raw: `${eff.do}(${args.join(', ')})`,
    },
    outcomeClass: 'success',
  };
}
