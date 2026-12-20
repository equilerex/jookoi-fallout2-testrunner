// CE test-agent protocol v2 controller and session abstraction.
// Respects the 4095-byte inbound line limit, fixed field order, capability negotiation,
// and leaves unsupported/invalid reads as unknown.

import { bundledEngine } from '../runtime-paths.ts';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { DialogueChoiceMeta } from './schema.ts';

export const MAX_INBOUND_LINE_BYTES = 4095;

export interface CeCapabilities {
  version: number;
  capabilities: string[];
}

export interface CeReadResult {
  factKey: string;
  status: 'ok' | 'absent' | 'unsupported' | 'error';
  value?: number | string | boolean;
  revision: number;
  detail?: string;
}

export interface ExecutableAction {
  actionId: string;
  outcomeId: string;
  verb: string;
  targetSelector: string;
  scriptListIndex?: number;
  dialogueChoices?: DialogueChoiceMeta[];
  expectedFactKeys: string[];
}

export interface CeEvent {
  type: string;
  name?: string;
  id?: number;
  from?: number;
  to?: number;
  script?: string;
  proc?: string;
  offset?: number;
  text?: string;
  [key: string]: unknown;
}

export interface CeExecutionResult {
  accepted: boolean;
  interrupted?: boolean;
  refused?: boolean;
  reason?: string;
  revisionBefore: number;
  revisionAfter: number;
  events: CeEvent[];
  postTransitionReads: Record<string, CeReadResult>;
  confirmedDialogueHandlers?: string[];
}

export interface CeSession {
  hello(): Promise<CeCapabilities>;
  readFact(factKey: string): Promise<CeReadResult>;
  listActions?(radius?: number): Promise<LiveActionList>;
  executeAction(action: ExecutableAction): Promise<CeExecutionResult>;
  saveCheckpoint(name: string): Promise<{ ok: boolean; revision: number; detail?: string }>;
  loadCheckpoint(name: string): Promise<{ ok: boolean; revision: number; detail?: string }>;
  restartNewGame(): Promise<{ ok: boolean; revision: number }>;
  close(): Promise<void>;
}

// Fallout 2 stat/skill/perk numeric indices for CE protocol v2 commands.
export const STAT_IDS: Record<string, number> = {
  strength: 0,
  perception: 1,
  endurance: 2,
  charisma: 3,
  intelligence: 4,
  agility: 5,
  luck: 6,
  max_hp: 7,
  hp: 35,
};

export const SKILL_IDS: Record<string, number> = {
  small_guns: 0,
  big_guns: 1,
  energy_weapons: 2,
  unarmed: 3,
  melee_weapons: 4,
  throwing: 5,
  first_aid: 6,
  doctor: 7,
  sneak: 8,
  lockpick: 9,
  steal: 10,
  traps: 11,
  science: 12,
  repair: 13,
  speech: 14,
  barter: 15,
  gambling: 16,
  outdoorsman: 17,
};

export const PERK_IDS: Record<string, number> = {
  smooth_talker: 40,
};

// Format a protocol v2 read command with exact field order matching test_agent.cc sscanf patterns.
export function buildReadCommand(factKey: string, caps: Set<string>): { cmdLine: string; expectedType: string } | { unsupported: string } {
  if (factKey.startsWith('global:')) {
    const id = Number(factKey.slice('global:'.length));
    if (!Number.isInteger(id) || id < 0) return { unsupported: `invalid global key ${factKey}` };
    if (!caps.has('gvar')) return { unsupported: 'gvar capability not negotiated' };
    return { cmdLine: `{"cmd":"get_gvar","id":${id}}`, expectedType: 'gvar' };
  }
  if (factKey.startsWith('map:')) {
    const parts = factKey.split(':');
    const id = Number(parts[parts.length - 1]);
    if (!Number.isInteger(id) || id < 0) return { unsupported: `invalid map var key ${factKey}` };
    if (!caps.has('mvar')) return { unsupported: 'mvar capability not negotiated' };
    return { cmdLine: `{"cmd":"get_mvar","id":${id}}`, expectedType: 'mvar' };
  }
  if (factKey.startsWith('stat:dude:')) {
    const name = factKey.slice('stat:dude:'.length).toLowerCase();
    const statId = /^\d+$/.test(name) ? Number(name) : STAT_IDS[name];
    if (statId === undefined) return { unsupported: `unknown stat "${name}"` };
    if (!caps.has('stat')) return { unsupported: 'stat capability not negotiated' };
    return { cmdLine: `{"cmd":"get_stat","stat":${statId}}`, expectedType: 'stat' };
  }
  if (factKey.startsWith('skill:dude:')) {
    const name = factKey.slice('skill:dude:'.length).toLowerCase();
    const skillId = /^\d+$/.test(name) ? Number(name) : SKILL_IDS[name];
    if (skillId === undefined) return { unsupported: `unknown skill "${name}"` };
    if (!caps.has('skill')) return { unsupported: 'skill capability not negotiated' };
    return { cmdLine: `{"cmd":"get_skill","skill":${skillId}}`, expectedType: 'skill' };
  }
  if (factKey.startsWith('perk:dude:')) {
    const name = factKey.slice('perk:dude:'.length).toLowerCase();
    const perkId = /^\d+$/.test(name) ? Number(name) : PERK_IDS[name];
    if (perkId === undefined) return { unsupported: `unknown perk "${name}"` };
    if (!caps.has('perk')) return { unsupported: 'perk capability not negotiated' };
    return { cmdLine: `{"cmd":"get_perk","perk":${perkId}}`, expectedType: 'perk' };
  }
  if (
    factKey.startsWith('local:') ||
    factKey.startsWith('script:') ||
    factKey.startsWith('frame:') ||
    factKey.startsWith('location:') ||
    factKey.startsWith('item:dude:') ||
    factKey === 'caps:dude'
  ) {
    if (!caps.has('read_state')) {
      return { unsupported: `protocol v2 lacks scoped read for ${factKey} (needs Phase 4 read_state)` };
    }
    return { cmdLine: `{"cmd":"read_state","key":${JSON.stringify(factKey)}}`, expectedType: 'state' };
  }
  return { unsupported: `no CE read mapping for ${factKey}` };
}

export function assertInboundFrameSize(line: string): void {
  const bytes = Buffer.byteLength(line, 'utf8');
  if (bytes > MAX_INBOUND_LINE_BYTES) {
    throw new Error(`CE inbound command exceeds ${MAX_INBOUND_LINE_BYTES} bytes (${bytes} bytes)`);
  }
}

export interface LiveActionList {
  ok: boolean;
  revision: number;
  screen: string;
  cursor?: number;
  map?: string;
  menuGeneration?: number;
  scriptName?: string;
  speakerId?: number;
  pendingDialogChoiceToken?: string;
  lastDialogChoiceToken?: string;
  lastDialogChoiceStatus?: string;
  lastInvokedHandler?: string;
  lastDialogChoiceReason?: string;
  dialogOptions: Array<{ id: number; key: number; text: string; index?: number; messageListId?: number; messageId?: number; procedureName?: string; procedureIndex?: number }>;
  targetCount?: number;
  targetLimit?: number;
  targetsComplete?: boolean;
  targets: LiveActionTarget[];
}

export interface LiveActionTarget {
  id: number;
  kind: string;
  name: string;
  tile: number;
  pid?: number;
  toMap?: number;
  toElevation?: number;
  sid?: number;
  steps: number;
  at?: [number, number];
}

export function resolveLiveActionTarget(
  action: Pick<ExecutableAction, 'targetSelector' | 'scriptListIndex'>,
  live: Pick<LiveActionList, 'targets' | 'targetsComplete' | 'targetCount' | 'targetLimit' | 'map'>,
): { target?: LiveActionTarget; reason?: string } {
  const describeMissing = () => live.targetsComplete === false
    ? `target not found in partial live list (${live.targets.length}/${live.targetCount ?? 'unknown'}; limit ${live.targetLimit ?? 'unknown'})`
    : live.targetsComplete === undefined
      ? 'live target-list completeness was not reported; absence is inconclusive'
      : `target not found on active map "${live.map ?? 'unknown'}"`;
  const selector = action.targetSelector.toLowerCase();
  const typed = /^(id|object|pid|prototype|sid|script-index):(\d+)$/i.exec(selector);
  const field = typed?.[1] === 'id' || typed?.[1] === 'object' ? 'id'
    : typed?.[1] === 'pid' || typed?.[1] === 'prototype' ? 'pid' : typed ? 'sid' : undefined;
  const value = typed ? Number(typed[2]) : undefined;
  let matches = live.targets.filter((target) => {
    if (field === 'id') return target.id === value;
    if (field === 'pid') return target.pid === value;
    if (field === 'sid') return target.sid === value;
    return target.name.toLowerCase() === selector || `tile:${target.tile}` === selector;
  });
  if (action.scriptListIndex !== undefined) matches = matches.filter((target) => target.sid === action.scriptListIndex);
  const label = field === 'id' ? `object ID ${value}` : field === 'pid' ? `prototype PID ${value}`
    : field === 'sid' ? `script index ${value}` : `target selector "${action.targetSelector}"`;
  if (matches.length > 1) return { reason: `target selector "${action.targetSelector}" matches ${matches.length} live targets; target identity is ambiguous` };
  if (matches.length === 1) {
    if (field !== 'id' && live.targetsComplete !== true) {
      return { reason: `${label} matches one listed target, but enumeration is incomplete (${live.targets.length}/${live.targetCount ?? 'unknown'}; limit ${live.targetLimit ?? 'unknown'}); uniqueness cannot be confirmed` };
    }
    return { target: matches[0] };
  }
  return { reason: `${describeMissing()} (${label}${action.scriptListIndex !== undefined ? ` within script index ${action.scriptListIndex}` : ''})` };
}

export interface LiveDialogueActionPayload {
  option: number;
  expectedRevision: number;
  expectedMenuGeneration: number;
  expectedSpeakerId: number;
  expectedScriptName: string;
  expectedHandler: string;
  expectedMessageListId?: number;
  expectedMessageId?: number;
  actionToken: string;
}

export function bindLiveDialogueAction(
  optionNumber: number,
  live: LiveActionList,
  actionToken: string,
): { payload?: LiveDialogueActionPayload; reason?: string } {
  if (live.screen !== 'dialog') return { reason: `dialogue action requires a live menu (screen=${live.screen})` };
  if (live.menuGeneration == null || live.speakerId == null || !live.scriptName) {
    return { reason: 'dialogue menu identity is incomplete' };
  }
  const selected = live.dialogOptions.filter((option) => (option.index ?? option.id) === optionNumber);
  if (selected.length !== 1) return { reason: selected.length ? 'dialogue option index is ambiguous' : `dialogue option ${optionNumber} is not present in the live menu` };
  const option = selected[0];
  if (!option.procedureName || option.procedureIndex == null || option.procedureIndex <= 0) {
    return { reason: option.procedureIndex === 0 ? 'procedure index zero is not dispatchable' : 'dialogue option has no dispatchable handler' };
  }
  const sameHandler = live.dialogOptions.filter((candidate) =>
    candidate.procedureName === option.procedureName && (candidate.procedureIndex ?? 0) > 0);
  const hasMessageIdentity = Number.isInteger(option.messageListId) && Number.isInteger(option.messageId);
  if (hasMessageIdentity) {
    const sameMessage = sameHandler.filter((candidate) =>
      candidate.messageListId === option.messageListId && candidate.messageId === option.messageId);
    if (sameMessage.length !== 1) return { reason: `dialogue handler ${option.procedureName} has ambiguous message identity in the live menu` };
  } else if (sameHandler.length !== 1) {
    return { reason: `dialogue handler ${option.procedureName} is ambiguous without message identity` };
  }
  return {
    payload: {
      option: option.index ?? option.id,
      expectedRevision: live.revision,
      expectedMenuGeneration: live.menuGeneration,
      expectedSpeakerId: live.speakerId,
      expectedScriptName: live.scriptName,
      expectedHandler: option.procedureName,
      ...(hasMessageIdentity ? { expectedMessageListId: option.messageListId, expectedMessageId: option.messageId } : {}),
      actionToken,
    },
  };
}

export function resolveDialogueOption(
  choice: { handler?: string | null; handlerIndex?: number | null; messageListId?: number | null; msg?: number | null },
  options: LiveActionList['dialogOptions'],
): { option?: LiveActionList['dialogOptions'][number]; reason?: string } {
  if (!choice.handler || choice.handlerIndex === 0) {
    return { reason: choice.handlerIndex === 0 ? 'procedure index zero is not dispatchable' : 'planned dialogue handler is missing' };
  }
  const candidates = options.filter((option) =>
    option.procedureName === choice.handler && option.procedureIndex !== 0);
  if (candidates.length === 1) return { option: candidates[0] };
  if (candidates.length === 0) return { reason: `dialogue handler ${choice.handler} is not present in the live menu` };
  if (choice.messageListId == null || choice.msg == null) {
    return { reason: `dialogue handler ${choice.handler} is ambiguous without message identity` };
  }
  const identified = candidates.filter((option) =>
    option.messageListId === choice.messageListId && option.messageId === choice.msg);
  if (identified.length !== 1) {
    return { reason: `dialogue handler ${choice.handler} resolved to ${identified.length} live options by message identity` };
  }
  return { option: identified[0] };
}

export interface PathQueryResult {
  ok: boolean;
  tile: number;
  reachable: boolean;
  steps: number;
  ap: number;
}

export interface StateDeltaResult {
  ok: boolean;
  fromRevision: number;
  revision: number;
  dropped: number;
  changed: Record<string, { before: unknown; after: unknown }>;
  entries: Record<string, CeReadResult>;
}

export interface TcpCeSessionHooks {
  onClose?: () => Promise<void> | void;
  onRestart?: () => Promise<{ ok: boolean; revision: number }>;
}

export interface CeTransportSocket {
  on(event: 'data', listener: (chunk: { toString(encoding?: string): string }) => void): this;
  on(event: 'close', listener: () => void): this;
  on(event: 'error', listener: (error: Error) => void): this;
  write(data: string): boolean;
  destroy(): this;
}

const sleepMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Real TCP wire client for a connected fallout2-ce --test-agent socket.
export class TcpCeSession implements CeSession {
  private readonly socket: CeTransportSocket;
  private readonly hooks: TcpCeSessionHooks;
  private buffer = '';
  private revision = 0;
  private screen = 'starting';
  private nextDialogActionToken = 1;
  private capabilities = new Set<string>();
  private protocolVersion = 1;
  private readonly events: CeEvent[] = [];
  private readonly checkpointSlots = new Map<string, number>();
  private nextCheckpointSlot = 0;
  private waiters: Array<{ match: (msg: any) => boolean; resolve: (msg: any) => void; reject: (err: Error) => void }> = [];

  constructor(socket: CeTransportSocket, hooks: TcpCeSessionHooks = {}) {
    this.socket = socket;
    this.hooks = hooks;
    socket.on('data', (chunk) => this.onData(chunk.toString('utf8')));
    socket.on('close', () => {
      for (const w of this.waiters.splice(0)) w.reject(new Error('CE socket closed'));
    });
  }

  get currentScreen(): string {
    return this.screen;
  }

  get currentRevision(): number {
    return this.revision;
  }

  getEvents(): CeEvent[] {
    return [...this.events];
  }

  private onData(text: string): void {
    this.buffer += text;
    let idx: number;
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (!line) continue;
      let msg: any;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (msg.type === 'heartbeat' && typeof msg.screen === 'string') {
        this.screen = msg.screen;
      }
      if (msg.type === 'event' || msg.type === 'monitor' || msg.type === 'dialog' || msg.type === 'issue') {
        this.events.push(msg as CeEvent);
      }
      const wIdx = this.waiters.findIndex((w) => w.match(msg));
      if (wIdx >= 0) {
        const [w] = this.waiters.splice(wIdx, 1);
        w.resolve(msg);
      }
    }
  }

  async waitForScreen(wanted: string, timeoutMs = 15000): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (this.screen === wanted) return true;
      await sleepMs(100);
    }
    return this.screen === wanted;
  }

  sendFireAndForget(cmdLine: string): void {
    assertInboundFrameSize(cmdLine);
    this.socket.write(`${cmdLine}\n`);
  }

  private sendRaw(cmdLine: string, match: (msg: any) => boolean, timeoutMs = 5000): Promise<any> {
    assertInboundFrameSize(cmdLine);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.findIndex((w) => w.resolve === wrappedResolve);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(new Error(`CE command timeout (${timeoutMs}ms): ${cmdLine}`));
      }, timeoutMs);
      const wrappedResolve = (msg: any) => {
        clearTimeout(timer);
        resolve(msg);
      };
      this.waiters.push({
        match: (msg) => msg.type === 'error' || match(msg),
        resolve: wrappedResolve,
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.socket.write(`${cmdLine}\n`);
    });
  }

  async markLoaded(): Promise<void> {
    await this.sendRaw('{"cmd":"loaded"}', (m) => m.type === 'loaded');
  }

  async hello(): Promise<CeCapabilities> {
    try {
      const res = await this.sendRaw('{"cmd":"hello"}', (m) => m.type === 'hello');
      if (res.type === 'hello' && typeof res.version === 'number') {
        this.protocolVersion = res.version;
        this.capabilities = new Set(Array.isArray(res.capabilities) ? res.capabilities : []);
      }
    } catch {
      this.protocolVersion = 1;
      this.capabilities = new Set();
    }
    return { version: this.protocolVersion, capabilities: [...this.capabilities] };
  }

  async readFact(factKey: string): Promise<CeReadResult> {
    const built = buildReadCommand(factKey, this.capabilities);
    if ('unsupported' in built) {
      return { factKey, status: 'unsupported', revision: this.revision, detail: built.unsupported };
    }
    try {
      const res = await this.sendRaw(built.cmdLine, (m) => m.type === built.expectedType);
      if (res.type === 'error' || res.ok === false) {
        return { factKey, status: 'error', revision: this.revision, detail: res.message ?? 'engine read returned ok=false' };
      }
      if (built.expectedType === 'state') {
        const rev = typeof res.revision === 'number' ? res.revision : ++this.revision;
        this.revision = rev;
        const entry = res.entries?.[factKey];
        if (!entry || entry.status !== 'ok') {
          return {
            factKey,
            status: entry?.status === 'absent' || entry?.status === 'unsupported' ? entry.status : 'error',
            revision: rev,
            detail: entry?.detail ?? 'entry unavailable',
          };
        }
        return { factKey, status: 'ok', value: entry.value, revision: rev };
      }
      const value = built.expectedType === 'perk' ? res.rank : res.value;
      if (value === undefined) {
        return { factKey, status: 'absent', revision: this.revision, detail: 'response missing value' };
      }
      return { factKey, status: 'ok', value, revision: ++this.revision };
    } catch (err: any) {
      return { factKey, status: 'error', revision: this.revision, detail: err?.message ?? String(err) };
    }
  }

  async readStateDelta(keys: string[], since = this.revision): Promise<StateDeltaResult> {
    const cmdLine = JSON.stringify({ cmd: 'state_delta', since, keys });
    const res = await this.sendRaw(cmdLine, (m) => m.type === 'state_delta');
    const rev = typeof res.revision === 'number' ? res.revision : this.revision;
    this.revision = rev;
    const entries: Record<string, CeReadResult> = {};
    for (const k of keys) {
      const raw = res.entries?.[k];
      entries[k] = raw?.status === 'ok'
        ? { factKey: k, status: 'ok', value: raw.value, revision: rev }
        : { factKey: k, status: raw?.status === 'absent' || raw?.status === 'unsupported' ? raw.status : 'error', revision: rev, detail: raw?.detail };
    }
    return {
      ok: Boolean(res.ok),
      fromRevision: Number(res.fromRevision ?? since),
      revision: rev,
      dropped: Number(res.dropped ?? 0),
      changed: res.changed ?? {},
      entries,
    };
  }

  async setTraceBranch(enabled: boolean, reset = false): Promise<{ ok: boolean; enabled: boolean; edges: number; dropped: number }> {
    const res = await this.sendRaw(JSON.stringify({ cmd: 'trace_branch', enabled, reset }), (m) => m.type === 'trace_branch');
    return { ok: Boolean(res.ok), enabled: Boolean(res.enabled), edges: Number(res.edges ?? 0), dropped: Number(res.dropped ?? 0) };
  }

  async listActions(radius = 200): Promise<LiveActionList> {
    const res = await this.sendRaw(JSON.stringify({ cmd: 'list_actions', radius }), (m) => m.type === 'actions');
    if (typeof res.revision === 'number') this.revision = res.revision;
    return {
      ok: Boolean(res.ok),
      revision: this.revision,
      screen: String(res.screen ?? this.screen),
      cursor: typeof res.cursor === 'number' ? res.cursor : undefined,
      map: res.map,
      menuGeneration: typeof res.menuGeneration === 'number' ? res.menuGeneration : undefined,
      scriptName: typeof res.scriptName === 'string' ? res.scriptName : undefined,
      speakerId: typeof res.speakerId === 'number' ? res.speakerId : undefined,
      pendingDialogChoiceToken: typeof res.pendingDialogChoiceToken === 'string' ? res.pendingDialogChoiceToken : undefined,
      lastDialogChoiceToken: typeof res.lastDialogChoiceToken === 'string' ? res.lastDialogChoiceToken : undefined,
      lastDialogChoiceStatus: typeof res.lastDialogChoiceStatus === 'string' ? res.lastDialogChoiceStatus : undefined,
      lastInvokedHandler: typeof res.lastInvokedHandler === 'string' ? res.lastInvokedHandler : undefined,
      lastDialogChoiceReason: typeof res.lastDialogChoiceReason === 'string' ? res.lastDialogChoiceReason : undefined,
      dialogOptions: Array.isArray(res.dialogOptions) ? res.dialogOptions : [],
      targetCount: typeof res.targetCount === 'number' ? res.targetCount : undefined,
      targetLimit: typeof res.targetLimit === 'number' ? res.targetLimit : undefined,
      targetsComplete: typeof res.targetsComplete === 'boolean' ? res.targetsComplete : undefined,
      targets: Array.isArray(res.targets) ? res.targets : [],
    };
  }

  async pathQuery(tile: number): Promise<PathQueryResult> {
    const res = await this.sendRaw(JSON.stringify({ cmd: 'path_query', tile }), (m) => m.type === 'path');
    return {
      ok: Boolean(res.ok),
      tile: Number(res.tile ?? tile),
      reachable: Boolean(res.reachable),
      steps: Number(res.steps ?? -1),
      ap: Number(res.ap ?? 0),
    };
  }

  async performAction(payload: { verb: string; option?: number; code?: number; expectedRevision?: number; expectedMenuGeneration?: number; expectedSpeakerId?: number; expectedScriptName?: string; expectedHandler?: string; expectedMessageListId?: number; expectedMessageId?: number; actionToken?: string }): Promise<{ ok: boolean; accepted?: boolean; refused?: boolean; reason?: string; revision: number; invokedHandler?: string; menuGeneration?: number; actionToken?: string }> {
    const res = await this.sendRaw(JSON.stringify({ cmd: 'perform_action', ...payload }), (m) => m.type === 'action_result');
    if (typeof res.revision === 'number') this.revision = res.revision;
    return {
      ok: Boolean(res.ok),
      accepted: res.accepted,
      refused: res.refused,
      reason: res.reason,
      revision: this.revision,
      invokedHandler: typeof res.invokedHandler === 'string' ? res.invokedHandler : undefined,
      menuGeneration: typeof res.menuGeneration === 'number' ? res.menuGeneration : undefined,
      actionToken: typeof res.actionToken === 'string' ? res.actionToken : undefined,
    };
  }

  async executeAction(action: ExecutableAction): Promise<CeExecutionResult> {
    const revisionBefore = this.revision;
    const startEvtIdx = this.events.length;
    const confirmedDialogueHandlers: string[] = [];

    const readPost = async (): Promise<Record<string, CeReadResult>> => {
      if (!action.expectedFactKeys.length) return {};
      const snap = await this.readStateSnapshot(action.expectedFactKeys);
      return snap.entries;
    };

    if (!this.capabilities.has('list_actions')) {
      return {
        accepted: false,
        reason: `CE protocol v${this.protocolVersion} lacks list_actions capability for live verb "${action.verb}"`,
        revisionBefore,
        revisionAfter: this.revision,
        events: this.events.slice(startEvtIdx),
        postTransitionReads: await readPost(),
      };
    }

    let actions = await this.listActions(200);
    if (!actions.ok) {
      return {
        accepted: false,
        refused: true,
        reason: 'list_actions failed (not in game)',
        revisionBefore,
        revisionAfter: this.revision,
        events: this.events.slice(startEvtIdx),
        postTransitionReads: await readPost(),
      };
    }

    if (actions.screen === 'dialog' && !action.dialogueChoices?.length) {
      return { accepted: false, refused: true, reason: 'an active dialogue requires a handler-bound route step', revisionBefore, revisionAfter: this.revision, events: this.events.slice(startEvtIdx), postTransitionReads: await readPost() };
    }

    if (actions.screen !== 'dialog') {
    const targetResolution = resolveLiveActionTarget(action, actions);
    if (!targetResolution.target) {
      return {
        accepted: false,
        refused: true,
        reason: `${targetResolution.reason} (target "${action.targetSelector}", sid=${action.scriptListIndex ?? 'none'})`,
        revisionBefore,
        revisionAfter: this.revision,
        events: this.events.slice(startEvtIdx),
        postTransitionReads: await readPost(),
      };
    }
    let target = targetResolution.target;

    // Dialogue requires pointer mode; a field click in walk mode only moves.
    const pointerDialogueAction = action.verb === 'talk' || Boolean(action.dialogueChoices?.length);
    if (pointerDialogueAction && actions.screen === 'field' && actions.cursor === 0) {
      const cursorRes = await this.performAction({ verb: 'key', code: 'm'.charCodeAt(0), expectedRevision: actions.revision });
      if (!cursorRes.ok || cursorRes.refused) {
        return { accepted: false, refused: true, reason: cursorRes.reason ?? 'could not switch to pointer cursor for dialogue', revisionBefore, revisionAfter: this.revision, events: this.events.slice(startEvtIdx), postTransitionReads: await readPost() };
      }
      const refreshed = await this.listActions(200);
      if (refreshed.cursor !== 1) {
        return { accepted: false, refused: true, reason: `dialogue requires pointer cursor; live cursor is ${refreshed.cursor ?? 'unknown'}`, revisionBefore, revisionAfter: this.revision, events: this.events.slice(startEvtIdx), postTransitionReads: await readPost() };
      }
      actions.cursor = refreshed.cursor;
      actions.revision = refreshed.revision;
      const refreshedTarget = action.scriptListIndex !== undefined
        ? refreshed.targets.find((candidate) => candidate.sid === action.scriptListIndex)
        : refreshed.targets.find((candidate) => candidate.id === target!.id);
      if (!refreshedTarget) {
        return { accepted: false, refused: true, reason: `target \"${action.targetSelector}\" disappeared while switching to pointer cursor`, revisionBefore, revisionAfter: this.revision, events: this.events.slice(startEvtIdx), postTransitionReads: await readPost() };
      }
      target = refreshedTarget;
    } else if (pointerDialogueAction && actions.screen === 'field' && actions.cursor !== 1) {
      return { accepted: false, refused: true, reason: `dialogue requires pointer cursor; live cursor is ${actions.cursor ?? 'unknown'}`, revisionBefore, revisionAfter: this.revision, events: this.events.slice(startEvtIdx), postTransitionReads: await readPost() };
    }

    // Center on target if not currently on screen, then re-query click point.
    let clickPoint = target.at;
    if (!clickPoint) {
      await this.sendRaw(`{"cmd":"center","tile":${target.tile}}`, (m) => m.type === 'center');
      const refreshed = await this.listActions(200);
      clickPoint = refreshed.targets.find((t) => t.id === target!.id)?.at;
    }

    if (!clickPoint) {
      return {
        accepted: false,
        refused: true,
        reason: `target "${target.name}" at tile ${target.tile} is not clickable on screen`,
        revisionBefore,
        revisionAfter: this.revision,
        events: this.events.slice(startEvtIdx),
        postTransitionReads: await readPost(),
      };
    }

    // Click target via normal game rules.
    const clickRes = await this.sendRaw(
      `{"cmd":"click","x":${clickPoint[0]},"y":${clickPoint[1]},"button":"left"}`,
      (m) => m.type === 'action-done',
      32000,
    );
    if (clickRes.type === 'error') {
      return {
        accepted: false,
        refused: true,
        reason: String(clickRes.message ?? 'click rejected'),
        revisionBefore,
        revisionAfter: this.revision,
        events: this.events.slice(startEvtIdx),
        postTransitionReads: await readPost(),
      };
    }
    } // An already-open dialogue is continued through live handler identities below.

    // Drive dialogue choices if dialogue opened and choices were planned.
    if (actions.screen !== 'dialog') await sleepMs(250);
    if (action.dialogueChoices?.length) {
      if (this.screen !== 'dialog') {
        return { accepted: false, refused: true, reason: `dialogue did not open for planned handler ${action.dialogueChoices[0].handler ?? '(missing)'}`, revisionBefore, revisionAfter: this.revision, events: this.events.slice(startEvtIdx), postTransitionReads: await readPost() };
      }
      for (const choice of action.dialogueChoices) {
        const live = await this.listActions(200);
        if (live.screen !== 'dialog' || !live.dialogOptions.length) {
          return { accepted: false, refused: true, reason: `planned dialogue handler ${choice.handler ?? '(missing)'} was not available in a live menu`, revisionBefore, revisionAfter: this.revision, events: this.events.slice(startEvtIdx), postTransitionReads: await readPost() };
        }
        if (!choice.handler || choice.handlerIndex === 0 || live.menuGeneration == null || live.speakerId == null || !live.scriptName) {
          return { accepted: false, refused: true, reason: choice.handlerIndex === 0 ? 'procedure index zero is not dispatchable' : 'dialogue choice lacks a semantic handler or menu generation', revisionBefore, revisionAfter: this.revision, events: this.events.slice(startEvtIdx), postTransitionReads: await readPost() };
        }
        const resolution = resolveDialogueOption(choice, live.dialogOptions);
        if (!resolution.option) {
          return { accepted: false, refused: true, reason: resolution.reason, revisionBefore, revisionAfter: this.revision, events: this.events.slice(startEvtIdx), postTransitionReads: await readPost() };
        }
        const selected = resolution.option;
        const actionToken = `dialog-choice-${process.pid}-${Date.now()}-${this.nextDialogActionToken++}`;
        const actionResult = await this.performAction({
          verb: 'dialog_option', option: selected.index ?? selected.id,
          expectedRevision: live.revision, expectedMenuGeneration: live.menuGeneration,
          expectedSpeakerId: live.speakerId, expectedScriptName: live.scriptName, actionToken,
          expectedHandler: choice.handler,
          // Message identity is an optional pair. A list ID without a message ID
          // is not enough to disambiguate and CE rejects it as incomplete; a
          // unique procedure handler remains a valid binding on its own.
          ...(choice.messageListId != null && choice.msg != null
            ? { expectedMessageListId: choice.messageListId, expectedMessageId: choice.msg }
            : {}),
        });
        if (!actionResult.ok || actionResult.refused) {
          return { accepted: false, refused: true, reason: actionResult.reason ?? `CE did not confirm invocation of dialogue handler ${choice.handler}`, revisionBefore, revisionAfter: this.revision, events: this.events.slice(startEvtIdx), postTransitionReads: await readPost() };
        }
        const deadline = Date.now() + 10000;
        let changed = false, dispatched = false;
        while (Date.now() < deadline) {
          await sleepMs(100);
          const next = await this.listActions(200);
          if (next.lastDialogChoiceToken === actionToken) {
            if (next.lastDialogChoiceStatus !== 'invoked' || next.lastInvokedHandler !== choice.handler) {
              return { accepted: false, refused: true, reason: next.lastDialogChoiceReason ?? `CE refused or invoked a different handler for ${choice.handler}`, revisionBefore, revisionAfter: this.revision, events: this.events.slice(startEvtIdx), postTransitionReads: await readPost() };
            }
            dispatched = true;
          }
          if (next.screen !== 'dialog' || next.menuGeneration !== live.menuGeneration) { changed = true; break; }
          if (dispatched) break;
        }
        if (!dispatched) return { accepted: false, refused: true, reason: `CE did not confirm dispatch of handler ${choice.handler}`, revisionBefore, revisionAfter: this.revision, events: this.events.slice(startEvtIdx), postTransitionReads: await readPost() };
        if (!changed) return { accepted: false, refused: true, reason: `dialogue menu ${live.menuGeneration} did not advance after handler ${choice.handler}`, revisionBefore, revisionAfter: this.revision, events: this.events.slice(startEvtIdx), postTransitionReads: await readPost() };
        confirmedDialogueHandlers.push(choice.handler);
      }
    }

    const postTransitionReads = await readPost();
    return {
      accepted: true,
      revisionBefore,
      revisionAfter: this.revision,
      events: this.events.slice(startEvtIdx),
      postTransitionReads,
      ...(confirmedDialogueHandlers.length ? { confirmedDialogueHandlers } : {}),
    };
  }

  async saveCheckpoint(name: string): Promise<{ ok: boolean; revision: number; detail?: string }> {
    const slot = this.checkpointSlots.get(name) ?? (this.nextCheckpointSlot++ % 10);
    this.checkpointSlots.set(name, slot);
    await this.sendRaw(`{"cmd":"slot","slot":${slot}}`, (m) => m.type === 'slot');
    this.sendFireAndForget('{"cmd":"key","code":320}');
    await sleepMs(800);
    return { ok: true, revision: this.revision, detail: `saved checkpoint "${name}" in slot ${slot}` };
  }

  async loadCheckpoint(name: string): Promise<{ ok: boolean; revision: number; detail?: string }> {
    const slot = this.checkpointSlots.get(name);
    if (slot === undefined) {
      return { ok: false, revision: this.revision, detail: `unknown checkpoint "${name}"` };
    }
    await this.sendRaw(`{"cmd":"slot","slot":${slot}}`, (m) => m.type === 'slot');
    this.sendFireAndForget('{"cmd":"key","code":321}');
    await sleepMs(1200);
    return { ok: true, revision: ++this.revision, detail: `loaded checkpoint "${name}" from slot ${slot}` };
  }

  async restartNewGame(): Promise<{ ok: boolean; revision: number }> {
    if (this.hooks.onRestart) {
      return this.hooks.onRestart();
    }
    return { ok: false, revision: this.revision };
  }

  async readStateSnapshot(
    keys: string[],
  ): Promise<{ supported: boolean; entries: Record<string, CeReadResult>; droppedEvents: number }> {
    const entries: Record<string, CeReadResult> = {};
    if (!this.capabilities.has('read_state')) {
      for (const k of keys) {
        entries[k] = await this.readFact(k);
      }
      return { supported: false, entries, droppedEvents: 0 };
    }
    const cmdLine = JSON.stringify({ cmd: 'read_state', keys });
    assertInboundFrameSize(cmdLine);
    try {
      const res = await this.sendRaw(cmdLine, (m) => m.type === 'state');
      if (res.type === 'error' || res.ok === false) {
        for (const k of keys) {
          entries[k] = { factKey: k, status: 'error', revision: this.revision, detail: res.message ?? 'read_state failed' };
        }
        return { supported: true, entries, droppedEvents: Number(res.dropped ?? 0) };
      }
      const rev = typeof res.revision === 'number' ? res.revision : ++this.revision;
      this.revision = rev;
      for (const k of keys) {
        const raw = res.entries?.[k];
        if (!raw || raw.status !== 'ok') {
          entries[k] = {
            factKey: k,
            status: raw?.status === 'absent' || raw?.status === 'unsupported' ? raw.status : 'error',
            revision: rev,
            detail: raw?.detail ?? 'entry unavailable',
          };
        } else {
          entries[k] = { factKey: k, status: 'ok', value: raw.value, revision: rev };
        }
      }
      return { supported: true, entries, droppedEvents: Number(res.dropped ?? 0) };
    } catch (err: any) {
      for (const k of keys) {
        entries[k] = { factKey: k, status: 'error', revision: this.revision, detail: err?.message ?? String(err) };
      }
      return { supported: true, entries, droppedEvents: 0 };
    }
  }

  async close(): Promise<void> {
    this.socket.destroy();
    await this.hooks.onClose?.();
  }
}

export interface LiveCeLaunchOptions {
  gameDir: string;
  engineExe?: string;
  speed?: number;
  character?: number;
}

// Spawns the configured engine executable with the game folder as cwd, enters a new game, and returns a live TcpCeSession.
export async function launchLiveCeSession(options: LiveCeLaunchOptions): Promise<TcpCeSession> {
  const gameDir = path.resolve(options.gameDir);
  const speed = options.speed ?? 1000;
  const gameExe = options.engineExe ? path.resolve(options.engineExe) : bundledEngine;
  if (!fs.existsSync(gameExe)) {
    throw new Error(options.engineExe ? `configured engine executable not found: ${gameExe}` : `bundled engine not found: ${gameExe}`);
  }

  // Always enforce windowed mode (never fullscreen, never hidden).
  const cfgPath = path.join(gameDir, 'fallout2.cfg');
  if (fs.existsSync(cfgPath)) {
    const cfg = fs.readFileSync(cfgPath, 'utf8');
    if (/^windowed\s*=\s*0\b/m.test(cfg)) {
      fs.writeFileSync(cfgPath, cfg.replace(/^windowed\s*=\s*0\b/m, 'windowed=1'));
    }
  }
  const resPath = path.join(gameDir, 'f2_res.ini');
  if (fs.existsSync(resPath)) {
    const res = fs.readFileSync(resPath, 'utf8');
    if (/^WINDOWED\s*=\s*0\b/m.test(res)) {
      fs.writeFileSync(resPath, res.replace(/^WINDOWED\s*=\s*0\b/m, 'WINDOWED=1'));
    }
  }

  let child: ChildProcess | undefined;
  const server = net.createServer();
  const socketPromise = new Promise<net.Socket>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out waiting for fallout2-ce TCP connection')), 20000);
    server.once('connection', (sock) => {
      clearTimeout(timer);
      resolve(sock);
    });
    server.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as net.AddressInfo).port;

  child = spawn(gameExe, [`--test-agent=${port}`, '--test-window=shown'], {
    cwd: gameDir,
    env: process.env,
  });

  const sock = await socketPromise;
  const session = new TcpCeSession(sock, {
    onClose: () => {
      try {
        child?.kill();
      } catch {}
      try {
        server.close();
      } catch {}
    },
  });

  try {
    if (!(await session.waitForScreen('main-menu', 15000))) {
      throw new Error(`CE never reached main-menu (screen=${session.currentScreen})`);
    }
    await sleepMs(1500);
    session.sendFireAndForget(`{"cmd":"key","code":${'n'.charCodeAt(0)}}`);
    await sleepMs(2500);
    for (let i = 0; i < (options.character ?? 0); i++) {
      session.sendFireAndForget('{"cmd":"key","code":333}');
      await sleepMs(600);
    }
    session.sendFireAndForget(`{"cmd":"key","code":${'t'.charCodeAt(0)}}`);
    if (!(await session.waitForScreen('field', 15000))) {
      throw new Error(`CE never reached field (screen=${session.currentScreen})`);
    }
    session.sendFireAndForget(`{"cmd":"speed","percent":${speed}}`);
    await sleepMs(500);
    await session.markLoaded();
    await session.hello();
    return session;
  } catch (err) {
    await session.close();
    throw err;
  }
}
