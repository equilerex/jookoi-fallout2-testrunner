# Semantic live test runner roadmap

Completed viewer follow-up (2026-12-20): Route uses referenced/placed/global base scripts and exposes dialogue and variable blockers; Everything keeps the full graph. Savegame/checkpoint paths are excluded, local file URLs show an explicit import picker without autoplay, and tree expansion has no 20-link cutoff. Viewer sources and generators were synced to the sibling modder skill and both bundles rebuilt. Focused scanner/cache tests passed; the broader route suite retains one lockpick-dispatch failure in `tools/semantic-waypoints.test.ts`, outside this viewer change. Keep Phase 4 paused.

Date: 2026-12-19. Status: Phases 1–3 accepted and archived; Phase 4 is partial and paused; Phase 5 is queued.

Completed detour: [portable setup and repository-local runs](../../USAGE.md). Verified first-run configuration with a mock game folder and the route suite.

Completed widget fix: the quest planner and test picker follow the selected game. Three headless profile checks passed.

Completed planning detour: [vanilla opening through Arroyo](../../specs/campaign/vanilla/main-quest-map.md). Static route mapped through bridge departure. Live acceptance remains open.

Runner loop fix: delayed cleanup checks session ownership before removal. Session regression and viewer profile tests passed. Live restart verification remains open.

Opening checkpoint: [generated JSON](../../specs/campaign/vanilla/arroyo-opening.json) and [route input](../../specs/campaign/vanilla/arroyo.route.json) saved. Both sections share one run. Markdown control removed. Smoke auto search exhausted its budget. Regenerate with plan.ts and vanilla f28265dd as in USAGE.md. Monitor compact step verdicts and digest only.

Active follow-up: [generic click targeting and campaign recovery](2026-12-20-generic-click-targeting-and-campaign-recovery.md). Plan records actual-hit telemetry, generic actor-obstruction recovery, route regeneration and bounded validation.

Current focus: verify the generated opening in CE from New Game. Draft failed at step 4 on rejected inventory_use. Combat settled, then use_obj_on_obj consumed one Stimpak (5 to 4, HP 9 to 19). Runner now gates combat use on player inventory access. Verify AP and consumption live, then check lock, charge, dialog, garden, Smoke and spear branches. No earned saves. Temporary instance stopped and removed. Keep Phase 4 paused, use declared Stimpaks only. The previous foyer pass is invalid due to delayed death. Before another vanilla start, finish the probe fixture cleanup/classification correction below; the live vanilla install currently has CE feature fixtures that cause deliberate startup mutations.

Completed documentation detour: [one-off validation](../../AGENTS.md#choose-the-test) now distinguishes direct probes, tiny isolated specs and campaign runs, with profile checks before live actions.

Completed side task: [Windows setup](../../README.md#setup) and [on-demand recording](../../USAGE.md#record-a-session). Verified MP4 capture and playback from a vanilla Temple Entrance session.

Maintenance: this is the central status item. Check it at each checkpoint and update it immediately when work starts, pauses, resumes, completes, or changes focus; update before commits, phase transitions, and handoffs. Keep detours linked here and preserve paused phase status.

Requirements and rationale live in [`2026-12-19-test-runner-requirements-and-goals.md`](2026-12-19-test-runner-requirements-and-goals.md). This page is the short roadmap; each phase brief holds its design context, changes, owners, and acceptance gate. All phases are approved with review between phases. Keep status and current focus synchronized when work is added, paused, resumed, completed, or diverted to a cross-cutting plan; a detour changes the focus without erasing phase progress.

## The three workflows

1. **Quest regression:** repeat meaningful player-like quest completions and prove semantic outcomes.
2. **Interactable chaos:** exercise declared target/action coverage and find crashes or unexpected behavior.
3. **AI-led investigation:** quickly inspect, set up, act, and verify a focused live question; reuse this workflow to author the other two test types.

## System shape

```mermaid
flowchart TD
  MODEL[Semantic mod/script model] --> PLAN[Quest goal and waypoint planner]
  PLAN --> LIVE[Live target/dialogue resolver and executor]
  CHAOS[Chaos target/action queue] --> LIVE
  AI[AI/operator actions and focused probes] --> LIVE
  LIVE --> SESSION[Named game session]
  SESSION --> OBS[Fresh state, events and active options]
  OBS --> PLAN
  OBS --> PROOF[Semantic proof and compact report]
  PROOF --> LOOKUP[ID-based detail lookup]
  LOOKUP --> AI
```

The contract separates the **goal** from the **candidate path** and **actual execution**. Goals are semantic state/effect predicates plus scenario-specific constraints. Candidate action paths can change as the mod changes. Live evidence decides whether the goal and required constraints were met.

The dependency graph builder is the shared static source for script, guard, dialogue, and effect relationships across vanilla and mod profiles. The route index adapts its profile-scoped graph; it does not rebuild those relationships by manually scanning source. The implemented build/input contract is recorded in the [dependency graph semantic source plan](archived-plans/2026-12-19-dependency-graph-semantic-source.md).

Default authoring is waypoint-first: specify semantic start/goal anchors and any required intermediate points; let the planner find the steps between them. A strict recorded action sequence is an opt-in constraint. Keep specs compact and ID-based; fetch detailed graph, producer, procedure, target, route, and evidence information through on-demand tooling.

## Phases and status

- [x] **1. Named session/operator loop.** Complete and archived: named-session attach/inspect/act, attempt-scoped evidence and ID lookup, full viewer stream with meaningful-by-default durable logs and verbose opt-in. [Brief](archived-plans/2026-12-19-phase-1-session-and-operator.md).
- [x] **2. Semantic dialogue consequence.** Complete and archived: profile-keyed vanilla/mod graph cache, bounded path indexing and outcome shards, adaptive live-menu/handler binding, and a patched-vanilla consequence proof. This proves the live mechanism, not earned quest completion. [Brief](archived-plans/2026-12-19-phase-2-dialogue-outcome.md).
- [x] **3. Dynamic targets/navigation.** Complete and archived: typed `id`/`pid`/`sid` target resolution, explicit partial-enumeration handling, semantic exits/waypoints, refresh after movement, and vanilla live proof. Carry forward two conditional gaps: CE dialogue handler confirmation and live stop-during-combat integration. [Brief](archived-plans/2026-12-19-phase-3-dynamic-world.md).
- [ ] **4. Adaptable earned quest route.** Partial and paused; [active brief](phases/2026-12-19-phase-4-earned-route.md).
- [ ] **5. Bounded interactable chaos coverage.** Queued; [brief](phases/2026-12-19-phase-5-chaos-coverage.md).

### Phase 4 gates

| Gate | State | Remaining |
|---|---|---|
| 4A: inputs, exit, combat recovery, door | Partial | Foyer door probe is diagnostic only; the delayed-combat death invalidates its apparent pass as route evidence. The Temple route must be one continuous substantial spec, not a door-only case. |
| 4B: skill, inventory, timer, dialogue | Partial | Lockpick and loot diagnostics passed from patched states; timed-use protocol passed but its outcome did not, and a dialogue action proof is open. |
| 4C: graph-composed executable spec | Not started | Depends on accepted 4A/4B verbs, build-aware outcomes, and profile graph evidence. |
| 4D: continuous earned opening | Not started | Complete Temple challenges by player-legal actions; the starting equipment/progression gate makes a forced exit invalid. Reach Arroyo in one bounded New Game run after 4A–4C review. Declare/report Stimpak survival aid; no AP cheat or hidden state setup. |

Phase 5 can start after shared action/evidence tools are accepted; it does not depend on Phase 4D story-route success. Keep the second quest and wider gate inference after the opening proof.

## Cross-cutting process track

See [agent work process, architecture and telemetry](2026-12-19-agent-work-process-architecture-and-telemetry.md). It gates Phase 4 resumption:

- [x] **1. Navigation contract:** session rules, architecture map, targeted code index.
- [x] **2. Agent telemetry:** bounded filtered `listen`; viewer and durable log policies stay independent.
- [x] **3. Run guardrails:** bounded-loop controls audited and mapped. Total action and damage budgets are not enforced by the route loop; work contracts still declare them for live runs.
- [x] **4. Build-aware outcomes:** fields and consumers audited. Guard tri-state and irreversible-risk support exist; probability, retryLimit, resourceDeltas and explicit action applicability are not operational. Keep unsupported odds/effects unknown.
- [x] **5. Reusable workflow:** `.agents/skills/jookoi-infrastructure-plan-work/SKILL.md` holds portable plan-execution rules; `AGENTS.md` keeps runner-specific controls and points to the skill.
- [ ] **6. Focused proof/resumption:** blocked. Two prepared-session attempts failed before the intended normal-stop assertion; second ended in player death. Next: offline-review startup `--setup` and safe encounter under an external 120-second/10-HP budget. Phase 4 remains paused.

## Other open work

- **Probe fixture isolation and expected errors:** source correction complete; cleanup of the currently active vanilla install is tracked by paper-trail item `o65z`. CE feature scripts left in the original install run mutation checks at startup, including poison/radiation. Confirm cleanup before using this install as clean vanilla evidence. This is tooling hygiene, not a gameplay test result.
- **Level-up acceptance:** handler/policy and docs are implemented; successful spend, `ignore`, perk/random-seed, and readback proof remain open. The only found live attempt crashed in Mutants Rising setup (`op_has_trait: Trait out of range`) and produced no spec report; it is not a pass. See [level-up plan](2026-12-17-level-up.md). Queue vanilla proof for a route that actually needs it.
- **Vanilla main-quest route map:** active plan above. The next playable delivery is the continuous New Game-to-Arroyo opening through the Temple challenges. Full New Game-to-ending acceptance follows; focused sections may use compatible earned checkpoints.
- **Campaign execution modes:** keep one continuous New Game campaign run, including Temple, as the full option. Offer individual section runs only after a successful full/preceding run has produced a compatible earned checkpoint and the section has an explicit incoming-state contract. Manifest sections are planning entries until then; do not make empty-spec placeholders runnable.
- **Campaign reference workflow:** `.agents/skills/jookoi-game-route-reference/SKILL.md` defines graph/design-note/source investigation and durable reference outputs. Apply first to vanilla; Mutants Rising follows only after reviewing one continuous vanilla example.
- **Portable agent workflow:** [`docs/agent-workflow.md`](../../docs/agent-workflow.md) is the durable, game-independent guide for work cards, targeted reading, bounded live/desktop use and handoffs. `AGENTS.md`, README and relevant skills link to it.
- **Gameplay survival aid:** route policy replenishes a configured consumable and uses it below a declared HP threshold during combat and after field actions; proof records use/refill counts. The Foyer example declares Stimpak PID 40 below 50%, no AP cheat. Live behavior and room entry are not yet verified.
- **CE follow-up probes:** conditional on a specific scenario need, not a general compatibility campaign. See [retired runner plan](archived-plans/2026-12-16-in-game-test-runner.md) for historical candidates.

## Rules shared by every phase

- **Optimize for speed.** Reuse the running process/session when prior state is unlikely to change the assertion. Reset or relaunch only for a concrete contamination, startup, or proof reason.
- **Keep goals stable; let paths adapt.** Dialogue wording, option order, and coordinates are not durable route identity. Actions may disappear, reorder, or gain prerequisites. Plan toward the requested consequence and replan when possible; require a particular branch, event, or order only when the scenario says so.
- **Keep specs token-light.** Store IDs and decision-critical basics, not copied graph/path dumps or raw logs. Provide concise summaries and ID-based detail lookup when an agent needs more context.
- **Scope assertions to the scenario.** Typed events such as combat start/end and dialogue completion are valid evidence when relevant, not mandatory checkpoints in every test. Use post-transition state/effect reads for quest outcomes when available.
- **Track purpose, state origin/assistance, and outcome separately.** Declared Stimpak survival aid is allowed for gameplay combat and must be reported; no hidden healing/setup or unknown checkpoint provenance may pass as earned route proof.
- **Preserve uncertainty.** Ambiguous targets/options, incomplete graph coverage, and unavailable observations become explicit unknown/unverified results, never a guessed success.
- **Keep ownership clear.** Runner/session/evidence work belongs here; test-agent protocol belongs in the CE fork; source graph extraction belongs in the modder workspace. Share runtime primitives only where their contracts match.
- **Keep suites scoped.** Universal combat/engine matrices stay universal; mod-specific specs stay profile-scoped. Reuse shared actions/evidence, but do not require optional engine APIs to block an existing matrix that can use fixture setup and normal controls.
- **Prevent scope drift.** No framework adoption, broad refactor, full campaign solver, or unrelated cleanup without a phase-specific need and accepted gate.

## Known issues the phase briefs must resolve

Static review found separate route/session lifecycle, positional dialogue option IDs with text matching/fallback behavior, name/tile target fallbacks, a target enumeration cap, hidden sturdy combat healing, and checkpoint provenance defaults that need audit. These are reported as code findings, not live reproductions. See the requirements brief for evidence and source ownership.

## Research basis

Game-specific research informed the requirements but does not dictate implementation: [game regression without mandatory isolation](https://link.springer.com/article/10.7603/s40601-013-0010-4), [explicit action plans with separate validation](https://www.eidosmontreal.com/news/automated-game-testing/), [mechanics-based planning](https://arxiv.org/abs/2402.12393), and [goal/oracle-driven game agents](https://arxiv.org/abs/1906.00317). The Fallout 2 use cases and code decide which ideas fit.
