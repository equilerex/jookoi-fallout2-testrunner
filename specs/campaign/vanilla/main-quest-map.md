# Fallout 2 vanilla campaign map

Status: discovery. Graph paths are candidates; this map is not an executable walkthrough.

## Opening seed

1. **Temple of Trials:** New Game → complete the mandatory challenge → use the actual exit. The exit/progression gate makes forcing it an invalid earned route.
2. **Arroyo:** continue from the earned arrival; resolve route-relevant quests and determine the graph-supported departure. Optional town quests stay separate unless they affect readiness or a later gate.

This is the continuous opening required by full-playthrough acceptance. Focused later sections may use an earned post-Arroyo checkpoint with an explicit state contract.

## Candidate campaign phases

The user-provided storyline proposes this backbone. These are route hypotheses until their gates and transitions are linked in the graph:

1. **Opening and early leads:** Temple → Arroyo → Klamath → Den.
2. **Vehicle and mid-early readiness:** Vault City ↔ Gecko; optional Modoc content where it closes a stated XP/resource gap.
3. **GECK path:** New Reno → NCR → Vault 15 → Vault 13.
4. **Endgame access:** Arroyo → San Francisco → Navarro → Enclave.
5. **Enclave finale:** reach the ending transition after the required rescue/reactor/dock outcomes.

Keep story gates separate from readiness/XP loops. The supplied skill/level/gear milestones are candidate build targets, not universal requirements. First route can use one declared baseline build; later route families can vary build, ordering and objective without changing campaign facts.

## Graph findings

The location inventory and candidate blocker relationships are tracked separately in [quest catalog](quest-catalog.md) and [blockage map](blockage-map.md). The full ranked graph goal snapshot is [graph objective index](graph-objective-index.md).

- Vanilla profile index: cache key `f28265dd050b3a040a8a94c53eeb72b459ff414bd7f7220f8a7c78995f4caa4b`; builder `2026-12-19.4`; graph schema 2.
- New Game → terminal goal `goal:terminal:encfite:map_exit_p_proc:endgame_slideshow` is currently blocked: no candidate after one expansion. The graph objective index does contain producer `prod:terminal:encfite:map_exit_p_proc:endgame_slideshow`, guarded by `global:499 == 1` (`GVAR_ENCLAVE_FRANK_DEAD`). The search slice has no action record for that producer. Adapter inspection found `map_exit_p_proc` missing from `TRIGGER_VERBS`; likely root cause is confirmed by code shape but still needs a focused route query after repair. This is a search projection gap, not a game-route conclusion.
- Indexed Arroyo quest goals include Hakunin's garden (`GVAR_KILL_EVIL_PLANTS >= 6`), Mynoc's flint (`GVAR_ARROYO_SPEAR >= 3`), Smoke (`GVAR_ARROYO_DOG >= 5`), and returning the GECK (`GVAR_ARROYO_RETURN_GECK >= 1`). Their main-route relevance and ordering remain to be established from graph paths and gates.
- Other indexed milestones include freeing Vic in Klamath/Den (`goal:quest:1501-200-100`), solving Gecko's powerplant (`goal:quest:1504-503-82`), fixing the Vault 13 computer (`goal:quest:1511-1200-487`), and the terminal endgame trigger above. Goal presence does not establish mandatory status or phase order.
- Existing New Game Arroyo searches: dog goal produced 3 speculative candidates in 249 ms, but report status is `needs-observation`; first candidate assumes an NPC conversation guard and unresolved `game_time`. A bounded dog-success variant hit its 8-second budget. Flint search hit its 40,000 frontier limit with no candidate and missing character, item, and local facts. These are model/search limits, not negative game results.
- Graph dossier reports 3 partial gaps, including dynamic script assignments and route expansion capped at 58,231 frames; 66,223 repeated callsite contexts were not expanded. Retain uncertainty for dynamic calls and repeated paths.

## Next

Inspect the missing terminal producer and relevant goal/action links in the cached graph. Search section goals independently; do not repeat the unchanged terminal search. Add transitions only with graph evidence. Live validation waits until a reviewed, bounded section spec exists.

## Runtime policy

Run vanilla examples through the configured vanilla profile against the user's original Fallout 2 installation, with the repository's bundled CE engine when selected. The runner uses that game folder directly by default; do not copy it for ordinary tests. Use an isolated instance only for an explicitly parallel run.
