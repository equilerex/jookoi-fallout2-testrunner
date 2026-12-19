import { isMeaningfulMessage } from './telemetry-policy.ts';

export const defaultAgentFeedTypes = [
  'dialog', 'event:meaningful', 'issue', 'error', 'crash', 'action-done', 'heartbeat', 'intent', 'warning', 'timeout', 'exit',
];

export const defaultAgentFeedFields = [
  'name', 'text', 'reply', 'options', 'script', 'proc', 'id', 'to', 'tile', 'screen', 'reason', 'from', 'ms', 'code', 'cmd', 'message', 'count', 'opcode',
];

export type AgentFeedFrame = { time?: string; type: string; [field: string]: unknown };

const issuePattern = /error|fatal|exception|can't find|cannot|could not|unable|invalid/i;
const objectValue = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : { value };

export function parseAgentFeedList(value: string | undefined, defaults: string[], label: string): string[] {
  if (value === undefined || value.trim() === '') return [...defaults];
  const entries = [...new Set(value.split(',').map((part) => part.trim()).filter(Boolean))];
  const valid = label === 'type'
    ? /^(all|[a-z][a-z0-9_-]*(?::[a-z][a-z0-9_-]*)?)$/
    : /^[a-zA-Z_][\w-]*(?:\[\])?(?:\.[a-zA-Z_][\w-]*(?:\[\])?)*$/;
  if (!entries.length || entries.some((entry) => entry.length > 160 || !valid.test(entry))) {
    throw new Error(`invalid agent feed ${label} list`);
  }
  if (entries.length > 64) throw new Error(`agent feed accepts at most 64 ${label}s`);
  return entries;
}

function candidates(entry: Record<string, any>): Array<{ time?: string; type: string; data: Record<string, unknown> }> {
  const time = typeof entry.time === 'string' ? entry.time : undefined;
  const frames: Array<{ time?: string; type: string; data: Record<string, unknown> }> = [];
  if (entry.received && typeof entry.received === 'object') {
    const message = entry.received as Record<string, unknown>;
    const rawType = String(message.type ?? 'unknown');
    const type = rawType === 'log' && issuePattern.test(String(message.text ?? '')) ? 'issue' : rawType;
    frames.push({ time, type, data: message });
  }
  for (const key of ['sent', 'heartbeat', 'intent', 'warning', 'timeout', 'exit', 'run']) {
    if (entry[key] === undefined) continue;
    const value = entry[key];
    frames.push({ time, type: key, data: key === 'intent' && typeof value === 'string' ? { text: value } : objectValue(value) });
  }
  return frames;
}

function matches(frame: { type: string; data: Record<string, unknown> }, selectors: string[]): boolean {
  if (selectors.includes('all') || selectors.includes(frame.type)) return true;
  if (frame.type === 'event') {
    const name = String(frame.data.name ?? '');
    if (selectors.includes('event:all') || selectors.includes(`event:${name}`)) return true;
    if (selectors.includes('event:meaningful') && isMeaningfulMessage(frame.data)) return true;
  }
  if (frame.type === 'sent' && selectors.includes(`sent:${String(frame.data.cmd ?? '')}`)) return true;
  return false;
}

function projectPath(value: unknown, path: string): unknown {
  const parts = path.replace(/\[\]/g, '.[]').split('.');
  const visit = (current: unknown, index: number): unknown => {
    if (index >= parts.length) return current;
    const part = parts[index];
    if (part === '[]') {
      if (!Array.isArray(current)) return undefined;
      return current.map((item) => visit(item, index + 1)).filter((item) => item !== undefined);
    }
    if (!current || typeof current !== 'object' || !(part in current)) return undefined;
    return visit((current as Record<string, unknown>)[part], index + 1);
  };
  return visit(value, 0);
}

export function projectAgentFeedEntry(entry: Record<string, any>, selectors: string[], fields: string[]): AgentFeedFrame[] {
  return candidates(entry).filter((frame) => matches(frame, selectors)).map((frame) => {
    const result: AgentFeedFrame = { ...(frame.time ? { time: frame.time } : {}), type: frame.type };
    for (const field of fields) {
      if (field === 'time' || field === 'type') continue;
      const selected = projectPath(frame.data, field);
      if (selected !== undefined) result[field] = selected;
    }
    return result;
  });
}

export function projectAgentFeedPage(lines: string[], selectors: string[], fields: string[]): AgentFeedFrame[] {
  const frames: AgentFeedFrame[] = [];
  for (const line of lines) {
    try {
      frames.push(...projectAgentFeedEntry(JSON.parse(line), selectors, fields));
    } catch {
      // The durable policy records malformed input separately; a live feed skips malformed records.
    }
  }
  return frames;
}
