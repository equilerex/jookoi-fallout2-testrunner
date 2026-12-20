# Agent work process, architecture and telemetry

Session: 19-12-2026 19:36. Status: in progress.

## Context

Repeated scope drift has spent time on live play and route specs when the task was infrastructure. The repository needs an executable work contract: bounded research/validation, compact code navigation, useful agent telemetry, and RPG outcomes that account for character-specific risk. `_architecture/ARCHITECTURE.md` exists but does not yet enforce this workflow.

This plan is the prerequisite to further Phase 4 live work. Do not start new gameplay specs or runs until the plan is reviewed and its run contract is implemented.

## Current work card

- Objective: clean probe-built global scripts from the currently active vanilla install before route validation.
- Phase: cross-cutting maintenance; code cleanup/classification changes are in place, but the live `manual` session is still running. Phase 4 remains paused and delivery 6 remains blocked.
- Next: after that session ends, remove only `.int` files byte-identical to this repo's `probe-build` artifacts, then confirm the install is clean.
- Stop: do not stop the live session or remove files while it is active; no gameplay run is part of this cleanup.
- Runtime: one existing session observed read-only; no new session or gameplay actions.

## Design

### Work contract

Every task starts with a short work card in the active plan: objective, deliverable, current phase, next action, stop condition, and whether live execution is needed. A live run additionally declares one research or validation question, expected evidence and decision, profile/build and setup provenance, allowed actions, finite time/action/damage/replan budgets, and stop conditions. No question/evidence pair means no run. Manual exploration and static walkthrough specs are out of scope.

On a failed or uncertain result, preserve evidence, update the underlying tool/model offline, then allow one targeted rerun if it can resolve the question. Never repeat an unchanged frontier. Report tool failure, game uncertainty, failure-path outcome, and verified pass distinctly. Long work gets a concise status checkpoint at each stable delivery and at least every 20 minutes; commit each coherent work-in-progress milestone before validation. A failed validation does not prevent committing the WIP.

### Build-aware action planning

Represent each action as available, unavailable for the current build, or uncertain. Derive applicability from known SPECIAL, skills, perks, equipment, consumables, target state, and graph/runtime evidence. Model success, ordinary failure, critical failure, and material side effects, including damage, combat, quest/faction changes, rewards, and lockouts. Store chance only when supported; otherwise retain explicit uncertainty.

After a failure, observe resulting state and replan within budget; never assume success or retry blindly. Rank supported alternatives by configured risk, cost, or coverage objective. Examples such as skill use, shooting an attackable trap, triggering it with a valid explosion, bypassing it, or accepting damage illustrate the model, not universal actions. Do not hardcode Fallout 2 mechanics into generic planning.

### Source and evidence discipline

Use the architecture map and symbol/identifier searches first. Read only the owning file and relevant code slice; avoid whole-file reads for large modules and do not reread unchanged material already established in the current task. Update the map when boundaries or ownership change. Graph results are cached by source/profile identity and refreshed only on changed inputs or explicit request; record graph provenance with conclusions. Missing graph edges are unknown, not inferred outcomes.

## Deliverables and gates

1. **Navigation contract — complete.** `AGENTS.md` holds a temporary contract and points to this plan. `_architecture/ARCHITECTURE.md` maps runtime flow, ownership, graph provenance, and question-to-symbol anchors. Targeted `rg` searches confirmed the indexed runner, dialogue/spec, graph, telemetry, and CE protocol anchors. No game run or tests were needed. Gate passed: these owners are findable from read-path docs without a source-tree scan.
2. **Agent telemetry feed — complete.** `f2.ts listen` projects a bounded live feed from the full in-memory record; `--types` selects message/record categories and event names, `--fields` supports dotted paths and array projection, `--from now|start` controls the cursor, and duration/poll rate are bounded. The live viewer remains full; durable filtering and verbose persistence are unchanged. Five focused fixtures pass: full-stream vs durable vs agent projections, selected state paths, explicit noise opt-in, invalid options, and bounded cursor paging. CLI help is available without a session. No live game run was needed.
3. **Run guardrails — audit complete; limits recorded.** `tools/route/loop.ts` defaults to 16 probes, 5 repairs, 12 live replans, 10 minutes, and 2 attempts per action. It stops on repeated menu state, repeated divergence triple, elapsed/budget exhaustion, and no progress. Existing evidence: `tools/route/phase3.test.ts` checks elapsed timeout; `tools/route/phase5.test.ts` checks interrupted-action-only retry; route fixtures cover dialogue cycles and divergence handling. `RouteRequest.limits` also supports search expansions and elapsed seconds. The loop has no aggregate action-count or damage budget. Separate edge: `f2.ts stop` calls the combat driver without turn/time/damage limits; only eight consecutive idle turns trigger a stall. Work cards must declare action and damage budgets and the operator must enforce them externally where the runner has no option; do not claim the runner enforces them. Gate passed as an audit; no duplicate guard layer or fixture added. Add a fixture only for a confirmed uncovered rule.
4. **Build-aware outcomes — audit complete; semantic work remains evidence-gated.** `RouteRequest.start.character` seeds stat/perk/skill facts. Guards use tri-state predicate evaluation: known false is pruned, known true passes, and unknown facts become candidate assumptions. This is outcome-level uncertainty, not an explicit action applicability label; adapted action preconditions are currently `true`. `OutcomeRecord` declares `probability`, `retryLimit`, and `resourceDeltas`, but no producer or consumer uses them. `survival.ts` separately assesses supplied damage/ammo ranges and decides retries from externally classified outcomes; it does not read those fields. The adapter emits effect changes and coarse outcome classes; search excludes pure failure outcomes, adds risk for terminal/irreversible outcomes and irreversible failure hazards, and gives refusals a fixed cost. It does not model probability or rank damage/faction/quest-lockout side effects unless the graph exposes them as facts/effects. No new fields or fixtures are justified without graph/runtime evidence for the missing semantics. Gate passed: field/consumer map recorded; unsupported odds and effects remain unknown.
5. **Reusable workflow extraction — complete.** `.agents/skills/jookoi-infrastructure-plan-work/SKILL.md` now contains the portable multi-delivery workflow, work-card template, review/commit cadence, bounded runtime protocol, and stall rule. `AGENTS.md` points to it and keeps Fallout controls local. Skill validator passes; trigger is limited to multi-deliverable plans. Gate passed: the skill contains no game-specific assumptions, while repository controls remain available through `AGENTS.md`.
6. **Focused proof and Phase 4 resumption.** Review deliverables 1–5 together. Only then identify a single unresolved runtime question and run one minimal validation with declared profile, provenance, setup, budgets, and evidence. Continue Phase 4D continuous vanilla acceptance only after the reusable tooling gates pass; retain vanilla and mod profiles as separate supported sources. Gate: reviewer confirms each result answers its stated question and did not depend on manual route construction.

**Delivery 6 question:** does normal `f2.ts stop` settle one active automated combat before closing the session? Intended input is vanilla profile, one known-loadable map, and one prepared hostile; the map/actor are patched, so this is runner-integration evidence only. Budget: 120 seconds and 10 HP lost. Pass requires combat-end from the stop path, no player death/crash, and an ended session. It does not certify Phase 4A clean vanilla parity or the earned Temple route.

**Setup attempt 1:** `start --map desert1.map` returned `teleport.ok: true` but the observed screen became `worldmap`; the digest reports `maps: none`. No actor was spawned and no combat began. Normal `stop` ended the session cleanly. The startup self-checks reported 64 passes and no crash, alongside unrelated probe diagnostics; this is setup failure, not a stop-combat result. Retry once with the previously live-proven `artemple.map` target.

**Validation attempt 2:** `artemple.map` loaded. The separate `setup` command spawned the test target but its generic post-command path immediately ran `settleCombatAfterCommand` before the planned `stop`. Combat ended after 15 attacks with the player dead and Klint hostile at 39 HP. The session was then stopped from the main menu. This is a failed setup/proof, not evidence that normal `stop` settles combat. Do not repeat this path. Use startup `--setup` to avoid automatic settlement, and bound a safe target/player configuration before another live attempt.

## Integrated review: deliveries 1–5

- **Pass:** navigation, agent feed, outcome audit and reusable workflow gates match the implementation and are linked from the read path.
- **Pass with explicit limits:** run-guard audit found the stop-combat path has no turn/time/damage limits; outcome audit found no active probability/retry/resource-delta consumers and no graph evidence for missing side effects.
- **Decision:** retain these as scoped gaps. The single stop-combat validation below has external time/damage limits and does not broaden into route construction. Phase 4 remains paused until its separate gate review.

Review each numbered delivery before starting the next. If a gate fails, fix the underlying deliverable and rerun only its fixture; defer live play unless runtime behavior itself is the named unknown. The existing Phase 4B timed-use observation remains diagnostic: no delayed blast or barrier effect is proven. Deliveries 3 and 4 audited existing route bounds and outcome fields before proposing additions; both found concrete capability limits and added no duplicate abstraction.

## Acceptance

- Every implementation session has a visible objective, phase, next action, and bounded stop condition.
- No live run starts without a named question, expected evidence, and decision it will enable.
- Agents can find relevant code through the compact read-path map and targeted searches.
- Viewer, durable logs, and agent feed have distinct, documented output policies.
- Character-dependent options and adverse outcomes remain explicit; unsupported actions/outcomes remain uncertain.
- Vanilla and mod graph provenance are independent; cached results refresh only on changed inputs or demand.
- Each milestone is committed before validation, and each phase has a review gate.

## Non-goals

Static walkthrough creation, exhaustive manual map traversal, forced success of probabilistic actions, and a single canonical character/path. Trap-specific tuning remains deferred unless a named proof is blocked by it.

## Fold-out

- Durable task-start, run-budget, and reading rules: `AGENTS.md`.
- Lifecycle, ownership, query index, and graph provenance: `_architecture/ARCHITECTURE.md`.
- Agent-feed controls and log/viewer policies: `USAGE.md` and `TELEMETRY.md`.
- Implementation progress and deviations stay in this plan until completion.

## Implementation deviations

- Expected negative-test handling needed a cross-cutting correction: probe fixtures could remain installed in the vanilla game folder, their rules were recorded too late in the suite, and unattributed engine log lines and recoverable `unreadable` records were still treated as unexpected. Source fix is in place; cleanup of the currently active install remains open as item `o65z`.
