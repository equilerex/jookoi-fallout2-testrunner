---
name: f2-campaign-route-planning
description: Plan durable, earned Fallout 2 campaign test routes across quest dependencies, towns, and survival needs, then split them into linked checkpointed sections.
---

# Campaign route planning

Use this workflow when the user asks for a long story path, main quest playthrough, or connected quest line in a Fallout 2 mod.

## Planning layers

Plan in two layers and keep them connected:

1. **Campaign map:** identify the player-facing end goal, the major quest arcs, their prerequisites and joins, the important locations, and the likely order of travel. Separate confirmed transitions from hypotheses. Static quest titles, script edges, and map links are clues, not proof that the player can reach a location or complete a goal.
2. **Location sections:** for each town or transition, plan the local story route, exact map changes, NPCs and objects required, hazards, useful optional content, and measurable completion evidence. Start the next section from the previous section's earned checkpoint.

Maintain one campaign manifest with ordered sections so individual specs can be run from saved milestones while still composing into a start-to-ending playthrough.

## Build the campaign graph

- Read `SPEC-GUIDE.md`, `USAGE.md`, the active architecture plan, game/mod documentation, and existing campaign specs first.
- Build or read the dependency graph for the exact mod and CE target build. Record graph coverage and any unscanned map variables, dynamic script assignments, missing source, or missing message/archive data that can affect conclusions.
- Start from the game's actual opening state. Find quest variables and script/dialogue effects for the main arcs. Trace links through their prerequisites, town/map changes, item requirements, timed conditions, and terminal state.
- Use dialogue tree inspection and script/message references to clarify a graph edge. Label each claim `static`, `in-game verified`, or `open`; never present inference as a proven route.
- Identify where the main arcs merge and what the ending condition is. If the graph cannot reveal it, plan a focused inspection or earned exploration to find it rather than inventing an endpoint.

## Keep the run story-directed

- The main quest and its prerequisites set the route. Do not use a map sweep, object-by-object interaction, or blind crawl as the first long playthrough attempt. Those are later chaos/stress tests.
- Add side activities only when they are required to unlock the story or serve a stated survival need: currency, weapon/ammunition, armor, healing supplies, skill checks, levels/perks, companions, or a specific gate item. State the reason for each detour and its return point to the main route.
- Plan combat readiness against the upcoming encounters. Record the chosen baseline character, SPECIAL/tags/skills, weapon/ammo/armor needs, healing supplies, level/perk expectations, and what evidence will show the character can proceed. Do not assume the character must loot every container or do every side quest.
- Treat protected homes as hazardous. Prefer an explicit quest-authorized interaction; for theft, use the steal/sneak path and assess detection. For locked doors/safes, attempt the relevant intended skill first. Explosives are a deliberate escalation that may make an area hostile. If an optional interaction starts combat, capture the state and action, reload the section checkpoint, record the result, and stop that section.
- A refusal, unchanged state, or unreachable target ends that attempt. Never repeat the same failed action without a meaningful state change.

## Split the journey into linked sections

- End each section at a meaningful completed quest, town boundary, or stable campaign junction. Make a real save/checkpoint there; do not mock quest state, use `setup`, or `goto` in an earned route.
- Name milestones by campaign and state (for example `campaign-elko-jonas-resolved`). Record the preceding section, map, quest goals, character/loadout, inventory/currency, level, relevant variables, and whether state was earned or patched.
- A later section must start from the previous earned checkpoint and assert the starting state it depends on. Keep a section independently rerunnable from its checkpoint.
- Also keep a campaign manifest that orders the sections and identifies the full run's start, final goal, joins, and unresolved gaps. Reaching the final ending from the initial game state is the ultimate integration pass.

## Proof and findings

- For each section, assert the intended quest/world state after the action, not merely a sent command, generic `action-done`, heartbeat, ambient message, or script dispatch.
- Capture map transitions, quest variable readbacks, key inventory changes, combat outcomes, survival state, milestone names, and unresolved blockers in the digest.
- Log every real error, inconsistency, refusal, surprising aggression, timeout screenshot, or uncertain mechanic in `FINDINGS.md` or the section report. Mark uncertain interpretations for later assessment instead of silently treating them as bugs.
- Compare the final observed route with the campaign map and update the order, dependencies, and local plan before the next section.

## Deliverables

Keep these artifacts in the test repository:

- `specs/campaign/main-quest-map.md`: campaign-wide route, arcs, candidate hub order, evidence/provenance, survival plan, endpoint, and open questions.
- `specs/campaign/manifest.json`: ordered section specs and checkpoint names once executable sections exist.
- `specs/campaign/locations/`: a focused route plan/spec for each location or meaningful transition.

Update `SPEC-GUIDE.md` if this workflow changes so it remains discoverable without loading the skill.
