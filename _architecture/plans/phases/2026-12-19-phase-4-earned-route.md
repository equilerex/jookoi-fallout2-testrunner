# Phase 4 — Complete one adaptable earned quest route

Roadmap: [`semantic live test runner roadmap`](../2026-12-19-semantic-live-test-runner-implementation-plan.md). Requirements: [goals brief](../2026-12-19-test-runner-requirements-and-goals.md).

**Purpose:** validate a meaningful end-to-end route using semantic planning, live execution, and outcome proof.

## Work

- Make the initial Temple of Trials the first continuity segment of the representative earned route. Start at an unmodified new game, pass each map challenge by player-legal actions, and reach Arroyo in the same process; do not use `start.map`, `goto`, setup, or a pre-existing save as a substitute. A post-Temple checkpoint may speed focused follow-up tests, but a full-playthrough replay must include the Temple opening.
- Use the Temple segment to validate reusable route execution: semantic map exits, target approach, required doors/items/dialogue, unassisted fights, interruptions, and milestone proof. Generate the route/spec before live execution; the runner should perform the complete segment as one bounded job.
- Select one short representative quest goal with a known incoming-state contract and meaningful completion predicate.
- Pin the success predicate to the quest's actual successful terminal state. Do not use a threshold that also accepts failed/alternate terminal values (for example, dog rescue GVAR 191 must be exactly 5; values 4 and 6 are not rescue success).
- Keep the spec compact: goal ID, state/start basics, required or forbidden branch/method constraints, semantic waypoints if useful, and scenario-specific policies. The planner supplies actions between anchors.
- Keep mod-specific route specs profile-scoped. Generic combat/engine matrices remain universal and are not used as substitutes for quest-route proof.
- Include only constraints relevant to this route: stats/skills/level-ups, items/currency, map transitions, time-of-day, delayed events, random encounters, combat, and lockout rules.
- Permit alternate or reordered actions when they satisfy the same goal and declared constraints. New guards become new prerequisites; a removed old step is not automatically a failure.
- Disable hidden sturdy healing and audit all interruption/travel handling for mutation. Prove checkpoint origin; missing provenance is unverified.
- The earned-route acceptance always begins from a fresh unmodified game and runs continuously through the Temple opening into Arroyo. A verified post-Temple checkpoint may be used for focused follow-up experiments, but never substitutes for the full-playthrough acceptance or carries unproven provenance.
- Capture action-level pre/post evidence for required effects plus a fresh final goal readback. Confirm the goal is false at attempt start and true at completion.
- Complete static route selection and produce the executable spec before the live gate. If bounded graph search returns no valid candidate, stop live work and repair the request, graph, or planner; do not fall back to manually traversing rooms. Use live play only for a named unresolved mechanic or to execute the finished spec.
- Add profile-agnostic mandatory-gate inference: when an otherwise relevant route/exit is unreachable or absent, derive candidate locks, key/item requirements, quest-state predicates, dialogue actions, combat/map transitions, and alternate paths from the selected profile's graph and live observations. Report evidence, confidence, and unresolved alternatives; do not encode Temple maps, vanilla globals, or a particular challenge as universal rules. Validate the inference on Temple as the first concrete scenario, then retain it as reusable planner behavior.

## Acceptance gate

Repeat the same goal contract from its declared compatible start in the live game. Each attempt independently proves the goal transition and any explicitly required branch, typed events, or order constraints. The route may use a different legal action sequence if game logic changed; report the path difference. No hidden assistance, already-satisfied start, unexplained mutation, or unclear failure/stall/interruption result is allowed.

## Out of scope

All-campaign completion, automatic route generation as proof, a generalized game solver before the vertical slice works, and large specs containing candidate paths or graph dumps.

## Owners

Route contract, execution, proof, and compact spec tooling: runner. Missing live observations: CE fork. Quest/script dependency extraction: modder workspace.
