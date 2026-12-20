# Fallout 2 vanilla main quest route map

Status: discovery. Graph paths are candidates; this map is not an executable walkthrough.

## Opening through Arroyo

Follow [the opening route and acceptance checks](arroyo-opening.md) from New Game through all three Temple levels, the village, hunting grounds and bridge. Stop on the world map with the Vic lead recorded. The next section owns travel to Klamath.

The **story route** earns the Temple exit and takes the Elder's assignment. The **extended route** also fixes the well, clears Hakunin's garden, brings Smoke back alive and upgrades the spear. These are coverage objectives for this run. No evidence makes them prerequisites for leaving. The GECK return belongs to a later visit.

## Run model

- **Full campaign:** one continuous run from New Game, including the full Temple route; save earned milestones as it proceeds.
- **Section run:** start from a compatible milestone produced by a successful full/preceding run and verify that section's incoming state contract.
- **Current status:** [Generated opening](arroyo-opening.json) from [planner input](arroyo.route.json). Both opening sections share one New Game run. No earned checkpoint yet.

## Working references

- [Runner commands and spec steps](../../../USAGE.md)
- [Scenario planning and proof rules](../../../SPEC-GUIDE.md)
- [Central roadmap and current phase](../../../_architecture/plans/2026-12-19-semantic-live-test-runner-implementation-plan.md)
- [Ordered campaign sections](manifest.json)
- [Location quest catalog](quest-catalog.md) · [candidate blockages](blockage-map.md) · [indexed goals](graph-objective-index.md)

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
- Terminal projection fix: `map_exit_p_proc` is indexed as `exit`. A focused search with `global:499 = 1` returns one supported exit candidate. This validates the adapter projection only; it does not prove the normal route can reach `GVAR_ENCLAVE_FRANK_DEAD == 1` or the ending.
- Indexed Arroyo quest goals include Hakunin's garden (`GVAR_KILL_EVIL_PLANTS >= 6`), Mynoc's flint (`GVAR_ARROYO_SPEAR >= 3`), Smoke (`GVAR_ARROYO_DOG >= 5`), and returning the GECK (`GVAR_ARROYO_RETURN_GECK >= 1`). See the opening route for exact success states and the distinction between first visit and return.
- Other indexed milestones include freeing Vic in Klamath/Den (`goal:quest:1501-200-100`), solving Gecko's powerplant (`goal:quest:1504-503-82`), fixing the Vault 13 computer (`goal:quest:1511-1200-487`), and the terminal endgame trigger above. Goal presence does not establish mandatory status or phase order.
- Existing New Game Arroyo searches: dog goal produced 3 speculative candidates in 249 ms, but report status is `needs-observation`; first candidate assumes an NPC conversation guard and unresolved `game_time`. A bounded dog-success variant hit its 8-second budget. Flint search hit its 40,000 frontier limit with no candidate and missing character, item, and local facts. These are model/search limits, not negative game results.
- Graph dossier reports 3 partial gaps, including dynamic script assignments and route expansion capped at 58,231 frames; 66,223 repeated callsite contexts were not expanded. Retain uncertainty for dynamic calls and repeated paths.

## Next

Use the [existing survey](graph-survey/goal-survey.csv) alongside the opening route. Verify Temple movement, barrier and trial in one earned run before continuing through the village. Review candidate routes and blockers against these phase hypotheses; add transitions only with graph evidence. Use live runs to resolve specific unresolved dialogue/state changes or validate a reviewed section spec, not to manually discover every quest. The ending trigger and the route to its gate are separate questions.

## Runtime policy

Run vanilla examples through the configured vanilla profile against the user's original Fallout 2 installation, with the repository's bundled CE engine when selected. The runner uses that game folder directly by default; do not copy it for ordinary tests. Use an isolated instance only for an explicitly parallel run.
