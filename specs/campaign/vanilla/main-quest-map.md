# Fallout 2 vanilla campaign map

Status: discovery. Graph paths are candidates; this map is not an executable walkthrough.

## Opening seed

1. **Temple of Trials:** New Game → complete the mandatory challenge → use the actual exit. The exit/progression gate makes forcing it an invalid earned route.
2. **Arroyo:** continue from the earned arrival; resolve route-relevant quests and determine the graph-supported departure. Optional town quests stay separate unless they affect readiness or a later gate.

This is the continuous opening required by full-playthrough acceptance. Focused later sections may use an earned post-Arroyo checkpoint with an explicit state contract.

## Graph findings

- Vanilla profile index: cache key `f28265dd050b3a040a8a94c53eeb72b459ff414bd7f7220f8a7c78995f4caa4b`; builder `2026-12-19.4`; graph schema 2.
- New Game → terminal goal `goal:terminal:encfite:map_exit_p_proc:endgame_slideshow` is currently blocked: no candidate, one expansion, and no producer for `ending:endgame_slideshow:script:encfite:map_exit_p_proc` in the slice. This is a graph coverage gap, not a game-route conclusion.
- Indexed Arroyo quest goals include Hakunin's garden (`GVAR_KILL_EVIL_PLANTS >= 6`), Mynoc's flint (`GVAR_ARROYO_SPEAR >= 3`), Smoke (`GVAR_ARROYO_DOG >= 5`), and returning the GECK (`GVAR_ARROYO_RETURN_GECK >= 1`). Their main-route relevance and ordering remain to be established from graph paths and gates.

## Next

Inspect the missing terminal producer and relevant goal/action links in the cached graph. Search section goals independently; do not repeat the unchanged terminal search. Add transitions only with graph evidence. Live validation waits until a reviewed, bounded section spec exists.
