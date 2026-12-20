# Phase 4 — Complete one adaptable earned quest route

Roadmap: [`semantic live test runner roadmap`](../2026-12-19-semantic-live-test-runner-implementation-plan.md). Requirements: [goals brief](../2026-12-19-test-runner-requirements-and-goals.md).

**Purpose:** validate a meaningful end-to-end route using semantic planning, live execution, and outcome proof.

## Dependency review

The world-map observation was inconclusive. CE classified a Scroll Blocker as an exit because another object on its tile was a grid. The move reached the Foyer and cannot establish a quest prerequisite. The dog search accepted a death outcome under a threshold, then exhausted its budget with exact success and a missing proximity action. Defer that quest.

### 4A — One reliable interaction (active)

- Compare graph inputs with the runtime including loose overrides. Keep archive-only comparisons explicit and label probe overlays diagnostic. Record start origin, missing checkpoint history and assistance. Disable implicit healing on export, interruptions and travel.
- Identify each grid by prototype and destination map and elevation across observe, actions and toward. Reject ambiguity. Check the source and arrival independently against static map transition evidence.
- Run a bounded vanilla New Game to Foyer example, settle delayed combat, prove the ordinary door opens and walk through into the room. Gameplay combat may use explicitly reported Stimpaks below 50% health; do not use AP cheats. A diagnostic result cannot certify vanilla parity.

**4A progress.** CE 4463fc7b and runner ff14dd5 bind grids to real objects and destination elevations. The vanilla runtime graph now includes all eight loose compiled scripts, including gl_f2nullprobe. Treat this installation as diagnostic pending clean input verification. Missing checkpoint patch history stays unknown. The selected archives show ARTEMPLE grids to map 3 elevation 0, including tile 15885. The 2026-12-19 New Game diagnostic reported foyer-door 5/5 and opened door 1482/PID 33555366 at tile 24308, but it stopped at the doorway. A delayed second combat resumed after the report and killed the player; this is not route acceptance. AP was ordinary (8/8 at observation), not hacked. The spec's interior candidate tile 24508 is unverified. Route-level Stimpak aid (PID 40, threshold 50%, refill to 5) reports use/refill counts but has not been live-verified. Clean vanilla comparison remains open. The next route delivery is one continuous New Game spec covering the required Temple areas/challenges through the actual exit and Arroyo arrival; the door is an internal milestone only.

### 4B — Required gameplay actions

Focused specs prove reusable runner actions; they are not route recipes. Each run names one question, evidence, and finite budget. No manual quest construction. A failed check updates the spec or tool before one targeted rerun. Commit work in progress without a test gate.

**Lockpick:** isolated diagnostic passed. Door 102/SID 26 changed locked→unlocked in one confirmed attempt; same door opened. Fixture covers retry, exhaustion, jam, wrong dispatch, replacement and already-unlocked. Patched start; not earned-route proof.

**Loot:** `specs/vanilla/temple-loot.json` passed 2/2; Pot PID 244 transferred item PID 85 (0→1). Recovery resumes readback after combat; fixture covers interruption. Patched start; diagnostic only.

**Timed use:** test-agent protocol check passed; `useItem` returned in 92 ms. The game reported premature detonation after the Traps roll. The manual confirms failed rolls shorten the fuse; critical failures detonate immediately ([Steam manual, pp. 97–98](https://cdn.akamai.steamstatic.com/steam/apps/38410/manuals/Fallout2_manual_EN.pdf#page=98)). Patched checkpoint had an engine-version warning and loose probe errors. No delayed blast or barrier change is proven. Next: use a graph-identified barrier and deterministic success fixture for this isolated branch. Route planning must retain failed/critical branches by character build; never assume success.

Defer trap tuning unless it blocks a check. Builder 2026-12-19.4 retains spatial regions; 18 ARCAVES candidates are elevation 1. Public graph rebuild still needs the modder workspace's `demo_graphs.local.json`.

**Barrier candidate:** cached vanilla graph `d0d58fb8` (builder 2026-12-19.3) links ARCAVES to `script:doorl100` / SID 26. The action outcomes are empty; correlate the live target by object ID and state before using it. This is a candidate, not an inferred explosive effect.

### 4C — Executable route from verified actions

Walkthroughs are reference only; derive paths from the cached profile graph. Refresh only on changed inputs or request. Bind planner, live driver and replay to shared action semantics; preflight actions and proofs before launch. Report unsupported capabilities. Verify on a second fixture with different map IDs.

**Build-aware outcomes:** model actions as available, unavailable for this character/build, or uncertain. Use actual stats, skills, perks, gear, and consumables when known. Represent success, ordinary failure, critical failure, and side effects with chance/confidence; failed skill rolls trigger bounded replanning, not assumed success or blind retries. Rank alternatives by configured risk, cost, and coverage. Examples: disarm a trap with a skill, shoot it if attackable, trigger it with another explosion where valid, bypass it, or accept damage. Do not hardcode these options for every game or trap.

### 4D — Continuous acceptance

Run after 4A–4C pass review. The proposed vanilla peaceful example uses premade character 2, ARCAVES elevations 0–2, ACTEMVIL Node015a with global 10 changing from 0 to 2, then ARVILLAG with 2 retained. Validate the candidate against the live menu and state. Values 1 and 3 cannot prove this method. Keep these identities scoped to the example. Save a milestone after proof.

**Vanilla progression constraint (owner-confirmed):** the Temple of Trials is mandatory for the normal opening. Starting equipment and the wider game are gated until its challenges are completed. Driving or forcing the exit before completing the challenge is an invalid/failing route. The continuous acceptance must solve the Temple with player-legal actions and leave through the actual available exit; map jumps or forced transitions are diagnostic setup only and cannot satisfy 4D.

## Execution rules

Prepare an executable spec for the current slice before live verification. Set finite time, action, repair and replan budgets. On repeated state or missing capability, preserve evidence and repair that dependency offline. Avoid manual room traversal. Apply the following to the continuous route.


- Make the initial Temple of Trials the first continuity segment of the representative earned route. Starting equipment and later progression depend on completing its challenges; forcing the blocked exit invalidates the run. Start at an unmodified new game, pass each map challenge by player-legal actions, use the actual exit when available, and reach Arroyo in the same process. Do not use `start.map`, `goto`, setup, or a pre-existing save as a substitute. A post-Temple checkpoint may speed focused follow-up tests, but a full-playthrough replay must include the Temple opening.
- Use the Temple segment to validate reusable route execution: semantic map exits, target approach, required doors/items/dialogue, declared Stimpak survival aid (including post-action delayed-damage checks), interruptions, and milestone proof. Generate the route/spec before live execution; the runner should perform the complete segment as one bounded job.
- Use the peaceful trial as the first representative goal. Broaden gate inference across profiles after this proof.
- Pin the success predicate to the quest's actual successful terminal state. Do not use a threshold that also accepts failed/alternate terminal values (for example, dog rescue GVAR 191 must be exactly 5; values 4 and 6 are not rescue success).
- Keep the spec compact: goal ID, state/start basics, required or forbidden branch/method constraints, semantic waypoints if useful, and scenario-specific policies. The planner supplies actions between anchors.
- Keep mod-specific route specs profile-scoped. Generic combat/engine matrices remain universal and are not used as substitutes for quest-route proof.
- Include only constraints relevant to this route: stats/skills/level-ups, items/currency, map transitions, time-of-day, delayed events, random encounters, combat, and lockout rules.
- Permit alternate or reordered actions when they satisfy the same goal and declared constraints. New guards become new prerequisites; a removed old step is not automatically a failure.
- Disable hidden sturdy healing and audit all interruption/travel handling for mutation. Prove checkpoint origin; missing provenance is unverified.
- The earned-route acceptance always begins from a fresh New Game and runs continuously through the Temple opening into Arroyo. It may use only the declared Stimpak survival aid; AP changes and hidden state setup are excluded. A verified post-Temple checkpoint may be used for focused follow-up experiments, but never substitutes for the full-playthrough acceptance or carries unproven provenance.
- Capture action-level pre/post evidence for required effects plus a fresh final goal readback. Confirm the goal is false at attempt start and true at completion.
- Complete static route selection and produce the executable spec before the live gate. If bounded graph search returns no valid candidate, stop live work and repair the request, graph, or planner; do not fall back to manually traversing rooms. Use live play only for a named unresolved mechanic or to execute the finished spec.
- Add profile-agnostic mandatory-gate inference: when an otherwise relevant route/exit is unreachable or absent, derive candidate locks, key/item requirements, quest-state predicates, dialogue actions, combat/map transitions, and alternate paths from the selected profile's graph and live observations. Report evidence, confidence, and unresolved alternatives; do not encode Temple maps, vanilla globals, or a particular challenge as universal rules. Validate the inference on Temple as the first concrete scenario, then retain it as reusable planner behavior.

## Acceptance gate

Repeat the same goal contract from its declared compatible start in the live game. Each attempt independently proves the goal transition and any explicitly required branch, typed events, or order constraints. The route may use a different legal action sequence if game logic changed; report the path difference. No hidden assistance, already-satisfied start, unexplained mutation, or unclear failure/stall/interruption result is allowed.

## Out of scope

All-campaign completion, automatic route generation as proof, a generalized game solver before the vertical slice works, and large specs containing candidate paths or graph dumps.

## Owners

Route contract, execution, proof, and compact spec tooling: runner. Missing live observations: CE fork. Quest/script dependency extraction: modder workspace.
