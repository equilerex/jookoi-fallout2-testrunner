# Vanilla Fallout 2 main-quest path and phased examples

Session: 19-12-2026 20:41. Status: in progress.

## Context

Build a graph-derived vanilla main-quest route in independently rerunnable sections. The Temple is mandatory: complete its challenges with player-legal actions before the starting equipment and wider progression open. Forcing its blocked exit invalidates the run.

Use the earned opening as a reusable checkpoint for focused follow-up specs. Full-playthrough acceptance still starts at New Game and includes the opening. Keep quest routes as public vanilla examples; mod-specific specs remain local.

## Source and method

- Use `--profile vanilla` and its cached dependency graph. Check manifest/builder inputs through the indexer; refresh only when the cache reports changed inputs or builder identity.
- Map the campaign backward from its actual ending and forward from New Game. Separate required gates, optional/parallel quests, alternatives, and unresolved edges.
- Treat graph paths as candidates. Use walkthroughs only to interpret unfamiliar mechanics, never as the executable step list.
- Do not run the game during static mapping. Live play begins only for a named question or to validate a reviewed spec.

## Current work card

- Objective: map the vanilla main-quest backbone and opening seed from cached graph evidence.
- Phase: static campaign mapping.
- Next: inspect the terminal producer gap and bounded section links using the supplied design goals; avoid another full-route search unless graph coverage has changed.
- Stop: record graph-supported route segments and gaps; do not infer a campaign route from town names or walkthrough order.
- Runtime: none.

## Graph provenance

`node tools/route.ts index --profile vanilla` checked the existing cache and refreshed it automatically because builder identity or effective inputs changed; no `--refresh` flag was used. Current cache key: `f28265dd050b3a040a8a94c53eeb72b459ff414bd7f7220f8a7c78995f4caa4b`; builder `2026-12-19.4`; graph schema 2; 5,553 owners, 110 goals, 16 ambiguities, 3 gaps, and 146,952 route outcomes in 151 parts. Work index is under `../_runs/vanilla-main-quest-work/`, outside git. The cache command reports the generic reason, so the exact changed input/identity component remains unknown.

## First search result

The New Game → `goal:terminal:encfite:map_exit_p_proc:endgame_slideshow` search was blocked after one expansion: zero candidates, frontier exhausted. The slice has no action producing `ending:endgame_slideshow:script:encfite:map_exit_p_proc`, which is absent at start. This is a graph coverage/discovery gap, not evidence that the game route is impossible. Do not retry the same search unchanged. Next inspect goal producers and graph-builder coverage, then use narrower section goals (Temple/Arroyo) if terminal linkage remains unavailable. Search report: `../_runs/vanilla-main-quest-work/search-result.json` (local, outside git).

## Design input

User supplied two planning notes: a main-story outline and an XP/gear/companion progression curriculum. Use them to seed candidate goals (GECK/elder/endgame, quest outcomes, readiness and optional XP loops), not as a scripted route or source of mechanical truth. Verify order, gates, rewards, thresholds and compatibility against the vanilla dependency graph and modder references. The route should be non-cheat and continuous from New Game; progression content is included only where it supports readiness or required goals. Do not spend extended effort forcing a dependency-only full-route search when the graph lacks linkage; record the gap and compose bounded sections from verified graph edges plus supplied design intent.

## Deliverables

1. **Validate and pin graph provenance.** Reuse the current vanilla cache if inputs still match. Record graph hash, builder version, coverage gaps, and refresh decision.
2. **Map the main-quest backbone.** Record ending goal, joins, locations, transitions, graph goal/effect IDs, confidence, and open dependencies. Do not guess the next location from memory. The opening is Temple of Trials → Arroyo; the user corrected the earlier town-name mix-up.
3. **Define the opening seed.** Split it into (a) unmodified New Game through all Temple challenges and the actual exit, then (b) earned Arroyo arrival through its route-relevant quests and the graph-supported departure. Mark optional Arroyo quests separately and retain every meaningful branch consequence.
4. **Create phased vanilla examples.** Add graph-derived specs and a manifest for Temple, Arroyo, and the next proven section. Store incoming/outgoing state contracts; save an earned post-Arroyo checkpoint for focused follow-ups. Track shared vanilla examples in git; keep mod-specific routes ignored.
5. **Extend the backbone by section.** Choose the next location from graph paths and verified transitions. Add the next section only after its entry state, goal, alternatives, and evidence are concrete.

## Acceptance

- The map links every claimed gate/transition to graph evidence or labels it unknown.
- Temple and Arroyo specs use real play and semantic goals; no `goto`, setup, forced exit, or pre-existing save can pass the opening seed.
- Focused sections can reuse an earned checkpoint with a compatible profile/engine; continuous acceptance always includes New Game through the opening.
- Specs assert decision-relevant outcomes, including quest completion, lockouts, faction/hostility changes, combat, rewards, and resource costs when graph evidence exposes them.
- Public vanilla examples are runnable with a local vanilla profile; game files and saves stay outside the repository.

## Fold-out

`specs/campaign/vanilla/main-quest-map.md`, `specs/campaign/vanilla/manifest.json`, focused section specs, the campaign-planning skill's sharing rule, and this plan's link in the central roadmap.

## Implementation deviations

- The E2E skill currently says all campaign specs are ignored. Update that rule: reusable vanilla examples are shared; mod-specific/local routes remain ignored.
