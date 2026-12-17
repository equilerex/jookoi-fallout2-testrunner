# Writing tests: specs, long walkthroughs, gated places

Commands and step fields are in `USAGE.md`. This is how to decide what to write.

For a campaign-length route, use the `f2-campaign-route-planning` skill and keep two linked plans: a campaign map across quest arcs and locations, followed by focused town/transition sections. Earn a real checkpoint at each meaningful quest or town boundary so the sections can run independently and still join into the full journey. Keep the main story path central; include optional activities only for prerequisites or a named survival need. Blind map sweeps are later stress tests, not the first story-route trial. The working campaign map belongs in `specs/campaign/main-quest-map.md`.

## Pick the kind of test

- **Walkthrough spec** (play, `start` is a new game or a checkpoint, no jumps): the real test. A player can do it, so a pass means a player can.
- **Planned route** (`tools/plan.ts`): you name goal nodes, the planner writes the spec between them from the dependency graph. Use it for quest and dialog chains.
- **Isolated spec** (`"isolated": true`): tests one spot on its own, may use `setup`, `goto`, a jump. A pass says nothing about whether a player can get there. Use it only when the setup is safe (see gated places).
- **Crawl** (`f2.ts crawl`): optimistic chaos monkey. Finds what breaks, asserts nothing. Run it on a map after a change.

## Long walkthroughs

- Make them as long as the game allows. Long runs find what short ones cannot: state left over from earlier steps.
- Mark progress with milestones: a `save` step or a route node `{ "save": "town-what-is-done" }`. One per town or quest stage. A milestone stores the real earned state, so it is safer than mocking variables.
- Later specs start from a milestone: `"start": { "checkpoint": "elko-after-corben" }`. A stale warning on load means the mod or engine changed: rerun the spec the warning names.
- A step asserts with `expect`: `dialog` (reply text), `event` (an engine event such as `{ "name": "variable", "id": 696, "to": 1 }`), `heard`, `screen`, `map`, `tile`, `open`. Assert the consequence you care about, not every step.
- A failure prints the command to restart from the checkpoint before the failed step. Fix, then restart there, do not replay the whole run.
- Dialog costs time. Do not walk through the same conversation in every test, start from a milestone after it.

## Gated places and states

Normally a player earns the right to be somewhere. Do not teleport into it. Order of preference:

1. **Earn it** in a walkthrough, save a milestone, test from there.
2. **Set the state the game reads**, in an isolated spec, when earning takes too long. Recorded as `patched`. Set it before the thing that reads it happens.
   - Example, Brotherhood base: the rank variable (global 725: 0 stranger, 1 initiate, 2 knight, 3 paladin, 4 traitor, 5 enemy) must be set before entering the map. The guards read it when the map loads, so setting it after the jump gets the character attacked. `"setup": { "globals": { "725": 2 } }`.
   - Same for items a gate checks, reputation, quest variables: set, then enter.
3. **Jump** (`goto`) only into a spot that is safe with the variables set, or a spot that is friendly. Never as the route of a walkthrough.

## Forcing a chance outcome

Do not repeat a chance test until it happens. Change the odds once. Stealing: a low Luck makes getting caught likely.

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

`action-done` only says the engine's click action finished; inspect its `reason`, start/end tile, screen, and target state. If the tile changed but the intended state did not, classify it as movement. After a confirmed door effect, never click the door again as a retry. Retry only after a state change makes the next attempt meaningfully different. If the current build cannot read an outcome, report it as unknown rather than successful.

## Which results to trust

- Walkthrough result: a player can do it.
- Isolated result: the spot works with that setup.
- `patched` in the digest or a manifest: a jump or setup was on the way. Read it before trusting a pass.
