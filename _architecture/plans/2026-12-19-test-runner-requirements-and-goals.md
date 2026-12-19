# Fallout 2 test runner requirements and goals

Date: 2026-12-19. Status: architecture input brief; not an implementation plan.

This brief defines the product needs and domain constraints for the runner. The proposed short roadmap and linked phase briefs are the planning output derived from it; this brief remains their requirements source. Do not treat requirements as proof that a capability already exists or as a mandate for one implementation.

## Purpose

Build a fast, useful live test system for Fallout 2 mods. It should prove that meaningful quest routes still work, exercise interactables broadly to find crashes and unexpected behavior, and let an AI operator quickly investigate a focused question. These workflows share live observation, action, state-reading, session control, and evidence tools, but have different goals and success criteria.

The hard problem is not issuing a small action. It is understanding how a desired game outcome can be reached through script effects, dialogue branches, map placement, progression rules, timing, navigation, and interruptions—and then executing a path without binding the test to incidental wording or coordinates.

## Three required workflows

| Workflow | Need | Result |
|---|---|---|
| **Quest regression** | Repeat a meaningful player-like quest route and detect when a branch, gate, transition, or completion condition breaks. | A route that checks semantic state changes and final quest outcomes. It remains valid when dialogue text, option order, or map placement changes but the relevant game behavior is unchanged. |
| **Interactable chaos/stress** | Exercise eligible interactables and their available actions to find crashes, hangs, script/engine errors, broken behavior, and unexpected state changes. | A bounded coverage report by target/action pair, separating expected success, expected refusal, unexplained behavior, failures, and items not attempted. |
| **AI-led one-off investigation and authoring** | Give an agent enough context and usable tools to inspect a live game, set up a focused question, act, read back the result, and explain it without first building a permanent spec. | A short evidence-backed answer. The same tools and context should help author quest routes and chaos cases; an experiment is promoted only when worth preserving. |

## Domain model and core architecture requirements

The system should connect a semantic model of the mod to a live player-like executor. The broad lifecycle is:

**Choose a desired state/effect and starting constraints → find candidate procedures/actions that produce it → resolve guards and recursively plan required dialogue, target, map, resource, and timing steps → observe the current game and resolve semantic targets/options to live controls → execute one legal action and handle interruptions → observe post-transition state → verify expected effects and forbidden outcomes → continue/replan or report the result with evidence.**

The architect should map these building blocks and their contracts in the change plan:

1. **Mod and engine knowledge extraction.** Consume the modder graph and relevant mod/engine data. Index scripts, procedures, calls, guards, effects, globals/map variables, dialogue choices and handler procedures, map/script placements, object/prototype identities, exits, timers, and action capabilities. Keep evidence, coverage, ambiguities, and unknowns attached to model data.
2. **Semantic state and action model.** Represent quest facts and other consequential state as predicates or state variables. Represent actions by their trigger, preconditions, possible outcomes/effects, location/target requirements, costs, and evidence. Keep user-facing message strings as helpful diagnostics; they are not the primary identity of a behavior or the main regression oracle.
3. **Goal-driven path reasoning.** Start from the requested state/effect, search backward through possible producers, then resolve the guards and prerequisites needed to reach one. Keep candidate paths inspectable, with evidence, assumptions, competing choices, costs, and unresolved gaps. Do not present a graph candidate as a proven live route.
4. **Automatic semantic dialogue resolution.** When a planned action opens dialogue, inspect the current options and select the option whose stable handler/procedure/effect advances the requested goal and whose guard is currently satisfied. Re-evaluate the menu after each response. Do not use fixed option numbers or text matching as durable route identity. If the live protocol cannot map an option to a handler or stable option ID, represent that as a specific capability gap; do not silently fall back to option 1 and call it semantic execution.
5. **Dynamic target resolution and navigation.** Bind a planned target to a live object using stable script/prototype/role identity plus current map/context and instance disambiguation. Resolve current reachability and navigate using current exits, doors, path queries, and world-map transitions. Tiles and screen points may be runtime navigation data, but should not be durable test identity. Re-resolve when map geometry or actor placement changes. For spatial triggers, model the trigger region and the map-layout dependency explicitly.
6. **Progression and interruption reasoning.** Reusable utilities must account for the game rules that constrain valid progression: stats, skills, perks and level-ups; required items, currency, equipment, companions or faction state; locked doors and local/map transitions; time-of-day gates; elapsed-time and delayed events; world-map travel; random encounters; combat readiness; and any retry/lockout behavior. Tests should state applicable policies and budgets, not hand-author every incidental response or attack.
7. **Live executor and session runtime.** Observe relevant game state, choose the next planned action, issue it through the test-agent/player-action interface, wait for a meaningful state/event transition, refresh observations, and replan on refusal or unplanned interruption. Keep game-process lifetime separate from in-game route state and proof status.
8. **Outcome oracle and proof ledger.** Capture relevant state before an action and verify its expected effects after the game settles, including delayed or map-transition effects where needed. Verify quest variables, procedure/event consequences, inventory, map/actor state, timers, and final goals. Check forbidden outcomes and distinguish success, valid refusal, alternate outcome, timeout/stall, crash, interruption, and unknown. Dialogue text, screenshots, and logs support diagnosis; semantic state/effect evidence is primary when available.
9. **Chaos target/action coverage.** Enumerate eligible target/action pairs with stable identities, budgets, exclusions, and expected outcomes where known. Preserve distinct same-named actors/objects. A click completing is not proof of correct implementation. Exploratory unknown outcomes should be captured for triage and possible regression promotion.
10. **AI/operator surface and evidence.** Provide current live context, concise references, and composable commands for observe, setup, act, state readback, and report inspection. An agent should be able to run a temporary focused probe and understand whether it was earned, assisted, patched, or exploratory. Avoid creating a parallel AI-only framework when the same capability can support authored tests.

## Flexible routes and scenario-scoped assertions

A regression contract must distinguish the behavior that must remain true from the path currently used to achieve it. The contract may assert typed live events (for example, combat started/ended or a dialogue completed) and current state when those observations matter to the scenario. These are valid assertions, but none is a universal required event for every route.

For quest completion, the required goal and forbidden outcomes are stable; intermediate steps may be optional, alternative, reordered, or removed as game logic changes. Require a particular branch or method only when the scenario intends to protect that branch or method. Otherwise, if a former action disappears, search for another path to the same goal. If a new item, skill, time window, or other guard appears, incorporate it into preconditions and route search. Do not fail solely because a recorded action list changed; fail when the stated goal or constraints can no longer be met, a required behavior/effect is absent, or the live outcome violates the oracle. Preserve the old and new candidate paths and explain the difference.

Represent route constraints as predicates and dependencies rather than an inflexible sequence wherever possible:

- **Must hold:** final quest/effect predicates, required branch/method predicates, required typed events, and forbidden outcomes.
- **May vary:** actions and dialogue route used to achieve the goal, unless explicitly required; actions may be omitted, added, or reordered when dependencies permit.
- **Must be planned:** new guards and prerequisites such as item possession, skill/stat thresholds, time-of-day, timer state, map access, or combat readiness.
- **Must be surfaced:** no viable path, missing model evidence, or ambiguous semantics; the planner must not invent a successful route.

For tests whose purpose is to verify a particular sequence or mechanic, declare those intermediate assertions and ordering dependencies explicitly. For end-to-end quest completion, assert desired consequences and only the path constraints needed to express the scenario's intent.

## Waypoint-first planning and compact specs

Default route specs should describe meaningful anchors and constraints, not every low-level game action. An author may specify a known start, one or more semantic waypoints/checkpoints, and a final goal; the planner should determine the actions and dialogue/map steps between them from the current model and live state. Allow alternate legal paths and newly discovered prerequisites unless the spec rules them out. Exact action sequences, fixed ordering, or required events are opt-in for tests that intentionally verify those details.

Generated and hand-authored spec files should be small enough for an AI agent to understand at a glance. Prefer stable semantic IDs and only the basic start/goal/waypoint, required/forbidden constraints, and exceptional policies. Do not inline the whole dependency graph, every candidate path, dialogue text, repeated object details, or raw telemetry. Store rich model/evidence externally and provide fast ID-based inspection tools that return concise summaries first and let an agent fetch a specific goal, producer, procedure, option mapping, target, prerequisite, path explanation, or evidence excerpt when needed. Report stale IDs or graph-version mismatches clearly.

Keep compactness from hiding decision-critical information: a spec must still state its intended outcome, starting assumptions, whether it is earned or uses setup, any required branch/method, and relevant time/resource/interruption policy. The planner/reporting tools supply the detailed explanation on demand.

## Speed, process lifetime, and state policy

Throughput matters more than maximum isolation when prior state is unlikely to change the result. Reuse a live process/session for repeated function, protocol, and interaction checks when that is valid. Do not launch a clean game or disposable install by default just to imitate another testing domain.

Use the lightest state setup that supports the claim:

- Continue in the current state when prior actions cannot plausibly affect the assertion.
- Use a targeted reset/setup when one known state variable would otherwise contaminate the check.
- Use a checkpoint or earned starting route when the question depends on a progression state or continuity.
- Start a fresh process/run only when startup/configuration behavior, demonstrated contamination, or the proof contract requires it.

Require a reason for expensive relaunch/reset behavior. Record meaningful state transitions and state provenance. Process reuse is a performance choice; it does not make a patched or assisted result earned. Conversely, reusing a process does not invalidate a result if the relevant state and evidence are sound.

## Proof and result labeling

Do not compress several independent questions into one `patched`/`unpatched` flag. Reports should distinguish:

- **Purpose:** quest regression, chaos/stress, one-off investigation, or engine/protocol check.
- **State origin and assistance:** continuous state, known checkpoint, new game, targeted setup, patched fixture, assisted gameplay, or unknown provenance; identify any state mutations and automated assistance across the whole run.
- **Observed outcome:** passed the stated semantic oracle, failed, refused as expected, alternate branch, stalled/timed out, crashed, interrupted/taken over, or unverified.

An earned quest route requires a known appropriate starting state, player-legal actions, no hidden state mutation/assistance, evidence that the desired branch and completion occurred during this run, and a check that the goal was not already complete at the start. Unknown checkpoint provenance is unverified. A chaos result makes claims only for its reported coverage set. An ad hoc probe is useful evidence but does not automatically become regression coverage.

## Architecture and ownership boundaries

- This repository owns the runner, scenario/harness APIs, live session and operator tooling, route execution/planning code, evidence, and runner docs.
- The CE fork owns test-agent protocol and engine implementation/capabilities.
- The modder workspace owns the source dependency graph and modding references consumed by this runner.
- Keep the graph/index producer and its copy distinct: fixes to upstream graph generation belong in the modder workspace, while runner-specific interpretation belongs here.
- Keep low-level engine compatibility probes distinct in purpose from quest routes and interactable coverage, while sharing transport/observation primitives where their contracts match.
- Keep mod-specific route data and campaign evidence local unless the owner explicitly chooses to publish a generic example.

The future change plan should map the current implementation onto these building blocks, identify contract gaps, assign each gap to the owning repository, and stage only the work needed for the three workflows. Do not assume every building block needs a new module; first establish whether the current modules already fulfill its contract.

## Non-goals and guardrails

- Do not adopt a web/browser test architecture or framework by analogy.
- Do not make displayed dialogue text, option order, screen coordinates, exact tiles, or map layout the durable oracle when semantic state and stable identities are available.
- Do not require per-test process isolation or cleanup without a demonstrated state-contamination reason.
- Do not conflate exploratory coverage with quest completion.
- Do not force every one-off investigation into a permanent spec.
- Do not let an autonomous planner hide uncertainty, mutate state while claiming earned progress, or retry every failure indiscriminately.
- Do not expand the plan into unrelated viewer, engine parity, campaign, or repository cleanup work unless it directly enables one of the three workflows.

## Existing implementation evidence and known gaps

Static repository review found the following current foundation. These are file-based observations, not live verification:

- `tools/route/adapter.ts`, `objectives.ts`, `predicate.ts`, `search.ts`, and `schema.ts` already model parts of procedure effects, guards, goal producers, dialogue paths, and candidate routes.
- `tools/route/loop.ts`, `ce-control.ts`, `proof.ts`, `trace.ts`, `checkpoints.ts`, `survival.ts`, and `auto.ts` already cover portions of live observation, state reads, execution, proof, timers, checkpoint dependencies, readiness, and route replay.
- `tools/f2.ts`, `driver.ts`, `play.ts`, `fixture.ts`, `harness.ts`, `expect.ts`, `sweep.ts`, `crawl.ts`, and `f2-viewer.py` supply session control, player/fixture actions, one-off controls, sweeps, and evidence surfaces.
- `tools/route/ce-control.ts` currently matches planned live dialogue choices using text and falls back to option 1; the live target resolver can fall back to a name or `tile:<n>`. These are concrete candidates for semantic-resolution work.
- `tools/spec.ts` and `tools/play.ts` currently default some combat handling to sturdy mode, which heals through setup. `tools/route/proof.ts` disables sturdy mode for planned fights but enables it for interruption fights. `tools/f2.ts` checkpoint loading can treat missing provenance as unpatched. Earned-route proof must audit the complete path, not just explicit fixture calls.
- `tools/sweep.ts` may skip distinct critters with identical names. Chaos coverage should use stable object identity and report unattempted pairs.
- `_architecture/items.yaml` includes `m2m8` (same-game continuous verification), `ikl3` (level-up behavior), and `gq7q` (consolidation). Reconcile only these relevant work items and directly conflicting documentation; do not make unrelated backlog cleanup a prerequisite.

## Research notes (inspiration, not authority)

- Ostrowski and Aroudj, [Automated Regression Testing within Video Game Development](https://link.springer.com/article/10.7603/s40601-013-0010-4): a game-specific regression model explicitly explores operation without test isolation and combines game-side instrumentation with test control/evaluation. This supports evaluating fast shared-session runs on their merits, not applying isolation as a blanket rule.
- Eidos-Montréal, [Automated Game Testing](https://www.eidosmontreal.com/news/automated-game-testing/): describes explicit plans, actor/action nodes, conditional response rules, and validation callbacks. Its useful principle here is separating what behavior is validated from the exact sequence used to reach it, while recognizing that coordinate-based recorded plans are brittle.
- Balyo et al., [On Automating Video Game Regression Testing by Planning and Learning](https://arxiv.org/abs/2402.12393): uses observed game logs and action models to generate goal-directed test paths; relevant to mapping effects, preconditions, and path planning, not a prescription to adopt PDDL.
- Ariyurek et al., [Automated Video Game Testing Using Synthetic and Human-Like Agents](https://arxiv.org/abs/1906.00317): distinguishes test goals, generated action sequences, graph coverage, and explicit oracles; useful for the chaos workflow and promoting discovered routes into tests.
- Politowski et al., [A Survey of Video Game Testing](https://arxiv.org/abs/2103.06431): emphasizes the uneven state of automation and cautions that methods may not generalize across game types. Treat all outside patterns as hypotheses to test against this repo's Fallout 2 use cases.

## Handoff record

This brief was handed to a high-reasoning architecture reviewer, who inspected the current repository and provisional drafts and returned the staged proposal in [`2026-12-19-semantic-live-test-runner-implementation-plan.md`](2026-12-19-semantic-live-test-runner-implementation-plan.md). The proposal is split into the short roadmap and five phase briefs under `phases/`. It:

1. Maps requirements to the existing code and identifies true gaps versus already-built capabilities.
2. Shows the architecture and lifecycle of planning a semantic quest goal, resolving dialogue/action paths, navigating dynamic maps, handling progression/timing/interruption constraints, executing live actions, and proving consequences.
3. Separates quest regression, chaos/stress, and AI-led one-off investigation while identifying their shared primitives.
4. Prioritizes speed and same-session reuse where sound, and explains exactly where state provenance or a reset is required.
5. Stages work behind narrow phase gates with acceptance criteria, owners, dependencies, and explicit deferrals; do not turn all requirements into one large build phase.
6. Calls out protocol/data gaps that belong to the CE fork or modder workspace rather than assigning them to this repo.
7. Uses semantic state/effects as test goals and oracles; keeps route assertions scenario-scoped; allows obsolete steps to disappear, independent steps to reorder, and new guards to add prerequisites while preserving explicitly required branches/events; avoids durable dependence on dialogue wording, option order, pixel coordinates, or fixed map positions.
8. Does not propose implementation patches or edit files. Clearly identify uncertain assumptions and ask only questions that cannot be resolved from the repository or this brief.
