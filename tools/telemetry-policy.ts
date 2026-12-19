// Shared filter for concise durable telemetry and operator-facing output.
const meaningfulEventNames = new Set([
  'variable', 'door-opened', 'door-closed', 'combat-start', 'combat-end', 'attack', 'flee',
  'crash', 'script_error', 'script_error_summary', 'map_enter', 'map_exit',
]);
const issuePattern = /error|fatal|exception|can't find|cannot|could not|unable|invalid/i;
const lowValueMessageTypes = new Set(['float', 'observe', 'actions', 'heartbeat', 'path', 'point', 'center', 'speed', 'control', 'loaded', 'screenshot-done']);

export function isMeaningfulMessage(message: any): boolean {
  if (message?.type === 'event') return meaningfulEventNames.has(String(message.name ?? ''));
  if (lowValueMessageTypes.has(String(message?.type ?? ''))) return false;
  if (message?.type === 'log') return issuePattern.test(String(message.text ?? ''));
  return true;
}

export class DurableRecordPolicy {
  private lastHeartbeatScreen = '';
  private readonly verbose: boolean;

  constructor(verbose: boolean) { this.verbose = verbose; }

  shouldPersist(entry: any): boolean {
    if (this.verbose) return true;
    if (entry?.received) return isMeaningfulMessage(entry.received);
    if (typeof entry?.unreadable === 'string') {
      try { return isMeaningfulMessage(JSON.parse(entry.unreadable)); }
      catch { return true; }
    }
    if (entry?.heartbeat) {
      const screen = String(entry.heartbeat.screen ?? '');
      const changed = screen !== this.lastHeartbeatScreen;
      this.lastHeartbeatScreen = screen;
      return changed || Number(entry.heartbeat.count ?? 0) % 12 === 0;
    }
    if (entry?.sent) {
      const command = String(entry.sent.cmd ?? '');
      return ['click', 'key', 'mouse', 'teleport', 'inventory_equip', 'inventory_use', 'setup', 'speed', 'trace_branch', 'slot', 'screenshot'].includes(command);
    }
    return true;
  }
}
