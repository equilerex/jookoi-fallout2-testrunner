---
name: jookoi-game-route-reference
description: "Build durable, graph-informed game or mod route references from dependency data, developer design notes and targeted investigation. Use before writing multi-area campaign specs or when onboarding a new game's route model."
---

# Game route reference generation

Create a compact, reusable knowledge pack before authoring long campaign specs. Combine structured dependency data, developer design material and focused investigation. The output explains goals, gates, alternatives and uncertainty; it is not a static walkthrough.

For portable work cards, source reading and bounded live-tool use, follow [`docs/agent-workflow.md`](../../../docs/agent-workflow.md). Record reusable process lessons in [`docs/campaign-planning-notes.md`](../../../docs/campaign-planning-notes.md).

For runner commands, sessions, profiles, supported spec steps and evidence output, use [`USAGE.md`](../../../USAGE.md). Use [`SPEC-GUIDE.md`](../../../SPEC-GUIDE.md) for executable scenario rules; this skill defines route-reference content and does not duplicate runner command syntax.

## 1. Establish inputs

- Read `AGENTS.md`, central roadmap, active plan/item and the relevant game/mod skill.
- Identify target profile/build, source roots, language and engine. Vanilla and mod assets are separate inputs; never substitute one for the other.
- Treat developer design documents as the normal primary input; do not expect a curated quest list. Extract locations, quests, encounters, characters, objectives, resources, gates, endings and design constraints from prose. Ask only for missing context that blocks a decision; continue with explicit unknowns if unavailable. A curated list like the vanilla notes in this task is optional acceleration, not a prerequisite.
- Mark every input as source code, structured graph, developer-authored design, user-provided research, external reference or live observation. Keep authorship/date/URL when available.

## 2. Choose graph mode

**Existing dependency graph:** use the project builder/index. Reuse its cache; refresh only when source identity/effective inputs change or on explicit request. Record profile, cache key, builder/schema, source manifest, date and known coverage gaps.

**No usable graph:** create a provisional dependency model from the design documents. Nodes may represent locations, quests, encounters, items, factions and endings; edges represent travel, prerequisites, alternatives, state effects and blockers. Cite the source note/section for each edge. Label inferred edges `hypothesis`; this inventory is not code-derived proof. Do not invent missing mechanics. The AI investigation should produce the first location/quest inventory and blocker map from prose, then revise them as targeted evidence arrives.

An AI-generated graph is a navigation/index aid, not ground truth. Record its generator/model/date and underlying references when known. Validate important edges independently. If only loose prose exists, the initial AI-created inventory is provisional until corroborated.

## 3. Generate the reference pack

Store public, reusable material under `specs/campaign/<profile>/`; keep private/machine-specific routes local. Minimum outputs:

- `quest-catalog.md`: location-grouped main, side and cross-location objectives; graph goal IDs where available; mark catalog coverage and missing entries.
- `blockage-map.md`: hard gates, soft bypasses, AND/OR methods, skill/item/level/resource requirements, cross-location dependencies, irreversible choices, mutually exclusive outcomes and failure/lockout effects.
- `main-quest-map.md`: proposed phase order, joins, endings and section boundaries. Distinguish story gates from optional progression/readiness work.
- `manifest.json`: profile/source provenance, ordered sections, goals, entry/exit state contracts and unresolved dependencies.

Survey every indexed goal, including local and optional ones. The blockage notes are gate kinds, not a quest filter. Before a forward search, apply the hub rules in [`docs/campaign-planning-notes.md`](../../../docs/campaign-planning-notes.md): keep a shared meter's read and write on the current step, and do not walk its other writers. Cache the report against the graph hash. Keep the shareable report in the repository. Keep the cache and outcome shards under `_runs/`.

Keep each item evidence-tagged:

| Tag | Meaning |
|---|---|
| `graph` | Indexed producer, guard, effect or transition; include IDs/evidence |
| `source` | Direct local script/data or authoritative design source |
| `design` | Developer/user intent; useful for goals, not proof of mechanics |
| `research` | External walkthrough/reference; contextual, independently verify gates |
| `observed` | Live result with profile, start state and evidence |
| `hypothesis` | Unresolved ordering, bypass, effect, probability or coverage claim |

Do not treat “no producer found” as “impossible.” Record the missing fact, slice, search budgets and graph coverage. A producer with an unknown/false guard is not a reachable route. Paths are candidates; validation is separate.

## 4. Model gameplay consequences

For each consequential quest/dialogue/encounter, consider: start/advance/complete/fail; alternative methods; required or consumed items; XP/level/build readiness; time/cost; skill checks and randomness; combat/hostility/death; faction reputation/alliances; rewards; NPC survival/recruitment; mutually exclusive branches; revisits; and downstream locks. Record only effects relevant to the selected route, but preserve high-impact irreversible outcomes in the blockage map.

Separate:

- narrative clues from actual mechanical prerequisites;
- required main gates from optional XP/gear/companion activities;
- candidate effects from observed consequences;
- a continuous earned route from focused checkpoint-based regression.

Support multiple objective families without forcing them into the first campaign: build archetypes, main story, completionist, speedrun/resource-minimal, deliberate break/chaos, and isolated quest regression. Reuse section contracts when ordering changes; do not assume one route fits every build.

## 5. Bound investigation and review

- Query the graph for named goals and transitions. Prefer small location/quest slices and compact summaries over full graph dumps or broad full-game searches.
- When a gap matters, inspect the smallest relevant source/reference or perform one targeted live observation with a named question, expected evidence, decision, finite budgets and stop condition.
- If a search hits the same missing-input/frontier limit, stop unchanged retries. Record the gap and continue from design intent plus confirmed adjacent edges.
- Before specs, review source provenance, all hard gates, OR alternatives, irreversible consequences, route-section contracts and remaining unknowns. Do not publish a guessed exact action sequence.
- When an executable scenario is ready, use the test-planning skill. Full-playthrough acceptance begins at New Game and preserves continuous earned state; focused regression may use a compatible checkpoint.

Keep docs terse and scannable. Do not copy entire walkthroughs into specs. Update the pack only when graph inputs, source behavior, design intent or verified observations change.
