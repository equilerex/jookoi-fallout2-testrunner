# Writing tests: specs, long walkthroughs, gated places

For a one-off check use [direct control](.agents/skills/jookoi-fallout2-reproduce-issues/SKILL.md). For a tiny repeatable case start with [isolated JSON](USAGE.md#test-specs). Teleport and set prerequisites freely in isolated checks. Reserve the playthrough guidance below for proving progression.

## Generated playthroughs and explicit gates

For TypeScript driven playthroughs, use `tools/harness.ts` and describe every action as a step with an observable postcondition where one is available. The step wrapper records a start marker, applies a watchdog, checks crash/death/script/animation failure gates, evaluates declared expectations against only that step's telemetry, and records a structured result.

```ts
await ctx.step({
  title: 'earn the Klamath greeting',
  run: async ({ player }) => {
    await player.act({ who: 'Seth', kind: 'critter' });
  },
  expect: { monitor: /tribe|chosen/i, noScriptErrors: true },
});
```

Supported expectation gates include monitor text, hook ID (optionally filtered), global variable transitions, no script errors, and no ranged animation failures. A generated route should name the goal and its evidence, not merely list actions; failure reports then identify whether travel, interaction, or the expected game-state change failed.

Route discovery already indexes dependency graph producers and requirements in `tools/route.ts`. Keep the location chain explicit in generated scenarios: graph goal → map/local owner → town entrance or world-map marker → local target tile. World-map markers and map entrances are available in the game data and runner observations, so ordinary routes should use physical `exit` / `travel` and local `walk`/interaction. `goto` is an isolated diagnostic fallback when a route cannot be reached reliably; it must not be presented as earned play.

Commands and step fields are in `USAGE.md`. This is how to decide what to write.

For a campaign-length route, use the [campaign route planning skill](.agents/skills/jookoi-fallout2-e2e-test-planning/SKILL.md).

## Choose the right tool

| Need | Use | What it does not prove |
|---|---|---|
| Check one script/map behavior from a prepared state | `f2.ts setup` + `goto`, or an isolated spec | That normal play reaches the state or location |
| Verify a player can complete a route | A walkthrough spec with a new game or earned checkpoint, `exit`, `travel`, `walk`, `talk`, `choose`, and explicit expectations | Anything outside the steps and assertions |
| Turn dependency-graph quest goals into a first draft | `tools/plan.ts` with a route JSON | Full campaign planning, gear/readiness, local navigation design, or proof; review and run the generated spec |
| Search alternate quest paths from graph data | `tools/route.ts` | Live behavior until the candidate is played and verified |
| Explore many interactions without a quest goal | `f2.ts crawl` | A guided walkthrough or quest/branch coverage |
| Rerun a planned route when its scripts change | `tools/watch.ts` | Whether the route is correct beyond its assertions |

Do not treat these as interchangeable. `plan.ts` generates dialog and town-travel steps from named goals; a route author still needs to check the start state, preparations, local map actions, hazards, and evidence. A crawl is exploratory stress work, not the next step when the task asks for an intended story route.

### What the scripts already automate

- `talk` and `use` resolve targets from observations, walk closer when needed, select the interaction cursor, and check the resulting state.
- `travel` clicks a known world-map area, waits for arrival, clicks the party marker/triangle, enters the first town exit, and verifies the local map. It also handles a bounded number of travel encounters.
- `exit` walks to an observed exit and confirms the destination map or world map.
- `fight` chooses a nearby hostile, tries an attack, and moves closer if needed. `sturdy` defaults to `false`; set it to `true` only for isolated diagnostics, where it heals the player each turn. Gameplay survival aid uses replenished Stimpaks below 50% health, checks after combat turns and completed field actions, must be declared and reported, and never grants AP. Declare limits for bounded runs; default combat has only the no-progress stall guard.
- For an incidental dialogue during travel or exit, the helper selects a leave option when recognized, otherwise option 1, for a bounded number of turns. `tools/plan.ts` uses graph-derived choices for the planned conversations it generates.
- `crawl` systematically tries distinct dialogue options in exploration mode; it is not the goal-directed route driver.

The base `run` remains strict unless a route supplies a root interruption policy. Do not paper over an interruption by writing a manual click/attack sequence for every route. Keep intended conversation branches explicit when they affect the quest goal, and let the route driver settle incidental conversations.

For route specs that should handle incidental interruptions, set one root policy instead of adding recovery actions at every step:

```json
"interruptions": {
  "dialog": "random",
  "combat": "fight",
  "seed": 7,
  "maxStepResumes": 2
}
```

`dialog` may be `advance` (prefer a recognized exit option, otherwise choose option 1) or seeded `random`. `combat: "fight"` calls the runner's fight driver. After a combat or dialogue interrupts a `walk`, `exit`, or `travel`, the route driver settles it and resumes that movement step up to `maxStepResumes`. It does not repeat `talk`, `use`, or other target actions automatically, because they may have already changed state. Keep graph-planned choices explicit for consequential dialogue; use the fallback only for incidental conversation. Fight limits still apply, and a fight-limit failure remains an incomplete route.

Leaving this policy out keeps strict spec behavior: an unrequested combat or unexpected dialogue stops the spec for diagnosis.

## Operator walkthrough: where the character is and what a click means

Start each action by reading `observe`. Check `screen` first: `worldmap`, `field`, `dialog`, inventory/other modal screens, and combat screens accept different actions. On `field`, check the `map`, player `tile`, `cursor`, and the target's `tile`, `steps`, `at`, and `hostile` fields. `dist` is straight-line distance; `steps` estimates the walk needed to stand beside the target.

### Move around a field map

1. Use `observe` to pick a reachable target and record the current player tile. If the target has no `at` point, use `center <target tile>` and observe again. If it is too far for the view, use `toward <target tile>` to find a visible step toward it.
2. Walk with cursor `0`. `m` toggles between walk (`0`) and pointer (`1`) outside combat. Click a visible floor hex or a point from `point <tile>`; then `observe` again. A click may move only part way. Repeat from fresh coordinates until the player reaches the intended area. Never assume a click moved to its destination: compare the player tile.
3. For an interaction, switch to pointer (`1`), then click the target's current `at` point. Re-observe after approaching or changing cursor: old points can be stale after the camera or character moves. The click may still walk toward a distant target rather than finish the interaction; confirm the expected dialog, object state, inventory change, script event, or refusal.
4. If the action is refused, classify why before retrying. Change position, cursor, screen state, or prerequisite as needed; do not resend the identical click unchanged.

The spec runner's `talk` and `use` helpers find the target, approach it when needed, select the interaction cursor, click, and inspect the resulting state. In a hand-written command sequence, the author must do those checks explicitly. A `walk` step may target a fixed tile or a semantic actor (`who`, `name`, or `script`, optionally narrowed by `kind`). Semantic walks re-resolve the actor after each movement segment and have a finite replan bound; they do not assert that a later conversation or use action succeeded.

### Travel between a town and its local map

The world map is a travel screen, not a teleport or a town's local map. In a walkthrough spec, use `exit` to reach the world map and `travel` to reach a known town. The travel helper clicks the town marker, waits for the party to arrive, clicks the party's arrival marker (the small triangle), then enters the first town entrance and verifies the local field. For manual control: observe the world map, click the town's `areas[].at`, wait/observe until `party.walking` is false at the destination, click the party arrival marker, and follow the entrance prompt if the screen remains `worldmap`. Verify `observe` reports `field` and the intended local `map` before continuing.

Use `goto --map ...` only for isolated diagnostics after the character is already on a field map. A map jump is patched setup, not travel, and cannot support a walkthrough claim.

### Combat in a walkthrough

Prepare the character on the field before the encounter and verify the actual equipped `hand` and ammo. A granted item is not automatically equipped. Only treat combat as intended when the route asks for it; then use `fight` and inspect player `attack` and `combat-end` events. By default the fight helper runs without healing, advances opponents until the player's next turn, and ends the player's turn when no action is available so unused AP carries over. Gameplay survival aid is configured as replenished Stimpaks used below 50% health, including post-action field checks; this is assisted play. Do not use AP cheats. The fight helper has no default total-turn, combatant-count, or damage cap; its stall guard is 8 player turns without a hit or other combat state progress. If that stall guard fires while combat remains active, record the run as blocked/incomplete; it is not a completed fight. Do not silently skip a still-active fight in a walkthrough.

## Pick the kind of test

- **Walkthrough spec** (play, `start` is a new game or a checkpoint, no jumps): the real test. A player can do it, so a pass means a player can.
- **Planned route** (`tools/plan.ts`): you name goal nodes, the planner writes the spec between them from the dependency graph. Use it for quest and dialog chains.
- **Isolated spec** (`"isolated": true`): tests one spot on its own, may use `setup`, `goto`, a jump. A pass says nothing about whether a player can get there. Use it only when the setup is safe (see gated places).
- **Crawl** (`f2.ts crawl`): optimistic chaos monkey. Finds what breaks, asserts nothing. Run it on a map after a change.

## Long walkthroughs

- Make them as long as the game allows. Long runs find what short ones cannot: state left over from earlier steps.
- Milestones are optional. Add a `save` step (or a route node `{ "save": "town-what-is-done" }`) only at a big boundary: a new area or a new quest series. Each costs about 6 s. They only serve rerunning one section on demand, and an agent iterating on a route rarely needs that. A milestone stores the real earned state, so it is safer than mocking variables.
- Later specs start from a milestone: `"start": { "checkpoint": "elko-after-corben" }`. A stale warning on load means the mod or engine changed: rerun the spec the warning names.
- A step asserts with `expect`: `dialog` (reply text), `event` (an engine event such as `{ "name": "variable", "id": 696, "to": 1 }`), `heard`, `screen`, `map`, `tile`, `open`. Assert the consequence you care about, not every step.
- After a failure, restart from the last milestone. While debugging one spec, set `"checkpoints": true`: a failure then prints the command to restart before the failed step. Each step save costs about 6 s.
- Dialog costs time. Do not walk through the same conversation in every test, start from a milestone after it.

## Gated places and states

Normally a player earns the right to be somewhere. Do not teleport into it. Order of preference:

1. **Earn it** in a walkthrough, save a milestone, test from there.
2. **Set the state the game reads**, in an isolated spec, when earning takes too long. Recorded as `patched`. Set it before the thing that reads it happens.
   - Example, Brotherhood base: the rank variable (global 725: 0 stranger, 1 initiate, 2 knight, 3 paladin, 4 traitor, 5 enemy) must be set before entering the map. The guards read it when the map loads, so setting it after the jump gets the character attacked. `"setup": { "globals": { "725": 2 } }`.
   - Same for items a gate checks, reputation, quest variables: set, then enter.
3. **Jump** (`goto`) only into a spot that is safe with the variables set, or a spot that is friendly. Never as the route of a walkthrough.

## Forcing a chance outcome

Do not blindly repeat a chance test until it happens. First establish whether failure permits a retry, whether odds or state change, and what each attempt costs. Use a bounded attempt/time/risk budget, and stop on permanent lockout or unacceptable cost. Change the odds or choose an alternative method when possible. For example, stealing may become more likely to fail with low Luck.

Unresolved: lowering Luck from a `setup.script`. Tried on CE: `set_critter_stat(dude_obj, 6, 1)` raised Luck from 5 to 6 (it adds the amount), `set_critter_stat(dude_obj, 6, 1 - get_critter_stat(dude_obj, 6))` and `set_pc_base_stat(6, 1)` left it at 6. Next to try: a character made with Luck 1 at creation (a `start --character` build), or `set_pc_extra_stat`. Until then, a chance test needs a character built for it.

Stealing from someone is the thief skill. Putting an item into someone's pocket also uses it, but a player does that only in special quests. Test taking, not planting, unless a quest needs planting.

## Prove the action

Keep three signals separate:

- **Heartbeat:** the CE test agent is alive and responsive. It is not game progress.
- **Ambient telemetry:** floats, ambient sound logs, and background script dispatches describe the world. They do not prove the last action succeeded.
- **Action evidence:** a target-specific state change, screen transition, or goal readback tied to the action.

| Action | Evidence that proves it | Evidence that is not enough |
|---|---|---|
| Walk or approach | player tile changes toward the target | `action-done` alone, or a cursor changing |
| Talk | dialog screen opens for the intended NPC/script | an ambient float or generic script dispatch |
| Choose a dialog option | new reply/options, dialog ends, or the intended quest/world state changes | key sent, `Said Neutral`, or a generic dialog event |
| Open/close a door | `door-opened`/`door-closed` for its tile, confirmed by observed `open` state | click returned, monitor text alone, or movement toward the door |
| Open a container | loot screen for the intended target | click returned; item transfer needs a separate inventory delta |
| Use a skill or item | intended target's state changes, or a specific refusal is recorded | skilldex opened or target clicked |
| Combat | `combat-start`, an attack by the player, `combat-end`, survival, and the requested fight result | entering combat, an enemy attack, or the combat screen disappearing alone |
| Quest goal | current GVAR/MVAR (or relevant object state) read back as the goal value | seeing a variable write once if later scripts may overwrite it |

`action-done` only says the engine's click action finished; inspect its `reason`, start/end tile, screen, and target state. If the tile changed but the intended state did not, classify it as movement. After a confirmed door effect, never click the door again as a retry. For deterministic failures, retry only after a meaningful state change; for repeatable random failures, use a bounded budget only when the mechanic permits it. If the current build cannot read an outcome, report it as unknown rather than successful.

## Which results to trust

- Walkthrough result: a player can do it.
- Isolated result: the spot works with that setup.
- `patched` in the digest or a manifest: a jump or setup was on the way. Read it before trusting a pass.
