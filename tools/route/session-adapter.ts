// Named-session adapter: routes protocol commands through the existing f2 runner endpoint.
import fs from 'node:fs';
import path from 'node:path';
import { resolveLiveActionTarget, TcpCeSession, type CeTransportSocket } from './ce-control.ts';
import { isMeaningfulMessage } from '../telemetry-policy.ts';

export interface RunnerSessionDescriptor {
  sessionId: string;
  pid: number;
  port: number;
  token: string;
  status: string;
  gameDir: string;
  record: string;
  profile?: string;
}

export function readSessionOrigin(recordPath: string) {
  const assistance: any[] = [];
  let origin = 'continuous-session';
  if (!fs.existsSync(recordPath)) return { origin: 'unknown', assistance };
  for (const line of fs.readFileSync(recordPath, 'utf8').split(/\r?\n/)) {
    if (!line.includes('"patched"') && !line.includes('"loadedCheckpoint"')) continue;
    try {
      const row = JSON.parse(line);
      if (row.loadedCheckpoint) {
        origin = row.patched === false ? 'checkpoint' : row.patched === true ? 'patched' : 'unknown';
        if (row.patched === true) assistance.push({ checkpoint: row.loadedCheckpoint });
      } else if (row.patched && typeof row.patched === 'object') {
        origin = 'patched';
        assistance.push(row.patched);
      }
    } catch { /* Ignore incomplete trailing telemetry lines. */ }
  }
  return { origin, assistance };
}

export function readSessionPatchHistory(recordPath: string) {
  return readSessionOrigin(recordPath).assistance;
}

const responseTypes: Record<string, string> = {
  hello: 'hello', get_gvar: 'gvar', get_mvar: 'mvar', get_stat: 'stat', get_skill: 'skill', get_perk: 'perk',
  read_state: 'state', state_delta: 'state_delta', trace_branch: 'trace_branch', list_actions: 'actions',
  path_query: 'path', perform_action: 'action_result', center: 'center', click: 'action-done',
};
export function isUsefulTelemetryMessage(message: any): boolean {
  return isMeaningfulMessage(message);
}

class RunnerControlSocket implements CeTransportSocket {
  private readonly listeners = new Map<string, Array<(...args: any[]) => void>>();
  private queue = Promise.resolve();
  private closed = false;
  takenOver = false;
  failureError?: string;
  private readonly descriptor: RunnerSessionDescriptor;

  constructor(descriptor: RunnerSessionDescriptor) { this.descriptor = descriptor; }

  on(event: 'data' | 'close' | 'error', listener: (...args: any[]) => void): this {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
    return this;
  }

  private emit(event: string, value?: any) {
    for (const listener of this.listeners.get(event) ?? []) listener(value);
  }

  write(data: string): boolean {
    for (const line of data.split('\n').filter(Boolean)) {
      let payload: any;
      try { payload = JSON.parse(line); } catch { continue; }
      this.queue = this.queue.then(() => this.forward(payload)).catch((error) => {
        this.failureError = error?.message ?? String(error);
        this.emit('data', Buffer.from(`${JSON.stringify({ type: 'error', message: error?.message ?? String(error) })}\n`));
      });
    }
    return true;
  }

  private async forward(payload: any) {
    if (this.closed) return;
    const expect = responseTypes[payload.cmd];
    const response = await fetch(`http://127.0.0.1:${this.descriptor.port}/`, {
      method: 'POST',
      headers: { 'x-f2-token': this.descriptor.token, 'content-type': 'application/json' },
      body: JSON.stringify({
        command: 'raw',
        arguments: [],
        options: { json: JSON.stringify(payload), ...(expect ? { expect } : {}), client: String(process.pid) },
      }),
    });
    if (!response.ok) throw new Error(`named session control returned HTTP ${response.status}`);
    const answer = await response.json() as any;
    if (answer.takeover) {
      this.takenOver = true;
      this.emit('data', Buffer.from(`${JSON.stringify({ type: 'error', message: answer.error ?? 'interrupted: manual takeover' })}\n`));
      return;
    }
    if (!answer.ok) throw new Error(answer.error ?? 'named session command failed');
    // The raw endpoint carries the current screen separately from the durable/event feed.
    // Forward it as an internal transport heartbeat so TcpCeSession can settle dialogs.
    if (typeof answer.screen === 'string') {
      this.emit('data', Buffer.from(`${JSON.stringify({ type: 'heartbeat', screen: answer.screen })}\n`));
    }
    for (const event of answer.feed ?? []) {
      if (!event || typeof event.type !== 'string') continue;
      if (!isUsefulTelemetryMessage(event)) continue;
      this.emit('data', Buffer.from(`${JSON.stringify(event)}\n`));
    }
    if (answer.result && typeof answer.result === 'object' && typeof answer.result.type === 'string') {
      this.emit('data', Buffer.from(`${JSON.stringify(answer.result)}\n`));
    } else if (!expect) {
      this.emit('data', Buffer.from(`${JSON.stringify({ type: 'sent', ok: true })}\n`));
    }
  }

  destroy(): this {
    this.closed = true;
    this.emit('close');
    return this;
  }
}

export interface AttachSessionOptions {
  sessionId: string;
  workspaceRoot?: string;
  profile?: string;
}

export interface AttachedRunnerSession {
  descriptor: RunnerSessionDescriptor;
  recordOffset: number;
  readonly takenOver: boolean;
  session: TcpCeSession;
  inspect(): Promise<{ status: any; observation: any; actions: any }>;
  clickTarget(selector: string, inspection?: { observation: any; actions: any }): Promise<any>;
  detach(): void;
  readRecordsSince(offset?: number): { nextOffset: number; records: any[] };
}

export async function attachRunnerSession(options: AttachSessionOptions): Promise<AttachedRunnerSession> {
  if (!/^[\w.-]+$/.test(options.sessionId)) throw new Error(`invalid session id "${options.sessionId}"`);
  const root = path.resolve(options.workspaceRoot ?? path.resolve(import.meta.dirname, '../..'));
  const descriptorPath = path.join(root, `.f2-session-id-${options.sessionId}.json`);
  if (!fs.existsSync(descriptorPath)) throw new Error(`named session "${options.sessionId}" has no runner descriptor (${descriptorPath})`);
  let descriptor: RunnerSessionDescriptor;
  try { descriptor = JSON.parse(fs.readFileSync(descriptorPath, 'utf8')); }
  catch { throw new Error(`named session "${options.sessionId}" has an unreadable runner descriptor`); }
  if (descriptor.sessionId !== options.sessionId) throw new Error(`session descriptor mismatch: requested ${options.sessionId}, found ${descriptor.sessionId}`);
  if (!Number.isInteger(descriptor.pid) || !Number.isInteger(descriptor.port) || !descriptor.token || !descriptor.gameDir || !descriptor.record) {
    throw new Error(`session "${options.sessionId}" descriptor is missing pid, endpoint, game folder or record path`);
  }
  if (descriptor.status !== 'ready') throw new Error(`session "${options.sessionId}" is ${descriptor.status}; attach requires ready`);
  try { process.kill(descriptor.pid, 0); } catch { throw new Error(`session "${options.sessionId}" process ${descriptor.pid} is stale`); }
  if (options.profile && descriptor.profile !== options.profile) {
    throw new Error(`session profile mismatch: requested "${options.profile}", session "${options.sessionId}" uses "${descriptor.profile ?? '(unlabeled)'}"`);
  }
  const statusResponse = await fetch(`http://127.0.0.1:${descriptor.port}/status?token=${encodeURIComponent(descriptor.token)}`, { signal: AbortSignal.timeout(2000) }).catch(() => undefined);
  if (!statusResponse?.ok) throw new Error(`session "${options.sessionId}" control endpoint is stale or unresponsive`);
  const status = await statusResponse.json() as any;
  if (status.status !== 'running' || status.heartbeatAgeMs > 5000) {
    throw new Error(`session "${options.sessionId}" is not responsive (status=${status.status}, heartbeatAgeMs=${status.heartbeatAgeMs})`);
  }
  if (status.manual) throw new Error(`session "${options.sessionId}" is in manual control; attach refused without changing game state`);
  if (!fs.existsSync(descriptor.record)) throw new Error(`session "${options.sessionId}" record file is missing: ${descriptor.record}`);
  const socket = new RunnerControlSocket(descriptor);
  const rawSession = new TcpCeSession(socket);
  await rawSession.hello();
  if (socket.failureError) throw new Error(`session "${options.sessionId}" protocol handshake failed: ${socket.failureError}`);
  const recordOffset = fs.statSync(descriptor.record).size;
  const session = new Proxy(rawSession, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (typeof value !== 'function') return value;
      return async (...args: any[]) => {
        if (socket.takenOver) throw new Error('interrupted: manual takeover');
        if (socket.failureError) throw new Error(`named session transport failed: ${socket.failureError}`);
        const result = await value.apply(target, args);
        if (socket.takenOver) throw new Error('interrupted: manual takeover');
        if (socket.failureError) throw new Error(`named session transport failed: ${socket.failureError}`);
        return result;
      };
    },
  }) as TcpCeSession;
  const inspect = async () => {
    const [statusRes, observeRes] = await Promise.all([
      fetch(`http://127.0.0.1:${descriptor.port}/status?token=${encodeURIComponent(descriptor.token)}`, { signal: AbortSignal.timeout(2000) }),
      fetch(`http://127.0.0.1:${descriptor.port}/`, {
        method: 'POST',
        headers: { 'x-f2-token': descriptor.token, 'content-type': 'application/json' },
        body: JSON.stringify({ command: 'observe', arguments: [], options: { client: String(process.pid) } }),
        signal: AbortSignal.timeout(10000),
      }),
    ]);
    if (!statusRes.ok || !observeRes.ok) throw new Error('named session inspect endpoint failed');
    const status = await statusRes.json() as any;
    const answer = await observeRes.json() as any;
    if (answer.takeover) socket.takenOver = true;
    if (!answer.ok) throw new Error(answer.error ?? 'named session observe failed');
    const actions = await session.listActions(200);
    return { status, observation: answer.result, actions };
  };
  const clickTarget = async (selector: string, knownInspection?: { observation: any; actions: any }) => {
    const resolveTarget = (inspection: { observation: any; actions: any }) => {
      const resolved = resolveLiveActionTarget({ targetSelector: selector }, inspection.actions);
      if (resolved.target && !selector.toLowerCase().startsWith('exit:')) return { target: resolved.target as any, observedTarget: undefined, reason: undefined };
      if (inspection.actions.targetsComplete !== true) {
        return { reason: `target "${selector}" cannot be safely resolved from an incomplete live target list (${inspection.actions.targets?.length ?? 0}/${inspection.actions.targetCount ?? 'unknown'}; limit ${inspection.actions.targetLimit ?? 'unknown'}); use id:N from a current complete inspection` };
      }
      const lowered = selector.toLowerCase();
      const destination = lowered.startsWith('exit:') ? lowered.slice('exit:'.length) : undefined;
      const observed = (inspection.observation.objects ?? []).filter((object: any) => destination !== undefined
        ? String(object.kind ?? '').toLowerCase() === 'exit' && String(object.to ?? '').toLowerCase() === destination
        : String(object.name ?? '').toLowerCase() === lowered ||
          String(object.to ?? '').toLowerCase() === lowered ||
          String(object.kind ?? '').toLowerCase() === lowered ||
          `tile:${object.tile}` === lowered);
      if (observed.length !== 1) return { reason: observed.length > 1
        ? `target "${selector}" is ambiguous (${observed.length} nearby objects)`
        : resolved.reason ?? `target "${selector}" could not be resolved` };
      let matches = inspection.actions.targets.filter((item: any) => item.tile === observed[0].tile && item.kind === observed[0].kind);
      if (destination !== undefined) {
        const grid = observed[0];
        if (![grid.id, grid.toMap, grid.toElevation].every(Number.isInteger)) {
          return { reason: 'exit identity unavailable, update the CE test agent' };
        }
        matches = matches.filter((item: any) => item.id === grid.id && item.toMap === grid.toMap && item.toElevation === grid.toElevation);
      }
      if (matches.length !== 1) return { reason: matches.length > 1
        ? `observed target "${selector}" at tile ${observed[0].tile} maps to ${matches.length} live identities; target is ambiguous`
        : `observed target "${selector}" at tile ${observed[0].tile} is absent from the live target list` };
      return { target: matches[0], observedTarget: observed[0], reason: undefined };
    };
    let inspection = knownInspection ?? await inspect();
    let match = resolveTarget(inspection);
    if (!match.target) throw new Error(match.reason ?? `target "${selector}" could not be resolved`);
    let target = match.target;
    let point = target.at ?? match.observedTarget?.at;
    if (!point && target.steps >= 0) {
      const centered = await fetch(`http://127.0.0.1:${descriptor.port}/`, {
        method: 'POST',
        headers: { 'x-f2-token': descriptor.token, 'content-type': 'application/json' },
        body: JSON.stringify({ command: 'center', arguments: [String(target.tile)], options: { client: String(process.pid) } }),
        signal: AbortSignal.timeout(35000),
      });
      const centerAnswer = await centered.json() as any;
      if (!centered.ok || !centerAnswer.ok) throw new Error(centerAnswer.error ?? `could not center view on target "${selector}" at tile ${target.tile}`);
      inspection = await inspect();
      match = resolveTarget(inspection);
      if (!match.target) throw new Error(match.reason ?? `target "${selector}" could not be resolved after centering`);
      target = match.target;
      point = target.at ?? match.observedTarget?.at;
      if (!point) throw new Error(`target "${selector}" remains off-screen after centering on tile ${target.tile}; no refreshed click point is available`);
    }
    if (!Array.isArray(point) || point.length < 2) {
      const pathState = target.steps < 0 ? 'has no known path to the player' : 'has no current screen point';
      throw new Error(`target "${selector}" (id=${target.id}, tile=${target.tile}) ${pathState}`);
    }
    const response = await fetch(`http://127.0.0.1:${descriptor.port}/`, {
      method: 'POST',
      headers: { 'x-f2-token': descriptor.token, 'content-type': 'application/json' },
      body: JSON.stringify({
        command: 'click',
        arguments: point.map(String),
        options: { client: String(process.pid) },
      }),
      signal: AbortSignal.timeout(35000),
    });
    if (!response.ok) throw new Error(`named session click returned HTTP ${response.status}`);
    const answer = await response.json() as any;
    if (answer.takeover) {
      socket.takenOver = true;
      throw new Error(answer.error ?? 'interrupted: manual takeover');
    }
    if (!answer.ok) throw new Error(answer.error ?? 'named session click failed');
    return {
      target: { id: target.id, pid: target.pid, sid: target.sid, name: target.name, kind: target.kind, tile: target.tile },
      result: answer.result,
      feed: (answer.feed ?? []).filter(isUsefulTelemetryMessage),
    };
  };
  return {
    descriptor,
    recordOffset,
    session,
    inspect,
    clickTarget,
    get takenOver() { return socket.takenOver; },
    detach: () => rawSession.close(),
    readRecordsSince(offset = recordOffset) {
      const current = fs.statSync(descriptor.record).size;
      const handle = fs.openSync(descriptor.record, 'r');
      try {
        const bytes = Buffer.alloc(Math.max(0, current - offset));
        fs.readSync(handle, bytes, 0, bytes.length, offset);
        const text = bytes.toString('utf8');
        const complete = text.split('\n');
        const nextOffset = offset + Buffer.byteLength(complete.slice(0, -1).join('\n') + (complete.length > 1 ? '\n' : ''));
        return { nextOffset, records: complete.slice(0, -1).filter(Boolean).map((line) => JSON.parse(line)) };
      } finally { fs.closeSync(handle); }
    },
  };
}
