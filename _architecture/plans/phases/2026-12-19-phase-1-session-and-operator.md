# Phase 1 — Reuse a named live session and prove the operator loop

Roadmap: [`semantic live test runner roadmap`](../2026-12-19-semantic-live-test-runner-implementation-plan.md). Requirements: [goals brief](../2026-12-19-test-runner-requirements-and-goals.md).

**Purpose:** make fast repeatable checks possible without launching/closing the game for every stage, and confirm the AI one-off workflow uses the same primitives as authored tests.

## Current footing

`f2.ts` owns named sessions and shares a driver with specs, sweeps, and crawls. The live route CLI currently has its own start/stop path. Some probe checks search the whole accumulated session record, which can allow an earlier event to satisfy a later attempt and becomes slower as the record grows. `route replay` currently exports a spec, while other live/replay paths can start or restart CE; these operations need distinct, explicit names and lifecycle contracts.

## Work

- Add a live route mode such as `auto --live --session <id>` that attaches through the existing runner endpoint. The named session descriptor is authoritative for process, profile, port, and record file; do not select a session or log by newest-file timestamp.
- Attaching must not start/close the game, change its map/state, load a checkpoint, or silently reset it. Refuse stale, unresponsive, or profile-mismatched sessions with a clear result.
- Distinguish route-plan/spec export from actual execution and explicit checkpoint replay. A route export must not be described as a live replay.
- Scope each attempt's assertions/evidence to the selected session's record offset or attempt ID. A recent event from another session or an earlier attempt must not satisfy the current assertion. Return a compact attempt summary with a stable ID; provide ID-based lookup for action, target, goal, and evidence details.
- Manual takeover must not trigger retry, restart, stop, or game cleanup; preserve the takeover exit behavior.
- Complete one focused AI investigation from `status`/`observe` through action or intentional setup, state readback, and concise evidence without a formal spec.
- Prefer short commands that fetch a specific detail over outputting a full graph, route model, or raw session log.
- Measure elapsed time and relaunch count for the selected repeated check.

## Acceptance gate

- Run a live route action (initially one supported non-dialogue action) through the named-session adapter, then read back the effect from the same selected process.
- Detach after the action without resetting or closing the game. Refuse stale/wrong sessions and leave state unchanged when attach itself is requested.
- Run one selected protocol/function stage twice in the same process. Each attempt uses its own record window; a negative control with its expected event absent fails even if the first attempt or another recent session emitted it.
- No unnecessary relaunch occurs. Manual takeover leaves the game open and does not enter recovery logic.
- An AI can complete and explain one focused live investigation using concise context and targeted detail lookup, without creating a spec.
- The default output is a compact summary plus attempt ID; targeted lookup returns requested detail without dumping the whole graph or log.

## Out of scope

Generic loop/scheduler framework, parallel live sessions, new UI, broad `f2.ts` refactor, and changes to game behavior.

## Owners

Runner/session adapter and evidence: this repository. Any missing session attach capability in CE protocol: CE fork.
