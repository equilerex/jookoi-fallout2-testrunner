import { matchExpectedError, recoverReceived, type ExpectedErrorRule } from './expect.ts';

export type FailureOrigin = 'test-utility' | 'test-runner' | 'game-setup' | 'mod-script' | 'fallout-engine' | 'unknown';
export type FailureSeverity = 'info' | 'warning' | 'error' | 'critical';
export type FailureDiagnosis = { origin: FailureOrigin; severity: FailureSeverity; reason: string };

/** Attribute only causes supported by the exception or recorded engine telemetry. */
export function diagnoseFailure(error: unknown, rows: Record<string, any>[] = [], expectedErrors: ExpectedErrorRule[] = []): FailureDiagnosis {
  const message = String((error as Error)?.message ?? error);
  const received = rows.flatMap((row) => [recoverReceived(row), row]).filter(Boolean);
  const crash = received.find((row) => row.type === 'crash');
  if (crash) return { origin: 'fallout-engine', severity: 'critical', reason: `engine reported crash${crash.code ? ` (${crash.code})` : ''}` };
  if (received.some((row) => /Something went wrong with a ranged attack sequence!/i.test(String(row.text ?? '')))) {
    return { origin: 'fallout-engine', severity: 'error', reason: 'engine reported a ranged attack animation failure' };
  }
  const scriptError = received.find((row) => row.type === 'event' && ['script_error', 'script_error_summary'].includes(row.name) && !matchExpectedError(row, expectedErrors));
  if (scriptError) {
    const setupEval = /^setup(?:[-_ ]\d+)?$/i.test(String(scriptError.script ?? ''));
    return {
      origin: setupEval ? 'game-setup' : 'mod-script',
      severity: 'error',
      reason: `${scriptError.script ?? 'script'}.${scriptError.proc ?? 'procedure'} raised a script error${setupEval ? ' during fixture/setup evaluation' : ''}`,
    };
  }
  if (/manual takeover/i.test(message)) return { origin: 'test-runner', severity: 'info', reason: 'control was handed to a person' };
  if (/DriverTimeoutError|watchdog|timed out|timeout|ECONNREFUSED|fetch failed|socket hang up/i.test(`${(error as Error)?.name ?? ''} ${message}`)) {
    return { origin: 'test-runner', severity: 'warning', reason: 'runner transport or watchdog could not complete the action' };
  }
  if (/fixture (setup|teleport) failed|setup needs|compile|SSL/i.test(message)) return { origin: 'game-setup', severity: 'error', reason: 'fixture or game setup failed' };
  if (/fixture operations require isolated/i.test(message)) return { origin: 'test-utility', severity: 'error', reason: 'fixture used outside an isolated test' };
  if (['TypeError', 'ReferenceError', 'SyntaxError'].includes((error as Error)?.name)) return { origin: 'test-utility', severity: 'error', reason: 'test code or harness raised a runtime error' };
  if (/expected|never heard|did not match|wanted|assert/i.test(message)) return { origin: 'unknown', severity: 'error', reason: 'expected behavior was not observed; inspect game and setup evidence' };
  return { origin: 'unknown', severity: 'error', reason: 'available telemetry does not identify the source' };
}
