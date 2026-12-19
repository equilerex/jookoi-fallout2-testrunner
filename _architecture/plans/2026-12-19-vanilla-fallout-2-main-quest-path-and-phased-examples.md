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
- Use the configured vanilla profile against the original local Fallout 2 folder; the repo supplies the selected CE engine. Do not copy game files for normal runs.

## Current work card

- Objective: create a reusable graph/design-informed Fallout 2 campaign reference pack, then author one continuous vanilla playthrough example.
- Phase: route-reference workflow and vanilla knowledge pack.
- Next: review the generated skill/reference pack, resolve the map-exit action projection, then derive the first continuous route sections from verified edges.
- Stop: references distinguish graph evidence, design intent and unresolved claims; no live validation before continuous spec review.
- Runtime: none.

## Graph provenance

`node tools/route.ts index --profile vanilla` checked the existing cache and refreshed it automatically because builder identity or effective inputs changed; no `--refresh` flag was used. Current cache key: `f28265dd050b3a040a8a94c53eeb72b459ff414bd7f7220f8a7c78995f4caa4b`; builder `2026-12-19.4`; graph schema 2; 5,553 owners, 110 goals, 16 ambiguities, 3 gaps, and 146,952 route outcomes in 151 parts. Work index is under `../_runs/vanilla-main-quest-work/`, outside git. The cache command reports the generic reason, so the exact changed input/identity component remains unknown.

## First search result

The New Game → `goal:terminal:encfite:map_exit_p_proc:endgame_slideshow` search was blocked after one expansion: zero candidates, frontier exhausted. The graph objective index does contain terminal producer `prod:terminal:encfite:map_exit_p_proc:endgame_slideshow`, guarded by `global:499 == 1` (`GVAR_ENCLAVE_FRANK_DEAD`), but the search slice has no action record. `tools/route/adapter.ts` maps `map_enter_p_proc` but not `map_exit_p_proc`; likely adapter gap. Fix and verify this specific projection, then use bounded section goals. Do not repeat the unchanged full-route search. Report: `../_runs/vanilla-main-quest-work/search-result.json` (repo-root-relative local path).

## Design input

User supplied four research notes: a main-story outline, XP/gear/companion curriculum, location quest catalog and cross-town blockage map. Use them to seed candidate goals, phases and possible consequences, not as a scripted route or source of mechanical truth. Verify order, gates, rewards, thresholds and compatibility against the vanilla dependency graph and modder references. The route should be non-cheat and continuous from New Game; progression content is included only where it supports readiness or required goals. Do not spend extended effort forcing a dependency-only full-route search when the graph lacks linkage; record the gap and compose bounded sections from verified graph edges plus supplied design intent.

## Reused section-search evidence

The sibling work reports share the same New Game fingerprint `56a8ba5803d6` and vanilla graph cache (`f28265dd050b3a040a8a94c53eeb72b459ff414bd7f7220f8a7c78995f4caa4b`): dog quest `../_runs/f2-route-dog-search.json` found three speculative candidates but needs observation; its stricter success search hit the 8s budget. Flint `../_runs/f2-route-flint-search.json` hit the 40,000 frontier limit with no candidate and missing PC attributes/items/local state. The earlier unbounded terminal route is not repeated. The graph dossier marks dynamic script binding and route-context expansion partial. Use the user's five-phase story outline to organize bounded sections, and stop extending search when the same missing-input/frontier issue recurs.

## Deliverables

1. **Generate the durable route-reference skill.** Support reuse of existing graphs and source-linked provisional dependency maps when a game has only design docs. Define catalog, blockage map, phased map and manifest outputs.
2. **Build the vanilla knowledge pack.** Combine the cached vanilla graph, supplied storyline/progression/blockage notes and targeted source investigation. Record graph objective inventory, location quest catalog, gates/branch locks, uncertainty and provenance. Do not spend extended effort on the failed full-route search.
3. **Review and reconcile the route map.** Confirm the Temple → Arroyo opening, then graph-supported links through the proposed five story phases. Keep readiness/XP routes separate from mandatory story gates; choose one declared baseline build for the first route.
4. **Author one continuous playthrough spec.** Start at an actual unmodified New Game and carry earned state through the ending. Specs may be split into linked sections for authoring, but integration must not depend on patched state or a pre-existing save. Use the user's original game folder with the repository's configured/bundled CE engine.
5. **Validate and tune once.** After spec review, make one bounded validation run using runner APIs and finite budgets. Record the first useful proof or blocker; adapt tooling/spec rather than manually constructing the rest of the walkthrough. Preserve the runner report and earned checkpoint only if useful.
6. **Later transfer.** After the vanilla knowledge pack and continuous spec workflow have been reviewed and tuned, apply the new skill to Mutants Rising with its own mod graph and language paths. This is queued, not part of the current vanilla route.

## First reference-pack checkpoint

- Added `.agents/skills/jookoi-game-route-reference/SKILL.md` for design-doc-only and graph-backed workflows.
- Added vanilla location catalog, candidate blockage map, phased map/manifest and a compact 110-goal index from the cached graph.
- Search evidence exposed an adapter omission: `map_exit_p_proc` is not a route trigger although terminal producers are indexed. Fix/verify this before relying on terminal route search.
- Vanilla execution contract: configured original Fallout 2 folder with the repository's CE engine; no ordinary game-folder copies.

## Acceptance

- The map links every claimed gate/transition to graph evidence or labels it unknown.
- The reference pack includes `quest-catalog.md`, `blockage-map.md`, the graph objective index, a phased map and manifest, with provenance and confidence kept visible.
- At least one continuous spec starts at actual unmodified New Game and reaches the actual ending through earned state; no `goto`, setup or pre-existing save substitutes for required progression.
- A reviewed, bounded validation run uses the configured vanilla profile, original game folder and repository CE engine; it either proves the named result or preserves the first concrete blocker.
- Focused sections can later reuse an earned checkpoint with compatible profile/engine; they do not replace continuous acceptance.
- Specs assert decision-relevant outcomes, including quest completion, lockouts, faction/hostility changes, combat, rewards, and resource costs when graph evidence exposes them.
- Public vanilla examples are runnable with a local vanilla profile; game files and saves stay outside the repository.

## Fold-out

`specs/campaign/vanilla/{quest-catalog,blockage-map,graph-objective-index,main-quest-map}.md`, `manifest.json`, continuous spec(s), `.agents/skills/jookoi-game-route-reference/SKILL.md`, and this plan's link in the central roadmap.

## Implementation deviations

- The E2E skill currently says all campaign specs are ignored. Update that rule: reusable vanilla examples are shared; mod-specific/local routes remain ignored.
