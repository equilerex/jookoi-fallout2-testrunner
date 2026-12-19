# Phase 1 — Reuse a named live session and prove the operator loop

Status: done.

Roadmap: [`semantic live test runner roadmap`](../2026-12-19-semantic-live-test-runner-implementation-plan.md). Requirements: [goals brief](../2026-12-19-test-runner-requirements-and-goals.md).

**Purpose:** make fast repeatable checks possible without launching/closing the game for every stage, and confirm the AI one-off workflow uses the same primitives as authored tests.

## Current footing

`f2.ts` owns named sessions and shares a driver with specs, sweeps, and crawls. The route CLI previously launched and closed its own CE session. `route replay` exported a spec despite its execution-sounding name, and the automatic live loop replayed by resetting or loading after its first pass.

## Implementation status

- [x] Add a descriptor-based named-session adapter and read-only `inspect`; stale, unresponsive, and profile-mismatched sessions fail before route execution.
- [x] Make `auto --live --session` attach to that descriptor and skip automatic reset/replay; detach only closes its local transport.
- [x] Rename spec export to `export`; add direct non-dialogue `act` with same-session observation and stable attempt/evidence IDs.
- [x] Scope captured evidence to each attach's record byte offset. Add ID-based attempt, action, target, goal, and evidence lookup.
- [x] Run acceptance against a disposable live session, including repeated same-process actions and a state-changing target action; automated acceptance covers negative evidence isolation and manual takeover.
- [x] Default durable telemetry to meaningful records with verbose opt-in while preserving the complete active stream for the viewer.

## Work

- Add a live route mode such as `auto --live --session <id>` that attaches through the existing runner endpoint. The named session descriptor is authoritative for process, profile, port, and record file; do not select a session or log by newest-file timestamp. **Implemented** in `tools/route/session-adapter.ts`.
- Attaching must not start/close the game, change its map/state, load a checkpoint, or silently reset it. Refuse stale, unresponsive, or profile-mismatched sessions with a clear result.
- Distinguish route-plan/spec export from actual execution and explicit checkpoint replay. A route export must not be described as a live replay. **Implemented:** `export` creates a spec; `auto --live --session` and `act` execute; checkpoint loading remains an explicit `f2.ts load` before attach.
- Scope each attempt's assertions/evidence to the selected session's record offset or attempt ID. A recent event from another session or an earlier attempt must not satisfy the current assertion. Return a compact attempt summary with a stable ID; provide ID-based lookup for action, target, goal, and evidence details. **Implemented; negative control remains to be demonstrated in acceptance.**
- Manual takeover must not trigger retry, restart, stop, or game cleanup; preserve the takeover exit behavior. **Implemented in the adapter; live acceptance remains.**
- Complete one focused AI investigation from `status`/`observe` through action or intentional setup, state readback, and concise evidence without a formal spec. **Operator commands are implemented; live acceptance remains.**
- Prefer short commands that fetch a specific detail over outputting a full graph, route model, or raw session log.
- Measure elapsed time and relaunch count for the selected repeated check.

## Acceptance gate

- Live acceptance used disposable named session `fast-action`: two repeated protocol actions and an observed exit target were run in the same process. The target action changed map/tile and readback confirmed the new state; no relaunch occurred.
- Attach/detach was non-destructive; unit acceptance covers stale/unresponsive/profile mismatch refusal, attempt record-window isolation, negative evidence, and manual takeover without a remote stop/recovery command.
- Attempt and ID lookup return scoped summaries/details. Default durable `session.jsonl` filters ambient/protocol noise; verbose mode persists it all. The live viewer's active record endpoint retains the full in-memory stream.
- The live target action entered an incidental ant encounter. It was cleared with the runner's fight step; follow-up observation confirmed combatants 0, and the same game process remains running. The fight report could not be written outside the workspace sandbox; this did not affect the game or route attempt evidence.
- `node --test tools/route/*.test.ts tools/telemetry-policy.test.ts`: 29 passed. `git diff --check`: clean.

## Fold-out

Durable session and telemetry policy lives in `AGENTS.md`, `USAGE.md`, `TELEMETRY.md`, and `_architecture/ARCHITECTURE.md`; current phase status lives in the semantic live runner roadmap.

## Out of scope

Generic loop/scheduler framework, parallel live sessions, new UI, broad `f2.ts` refactor, and changes to game behavior.

## Owners

Runner/session adapter and evidence: this repository. Any missing session attach capability in CE protocol: CE fork.
