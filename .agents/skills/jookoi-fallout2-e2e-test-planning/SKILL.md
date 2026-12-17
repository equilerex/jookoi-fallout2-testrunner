---
name: jookoi-fallout2-e2e-test-planning
description: "Use when asked to plan a long Fallout 2 story route, main quest playthrough, or connected quest line in a mod. Model playable actions and changing game state, then split the route into linked checkpointed sections."
---

# Campaign route planning

Plan campaign routes as actions over changing game state. Quest titles and script references help locate dependencies; they do not establish that a route is playable.

## Read first

1. Read `SPEC-GUIDE.md` for test types and action evidence.
2. Read `USAGE.md` for route commands, starting states, saves, and checkpoint behavior.
3. Read the active architecture plan for current scope and deliverable order.
4. Read the game's/mod's route, character, and engine references only as needed. If inspecting scripts, dialogue, maps, or engine behavior, read the matching `jookoi-fallout2-modder` reference and obey the repository's copy/source rule.
5. Inspect existing route specs, findings, and session digests before planning a new attempt.

## Build one route model

Work backward from the selected ending to discover what it needs. Then work forward from the actual new-game state to confirm that the actions can earn those conditions. Keep campaign-wide order and local town/transition routes linked, but distinguish story clues from actual game gates.

For every required outcome, record **each available method**. Use AND for combined preconditions of a method and OR for alternative methods. Do not turn alternatives into mandatory steps.

| Field | Record |
|---|---|
| Goal and method | The player-facing outcome and the specific way this route attempts it |
| Narrative lead | What the character learns, from whom, and why that suggests the next step |
| Mechanical preconditions | The actual quest/state, NPC, location, item, skill/stat, inventory, reputation, time, or other conditions the engine checks |
| Readiness | Whether the method is practical now: survival odds, skill reliability, equipment, healing, and resources |
| Action and cost | The player action and money, item, ammunition, health, time, skill points, or other resources it consumes or risks |
| Success effect and proof | Expected state change and what observation proves it happened |
| Failure effect | Refusal, repeatable random failure, time cost, item loss, hostility, death, blocked route, or other consequence |
| Preserved state | Conditions that must remain true or false afterward, such as a required NPC alive/non-hostile or a key item unspent |
| Evidence and confidence | Static sources, in-game observations, and remaining limitations, recorded separately |

Track only state that can change this route or the compatibility of its checkpoints. Include relevant character, inventory, NPC, faction/reputation, location, time, and quest state. A conversation that gives directions is a narrative lead unless the engine actually gates the next action on it. A quest log label is not a mechanical gate unless scripts or live behavior show that it controls access.

Record evidence provenance and verification independently. A claim can have static evidence and also have been in-game verified; keep both. Example: `Source: script X reads GVAR n >= 2. Verification: observed route reached it from checkpoint Y. Limitation: map-local state was not scanned.` Use `open` for unknown conditions, not as a substitute for evidence.

## Automate candidate discovery

- Let code query the indexed dependency graph. Starting from the ending state, backward-slice writers, their conditions/readers, item and NPC requirements, and map transitions; forward-slice reachable actions from the opening state. Keep the slice limited to the route's relevant state and candidate locations.
- Make graph and mod inputs explicit command arguments. Do not hardcode machine paths, mod names, quest IDs, or town names into reusable route-analysis tools.
- Represent actions as AND/OR precondition groups with success/failure effects, costs, and blocking consequences. Use graph search to generate a few low-cost candidate routes; do not enumerate every simple path in a cyclic graph.
- Rank candidates against explicit objectives such as travel/action count, time pressure, resource budget, skill reliability, and combat risk. Preserve different resulting states when a choice affects future NPCs, hostility, inventory, or route options.
- Give the AI a compact dossier: the candidate paths, relevant dialogue text, state transitions, unresolved conditions, evidence provenance, and graph coverage gaps. Keep the full graph and raw script data in local files for queries rather than placing them in the prompt.
- Use the AI for narrative interpretation, ambiguity review, choice rationale, and route explanation. Use static search for candidate reachability and a live CE run to verify actual behavior. A static path is only a hypothesis until its gates and effects are checked.

## Make progression executable

- Choose the approach to each upcoming obstacle first: combat, persuasion, stealth, skill check, item, companion, or another bypass.
- Work backward from that approach's actual requirements. Show how the character earns enough XP to level, how skill points are allocated before the check, and how required temporary modifiers or equipment are obtained. Track special-stat and Intelligence conditions when they affect dialogue or options.
- Record the level-up policy for the route: skill order with ceilings, and perks as an ordered list or `random`. That policy is what the character spends as soon as a level-up is offered. Traits are not a level-up choice. Do not add a grinding section to pay for skill points. The handler is `_architecture/plans/2026-12-17-level-up.md` and is not built yet.
- For combat, set a specific readiness target from the encounter: character level/perks, weapon, ammunition reserve, armor, healing, companion state, and a practical survival check. For purchases, calculate a target balance and a bounded way to earn it. For skill checks, record the threshold, current value, attainable increase, and any alternate method.
- A side activity belongs in the route only if it unlocks the story or closes a stated readiness/resource gap. Give it a stopping condition and a return point to the main path. Do not use blanket instructions such as “loot for gear” or “do side quests to level.”
- Avoid indiscriminate looting. Protected homes can trigger aggression; use explicit quest authorization or a deliberate steal/sneak method. For locks, try the intended skill before explosives. Account for explosives making nearby actors hostile.

## Plan the campaign and its sections

1. Map the major story arcs, ending condition, joins, candidate locations, and required transitions. Separate confirmed edges from hypotheses.
2. Plan each location and map transition in detail: approach, target, action, local navigation, gates, risks, proof, and any named preparation detours.
3. End a section at a meaningful earned quest state or stable junction. Create a real checkpoint and a section spec that can be rerun independently.
4. Make the next section's incoming-state contract explicit: map, quest variables, character build/level, inventory and currency, companions, relevant NPC/faction states, and required negative conditions. A shared quest value does not make two saves interchangeable if their NPCs, items, hostility, or other relevant state differ.
5. Allow revisits where the story or resources require them. A location is not necessarily a one-time completed stage.
6. Keep a manifest that orders the sections and identifies the opening, joins, ending goal, and unresolved dependencies. The final integration pass must carry continuous earned saves from the actual new-game opening through the actual ending trigger. Patched checkpoints can diagnose a section but cannot prove campaign continuity. List companion survival, town outcomes, or other optional endings as separate goals when desired.

## Handle failed and probabilistic actions

Classify a failed action before retrying:

- **Unmet prerequisite:** satisfy it or choose another method; repeating unchanged is not useful.
- **Repeatable random failure:** allow a bounded number of retries when the game's mechanic permits them. Set an attempt/time/risk budget, account for worsening odds or time passage, and stop on permanent lockout or unacceptable cost.
- **Temporary blocker:** wait, change position, clear the screen/state, or return when the blocker ends; verify the blocker actually changed before retrying.
- **Permanent or blocking consequence:** preserve evidence, restore a checkpoint if appropriate, and replan around the changed world state.
- **Uncertain behavior:** record the screenshot, state, intended action, result, and uncertainty. Do not call it a bug or success until assessed.

Do not use one failure rule for all actions. In particular, lockpicking or trap checks may permit retries after ordinary failure but not after a critical failure; verify the target mechanic and its current state.

If an optional action unexpectedly starts combat, capture the action and world state, then reload the section checkpoint if needed. Remove or replace that optional action and continue when the remaining route is still viable. If the event exposes a required gate or makes the core route unsafe, stop and replan that section. Apply the earned route's explicit combat policy to intended fights.

## Verification and route artifacts

- Prove each action with target-specific state, screen/map transition, inventory delta, combat outcome, or goal readback. Heartbeats, ambient logs, generic dispatches, and a command completing are not proof.
- After each milestone, compare actual state to the incoming/outgoing contract. Update the route when the world differs; do not silently carry forward a mismatched checkpoint.
- Preserve bugs, inconsistencies, timeouts/screenshots, surprising hostility, refusals, and uncertain behavior in `FINDINGS.md` or the section report. Mark uncertain interpretations for later assessment.
- Do not use blind map sweeps as a substitute for the first story-route trial. They are separate chaos/stress tests.

Keep the campaign map at `specs/campaign/main-quest-map.md`, the ordered section manifest at `specs/campaign/manifest.json`, and focused section plans/specs under `specs/campaign/locations/`. These target-mod-specific files are local data and must remain covered by `.gitignore`; commit only generic tooling and instructions. Create the manifest and location specs as their route segments become concrete. `SPEC-GUIDE.md` links here and remains the short entry point.
