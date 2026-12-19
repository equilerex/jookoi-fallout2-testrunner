# Phase 4 — Complete one adaptable earned quest route

Roadmap: [`semantic live test runner roadmap`](../2026-12-19-semantic-live-test-runner-implementation-plan.md). Requirements: [goals brief](../2026-12-19-test-runner-requirements-and-goals.md).

**Purpose:** validate a meaningful end-to-end route using semantic planning, live execution, and outcome proof.

## Dependency review

The world-map observation was inconclusive. CE classified a Scroll Blocker as an exit because another object on its tile was a grid. The move reached the Foyer and cannot establish a quest prerequisite. The dog search accepted a death outcome under a threshold, then exhausted its budget with exact success and a missing proximity action. Defer that quest.

### 4A — One reliable interaction (active)

- Compare graph inputs with the runtime including loose overrides. Keep archive-only comparisons explicit and label probe overlays diagnostic. Record start origin, missing checkpoint history and assistance. Disable implicit healing on export, interruptions and travel.
- Identify each grid by prototype and destination map and elevation across observe, actions and toward. Reject ambiguity. Check the source and arrival independently against static map transition evidence.
- Run a bounded vanilla New Game to Foyer example, settle delayed combat unassisted, prove the same ordinary door changes from closed to open, save the report and stop. A diagnostic result cannot certify vanilla parity.

**4A progress.** CE 4463fc7b and runner ff14dd5 bind grids to real objects and destination elevations. The vanilla runtime graph now includes all eight loose compiled scripts, including gl_f2nullprobe. Treat this installation as diagnostic pending clean input verification. Replay export and travel default to unassisted fights. Missing checkpoint patch history stays unknown. The selected archives show ARTEMPLE grids to map 3 elevation 0, including tile 15885. Diagnostic run 2026-12-19T13-56-18-173Z passed specs/vanilla/foyer-door.json 5/5 from New Game in 67s. Report shows grid 32 from 126 to 3/0 and door 1482 PID 33555366 closed then open. Digest records two combat starts and ends, one door opening and startup probe errors. Session stopped. Clean vanilla comparison remains open.

### 4B — Required gameplay actions

Prove each required action with a small spec and before/after observations. Label isolated mechanic checks. Cover lockpick with bounded recoverable failures, container loot and item count, timed item use with retreat and delayed barrier change, and handler-bound speech followed by observed unlock. Verify actual CE support. Resolve repeated door scripts by context and identity. Dispatch or timer expiry alone cannot prove an effect.

**4B lockpick diagnostic.** Isolated specs/vanilla/foyer-lockpick.json passed 3/3 in session 2026-12-19T14-04-08-973Z. Script 26 dispatched on door 102, locked to unlocked in one attempt, 25 XP, same door opened. Patched location and startup probe errors exclude earned proof. Fixture checks retry, exhaustion, jam, wrong dispatch, replacement and already unlocked.

**4B loot diagnostic.** Isolated specs/vanilla/temple-loot.json passed 2/2 in 2026-12-19T14-07-26-015Z. Container 358 PID 244, player item 85 count 0 to 1 after Take All. The earlier 14-05-59-587Z run failed when combat interrupted the post-transfer check. Recovery now resumes only the readback. A fixture verifies that interruption. The live repeat fought before looting. Both sessions stopped. Next prove player-controlled inventory use, timer, retreat and barrier change. Avoid the setup-based probe's forced hand state.

Defer trap-specific policies and tests unless a hazard blocks the current example. Ordinary damage is valid gameplay. Builder 2026-12-19.4 retains spatial regions for later use. The 18 ARCAVES candidates are on elevation 1. The browser check passed with a scripts folder. Rebuilding public examples requires demo_graphs.local.json in the modder workspace.

### 4C — Executable route from verified actions

Walkthroughs can clarify an unfamiliar mechanic or suggest a missing capability. Derive prerequisites and paths automatically from game data and verify them in play. Keep guide sequences out of specs. Use cached profile graph placements, exits by elevation, guards, triggers and outcomes. Refresh on changed inputs or demand. Bind planner, live driver and replay to the same action semantics. Preflight every required verb, target, choice and proof before launch. Report unsupported capabilities instead of substituting click, wait or option 1. Check incomplete observations, geometry and alternate exits before suggesting a mandatory gate. Verify with a second fixture using different map IDs and prerequisites.

### 4D — Continuous acceptance

Run after 4A–4C pass review. The proposed vanilla peaceful example uses premade character 2, ARCAVES elevations 0–2, ACTEMVIL Node015a with global 10 changing from 0 to 2, then ARVILLAG with 2 retained. Validate the candidate against the live menu and state. Values 1 and 3 cannot prove this method. Keep these identities scoped to the example. Save a milestone after proof.

## Execution rules

Prepare an executable spec for the current slice before live verification. Set finite time, action, repair and replan budgets. On repeated state or missing capability, preserve evidence and repair that dependency offline. Avoid manual room traversal. Apply the following to the continuous route.


- Make the initial Temple of Trials the first continuity segment of the representative earned route. Start at an unmodified new game, pass each map challenge by player-legal actions, and reach Arroyo in the same process; do not use `start.map`, `goto`, setup, or a pre-existing save as a substitute. A post-Temple checkpoint may speed focused follow-up tests, but a full-playthrough replay must include the Temple opening.
- Use the Temple segment to validate reusable route execution: semantic map exits, target approach, required doors/items/dialogue, unassisted fights, interruptions, and milestone proof. Generate the route/spec before live execution; the runner should perform the complete segment as one bounded job.
- Use the peaceful trial as the first representative goal. Broaden gate inference across profiles after this proof.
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
