# Semantic live test runner roadmap

Date: 2026-12-19. Status: Phases 1–3 accepted; Phase 4 is paused pending the process-tooling plan. The Phase 4B timed-use probe is diagnostic only; no delayed blast or barrier effect is proven.

Current focus: [`agent work process, architecture and telemetry`](2026-12-19-agent-work-process-architecture-and-telemetry.md), delivery 2 (filtered live agent feed). Delivery 1 (session contract and navigation map) is complete. Resume Phase 4 only after the process plan's review gates pass.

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

## Phases

1. [Reuse a named live session and prove the operator loop](phases/2026-12-19-phase-1-session-and-operator.md)
2. [Prove one semantic dialogue consequence](phases/2026-12-19-phase-2-dialogue-outcome.md)
3. [Resolve targets and navigate from current world state](phases/2026-12-19-phase-3-dynamic-world.md)
4. [Complete one adaptable earned quest route](phases/2026-12-19-phase-4-earned-route.md)
5. [Measure bounded interactable chaos coverage](phases/2026-12-19-phase-5-chaos-coverage.md)

Review evidence before advancing. Phase 1 proved named session control, Phase 2 proved a dialogue consequence from a patched baseline, and Phase 3 proved selected navigation and rebinding. These results leave cross-map identity, action fidelity and unassisted continuity open.

Phase 4 proceeds in dependency order. Each delivery gets its own runnable example and evidence.

1. **4A** Verify inputs and assistance, exit identity, combat recovery and a single door interaction.
2. **4B** Prove the required skill, inventory, timer and dialogue actions independently.
3. **4C** Compose verified actions from the profile graph and preflight a compact executable spec.
4. **4D** Repeat the earned opening from New Game through the Temple into Arroyo.

Keep the second quest and wider gate inference after the opening proof. Phase 5 uses the shared action and evidence tools independently of story progression. See the Phase 4 brief for the exact review gates.

## Rules shared by every phase

- **Optimize for speed.** Reuse the running process/session when prior state is unlikely to change the assertion. Reset or relaunch only for a concrete contamination, startup, or proof reason.
- **Keep goals stable; let paths adapt.** Dialogue wording, option order, and coordinates are not durable route identity. Actions may disappear, reorder, or gain prerequisites. Plan toward the requested consequence and replan when possible; require a particular branch, event, or order only when the scenario says so.
- **Keep specs token-light.** Store IDs and decision-critical basics, not copied graph/path dumps or raw logs. Provide concise summaries and ID-based detail lookup when an agent needs more context.
- **Scope assertions to the scenario.** Typed events such as combat start/end and dialogue completion are valid evidence when relevant, not mandatory checkpoints in every test. Use post-transition state/effect reads for quest outcomes when available.
- **Track purpose, state origin/assistance, and outcome separately.** No hidden healing/setup or unknown checkpoint provenance may pass as earned route proof.
- **Preserve uncertainty.** Ambiguous targets/options, incomplete graph coverage, and unavailable observations become explicit unknown/unverified results, never a guessed success.
- **Keep ownership clear.** Runner/session/evidence work belongs here; test-agent protocol belongs in the CE fork; source graph extraction belongs in the modder workspace. Share runtime primitives only where their contracts match.
- **Keep suites scoped.** Universal combat/engine matrices stay universal; mod-specific specs stay profile-scoped. Reuse shared actions/evidence, but do not require optional engine APIs to block an existing matrix that can use fixture setup and normal controls.
- **Prevent scope drift.** No framework adoption, broad refactor, full campaign solver, or unrelated cleanup without a phase-specific need and accepted gate.

## Known issues the phase briefs must resolve

Static review found separate route/session lifecycle, positional dialogue option IDs with text matching/fallback behavior, name/tile target fallbacks, a target enumeration cap, hidden sturdy combat healing, and checkpoint provenance defaults that need audit. These are reported as code findings, not live reproductions. See the requirements brief for evidence and source ownership.

## Research basis

Game-specific research informed the requirements but does not dictate implementation: [game regression without mandatory isolation](https://link.springer.com/article/10.7603/s40601-013-0010-4), [explicit action plans with separate validation](https://www.eidosmontreal.com/news/automated-game-testing/), [mechanics-based planning](https://arxiv.org/abs/2402.12393), and [goal/oracle-driven game agents](https://arxiv.org/abs/1906.00317). The Fallout 2 use cases and code decide which ideas fit.
