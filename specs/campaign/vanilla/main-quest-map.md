# Fallout 2 vanilla main quest route map

Status: discovery. Graph paths are candidates; this map is not an executable walkthrough.

## Opening seed

1. **Temple of Trials:** New Game → complete the mandatory challenge → use the actual exit. The exit/progression gate makes forcing it an invalid earned route.
2. **Arroyo:** continue from the earned arrival; resolve route-relevant quests and determine the graph-supported departure. Optional town quests stay separate unless they affect readiness or a later gate.

This is the continuous opening required by full-playthrough acceptance. Focused later sections may use an earned post-Arroyo checkpoint with an explicit state contract.

The first Temple spec is one substantial continuous run, not a series of tiny door or room checks. It must start at New Game, cover the required Temple areas/challenges, pass the Foyer door as one milestone, complete the final trial, use the actual exit, and verify arrival in Arroyo. Keep optional rooms/loot out unless needed for the chosen build. The separate Foyer door diagnostic is only a target/action probe and is not route evidence.

### Temple route skeleton (candidate)

The first executable section should cover the mandatory path end to end:

1. **Entrance / foyer:** reach the interior and pass the initial critter encounter; side rooms and loot stay optional unless needed for readiness.
2. **Passage:** resolve the locked door by an available legal method, then traverse the trapped hallway. Detect delayed damage at turn/action boundaries; do not make disarming every trap mandatory.
3. **Sanctuary:** open the explosive barrier by a graph-supported method and continue into the final trial area.
4. **Final trial:** resolve Cameron by a build-feasible dialogue, theft, or combat path; recover any items moved during the trial.
5. **Completion:** use the actual exit, confirm the earned Temple-complete state and Arroyo arrival, then save the opening checkpoint.

These are milestones inside one route, not separate acceptance chunks. This is a route outline, not an action recipe. The [GameBanshee Temple reference](https://www.gamebanshee.com/fallout2/locations/templeoftrials.php) describes the mandatory trial and Cameron. The [GameFAQs walkthrough](https://gamefaqs.gamespot.com/pc/63576/fallout-2/faqs/16657) and [Gamer Walkthroughs](https://gamerwalkthroughs.com/fallout-2/temple-of-trials/) are background only. Bind each gate, alternative and outcome to the vanilla graph and runner observations before making it executable.

## Run model

- **Full campaign:** one continuous run from New Game, including the full Temple route; save earned milestones as it proceeds.
- **Section run:** start from a compatible milestone produced by a successful full/preceding run and verify that section's incoming state contract.
- **Current status:** the manifest has planned sections, but no executable Temple/full-campaign spec or earned checkpoints exist yet. The widget must not present them as runnable. Do not split the Temple acceptance route into door-only/room-only specs.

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
- Indexed Arroyo quest goals include Hakunin's garden (`GVAR_KILL_EVIL_PLANTS >= 6`), Mynoc's flint (`GVAR_ARROYO_SPEAR >= 3`), Smoke (`GVAR_ARROYO_DOG >= 5`), and returning the GECK (`GVAR_ARROYO_RETURN_GECK >= 1`). Their main-route relevance and ordering remain to be established from graph paths and gates.
- Other indexed milestones include freeing Vic in Klamath/Den (`goal:quest:1501-200-100`), solving Gecko's powerplant (`goal:quest:1504-503-82`), fixing the Vault 13 computer (`goal:quest:1511-1200-487`), and the terminal endgame trigger above. Goal presence does not establish mandatory status or phase order.
- Existing New Game Arroyo searches: dog goal produced 3 speculative candidates in 249 ms, but report status is `needs-observation`; first candidate assumes an NPC conversation guard and unresolved `game_time`. A bounded dog-success variant hit its 8-second budget. Flint search hit its 40,000 frontier limit with no candidate and missing character, item, and local facts. These are model/search limits, not negative game results.
- Graph dossier reports 3 partial gaps, including dynamic script assignments and route expansion capped at 58,231 frames; 66,223 repeated callsite contexts were not expanded. Retain uncertainty for dynamic calls and repeated paths.

## Next

Generate the all-goal graph survey in one bounded batch and retain its durable compact outputs. Review candidate routes and blockers against these phase hypotheses; add transitions only with graph evidence. Use live runs to resolve specific unresolved dialogue/state changes or validate a reviewed section spec, not to manually discover every quest. The ending trigger and the route to its gate are separate questions.

## Runtime policy

Run vanilla examples through the configured vanilla profile against the user's original Fallout 2 installation, with the repository's bundled CE engine when selected. The runner uses that game folder directly by default; do not copy it for ordinary tests. Use an isolated instance only for an explicitly parallel run.
