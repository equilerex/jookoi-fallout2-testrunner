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

- Objective: create one substantial continuous Temple route: New Game through the required areas/challenges and actual exit to Arroyo. Door/room actions are internal milestones, not standalone Temple acceptance chunks.
- Phase: Phase 4 earned route; current Foyer door case is a diagnostic only, not a campaign section.
- Next: finish and verify session reset/profile binding, then derive the full required Temple path from the vanilla graph and route references. Encode one substantial continuous New Game-to-Arroyo spec with actual area/goal transitions and declared survival aid; expose any shorter demo only with an explicit partial label.
- Stop: one spec covers the required Temple route through the real exit into Arroyo, preserves AP, reports Stimpak aid and stops on a true stall/death. Only run after its gates and destination evidence are reviewable.
- Runtime: none until the Temple spec is reviewable. Then one bounded vanilla run from New Game; check post-action HP for delayed trap damage.

## Graph provenance

`node tools/route.ts index --profile vanilla` checked the existing cache and refreshed it automatically because builder identity or effective inputs changed; no `--refresh` flag was used. Current cache key: `f28265dd050b3a040a8a94c53eeb72b459ff414bd7f7220f8a7c78995f4caa4b`; builder `2026-12-19.4`; graph schema 2; 5,553 owners, 110 goals, 16 ambiguities, 3 gaps, and 146,952 route outcomes in 151 parts. Work index is under `../_runs/vanilla-main-quest-work/`, outside git. The cache command reports the generic reason, so the exact changed input/identity component remains unknown.

## First search result

The New Game → terminal search initially stopped after one expansion because `map_exit_p_proc` was not mapped as a route action. Added `map_exit_p_proc: 'exit'` to the adapter and re-indexed against the same graph cache. A focused search starting with `global:499 = 1` now returns one supported exit candidate with no missing producer. This proves only the terminal projection after Frank is dead, not the normal endgame route. Original report: `../_runs/vanilla-main-quest-work/search-result.json`; focused result: `../_runs/vanilla-main-quest-adapter-fix/search-result.json` (repo-root-relative local paths).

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

## Widget and section execution

The campaign picker should offer the continuous New Game route and individual earned sections. A section becomes runnable only after a successful full/preceding run creates its compatible checkpoint and the section defines its incoming state contract. Until the full route and checkpoints exist, show the campaign map as planning-only; never add empty or guessed section specs to the runnable list.

## First reference-pack checkpoint

- Added `.agents/skills/jookoi-game-route-reference/SKILL.md` for design-doc-only and graph-backed workflows.
- Added vanilla location catalog, candidate blockage map, phased map/manifest and a compact 110-goal index from the cached graph.
- Search evidence exposed and fixed an adapter omission: `map_exit_p_proc` now projects to `exit`; the focused post-gate search passes. Normal route reachability remains unverified.
- Vanilla execution contract: configured original Fallout 2 folder with the repository's CE engine; no ordinary game-folder copies.
- Added graph-first all-goal survey, opt-out graph-only mode, five-minute overall cap, per-goal progress/error capture and partial report persistence. Shareable output is under `specs/campaign/vanilla/graph-survey/`.
- Reran goal diagnostics: dog quest returns `needs-observation`; its cheapest candidate invokes `acdog.destroy_p_proc` and assumes unknown speech/intelligence/game-time guards, so do not export as a rescue spec. Flint quest returns `budget-exhausted` with missing inventory/character/local producers and cycles; this is not a negative gameplay result.
- Expanded `docs/system-lifecycle.md` and audited the external review: lexicographic score (not blended), no cross-run evidence overlay, build progression gap, and incomplete map/runtime actor identity.
- Current 110-goal survey writes directly to the repository; graph cache and raw outcomes remain in `_runs/`. No game session is active.
- Survey implementation repair is in progress under separate ownership; this checkpoint is documentation-only. The manifest now explicitly separates unproven candidate goals from required goals, distinguishes readiness from the GECK route, and keeps tanker-departure evidence separate from the terminal ending trigger.
- Corrected `fight` documentation: sturdy healing is explicit and off by default; earned routes exclude it.

## Acceptance

- The map links every claimed gate/transition to graph evidence or labels it unknown.
- The reference pack includes `quest-catalog.md`, `blockage-map.md`, the graph objective index, a phased map and manifest, with provenance and confidence kept visible.
- At least one continuous spec starts at actual unmodified New Game and reaches the actual ending through earned state; no `goto`, setup or pre-existing save substitutes for required progression.
- A reviewed, bounded validation run uses the configured vanilla profile, original game folder and repository CE engine; it either proves the named result or preserves the first concrete blocker. Earned routes exclude `sturdy` healing and patched state.
- Focused sections can later reuse an earned checkpoint with compatible profile/engine; they do not replace continuous acceptance.
- Specs assert decision-relevant outcomes, including quest completion, lockouts, faction/hostility changes, combat, rewards, and resource costs when graph evidence exposes them.
- Public vanilla examples are runnable with a local vanilla profile; game files and saves stay outside the repository.

## Fold-out

`specs/campaign/vanilla/{quest-catalog,blockage-map,graph-objective-index,main-quest-map}.md`, `manifest.json`, continuous spec(s), `.agents/skills/jookoi-game-route-reference/SKILL.md`, and this plan's link in the central roadmap.

## Implementation deviations

- The E2E skill currently says all campaign specs are ignored. Update that rule: reusable vanilla examples are shared; mod-specific/local routes remain ignored.
