# Phase 2 — Prove one semantic dialogue consequence

Roadmap: [`semantic live test runner roadmap`](../2026-12-19-semantic-live-test-runner-implementation-plan.md). Requirements: [goals brief](../2026-12-19-test-runner-requirements-and-goals.md).

Foundation dependency: [make the dependency graph the semantic source](../2026-12-19-dependency-graph-semantic-source.md). The user requires live acceptance on vanilla Fallout 2 and library input support for both vanilla and mods.

**Purpose:** establish a vertical slice from a requested quest-state effect through automatic branch selection to live post-transition proof.

## Current footing and gap

The dependency graph builder already models procedures, guards, effects, dialogue option handlers, and message edges. Route adaptation currently scans loose files again, and the graph export omits exact option-to-message call-site data. The live CE API currently reports option IDs by menu position; route execution matches text and can fall back to option 1. The executor therefore lacks a profile-bound graph input, reliable live menu-scoped handler binding, and a live unsatisfied baseline for goal proof. Resolve these under the linked foundation plan before claiming the dialogue gate.

## Work

- Choose one small guarded dialogue path whose intended effect can be read back reliably.
- Use a compact spec containing goal ID, start assumptions, required/forbidden constraints, and optional semantic waypoints. Do not copy the full dialogue graph or message text into the spec.
- Trace from goal producer to procedure, option chain, guards, and effect. Provide an ID-based explain/fetch path for agents to inspect this detail as needed.
- Determine which live CE fields identify the dialogue speaker/script and current option-to-handler relation.
- If needed, specify a minimal CE addition: menu-scoped option ID, handler/procedure identity, and enough guard/branch metadata to disambiguate. Report incomplete or ambiguous menu data; do not silently choose option 1.
- Re-read active choices after every response. Verify state after dialogue/map transitions settle, including writes that are reverted on exit.
- Allow the planner to find another valid option chain if wording/order changes, unless the spec explicitly requires a branch or method.

## Acceptance gate

- The same semantic goal succeeds after dialogue wording and option ordering change while its underlying handler/effect remains equivalent.
- Stale, unavailable, incomplete, or ambiguous options stop safely with evidence.
- An absent or reverted state change fails even if expected text appeared.
- The compact spec stays readable; detailed graph/procedure information is fetched by ID when requested.

## Out of scope

Full dialogue-tree coverage, natural-language dialogue understanding, message text as the oracle, and a required fixed option sequence for general quest-completion tests.

## Owners

Graph-to-executor mapping and proof: runner. Missing live menu identity: CE fork. Missing source handler/guard data: modder workspace.
