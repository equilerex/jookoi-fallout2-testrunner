// Runs a written test spec step by step and stops at the first failure.
// Format: see USAGE.md and specs/.

import { Player, StepFailed, refusal, type Ask } from './play.ts';

export type Step = {
  do: 'talk' | 'leave' | 'choose' | 'use' | 'walk' | 'exit' | 'travel' | 'goto' | 'key' | 'wait' | 'fight' | 'save' | 'load';
  to?: string;
  note?: string;
  who?: string;
  // Line number in scripts.lst: talk to whoever runs that script, whatever the name
  script?: number;
  name?: string;
  kind?: string;
  tile?: number;
  elevation?: number;
  map?: string;
  option?: string | number;
  key?: string;
  seconds?: number;
  sturdy?: boolean;
  limits?: { maxTurns?: number; maxCombatants?: number; maxDamage?: number; maxIdleTurns?: number };
  // `event` matches what the engine did: every given field must be equal.
  expect?: { dialog?: string; heard?: string; screen?: string; map?: string; tile?: number; open?: boolean; event?: Record<string, string | number> };
};

export type Spec = {
  name: string;
  // Not play: may jump, use setup and `goto`. Continuous runs must leave it out.
  isolated?: boolean;
  // Saves before each step when possible, to rerun a failure from there. Default true.
  checkpoints?: boolean;
  start: { map?: string; tile?: number; elevation?: number; character?: number; checkpoint?: string; setup?: object };
  steps: Step[];
};

// Where a step runs: which spec file and which step number, for milestone manifests.
type Context = { file?: string; index: number };

async function runStep(player: Player, step: Step, context: Context = { index: 0 }) {
  const before = player.screen;
  player.clearSaid();
  let acted: any;
  switch (step.do) {
    case 'talk':
      acted = await player.act({ who: step.who, script: step.script, tile: step.tile, kind: 'critter' });
      if (player.screen !== 'dialog') await player.send('wait', [2]);
      if (player.screen !== 'dialog' && !step.expect) throw new StepFailed('no dialog opened');
      break;
    case 'leave':
      await player.leave();
      break;
    case 'use':
      acted = await player.act({ name: step.name ?? step.who, tile: step.tile, kind: step.kind });
      break;
    case 'walk': {
      const reached = await player.walk(step.tile!);
      const tile = (await player.observe(1)).player.tile;
      if (tile !== reached && !player.screen.startsWith('combat')) throw new StepFailed(`stopped at ${tile}, wanted ${reached}`);
      break;
    }
    case 'exit':
      await player.exit(step.to!);
      break;
    case 'travel':
      await player.travel(step.to!);
      break;
    case 'save':
      // A named save in a spec is a milestone: kept with a manifest, reused by later specs.
      await player.send('save', [step.name!], { milestone: 'yes', step: String(context.index + 1), ...(context.file ? { spec: context.file } : {}) });
      break;
    case 'load':
      await player.send('load', [step.name!]);
      break;
    case 'choose':
      await player.choose(step.option!);
      break;
    case 'goto':
      await player.send('goto', [], {
        map: step.map!,
        ...(step.tile === undefined ? {} : { tile: String(step.tile) }),
        ...(step.elevation === undefined ? {} : { elevation: String(step.elevation) }),
      });
      break;
    case 'key':
      await player.send('key', [step.key!]);
      break;
    case 'wait':
      await player.send('wait', [step.seconds ?? 2]);
      break;
    case 'fight':
      await player.fight(step.sturdy ?? true, step.limits);
      break;
    default:
      throw new StepFailed(`unknown step "${step.do}"`);
  }

  const expect = step.expect ?? {};
  const heard = player.heard();
  const refused = heard.find((text) => refusal.test(text));
  if (refused && !(expect.heard && new RegExp(expect.heard, 'i').test(refused))) throw new StepFailed(`the game refused: ${refused}`);

  const dialogText = player.dialog ? [player.dialog.reply, ...player.dialog.options].join('\n') : '';
  if (expect.dialog && !new RegExp(expect.dialog, 'i').test(dialogText)) throw new StepFailed(`dialog did not match /${expect.dialog}/: ${JSON.stringify(dialogText)}`);
  if (expect.heard && !heard.some((text) => new RegExp(expect.heard!, 'i').test(text))) throw new StepFailed(`never heard /${expect.heard}/`);
  if (expect.event) {
    const matches = (event: any) => Object.entries(expect.event!).every(([field, value]) => event[field] === value);
    const events = player.said.filter((message) => message.type === 'event');
    if (!events.some(matches)) throw new StepFailed(`engine never did ${JSON.stringify(expect.event)}, it did ${JSON.stringify(events)}`);
  }
  if (expect.screen && player.screen !== expect.screen) throw new StepFailed(`screen is ${player.screen}, wanted ${expect.screen}`);
  if (expect.map || expect.tile !== undefined || expect.open !== undefined) {
    const view = await player.observe();
    if (expect.map && view.map !== expect.map) throw new StepFailed(`map is ${view.map}, wanted ${expect.map}`);
    if (expect.tile !== undefined && view.player.tile !== expect.tile) throw new StepFailed(`player at ${view.player.tile}, wanted ${expect.tile}`);
    if (expect.open !== undefined) {
      const object = view.objects.find((candidate: any) => candidate.tile === acted?.tile);
      if (object?.open !== expect.open) throw new StepFailed(`open is ${object?.open}, wanted ${expect.open}`);
    }
  }

  // Something the step did not ask for took over.
  if (step.do !== 'fight' && player.screen.startsWith('combat') && !before.startsWith('combat') && !expect.screen?.startsWith('combat')) {
    throw new StepFailed('interrupted: combat started');
  }
}

// A run that stands for play starts at a new game or a checkpoint and walks.
export function jumpsWithoutSayingSo(spec: Spec) {
  if (spec.isolated) return undefined;
  const used = (['map', 'tile', 'elevation', 'setup'] as const).filter((name) => spec.start[name] !== undefined).map((name) => `start.${name}`);
  if (spec.steps.some((step) => step.do === 'goto')) used.push('a "goto" step');
  return used.length ? `${used.join(', ')} jumps or changes the game. Only an isolated test may: add "isolated": true` : undefined;
}

export async function runSpec(ask: Ask, spec: Spec, evidence: (name: string) => Promise<string>, id = 'spec', file?: string) {
  const player = new Player(ask);
  await player.observe(1); // learns the current screen
  const results: object[] = [];
  let failed = false;
  let checkpoint: string | undefined;
  for (const [index, step] of spec.steps.entries()) {
    const label = `${index + 1}/${spec.steps.length} ${step.do} ${step.who ?? step.script ?? step.name ?? step.to ?? step.option ?? step.tile ?? step.map ?? ''}`.trim();
    // Not possible in combat, dialog or on the world map: the last one stays.
    if (spec.checkpoints !== false && player.screen === 'field') {
      const name = `${id}-step-${index + 1}`;
      checkpoint = await player.send('save', [name]).then(
        () => name,
        (error) => (console.log(`no checkpoint before step ${index + 1}: ${error.message}`), checkpoint),
      );
    }
    try {
      await runStep(player, step, { file, index });
      console.log(`pass ${label}`);
      results.push({ step, status: 'pass', heard: player.heard(), dialog: player.dialog });
    } catch (error) {
      if (!(error instanceof StepFailed)) throw error;
      failed = true;
      const picture = await evidence(`fail-step-${index + 1}.png`).catch(() => undefined);
      console.log(`FAIL ${label}: ${error.message}${picture ? ` (${picture})` : ''}`);
      if (checkpoint) console.log(`rerun from here: node tools/f2.ts start --checkpoint ${checkpoint}`);
      results.push({ step, status: 'fail', reason: error.message, checkpoint, heard: player.heard(), events: player.said.filter((message) => message.type === 'event'), dialog: player.dialog, picture });
      break;
    }
  }
  return { name: spec.name, passed: !failed, ran: results.length, of: spec.steps.length, steps: results };
}
