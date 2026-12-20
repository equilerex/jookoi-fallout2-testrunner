// Short summary of one session, so an AI reads 20 lines instead of the raw record.
// Usage: node tools/digest.ts [SESSION_FOLDER | latest] [--run RUN_FOLDER] [--json yes]
// Conventions (names, severities, folders): TELEMETRY.md.

import { runRoot } from './runtime-paths.ts';
import fs from 'node:fs';
import path from 'node:path';
import { matchExpectedError, recoverReceived, type ExpectedErrorRule } from './expect.ts';

export type Severity = 'crash' | 'error' | 'warn';
export type Flag = {
  severity: Severity;
  text: string;
  count: number;
  first: string;
  during?: string;
  site?: { script: string; procedure: string; offset: number; procedureOffset: number; opcode: number; parent?: string; firstMs: number; lastMs: number; findingId?: string };
};

// First match wins. Anything the engine log says that matches none of these is not a flag.
const rules: { severity: Severity; pattern: RegExp }[] = [
  { severity: 'error', pattern: /error during execution|undefined opcode|script error|attempt to|\berror:/i },
  { severity: 'error', pattern: /fatal|exception|assert/i },
  { severity: 'warn', pattern: /can't find|cannot|could not|unable|invalid|missing|not found/i },
];

export function classify(text: string): Severity | undefined {
  return rules.find((rule) => rule.pattern.test(text))?.severity;
}

// Numbers and paths vary per hit, the flag should not.
const normalise = (text: string) => text.replace(/\s+/g, ' ').trim().replace(/\b[0-9a-f]{4,}\b/gi, '#').slice(0, 160);

export function digest(sessionFolder: string) {
  const file = path.join(sessionFolder, 'session.jsonl');
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => {
    const entry = JSON.parse(line);
    const received = recoverReceived(entry);
    return received ? { ...entry, received, unreadable: undefined } : entry;
  });
  const flags = new Map<string, Flag>();
  const flag = (severity: Severity, text: string, time: string, during?: string, aggregateCount?: number, site?: Flag['site']) => {
    const key = `${severity}|${normalise(text)}${site ? `|site:${site.script}:${site.procedure}:${site.offset}` : ''}`;
    const known = flags.get(key);
    if (known) {
      known.count = aggregateCount === undefined ? known.count + 1 : Math.max(known.count, aggregateCount);
      if (site) known.site = { ...known.site, ...site, findingId: site.findingId ?? known.site?.findingId };
    } else flags.set(key, { severity, text: text.replace(/\s+/g, ' ').trim().slice(0, 240), count: aggregateCount ?? 1, first: time, during, site });
  };

  const maps = new Set<string>();
  const events = new Map<string, number>();
  const saved: string[] = [];
  const loaded: string[] = [];
  let patched = false;
  let dialogs = 0;
  let lastIntent: string | undefined;
  let exitCode: number | undefined;
  let heartbeats = 0;
  let heartbeatScreen = '';
  const timeouts: { reason: string; screenshot?: string }[] = [];
  const steps: { index?: number; title: string; status?: string; ms?: number; detail?: string; origin?: string; severity?: string; reason?: string }[] = [];
  const expectedErrors: ExpectedErrorRule[] = [];
  let expectedErrorHits = 0;

  for (const entry of lines) {
    if (Array.isArray(entry['expected-errors'])) expectedErrors.push(...entry['expected-errors']);
    if (Array.isArray(entry['step-start']?.expectedErrors)) expectedErrors.push(...entry['step-start'].expectedErrors);
  }

  // script_error samples are cumulative (1, 2, 4…) and may end with a summary.
  // Count each expected call site once at its highest observed count; its paired
  // engine log line is the same error, not another occurrence.
  const expectedScriptCounts = new Map<string, number>();
  const expectedScriptMessages = new Set<string>();
  const normalizeExpectedText = (value: string) => value.replace(/^\s*Error during execution:\s*/i, '').trim().replace(/[.!]+$/, '').toLowerCase();
  for (const entry of lines) {
    const message = entry.received;
    if (message?.type !== 'event' || !['script_error', 'script_error_summary'].includes(message.name) || !matchExpectedError(entry, expectedErrors)) continue;
    const signature = `${message.script}|${message.proc}|${message.offset}|${message.message}`;
    expectedScriptCounts.set(signature, Math.max(expectedScriptCounts.get(signature) ?? 0, Number(message.count ?? 1)));
    expectedScriptMessages.add(normalizeExpectedText(String(message.message ?? '')));
  }

  for (const entry of lines) {
    if (entry['step-start']) steps.push({ index: entry['step-start'].index, title: String(entry['step-start'].title ?? 'step'), status: 'running' });
    if (entry.StepResult) {
      const result = entry.StepResult;
      const prior = [...steps].reverse().find((step) => step.title === result.title && step.status === 'running');
      const diagnosis = { origin: result.origin, severity: result.severity, reason: result.reason };
      if (prior) Object.assign(prior, { status: result.status, ms: result.ms, detail: result.detail, ...diagnosis });
      else steps.push({ title: String(result.title ?? 'step'), status: String(result.status), ms: Number(result.ms), detail: result.detail, ...diagnosis });
    }
    if (entry.heartbeat) {
      heartbeats++;
      heartbeatScreen = String(entry.heartbeat.screen ?? heartbeatScreen);
    }
    if (entry.intent) {
      lastIntent = entry.intent;
      const load = /^load checkpoint (.+)$/.exec(entry.intent);
      if (load) loaded.push(load[1]);
    }
    if (entry.patched) patched = true;
    if (entry.checkpoint && entry.milestone) saved.push(entry.checkpoint);
    if (entry.warning) flag('warn', entry.warning, entry.time, lastIntent);
    if (entry.hang) flag('crash', 'hang: no heartbeat for 60 s', entry.time, lastIntent);
    if (entry.timeout) {
      const item = { reason: String(entry.timeout.reason), screenshot: entry.timeout.screenshot ? String(entry.timeout.screenshot) : undefined };
      timeouts.push(item);
      flag('warn', `runner timeout: ${item.reason}${item.screenshot ? ` (screenshot ${item.screenshot})` : ' (screenshot unavailable)'}`, entry.time, lastIntent);
    }
    if (entry.unreadable) flag('warn', `unreadable line from the game: ${String(entry.unreadable).slice(0, 80)}`, entry.time, lastIntent);
    if (entry.exit !== undefined) exitCode = entry.exit;
    const message = entry.received;
    if (!message) continue;
    if (message.type === 'crash') flag('crash', `crash: exception ${message.code}`, entry.time, lastIntent);
    else if (message.type === 'error') flag('error', String(message.text ?? message.message ?? 'error'), entry.time, lastIntent);
    else if (message.type === 'log' && message.text) {
      const severity = classify(message.text);
      if (severity) {
        if (matchExpectedError(entry, expectedErrors)) {
          if (!expectedScriptMessages.has(normalizeExpectedText(String(message.text)))) expectedErrorHits++;
        }
        else flag(severity, message.text, entry.time, lastIntent);
      }
    } else if (message.type === 'observe' && message.map) maps.add(message.map);
    else if (message.type === 'dialog') dialogs++;
    else if (message.type === 'event') {
      if (message.name === 'script_error' || message.name === 'script_error_summary') {
        if (matchExpectedError(entry, expectedErrors)) {
          continue;
        }
        const script = String(message.script ?? 'unknown');
        const procedure = String(message.proc ?? 'unknown');
        const text = `${message.message ?? 'script error'} [${script}.${procedure}+0x${Number(message.procOffset ?? 0).toString(16)}, bytecode 0x${Number(message.offset ?? 0).toString(16)}, opcode ${message.opcode ?? '?'}]`;
        flag('error', text, entry.time, lastIntent, Number(message.count ?? 1), {
          script,
          procedure,
          offset: Number(message.offset ?? 0),
          procedureOffset: Number(message.procOffset ?? 0),
          opcode: Number(message.opcode ?? 0),
          parent: message.parent || undefined,
          firstMs: Number(message.first ?? 0),
          lastMs: Number(message.last ?? 0),
          findingId: message.findingId,
        });
        continue;
      }
      const name = message.name === 'variable' ? `variable ${message.id}=${message.to}` : message.name === 'door-opened' ? 'door-opened' : `${message.name}${message.id === undefined ? '' : ` ${message.id}`}`;
      events.set(name, (events.get(name) ?? 0) + 1);
    }
  }
  expectedErrorHits += [...expectedScriptCounts.values()].reduce((sum, count) => sum + count, 0);
  if (typeof exitCode === "number" && exitCode !== 0) flag('crash', `game exited with code ${exitCode}`, lines.at(-1)?.time, lastIntent);

  const reportFile = fs.readdirSync(sessionFolder).find((name) => name.endsWith('.report.json'));
  const report = reportFile ? JSON.parse(fs.readFileSync(path.join(sessionFolder, reportFile), 'utf8')) : undefined;
  const failed = report?.steps?.find((step: any) => step.status === 'fail');
  const order = { crash: 0, error: 1, warn: 2 };
  const summary = {
    session: path.basename(sessionFolder),
    seconds: Math.round((Date.parse(lines.at(-1)?.time) - Date.parse(lines[0]?.time)) / 1000),
    patched,
    crawl: report?.seed !== undefined ? { seed: report.seed, modes: report.modes, maps: report.maps?.length, findings: report.findings, durationSeconds: report.durationSeconds, idleWaits: report.idleWaits, stayedToDeadline: report.stayedToDeadline } : undefined,
    spec: report && report.seed === undefined ? { name: report.name, passed: report.passed, ran: report.ran, of: report.of } : undefined,
    failure: failed ? { step: report.ran, reason: failed.reason, picture: failed.picture ? path.basename(failed.picture) : undefined, checkpoint: failed.checkpoint } : undefined,
    flags: [...flags.values()].sort((a, b) => order[a.severity] - order[b.severity] || b.count - a.count),
    maps: [...maps],
    dialogs,
    events: Object.fromEntries(events),
    milestones: { saved, loaded },
    records: lines.length,
    heartbeats,
    heartbeatScreen,
    timeouts,
    steps,
    expectedErrorHits,
  };
  return summary;
}

export function render(summary: ReturnType<typeof digest>) {
  const out: string[] = [];
  const verdict = summary.crawl ? `CRAWL seed ${summary.crawl.seed}, ${summary.crawl.maps} map(s), ${summary.crawl.findings.length} finding(s), verbs ${summary.crawl.modes.join(',')}${summary.crawl.durationSeconds === undefined ? '' : `, ${summary.crawl.durationSeconds}s${summary.crawl.stayedToDeadline ? ' to deadline' : ''}`}` : summary.spec ? (summary.spec.passed ? `PASSED ${summary.spec.ran}/${summary.spec.of}` : `FAILED at step ${summary.spec.ran}/${summary.spec.of}`) : 'no spec report';
  out.push(`${summary.session}  ${summary.seconds}s  ${verdict}${summary.spec ? `  ${summary.spec.name}` : ''}${summary.patched ? '  PATCHED (a jump or setup was used)' : ''}`);
  if (summary.failure) out.push(`failure: ${summary.failure.reason}${summary.failure.picture ? `  picture ${summary.failure.picture}` : ''}${summary.failure.checkpoint ? `  rerun: node tools/f2.ts start --checkpoint ${summary.failure.checkpoint}` : ''}`);
  const criticalSteps = summary.steps.filter((step) => step.severity === 'critical');
  for (const step of criticalSteps) out.push(`CRITICAL ${step.origin ?? 'unknown'} failure: ${step.title}${step.detail ? ` — ${step.detail}` : ''}`);
  if (summary.steps.length) out.push(`harness steps: ${summary.steps.map((step) => `${step.status}${step.origin ? ` [${step.origin}${step.severity ? `/${step.severity}` : ''}]` : ''} ${step.title}${step.ms === undefined ? '' : ` (${step.ms}ms)`}${step.detail ? `: ${step.detail}` : step.reason ? `: ${step.reason}` : ''}`).join('; ')}`);
  const counts = { crash: 0, error: 0, warn: 0 };
  for (const flag of summary.flags) counts[flag.severity]++;
  out.push(`red flags: ${counts.crash} crash, ${counts.error} error, ${counts.warn} warn${summary.expectedErrorHits ? ` (${summary.expectedErrorHits} intentional negative-test error${summary.expectedErrorHits === 1 ? '' : 's'})` : ''}`);
  for (const flag of summary.flags.slice(0, 12)) {
    const site = flag.site ? `   [${flag.site.findingId ? `${flag.site.findingId} ` : ''}${flag.site.script}.${flag.site.procedure}+0x${flag.site.procedureOffset.toString(16)} bytecode 0x${flag.site.offset.toString(16)} opcode ${flag.site.opcode}${flag.site.parent ? ` from ${flag.site.parent}` : ''}; ${flag.site.firstMs}–${flag.site.lastMs}ms]` : '';
    out.push(`  ${flag.severity.toUpperCase()} x${flag.count}  ${flag.text.slice(0, 140)}${site}${flag.during ? `   (after: ${flag.during.slice(0, 60)})` : ''}`);
  }
  if (summary.flags.length > 12) out.push(`  ... ${summary.flags.length - 12} more in digest.json`);
  if (summary.heartbeats) out.push(`heartbeats: ${summary.heartbeats} recorded, latest screen ${summary.heartbeatScreen}`);
  if (summary.timeouts.length) out.push(`timeouts: ${summary.timeouts.map((item) => `${item.reason}${item.screenshot ? ` (${item.screenshot})` : ' (no screenshot)'}`).join('; ')}`);
  if (summary.crawl?.idleWaits) out.push(`crawl idle waits: ${summary.crawl.idleWaits}`);
  if (summary.crawl?.findings.length) {
    out.push(`crawl findings (${summary.crawl.findings.length}):`);
    for (const finding of summary.crawl.findings.slice(0, 10)) out.push(`  ${String(finding).slice(0, 130)}`);
    if (summary.crawl.findings.length > 10) out.push(`  ... more in the crawl report`);
  }
  out.push(`maps: ${summary.maps.join(', ') || 'none'}   dialogs: ${summary.dialogs}`);
  const events = Object.entries(summary.events);
  if (events.length) out.push(`engine events: ${events.map(([name, count]) => `${name} x${count}`).join(', ')}`);
  if (summary.milestones.saved.length || summary.milestones.loaded.length) out.push(`milestones saved: ${summary.milestones.saved.join(', ') || 'none'}   loaded: ${summary.milestones.loaded.join(', ') || 'none'}`);
  return out.join('\n');
}

// Written next to the raw record, so the folder explains itself.
export function writeDigest(sessionFolder: string) {
  const summary = digest(sessionFolder);
  fs.writeFileSync(path.join(sessionFolder, 'digest.json'), `${JSON.stringify(summary, null, 1)}\n`);
  fs.writeFileSync(path.join(sessionFolder, 'digest.txt'), `${render(summary)}\n`);
  return summary;
}

if (import.meta.main) {
  const { defaultGameDir } = await import('./profile.ts');
  const args = process.argv.slice(2);
  const option = (name: string) => args[args.indexOf(name) + 1];
  const run = path.resolve(args.includes('--run') ? option('--run') : (process.env.F2_GAME_DIR ?? defaultGameDir ?? '.'));
  const target = args.find((arg, index) => !arg.startsWith('--') && !args[index - 1]?.startsWith('--')) ?? 'latest';
  const sessions = path.join(runRoot(run), 'f2-sessions');
  const folder = target === 'latest' ? path.join(sessions, fs.readdirSync(sessions).filter((name) => fs.existsSync(path.join(sessions, name, 'session.jsonl'))).sort().at(-1)!) : path.resolve(target);
  const summary = writeDigest(folder);
  console.log(args.includes('--json') ? JSON.stringify(summary, null, 1) : render(summary));
}
