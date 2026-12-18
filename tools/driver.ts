import fs from 'node:fs';
import type { Answer, Ask } from './play.ts';

export class ManualTakeoverError extends Error {
  readonly exitCode = 75;
  constructor() { super('interrupted: manual takeover'); this.name = 'ManualTakeoverError'; }
}

export class DriverTimeoutError extends Error {
  readonly command: string;
  readonly timeoutMs: number;
  constructor(command: string, timeoutMs: number) {
    super(`${command} exceeded its ${timeoutMs}ms watchdog`);
    this.command = command;
    this.timeoutMs = timeoutMs;
    this.name = 'DriverTimeoutError';
  }
}

export type GameDriverOptions = {
  ask: Ask;
  askWithTimeout?: (command: string, values: (string | number)[], options: Record<string, string>, timeoutMs: number) => Promise<Answer>;
  recordFile?: string;
  timeoutMs?: number;
  restart?: () => Promise<void>;
};

/** Persistent Ask transport shared by specs and programmatic probes. */
export class GameDriver {
  readonly ask: Ask;
  private readonly recordFile?: string;
  private readonly timeoutMs: number;
  private readonly restartSession?: () => Promise<void>;
  private readonly timedTransport?: GameDriverOptions['askWithTimeout'];
  private readonly underlying: Ask;
  private restarting?: Promise<void>;

  constructor(options: GameDriverOptions) {
    this.underlying = options.ask;
    const ask: Ask = (command, values = [], extra = {}) => this.request(command, values, extra, this.timeoutMs);
    ask.bestEffort = (command, values = [], extra = {}, timeoutMs = 1000) => this.request(command, values, extra, timeoutMs, false);
    this.ask = ask;
    this.recordFile = options.recordFile;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.restartSession = options.restart;
    this.timedTransport = options.askWithTimeout;
  }

  private async request(command: string, values: (string | number)[], options: Record<string, string>, timeoutMs: number, recover = true): Promise<Answer> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const answer = await Promise.race([
        (this.timedTransport ? this.timedTransport(command, values, options, timeoutMs) : this.askUnderlying(command, values, options)),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new DriverTimeoutError(command, timeoutMs)), timeoutMs); }),
      ]);
      if ((answer as Answer & { takeover?: boolean }).takeover) throw new ManualTakeoverError();
      return answer;
    } catch (error) {
      if (error instanceof ManualTakeoverError || /manual takeover/i.test(String((error as Error)?.message))) throw new ManualTakeoverError();
      if (recover && (error instanceof DriverTimeoutError || /ECONNREFUSED|fetch failed|socket hang up/i.test(String((error as Error)?.message)))) {
        await this.restart().catch(() => {});
      }
      throw error;
    } finally { if (timer) clearTimeout(timer); }
  }

  private askUnderlying(command: string, values: (string | number)[], options: Record<string, string>) {
    // The wrapped Ask is retained separately at construction time below.
    return this.underlying(command, values, options);
  }
  async start() { return this.ask('status'); }
  async stop() { return this.ask('stop'); }
  async askWithTimeout(command: string, values: (string | number)[] = [], options: Record<string, string> = {}, timeoutMs = this.timeoutMs) {
    return this.request(command, values, options, timeoutMs);
  }
  async askBestEffort(command: string, values: (string | number)[] = [], options: Record<string, string> = {}, timeoutMs = 1000) {
    return this.request(command, values, options, timeoutMs, false);
  }
  async restart() {
    if (!this.restartSession) return;
    this.restarting ??= this.restartSession().finally(() => { this.restarting = undefined; });
    return this.restarting;
  }

  recordOffset() {
    if (!this.recordFile || !fs.existsSync(this.recordFile)) return 0;
    return fs.statSync(this.recordFile).size;
  }

  sliceSince(offset: number) {
    if (!this.recordFile || !fs.existsSync(this.recordFile)) return [];
    const fd = fs.openSync(this.recordFile, 'r');
    try {
      const size = fs.fstatSync(fd).size;
      const start = offset > size ? 0 : Math.max(0, offset);
      const buffer = Buffer.alloc(size - start);
      fs.readSync(fd, buffer, 0, buffer.length, start);
      return buffer.toString('utf8').split(/\r?\n/).filter(Boolean).flatMap((line) => {
        try { return [JSON.parse(line)]; } catch { return []; }
      });
    } finally { fs.closeSync(fd); }
  }
}

export const createGameDriver = (options: GameDriverOptions) => new GameDriver(options);
