import { DriverTimeoutError, GameDriver, ManualTakeoverError, type GameDriverOptions } from './driver.ts';
import { diagnoseFailure, type FailureDiagnosis } from './diagnostics.ts';
import { Expectations, matchExpectedError, recoverReceived, type ExpectedErrorRule } from './expect.ts';
import { Fixture } from './fixture.ts';
import { Player, type Ask } from './play.ts';

export type StepStatus = 'pass' | 'fail' | 'hang' | 'crash' | 'anim_fail';
export type StepResult = { title: string; status: StepStatus; ms: number; detail?: string } & Partial<FailureDiagnosis>;
export type StepExpectation = {
  monitor?: string | RegExp;
  hook?: number | { id: number; where?: (record: Record<string, any>) => boolean };
  gvar?: { id: number; value: number };
  noScriptErrors?: boolean;
  noAnimFailures?: boolean;
};
export type StepSpec<T = unknown> = {
  title: string;
  run: (ctx: TestContext) => Promise<T> | T;
  expect?: StepExpectation;
  expectErrors?: ExpectedErrorRule[];
  timeoutMs?: number;
};
export type HarnessOptions = Omit<GameDriverOptions, 'ask'> & {
  ask: Ask;
  isolated?: boolean;
  stepTimeoutMs?: number;
  engineAnnounce?: boolean;
  expectedErrors?: ExpectedErrorRule[];
};

export class TestContext {
  readonly driver: GameDriver;
  readonly player: Player;
  readonly fixture: Fixture;
  readonly expect: Expectations;
  private readonly stepTimeoutMs: number;
  private readonly isolated: boolean;
  private readonly engineAnnounce: boolean;
  private readonly expectedErrors: ExpectedErrorRule[];
  private sequence = 0;

  constructor(options: HarnessOptions) {
    this.driver = new GameDriver(options);
    this.player = new Player(this.driver.ask);
    this.isolated = options.isolated === true;
    this.engineAnnounce = options.engineAnnounce === true;
    this.expectedErrors = [...(options.expectedErrors ?? [])];
    this.fixture = new Fixture(this.driver.ask, this.isolated, this.driver.askWithTimeout.bind(this.driver));
    this.expect = new Expectations(() => this.driver.sliceSince(this.activeOffset));
    this.stepTimeoutMs = options.stepTimeoutMs ?? 120_000;
  }
  private activeOffset = 0;

  async declareExpectedErrors(rules: ExpectedErrorRule[]) {
    if (!rules.length) return;
    this.expectedErrors.push(...rules);
    await this.driver.ask('note', [], { json: JSON.stringify({ 'expected-errors': rules }) });
  }

  async step<T>(titleOrSpec: string | StepSpec<T>, action?: (ctx: this) => Promise<T> | T): Promise<T> {
    const spec: StepSpec<T> = typeof titleOrSpec === 'string'
      ? { title: titleOrSpec, run: action ?? (() => { throw new Error('step action is required'); }) }
      : titleOrSpec;
    const title = spec.title;
    const index = ++this.sequence;
    if (index === 1) {
      await this.player.observe(1);
      if (this.expectedErrors.length) {
        await this.driver.ask('note', [], { json: JSON.stringify({ 'expected-errors': this.expectedErrors }) });
      }
    }
    if (this.engineAnnounce && ['field', 'combat-player-turn'].includes(this.player.screen)) {
      await this.driver.ask('announce', [], { text: `Test: ${title}` }).catch(() => undefined);
    }
    const stepExpectedErrors = [...this.expectedErrors, ...(spec.expectErrors ?? [])];
    this.activeOffset = this.driver.recordOffset();
    await this.driver.ask('note', [], {
      json: JSON.stringify({
        'step-start': {
          index,
          title,
          ...(spec.expectErrors?.length ? { expectedErrors: spec.expectErrors } : {}),
        },
      }),
    });
    this.player.died = false;
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const value = await Promise.race([
        Promise.resolve().then(() => spec.run(this)),
        new Promise<never>((_, reject) => { const timeout = spec.timeoutMs ?? this.stepTimeoutMs; timer = setTimeout(() => reject(new Error(`step watchdog expired after ${timeout}ms`)), timeout); }),
      ]);
      const rows = this.driver.sliceSince(this.activeOffset);
      const received = rows.flatMap((row) => [recoverReceived(row), row]).filter(Boolean);
      if (received.some((row) => row.type === 'crash')) throw Object.assign(new Error('game crashed during step'), { status: 'crash' as StepStatus });
      if (received.some((row) => row.type === 'event' && row.name === 'script_error' && !matchExpectedError(row, stepExpectedErrors))) throw new Error('script error during step');
      if (received.some((row) => /Something went wrong with a ranged attack sequence!/i.test(String(row.text ?? '')))) throw Object.assign(new Error('ranged attack animation failure'), { status: 'anim_fail' as StepStatus });
      if (this.player.died) throw new Error('player died during step');
      if (spec.expectErrors?.length) this.expect.expectedScriptErrors(spec.expectErrors);
      if (spec.expect?.noScriptErrors) this.expect.noScriptErrors(stepExpectedErrors);
      if (spec.expect?.noAnimFailures) this.expect.noAnimFailures();
      if (spec.expect?.monitor !== undefined) this.expect.monitor(spec.expect.monitor);
      if (spec.expect?.hook !== undefined) {
        const hook = typeof spec.expect.hook === 'number' ? { id: spec.expect.hook } : spec.expect.hook;
        this.expect.hook(hook.id, hook.where);
      }
      if (spec.expect?.gvar) this.expect.gvar(spec.expect.gvar.id, spec.expect.gvar.value);
      await this.writeResult({ title, status: 'pass', ms: Date.now() - started });
      return value;
    } catch (error) {
      if (error instanceof ManualTakeoverError || /manual takeover/i.test(String((error as Error)?.message))) throw error;
      const message = String((error as Error)?.message ?? error);
      const status: StepStatus = (error as any)?.status ?? (error instanceof DriverTimeoutError || /watchdog|timeout|timed out/i.test(message) ? 'hang' : /crash|ECONNREFUSED|fetch failed/i.test(message) ? 'crash' : 'fail');
      const diagnosis = diagnoseFailure(error, this.driver.sliceSince(this.activeOffset), stepExpectedErrors);
      await this.writeResult({ title, status, ms: Date.now() - started, detail: message, ...diagnosis }, true).catch((writeError) => {
        if (writeError instanceof ManualTakeoverError || /manual takeover/i.test(String((writeError as Error)?.message))) throw writeError;
      });
      throw error;
    } finally { if (timer) clearTimeout(timer); }
  }
  private async writeResult(result: StepResult, bestEffort = false) {
    const options = { json: JSON.stringify({ StepResult: result }) };
    if (bestEffort) await this.driver.askBestEffort('note', [], options, 1000);
    else await this.driver.ask('note', [], options);
  }
}

export const createContext = (options: HarnessOptions) => new TestContext(options);
