export type RecordRow = Record<string, any>;
export type ExpectedErrorRule = {
  script?: string;
  proc?: string;
  pattern: string;
  reason?: string;
  /** Match an unattributed engine log line by its specific pattern. */
  matchUnattributed?: boolean;
};

export function recoverReceived(row: RecordRow): RecordRow | undefined {
  if (row.received && typeof row.received === 'object') return row.received;
  if (typeof row.unreadable !== 'string') return undefined;
  try {
    const message = JSON.parse(row.unreadable.trim());
    return message && typeof message === 'object' && typeof message.type === 'string' ? message : undefined;
  } catch {
    return undefined;
  }
}

export function matchExpectedError(row: RecordRow, rules: ExpectedErrorRule[]): ExpectedErrorRule | undefined {
  if (!rules.length) return undefined;
  const message = recoverReceived(row) ?? row;
  if (!message || typeof message !== 'object') return undefined;
  const script = String(message.script ?? '').toLowerCase();
  const proc = String(message.proc ?? '').toLowerCase();
  const text = String(message.message ?? message.text ?? '');
  return rules.find((rule) => {
    if (rule.script && (script ? !script.includes(rule.script.toLowerCase()) : !rule.matchUnattributed)) return false;
    if (rule.proc && (proc ? !proc.includes(rule.proc.toLowerCase()) : !rule.matchUnattributed)) return false;
    try {
      return new RegExp(rule.pattern, 'i').test(text);
    } catch {
      return text.toLowerCase().includes(rule.pattern.toLowerCase());
    }
  });
}

export class Expectations {
  private readonly rows: () => RecordRow[];
  constructor(rows: () => RecordRow[]) { this.rows = rows; }

  hook(id: number, predicate: (row: RecordRow) => boolean = () => true) {
    const found = this.rows().filter((row) => {
      const message = row.received ?? row;
      return message.type === 'event' && message.name === 'hook' && Number(message.hook ?? message.id) === id && predicate(message);
    });
    if (!found.length) throw new Error(`expected hook ${id} was not recorded`);
    return found;
  }
  monitor(pattern: RegExp | string) {
    const regex = typeof pattern === 'string' ? new RegExp(pattern, 'i') : pattern;
    const found = this.rows().filter((row) => row.received?.type === 'monitor' && regex.test(String(row.received.text ?? '')));
    if (!found.length) throw new Error(`expected monitor line /${regex.source}/ was not recorded`);
    return found;
  }
  gvar(id: number, value: number) {
    const found = this.rows().filter((row) => row.received?.type === 'event' && row.received.name === 'variable' && Number(row.received.id) === id && Number(row.received.to) === value);
    if (!found.length) throw new Error(`expected global ${id} to become ${value}`);
    return found;
  }
  noScriptErrors(expected: ExpectedErrorRule[] = []) {
    const found = this.rows().filter((row) => {
      const message = recoverReceived(row);
      const isErr = (message?.type === 'event' && ['script_error', 'script_error_summary'].includes(message.name))
        || (['issue', 'log'].includes(String(message?.type ?? '')) && /script error|error during execution/i.test(String(message.text ?? '')));
      return isErr && !matchExpectedError(row, expected);
    });
    if (found.length) throw new Error(`script errors recorded: ${JSON.stringify(found)}`);
  }
  expectedScriptErrors(rules: ExpectedErrorRule[]) {
    const rows = this.rows();
    for (const rule of rules) {
      const matched = rows.some((row) => {
        const message = recoverReceived(row) ?? row;
        const isErr = (message?.type === 'event' && ['script_error', 'script_error_summary'].includes(message.name))
          || message?.type === 'issue'
          || message?.type === 'log';
        return isErr && Boolean(matchExpectedError(row, [rule]));
      });
      if (!matched) throw new Error(`expected intentional script error /${rule.pattern}/ was not recorded`);
    }
  }
  noAnimFailures() {
    const found = this.rows().filter((row) => /Something went wrong with a ranged attack sequence!/i.test(String(row.received?.text ?? row.text ?? '')));
    if (found.length) throw new Error('ranged attack animation failure recorded');
  }
}
