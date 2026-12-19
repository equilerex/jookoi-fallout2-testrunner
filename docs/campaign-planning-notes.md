# Campaign planning field notes

Living notes from route-planning iterations. Record reusable friction, evidence and tool gaps here; keep game-specific route facts in the campaign map. Do not turn this first pass into a universal solver.

## First vanilla pass — 2026-12-19

### Useful

- Cached dependency graph provides semantic goals, state effects and procedure links without live traversal.
- Developer story/progression notes efficiently communicate intent and pacing. Treat exact order, XP, thresholds, rewards and item claims as hypotheses pending graph/source evidence.
- Assume future games provide design documents, not curated quest/gate lists. Route-reference generation must extract the first inventory and dependency hypotheses from prose; the structured Fallout 2 notes here are an unusually helpful supplement, not the expected input format.
- A graph candidate, an earned route and a live-verified outcome are different evidence levels.
- Reusable route sections need explicit incoming/outgoing state; focused quest regression may start at a compatible checkpoint and should not require canonical campaign order.

### Friction and missing pieces

- First terminal search failed at the terminal fact: no producer in its slice. This is a coverage/linkage gap; unchanged full-route retries add no evidence.
- Existing Arroyo searches: dog objective yields speculative `needs-observation` candidates with unresolved actor/character/time facts; the dog-success variant hits 8 seconds; flint search reaches the 40,000-node frontier with missing character/item/local facts. Search limits and start-state modeling need work before broader objectives.
- The supplied algorithm note supports state-aware planning and backward prerequisite pruning; `searchRoutes` already recursively builds a bounded backward slice. Do not duplicate it with a second solver or flatten game state into bitmasks: the graph includes numeric facts, unknown values, resource/state changes and AND/OR guards. Bulk survey should reuse the existing search and export concise outcomes; variation enumeration is future scope.
- Current dossier is partial: dynamic script IDs, duplicate script names and callsite expansion are reported as gaps; route indexing capped repeated call contexts. Do not equate missing edges with an impossible game path.
- Graph/cache artifacts are local under sibling `_runs/`; record cache key, report path and provenance in the plan so later sessions can reuse them. Do not refresh unless inputs or builder identity change, or on explicit request.
- Goal IDs do not by themselves distinguish required main gates, optional XP/readiness tasks, alternate methods, order constraints, or side effects. Map those relationships before creating executable specs.
- Character-build feasibility, skill/action risk, combat readiness, travel cost and quest lockouts must be modeled only when they affect the selected route. Unknown values stay unknown.
- Validation runs use the configured vanilla profile and original local game folder with the repo's bundled CE engine when selected; ordinary runs do not copy game files.

### Future route families (not current scope)

- Build profiles: low/high Intelligence, strength melee, firearms, explosives, and other skill-dependent paths.
- Objectives: main story, optional completionist, speedrun/resource-minimal, deliberate break/chaos, and isolated quest regression.
- Preserve composable sections and state contracts so tests can reuse quests in different orders when prerequisites permit. Do not assume one linear order fits every objective/build.

### Follow-up candidates

- Inspect existing vanilla Arroyo dog/flint route searches before any new graph query; use prior outputs when their cache key matches.
- Improve route summaries to show missing producers, producer links, guards, state effects, and section transitions compactly.
- Keep profile/cache provenance next to route reports; make cache reuse and stale-input decisions easy to audit.
