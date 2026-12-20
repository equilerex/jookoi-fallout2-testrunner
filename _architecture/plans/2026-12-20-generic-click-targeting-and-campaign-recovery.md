# Generic click targeting and campaign route recovery

Status: planned. Owner: current runner task. Updated: 2026-12-20.

## Objective

Make every runner click prove what object was actually hit, recover from obstructed clicks through shared interaction code, then get the generated vanilla Arroyo scenario to a complete earned pass. No target-specific workaround steps.

## Current work card

- Objective: repair generic click target resolution and resume the campaign scenario.
- Plan/phase: click telemetry, shared interaction, then route validation.
- Next: trace CE click phases, record the raw hit object ID, and return it with action-done.
- Stop: shared interaction and skill steps verify target identity, plus campaign route passes from New Game or stops at a documented gate.
- Runtime: vanilla CE only for finite route verification, compact step summaries and digest.

## Evidence and known failures

- `tools/f2.ts` click dispatch currently resolves an intended target from the last observation's coordinates. The CE `action-done` result reports player from/to tile and cursor, but no actual hit object.
- CE `testAgentFindClickPoint` already calls `gameMouseGetObjectAt(..., includeDude=true)` to reject occluded points when constructing observations. Reuse this identity test at click completion.
- New Game route previously attempted leaving while Klint dialogue had three options. The route was corrected by deleting that invalid dialogue sequence.
- Foyer door `use` left the door closed after the pointer click. Skilldex Lockpick on the hallway door failed with “no confirmed skill dispatch on scripted door”. Event correlation expects an `instance` field which current event projection may omit.
- Combat can generate “Target out of range”. The existing fight driver attempts movement, but all click paths need target-aware verification and retry.
- Stimpak `inventory_use` fails in CE because PID 40 use-on-self requires ordinary `use_obj_on_obj`. Field use was verified from HP 9 to 19 and item count 5 to 4. In combat only attempt it during player-turn inventory access and only if CE permits/charges AP.

## Deliveries

### 1. Engine click telemetry

- Track coordinates and button for each click action.
- At the actual press phase, call `gameMouseGetObjectAt` using the active cursor/button semantics and current elevation. Capture object ID, PID, SID, kind, tile, or an explicit null hit.
- Include `hit` object identity in `action-done`. Preserve it in raw runner feed and step evidence. Keep telemetry compact by default while retaining structured fields.
- Add focused engine coverage for hit object, empty map, self hit, actor occlusion, pointer and walk cursor. Rebuild the bundled CE executable using repository workflow.

### 2. Shared action resolver

- Make `Player.clickObject`, `Player.clickTile`, `Player.act`, `Player.skill`, and callers inspect the actual hit identity after click.
- If the intended target was not hit, re-observe and pick a different visible safe point using the existing collision-aware observation geometry. If the player or another critter blocks it, find a reachable adjacent approach tile and retry within a finite bound.
- Preserve the requested cursor mode across approach and dispatch. Never treat a player-self hit or a walk-to-target hit as successful target interaction.
- Correlate skill dispatch by target identity and semantic script/use-skill event fields. Fix event adaptation when it drops SID/instance metadata. Keep lockpick retries bounded and conditional on confirmed dispatch.
- During combat, classify out-of-range as recoverable movement input and continue the fight loop. Keep AP, turn and no-progress limits authoritative.

### 3. Fix adjacent runner behavior

- Harden `Player.leave` to select an explicit requested dialogue option when more than one exists; specs must name consequential dialogue choices.
- Make spec run completion show pass/fail only after the actual run result, and ensure failure does not leave a modal success popup or an apparent running state.
- Use gameplay Stimpak via self-use. Apply field healing below threshold; in combat check available player-turn inventory action and let CE charge actual AP. Defer when inventory cannot open, without repeated invalid calls.

### 4. Generated route and widget

- Keep `arroyo.route.json` as planner input and regenerate `arroyo-opening.json` with the vanilla dependency snapshot and `tools/plan.ts`. Remove hand-authored `steps` from route input; planner output is canonical.
- Resolve planner gaps for non-dialogue actions (Temple entrances, barriers, object/container, combat and exits) through typed route nodes in the planner, not hand-coded JSON action lists.
- Review ordering against graph and game script; correct map transitions, character dialogue, item prerequisites and branch evidence. Add checks that generated output matches planner input and is picker-visible.
- Retain the widget dropdown for runnable scenarios only. Keep Markdown context files out of widget choices.

### 5. Bounded validation

- Before each run verify profile, game folder and session ID. Use isolated instance for New Game. Finite route budgets and checkpoint saves at Temple exit, Arroyo entry and bridge departure.
- One run at a time. Review `digest.txt` first, then minimal session evidence for failing step. Stop/replan on repeated same state, death, combat stall, or no new fact after one changed attempt.
- Verify generic clicks against actual hit telemetry with a focused door and skill interaction, then run the campaign JSON from New Game through the intended Arroyo scope. Report assisted combat and Stimpaks.
- Cleanup only the named isolated instance after validation.

## Acceptance

1. Every pointer click reports actual hit or null in structured telemetry.
2. Generic click and skill flows retry from a safe, reachable position when hit identity differs; bounded retries fail with actual hit evidence.
3. Skill use is confirmed by the intended target's script event or state effect. Door open/lock state is read back.
4. Spec dialogs never hang on a multi-option `leave`; consequential choices are explicit.
5. The generated JSON, planner input and manifest agree and appear in the runner dropdown.
6. Vanilla campaign section reaches its declared exit or records a concrete, evidence-backed gate with a resume checkpoint.

## Dependencies and order

Engine telemetry -> runner adapter and fixtures -> generic click resolver -> focused interaction verification -> generated route regeneration -> complete campaign validation -> docs and roadmap closeout.

## Non-goals

No hardcoded Temple tiles in generic interaction code, no scripted click-coordinate workaround in route JSON, no broad gameplay crawl, and no changing clean upstream CE or game installation.
