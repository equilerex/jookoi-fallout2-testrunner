// Runs a written test spec step by step and stops at the first failure.
// Format: see USAGE.md and specs/.

import { Player, StepFailed, refusal, skillValue, spendOfferedLevel, type Ask, type Leveling, type Skill, type SurvivalAid, type TakenPerk } from './play.ts';
import { DriverTimeoutError, ManualTakeoverError } from './driver.ts';
import { diagnoseFailure } from './diagnostics.ts';

export type Step = {
  do: 'talk' | 'leave' | 'choose' | 'use' | 'walk' | 'exit' | 'travel' | 'goto' | 'key' | 'wait' | 'fight' | 'save' | 'load' | 'skill' | 'loot' | 'takeAll' | 'equip' | 'useItem' | 'throwItem' | 'switchHand' | 'switchAttackMode';
  // Skilldex skill for a "skill" step.
  skill?: Skill;
  attempts?: number;
  pid?: number;
  slot?: 'left' | 'right' | 'armor';
  to?: string;
  note?: string;
  who?: string;
  // Line number in scripts.lst: talk to whoever runs that script, whatever the name
  script?: number;
  name?: string;
  kind?: string;
  tile?: number;
  seconds?: number; // wait duration or explosive timer
  elevation?: number;
  map?: string;
  option?: string | number;
  key?: string;
  sturdy?: boolean;
  survivalAid?: SurvivalAid;
  limits?: { maxTurns?: number; maxCombatants?: number; maxDamage?: number; maxIdleTurns?: number };
  // `event` matches what the engine did: every given field must be equal.
  reachable?: boolean;
  beforeOpen?: boolean;
  expect?: { itemGain?: { pid: number; count: number }; locked?: boolean; mapIndex?: number; elevation?: number; dialog?: string; heard?: string; screen?: string; map?: string; tile?: number; open?: boolean; event?: Record<string, string | number> };
};

export type LevelProof = {
  skillUp?: string[];
  skillSame?: string[];
  unspent?: number;
  perkUp?: boolean;
  screen?: string;
};

export type Spec = {
  name: string;
  // The mod it needs, as a "profiles" name from f2.local.json. Left out means "vanilla" in the viewer.
  profile?: string;
  // Not play: may jump, use setup and `goto`. Continuous runs must leave it out.
  isolated?: boolean;
  // Saves before each step when possible, to rerun a failure from there. Default false.
  checkpoints?: boolean;
  // Absent spends the default (Speech, Science, Repair). "ignore" does not press c.
  leveling?: Leveling;
  // Read after the steps. A wait step cannot see skills or perks.
  prove?: LevelProof;
  // Optional route-wide dialog recovery. Combat is always settled by the shared fight driver.
  interruptions?: {
    dialog?: 'advance' | 'random';
    combat?: 'fight';
    seed?: number;
    maxStepResumes?: number;
    sturdy?: boolean;
    survivalAid?: SurvivalAid;
    fightLimits?: Step['limits'];
  };
  start: { map?: string; tile?: number; elevation?: number; character?: number; checkpoint?: string; setup?: object };
  steps: Step[];
};

// Where a step runs: which spec file and which step number, for milestone manifests.
type Context = { file?: string; index: number };

async function runStep(player: Player, step: Step, context: Context, settleCombat: () => Promise<void>, survivalAid?: SurvivalAid) {
  if ((step.do === 'loot') !== (step.expect?.itemGain !== undefined)) throw new StepFailed('loot requires expect.itemGain');
  const unlocking = step.do === 'skill' && step.skill === 'lockpick' && step.kind === 'door' && step.expect?.locked === false;
  if (!unlocking && (step.expect?.locked !== undefined || step.attempts !== undefined)) {
    throw new StepFailed('lock proof requires door lockpick with expect.locked false');
  }
  const before = player.screen;
  player.clearSaid();
  let acted: any;
  let proof: any;
  switch (step.do) {
    case 'talk':
      acted = await player.act({ who: step.who, script: step.script, tile: step.tile, kind: 'critter' });
      if (player.screen !== 'dialog') await player.send('wait', [2]);
      if (player.screen !== 'dialog' && !step.expect) throw new StepFailed('no dialog opened');
      break;
    case 'leave':
      await player.leave();
      break;
    case 'use': {
      const selector = { script: step.script, reachable: step.reachable, name: step.name ?? step.who, tile: step.tile, kind: step.kind, pid: step.pid };
      if (step.beforeOpen !== undefined) {
        const door = await player.find({ ...selector, unique: true });
        if (door.kind !== 'door' || !Number.isInteger(door.id) || door.open !== step.beforeOpen) {
          throw new StepFailed('door identity or initial open state did not match');
        }
        const source = await player.observe(1);
        proof = { id: door.id, pid: door.pid, beforeOpen: door.open, mapIndex: source.mapIndex, elevation: source.player.elevation };
        acted = await player.act({ ...selector, id: door.id });
      } else acted = await player.act(selector);
      break;
    }
    case 'skill': {
      if (unlocking) {
        proof = await player.unlockDoor({ script: step.script, pid: step.pid, name: step.name, tile: step.tile }, step.attempts);
        break;
      }
      const object = await player.find({ name: step.name, tile: step.tile, kind: step.kind });
      await player.skill(step.skill!, { tile: object.tile, kind: object.kind });
      await player.send('wait', [2]);
      break;
    }
    case 'walk': {
      if (step.tile !== undefined) {
        const reached = await player.walk(step.tile);
        const tile = (await player.observe(1)).player.tile;
        if (tile !== reached && !player.screen.startsWith('combat')) throw new StepFailed(`stopped at ${tile}, wanted ${reached}`);
      } else if (step.who || step.name || step.script !== undefined || step.pid !== undefined) {
        await player.walkTo({ pid: step.pid, reachable: step.reachable, who: step.who, name: step.name, script: step.script, kind: step.kind });
      } else {
        throw new StepFailed('walk requires tile or semantic target (who, name, or script)');
      }
      break;
    }
    case 'exit':
      proof = await player.exit(step.to!, { mapIndex: step.expect?.mapIndex, elevation: step.expect?.elevation });
      // Arrival was already observed. Never replay a completed exit after a fight.
      if (player.screen.startsWith('combat') && !step.expect?.screen?.startsWith('combat')) await settleCombat();
      break;
    case 'travel':
      await player.travel(step.to!, { sturdy: step.sturdy ?? false });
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
      proof = await player.fight(step.sturdy ?? false, step.limits, step.survivalAid ?? survivalAid);
      break;
    case 'loot': {
      const gain = step.expect!.itemGain!;
      proof = await player.lootContainer({ pid: step.pid, tile: step.tile, name: step.name }, gain.pid, gain.count, settleCombat);
      break;
    }
    case 'takeAll':
      await player.takeAll();
      break;
    case 'equip':
      await player.equip(step.pid!, step.slot ?? 'right');
      break;
    case 'useItem':
      await player.useItem(step.pid!, step.tile, step.seconds);
      break;
    case 'throwItem':
      await player.throwItem(step.pid!, step.tile!);
      break;
    case 'switchHand':
      await player.switchHand();
      break;
    case 'switchAttackMode':
      await player.switchAttackMode();
      break;
    default:
      throw new StepFailed(`unknown step "${step.do}"`);
  }

  const expect = step.expect ?? {};
  const heard = player.heard();
  // An intentional fight can report an out-of-range shot while the fight driver
  // is closing distance. Its movement/stall logic decides whether that was handled.
  const refused = heard.find((text) => refusal.test(text) && !(step.do === 'fight' && /out of range/i.test(text)));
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
  if (expect.map || expect.mapIndex !== undefined || expect.elevation !== undefined || expect.tile !== undefined || expect.open !== undefined) {
    const view = await player.observe();
    if (expect.mapIndex !== undefined && view.mapIndex !== expect.mapIndex) throw new StepFailed('unexpected map index ' + view.mapIndex);
    if (expect.elevation !== undefined && view.player.elevation !== expect.elevation) throw new StepFailed('unexpected elevation ' + view.player.elevation);
    if (expect.map && view.map !== expect.map) throw new StepFailed(`map is ${view.map}, wanted ${expect.map}`);
    if (expect.tile !== undefined && view.player.tile !== expect.tile) throw new StepFailed(`player at ${view.player.tile}, wanted ${expect.tile}`);
    if (expect.open !== undefined) {
      const object = view.objects.find((candidate: any) => candidate.tile === acted?.tile && candidate.kind === acted?.kind &&
        (acted?.id === undefined || candidate.id === acted.id));
      if (step.beforeOpen !== undefined) {
        if (view.mapIndex !== proof.mapIndex || view.player.elevation !== proof.elevation || object?.id !== proof.id || object?.pid !== proof.pid) {
          throw new StepFailed('door identity changed during interaction');
        }
        proof.afterOpen = object.open;
      }
      if (object?.open !== expect.open) throw new StepFailed(`open is ${object?.open}, wanted ${expect.open}`);
    }
  }

  // Something the step did not ask for took over.
  if (step.do !== 'fight' && player.screen.startsWith('combat') && !before.startsWith('combat') && !expect.screen?.startsWith('combat')) {
    throw new StepFailed('interrupted: combat started');
  }
  return proof;
}

async function runStepWithInterruptions(player: Player, spec: Spec, step: Step, context: Context) {
  const policy = { ...spec.interruptions, combat: spec.interruptions?.combat ?? 'fight' as const, sturdy: spec.interruptions?.sturdy ?? false };
  if (policy.sturdy && policy.survivalAid) throw new StepFailed('choose either sturdy diagnostics or consumable survivalAid, not both');
  const intentionalDialog = ['talk', 'choose', 'leave'].includes(step.do) || !!step.expect?.dialog;
  const resumable = ['walk', 'exit', 'travel'].includes(step.do);
  const maxResumes = Math.max(0, policy?.maxStepResumes ?? 3);
  let resumes = 0;
  let settlementFailed = false;
  const interruptedCombat: unknown[] = [];
  const settleDialog = async () => {
    if (policy?.dialog) await player.walkThroughDialog(12, policy.dialog === 'random' ? 'random' : 'exit-first', (policy.seed ?? 1) + context.index);
  };
  const settleCombat = async () => {
    settlementFailed = true;
    const result = await player.fight(policy.sturdy, policy.fightLimits, policy.survivalAid);
    if (typeof result === 'object') interruptedCombat.push(result);
    settlementFailed = false;
  };

  for (;;) {
    if (!intentionalDialog && player.screen === 'dialog') {
      if (!policy?.dialog) throw new StepFailed('interrupted by unexpected dialog');
      await settleDialog();
    }
    if (step.do !== 'fight' && player.screen.startsWith('combat')) {
      if (!policy?.combat) throw new StepFailed('interrupted by active combat');
      await settleCombat();
      if (!resumable || resumes >= maxResumes) throw new StepFailed(`combat handled; ${step.do} was interrupted and not resumed`);
      resumes++;
    }

    try {
      let proof = await runStep(player, step, context, settleCombat, policy.survivalAid);
      if (!intentionalDialog && player.screen === 'dialog') {
        if (!policy.dialog) throw new StepFailed('step left an unexpected dialog open');
        await settleDialog();
      }
      const postStepAid = policy.survivalAid ? await player.applySurvivalAid(policy.survivalAid) : undefined;
      if (postStepAid) {
        proof = { ...(proof && typeof proof === 'object' ? proof : {}), survivalAidAfterStep: postStepAid };
      }
      return interruptedCombat.length ? { ...(proof && typeof proof === 'object' ? proof : {}), interruptedCombat } : proof;
    } catch (error) {
      if (settlementFailed || !(error instanceof StepFailed)) throw error;
      if (step.do !== 'fight' && player.screen.startsWith('combat') && policy?.combat === 'fight') {
        await settleCombat();
        if (resumable && resumes < maxResumes) {
          resumes++;
          continue;
        }
        throw new StepFailed(`combat handled; ${step.do} was interrupted and not resumed`);
      }
      if (step.do === 'walk' && player.screen === 'dialog' && policy?.dialog && resumes < maxResumes) {
        await settleDialog();
        resumes++;
        continue;
      }
      throw error;
    }
  }
}

// A run that stands for play starts at a new game or a checkpoint and walks.
export function jumpsWithoutSayingSo(spec: Spec) {
  if (spec.isolated) return undefined;
  const used = (['map', 'tile', 'elevation', 'setup'] as const).filter((name) => spec.start[name] !== undefined).map((name) => `start.${name}`);
  if (spec.steps.some((step) => step.do === 'goto')) used.push('a "goto" step');
  return used.length ? `${used.join(', ')} jumps or changes the game. Only an isolated test may: add "isolated": true` : undefined;
}

async function proveLevel(player: Player, spec: Spec, before: Record<string, number>, taken: TakenPerk[]) {
  const prove = spec.prove;
  if (!prove) return;
  if (prove.screen && player.screen !== prove.screen) throw new StepFailed(`screen is ${player.screen}, wanted ${prove.screen}`);
  if (prove.unspent !== undefined) {
    const view = await player.send('editor');
    if (view.unspent !== prove.unspent) throw new StepFailed(`unspent is ${view.unspent}, wanted ${prove.unspent}`);
  }
  for (const name of prove.skillUp ?? []) {
    const now = await skillValue(player, name);
    if (!(now > before[name])) throw new StepFailed(`${name} is ${now}, was ${before[name]}`);
  }
  for (const name of prove.skillSame ?? []) {
    const now = await skillValue(player, name);
    if (now !== before[name]) throw new StepFailed(`${name} changed from ${before[name]} to ${now}`);
  }
  if (prove.perkUp && !taken.some((perk) => perk.after > perk.before)) throw new StepFailed('no perk rank increased');
}

export async function runSpec(ask: Ask, spec: Spec, evidence: (name: string) => Promise<string>, id = 'spec', file?: string) {
  const player = new Player(ask);
  await player.observe(1); // learns the current screen
  const watched = [...(spec.prove?.skillUp ?? []), ...(spec.prove?.skillSame ?? [])];
  const before: Record<string, number> = {};
  for (const name of watched) before[name] = await skillValue(player, name);
  const taken: TakenPerk[] = [];
  const results: object[] = [];
  let failed = false;
  let checkpoint: string | undefined;
  const spend = async () => {
    const result = await spendOfferedLevel(player, spec.leveling);
    taken.push(...result.taken);
  };
  try {
    await spend();
  } catch (error) {
    if (!(error instanceof StepFailed)) throw error;
    failed = true;
    const picture = await evidence('fail-level-up.png').catch(() => undefined);
    console.log(`FAIL level-up: ${error.message}${picture ? ` (${picture})` : ''}`);
    results.push({ step: { do: 'level-up' }, status: 'fail', reason: error.message, picture });
  }
  for (const [index, step] of spec.steps.entries()) {
    if (failed) break;
    const label = `${index + 1}/${spec.steps.length} ${step.do} ${step.who ?? step.script ?? step.name ?? step.to ?? step.option ?? step.tile ?? step.map ?? ''}`.trim();
    const stepStartedAt = Date.now();
    await player.send('note', [], { json: JSON.stringify({ 'step-start': { index: index + 1, title: label, do: step.do } }) });
    // Not possible in combat, dialog or on the world map: the last one stays.
    if (spec.checkpoints === true && player.screen === 'field') {
      const name = `${id}-step-${index + 1}`;
      checkpoint = await player.send('save', [name]).then(
        () => name,
        (error) => (console.log(`no checkpoint before step ${index + 1}: ${error.message}`), checkpoint),
      );
    }
    try {
      const proof = await runStepWithInterruptions(player, spec, step, { file, index });
      const scriptError = player.said.find((message) => message.type === 'event' && message.name === 'script_error');
      if (scriptError) throw new StepFailed(`script error during step: ${scriptError.message ?? scriptError.script ?? 'unknown script error'}`);
      const animationFailure = player.said.find((message) => /Something went wrong with a ranged attack sequence!/i.test(String(message.text ?? '')));
      if (animationFailure) throw new StepFailed('ranged attack animation failure');
      await player.send('note', [], { json: JSON.stringify({ StepResult: { title: label, status: 'pass', ms: Date.now() - stepStartedAt } }) });
      console.log(`pass ${label}`);
      results.push({ step, status: 'pass', proof, heard: player.heard(), dialog: player.dialog });
    } catch (error) {
      if (error instanceof ManualTakeoverError || /manual takeover/i.test(String((error as Error)?.message))) throw error;
      const stepRows = player.said.map((received) => ({ received }));
      const diagnosis = diagnoseFailure(error, stepRows);
      const message = String((error as Error)?.message ?? error);
      const status = error instanceof DriverTimeoutError || /watchdog|timeout|timed out/i.test(message)
        ? 'hang'
        : /ranged attack animation failure/i.test(message)
          ? 'anim_fail'
          : /crash|ECONNREFUSED|fetch failed/i.test(message) || stepRows.some((row) => row.received.type === 'crash')
            ? 'crash'
            : 'fail';
      const stepResultNote = { json: JSON.stringify({ StepResult: { title: label, status, ms: Date.now() - stepStartedAt, detail: message, ...diagnosis } }) };
      const writeStepResult = ask.bestEffort
        ? ask.bestEffort('note', [], stepResultNote, 1000)
        : ask('note', [], stepResultNote);
      await writeStepResult.catch((writeError) => {
        if (writeError instanceof ManualTakeoverError || /manual takeover/i.test(String((writeError as Error)?.message))) throw writeError;
      });
      if (!(error instanceof StepFailed)) throw error;
      failed = true;
      const picture = await evidence(`fail-step-${index + 1}.png`).catch(() => undefined);
      console.log(`FAIL ${label}: ${error.message}${picture ? ` (${picture})` : ''}`);
      if (checkpoint) console.log(`rerun from here: node tools/f2.ts start --checkpoint ${checkpoint}`);
      results.push({ step, status: 'fail', reason: error.message, checkpoint, heard: player.heard(), events: player.said.filter((message) => message.type === 'event'), dialog: player.dialog, picture });
      break;
    }
    try {
      await spend();
    } catch (error) {
      if (!(error instanceof StepFailed)) throw error;
      failed = true;
      console.log(`FAIL level-up after step ${index + 1}: ${error.message}`);
      results.push({ step: { do: 'level-up' }, status: 'fail', reason: error.message });
      break;
    }
  }
  if (!failed) {
    try {
      await proveLevel(player, spec, before, taken);
    } catch (error) {
      if (!(error instanceof StepFailed)) throw error;
      failed = true;
      console.log(`FAIL proof: ${error.message}`);
      results.push({ step: { do: 'proof' }, status: 'fail', reason: error.message, skills: before, perks: taken });
    }
  }
  return { name: spec.name, passed: !failed, ran: results.length, of: spec.steps.length, steps: results, perks: taken };
}
