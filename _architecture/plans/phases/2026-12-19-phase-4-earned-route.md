# Phase 4 — Complete one adaptable earned quest route

Roadmap: [`semantic live test runner roadmap`](../2026-12-19-semantic-live-test-runner-implementation-plan.md). Requirements: [goals brief](../2026-12-19-test-runner-requirements-and-goals.md).

**Purpose:** validate a meaningful end-to-end route using semantic planning, live execution, and outcome proof.

## Work

- Select one short representative quest goal with a known incoming-state contract and meaningful completion predicate.
- Keep the spec compact: goal ID, state/start basics, required or forbidden branch/method constraints, semantic waypoints if useful, and scenario-specific policies. The planner supplies actions between anchors.
- Keep mod-specific route specs profile-scoped. Generic combat/engine matrices remain universal and are not used as substitutes for quest-route proof.
- Include only constraints relevant to this route: stats/skills/level-ups, items/currency, map transitions, time-of-day, delayed events, random encounters, combat, and lockout rules.
- Permit alternate or reordered actions when they satisfy the same goal and declared constraints. New guards become new prerequisites; a removed old step is not automatically a failure.
- Disable hidden sturdy healing and audit all interruption/travel handling for mutation. Prove checkpoint origin; missing provenance is unverified.
- Reuse a continuous process when faster. Load a compatible checkpoint or replay the opening only as needed to meet the start contract. No patched start in earned proof.
- Capture action-level pre/post evidence for required effects plus a fresh final goal readback. Confirm the goal is false at attempt start and true at completion.

## Acceptance gate

Repeat the same goal contract from its declared compatible start in the live game. Each attempt independently proves the goal transition and any explicitly required branch, typed events, or order constraints. The route may use a different legal action sequence if game logic changed; report the path difference. No hidden assistance, already-satisfied start, unexplained mutation, or unclear failure/stall/interruption result is allowed.

## Out of scope

All-campaign completion, automatic route generation as proof, a generalized game solver before the vertical slice works, and large specs containing candidate paths or graph dumps.

## Owners

Route contract, execution, proof, and compact spec tooling: runner. Missing live observations: CE fork. Quest/script dependency extraction: modder workspace.
