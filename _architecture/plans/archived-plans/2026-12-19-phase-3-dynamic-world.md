# Phase 3 — Resolve targets and navigate from current world state

Status: done.

Roadmap: [`semantic live test runner roadmap`](../2026-12-19-semantic-live-test-runner-implementation-plan.md). Requirements: [goals brief](../2026-12-19-test-runner-requirements-and-goals.md).

**Purpose:** keep routes working as actors move or maps are rearranged, without fixing target identity to a tile or pixel.

## Implemented foundation and current gap

CE `list_actions` retains a 64-target payload bound, but now returns the total eligible count, limit, and `targetsComplete`. Each target exposes its runtime object ID, prototype PID, optional script-list index, map tile, path steps and click point. The runner's `inspect` reports that inventory separately from nearby observation objects. Route execution binds script indexes only when unique, and refuses duplicate names/tiles or missing targets from a partial list with an explicit reason.

This first slice prevents silent mis-targeting and makes truncation visible. Semantic selector composition (prototype/role plus map/context and instance state), rebinding after actor relocation, and semantic destination/path execution remain open.

## Work

- Define selector priority: stable script/prototype/role identity, map/context, live object identity, and disambiguating state. Use display name only as a hint.
- Resolve selectors against current observations, validate reachability/visibility, and refresh after movement or map transitions.
- Model map exits and semantic destinations separately from local route geometry. Use live exits, path queries, and doors for navigation; use tiles only as transient waypoints.
- For spatial triggers, capture trigger region and map geometry dependency rather than treating one tile as permanent semantic identity.
- Make partial target enumeration explicit, and use concise selector IDs with detail lookup for objects/actions.
- Keep checkpoint/map dependency tracking focused on actual route dependencies.

## Acceptance gate

Relocate a selected actor/object or change a local path while preserving its semantic role and requested effect. The resolver reaches the intended target with refreshed world data or reports a precise ambiguity/unreachable condition; it never acts on a different same-named object. A truncated target list is reported as partial. Path plans can specify semantic waypoints and let navigation find the route between them.

## Out of scope

Complete geometry modeling for every map, universal navigation AI, and brittle coordinate recording as the route definition.

## Owners

Semantic selector/runtime resolution: runner. Enumeration completeness/object identity fields: CE fork. Source map/object/placement model gaps: modder workspace.

## Progress (19-12-2026)

- CE fork commit `c02056b5` adds `pid`, `targetCount`, `targetLimit`, and `targetsComplete` while keeping the 64-entry response bound. The RelWithDebInfo fork target builds successfully; the runner bundle was refreshed from this commit.
- Runner target matching now requires a unique script index or unique name/tile. Duplicate matches refuse as ambiguous; a missing target from a truncated or legacy-unreported list says that absence is inconclusive. `inspect` returns CE target metadata and nearby observations separately.
- `route act --target` now accepts `id:N`/`object:N`, `pid:N`/`prototype:N`, and `sid:N`/`script-index:N` alongside names and tiles. Runtime object IDs can resolve from a partial list; selectors that depend on proving uniqueness require complete enumeration. The named-session click adapter uses the same resolver and refuses nearby-observation fallback when the CE list is incomplete.
- The named-session click adapter now centers on an off-screen target only when CE reports a reachable path, then re-inspects and resolves the selector again before clicking. It refuses to click if the path is unknown/unreachable or the refreshed target has no click point.
- `exit:<destination>` now selects an observed map exit by its `to` label, then maps it to the complete CE target list and uses the same center/refresh/click flow. PID and script-index selectors are covered across a target moving to a new tile and receiving a different runtime ID.
- Vanilla live demo on `Temple Entrance`: `list_actions` and `route inspect` agreed on 22 targets, `targetsComplete: true`, limit 64; Klint exposed runtime ID 24, PID 16777219 and script-list index 751. After normal movement changed the player tile 17488 -> 19094, a fresh inspection kept Klint's identity/tile and recomputed path steps 23 -> 12. The NPC became visible in refreshed observation; its dialogue/effect was not triggered.
- Fixture tests cover duplicate identities, typed selectors, unique and partial enumeration, and off-screen centering with refreshed identity before click. CLI checks prove help flags do not launch the game. At this checkpoint, the path refresh had not yet reached the intended target; see the follow-up live proof below. Route suite passes 60/60.

- Session cleanup exposed a runner liveness bug: ended descriptor `fast-start` pointed to PID 22792, now an unrelated `chrome-devtools-mcp` process. No Fallout engine child existed. Runner session listing now treats `status: ended` as inactive and no longer kills that reused PID during start. Active Phase 2/Phase 3 sessions were stopped; `f2 sessions` reports no live sessions and process inspection finds no `fallout2-ce.exe`. Liveness regression test added; full route suite passes 57/57.

- Follow-up vanilla live proof on `Temple Entrance`: starting `arvillag.map` and jumping to `artemple.map` are patched setup, recorded on the attempt. Complete live enumeration returned 22/22 targets. Klint (ID 24 / PID 16777219 / SID 751) was 23 path steps from the player at tile 17488. A `route act --target pid:16777219` used center plus a walk click; the player reached tile 20700, and fresh inspection preserved Klint's identity while reducing path steps to 1. A pointer-mode target action opened Klint's dialogue; CE confirmed speaker ID 24 and `scripts\\ACKlint.int`. This proves the live target-refresh/navigation slice on vanilla; it does not prove a normal-play campaign route because the map jump is patched.
- The visible Klint option advanced to the farewell reply and `[Done]`, but CE returned only `accepted=true`, not a confirmed handler token/status, so `route act` correctly marked it unconfirmed after its bounded wait. The session was not retried and was stopped. This is recorded as a dialogue-dispatch investigation, separate from the target navigation evidence.
- Live semantic exit proof on vanilla: `exit:Temple: Foyer` selected the exit from `artemple.map`; one normal walk click read back a map transition to `Temple: Foyer`. The map start was patched setup. On the destination map, combat began, then the game process exited with code `null` while the digest still showed `combat-player-turn`; no combat result was recorded and no process remained to advance. This is F074 and the fight is unresolved.
- Investigation found this was a stop-ordering bug, not evidence of an engine crash: stop shut the process down before the CLI's ordinary post-command combat settlement could run. In a recovery attempt the fight driver settled one encounter in two player turns at 41/41 HP, then a second delayed encounter began and remained unresolved when stop was requested. Runner stop now checks live combat first, settles automated combat before shutdown, refuses active manual combat unless `--force yes` is supplied, and avoids post-stop settlement against a deleted descriptor. F074 records the still-unresolved second encounter and the unverified live stop integration.
- Semantic waypoint walking is implemented for spec `walk` steps using `who`, `name`, or `script`, optionally narrowed by `kind`. It resolves the current actor tile after each movement segment and stops after eight attempts or on unreachable/no-progress conditions. Ambiguous names and repeated script identities refuse before movement. A fixture moves the actor after the first click and verifies the second click uses its refreshed tile; the vanilla live demo completed `goto artemple.map` (patched setup) followed by `walk script:751` in 1.9 seconds. Report: `_runs/vanilla/f2-sessions/2026-12-19T13-11-20-916Z/phase3-semantic-walk-demo.report.json`. Startup emitted known probe/script findings F022, F060, F061, F064, and F065; no combat or crash occurred.
- Phase 3 review passed after fixing the ambiguous semantic-walk target case. Selector rebinding and changed-path navigation have live vanilla evidence; a moving actor is covered by the semantic-walk fixture and followed by a live semantic walk; semantic exits transition maps; partial lists and ambiguity refuse safely. The Klint dialogue option confirmation gap and live stop-during-combat integration remain explicit limitations. Full route suite passes 66/66. Phase 3 acceptance is scoped to target resolution/navigation and the phase is accepted; carry the two integration gaps forward as non-blocking investigations.

## Fold-out

Target identity, enumeration limits, and live action rules live in AGENTS.md, USAGE.md, and _architecture/ARCHITECTURE.md; current phase status and remaining integration gaps live in the semantic live runner roadmap.

