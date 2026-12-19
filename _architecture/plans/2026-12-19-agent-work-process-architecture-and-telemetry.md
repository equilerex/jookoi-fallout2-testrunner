# Agent work process, architecture and telemetry

Session: 19-12-2026 19:36. Status: in progress.

## Context

Repeated scope drift has spent time on live play and route specs when the task was infrastructure. The repository needs an executable work contract: bounded research/validation, compact code navigation, useful agent telemetry, and RPG outcomes that account for character-specific risk. `_architecture/ARCHITECTURE.md` exists but does not yet enforce this workflow.

This plan is the prerequisite to further Phase 4 live work. Do not start new gameplay specs or runs until the plan is reviewed and its run contract is implemented.

## Current work card

- Objective: audit existing run bounds against the work contract.
- Phase: delivery 3 complete; review passed.
- Next: delivery 4 build-aware outcome gap audit.
- Stop: audit existing schema/consumers, document confirmed gaps, and add only evidence-backed semantics; no game run.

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
3. **Run guardrails — complete after gap audit.** `tools/route/loop.ts` defaults to 16 probes, 5 repairs, 12 live replans, 10 minutes, and 2 attempts per action. It stops on repeated menu state, repeated divergence triple, elapsed/budget exhaustion, and no progress. Existing evidence: `tools/route/phase3.test.ts` checks elapsed timeout; `tools/route/phase5.test.ts` checks interrupted-action-only retry; route fixtures cover dialogue cycles and divergence handling. `RouteRequest.limits` also supports search expansions and elapsed seconds. Confirmed gap: there is no aggregate action-count or damage budget in the route request/loop. Work cards must still declare both for live runs; do not claim the runner enforces them. Any enforcement change needs a separate scope decision and evidence for a safe observation contract. Gate passed: bounded behavior and the single enforcement gap are mapped; no duplicate guard layer or fixture added. Add a fixture only for a confirmed uncovered rule.
4. **Build-aware outcomes — gap audit.** Existing schema has outcome classes, `probability`, retry limits and character facts; route search scores irreversible risk and `survival.ts` bounds chance retries. Audit how builders populate and consumers use these fields. Add only missing build applicability (`available`, `unavailable`, `uncertain`), side-effect coverage or policy handling supported by graph/runtime evidence. Do not duplicate probability/retry infrastructure or infer missing graph edges. Gate: documented field/consumer map plus focused fixtures for genuinely new semantics.
5. **Reusable workflow extraction.** After the workflow is exercised and its boundaries are stable, extract the generic infrastructure-plan rules into reusable guidance (authoritative source in this workspace; sync/copy elsewhere when requested). Reduce `AGENTS.md` to a pointer plus runner-specific rules, including Fallout run controls. Gate: the reusable guidance applies to a large infrastructure plan without Fallout assumptions, while ordinary runner work still inherits the correct game-specific constraints.
6. **Focused proof and Phase 4 resumption.** Review deliverables 1–5 together. Only then identify a single unresolved runtime question and run one minimal validation with declared profile, provenance, setup, budgets, and evidence. Continue Phase 4D continuous vanilla acceptance only after the reusable tooling gates pass; retain vanilla and mod profiles as separate supported sources. Gate: reviewer confirms each result answers its stated question and did not depend on manual route construction.

Review each numbered delivery before starting the next. If a gate fails, fix the underlying deliverable and rerun only its fixture; defer live play unless runtime behavior itself is the named unknown. The existing Phase 4B timed-use observation remains diagnostic: no delayed blast or barrier effect is proven. Plan review found that deliveries 3 and 4 overlap existing route budgets/outcome fields; both now start with a reuse/gap audit.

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

- None.
