import type { Answer, Ask } from './play.ts';

export type Accuracy = 'low' | 'high';
type TimedAsk = (command: string, values: (string | number)[], options: Record<string, string>, timeoutMs: number) => Promise<Answer>;
export class Fixture {
  private readonly ask: Ask;
  private readonly timedAsk?: TimedAsk;
  private readonly isolated: boolean;
  constructor(ask: Ask, isolated: boolean, timedAsk?: TimedAsk) {
    this.ask = ask;
    this.isolated = isolated;
    this.timedAsk = timedAsk;
  }
  private requireIsolated() {
    if (!this.isolated) throw new Error('fixture operations require isolated: true');
  }
  private async ssl(lines: string[], timeoutMs?: number) {
    this.requireIsolated();
    const options = { json: JSON.stringify({ script: lines }) };
    const answer = timeoutMs && this.timedAsk
      ? await this.timedAsk('setup', [], options, timeoutMs)
      : await this.ask('setup', [], options);
    if (!answer.ok) throw new Error(`fixture setup failed: ${answer.error ?? 'runner rejected setup'}`);
    return answer;
  }
  /** Run an isolated SSL setup block for probes that need engine-specific fixture state. */
  async runScript(lines: string[], timeoutMs?: number) {
    if (!Array.isArray(lines) || lines.some((line) => typeof line !== 'string')) throw new Error('runScript expects an array of SSL lines');
    return this.ssl(lines, timeoutMs);
  }
  async spawnItem(pid: number, count = 1) {
    if (!Number.isInteger(pid) || pid <= 0 || !Number.isInteger(count) || count < 1) throw new Error('spawnItem expects a positive PID and count');
    await this.ssl([`variable item; item := create_object_sid(${pid}, 0, 0, -1); if (item != 0) then add_mult_objs_to_inven(dude_obj, item, ${count});`]);
  }
  async spawnEnemy(pid: number, tile: number) {
    if (!Number.isInteger(pid) || pid <= 0 || !Number.isInteger(tile) || tile < 0) throw new Error('spawnEnemy expects a positive PID and valid tile');
    await this.ssl([
      'variable foe;',
      `foe := create_object_sid(${pid}, 0, elevation(dude_obj), -1);`,
      'if (foe != 0) then begin',
      `critter_attempt_placement(foe, ${tile}, elevation(dude_obj));`,
      'attack_setup(foe, dude_obj);',
      'end',
    ]);
  }
  async refillAp(value = 99) {
    if (!Number.isInteger(value) || value < 0 || value > 99) throw new Error('AP must be from 0 to 99');
    await this.ssl([`set_critter_current_ap(dude_obj, ${value});`]);
  }
  async heal() { await this.ssl(['critter_heal(dude_obj, 9999);']); }
  async teleport(map: string, tile?: number, elevation = 0) {
    this.requireIsolated();
    const options: Record<string, string> = { map, elevation: String(elevation) };
    if (tile !== undefined) options.tile = String(tile);
    const answer = await this.ask('goto', [], options);
    if (!answer.ok) throw new Error(`fixture teleport failed: ${answer.error ?? 'runner rejected teleport'}`);
  }
  async setAccuracy(mode: Accuracy) {
    const target = mode === 'high' ? 200 : 1;
    const perception = mode === 'high' ? 10 : 1;
    const statDelta = (stat: number, value: number) => `set_critter_stat(dude_obj, ${stat}, ${value} - get_critter_stat(dude_obj, ${stat}));`;
    // Both calls apply deltas; read the effective values so repeated profile changes stay absolute.
    // SSL exposes the skill level as has_skill(); get_skill() is not a vanilla opcode.
    const skills = [0, 1, 2, 3, 4, 5].map((id) => `critter_mod_skill(dude_obj, ${id}, ${target} - has_skill(dude_obj, ${id}));`);
    await this.ssl([statDelta(1, perception), statDelta(5, 10), statDelta(6, perception), ...skills]);
  }
  async knockbackBackstop(tile: number, pid = 33554450) {
    if (!Number.isInteger(tile) || tile < 0) throw new Error('backstop tile must be valid');
    await this.ssl([`create_object_sid(${pid}, ${tile}, elevation(dude_obj), -1);`]);
  }
}
