# Automated route discovery and replay

Status: done.

2026-12-17 · Proposed plan · No implementation in this change

**Target outcome.** Give the runner a dependency graph, a read-only mod folder and a CE run profile. It discovers possible objectives, searches from a new game or an earned checkpoint, plays the best supported route, verifies consequences, repairs the route after surprises and saves a replayable walkthrough. A requested ending, character, play style or time budget narrows the search. No ordered list of intermediate goals should be required.

For unattended regression, prioritize a verified finish within budget. For exploration, prefer an untested branch that can be reached from a compatible save. Keep separate results for each outcome and character. An ending trigger, a journal completion and a particular narrative outcome can differ. If the intended outcome is ambiguous, present ranked candidates with their evidence and let policy select one or explore several. Preserve that selection in the report.

All work below is proposed. Deliver one phase at a time, show its pass check and wait for owner review. Paths are relative to the parent workspace. Runner references below use `R = jookoi-fallout2-testrunner`. Engine work belongs in `jookoi-fallout2-ce-forked` on `test-agent`. Keep graphs, mod text, routes, saves, observations and reports outside the repository. Use synthetic fixtures for public checks.

## Where to start

| Existing component | Reuse | Change |
| --- | --- | --- |
| Dependency scanner in `R/.agents/skills/jookoi-fallout2-modder` | Nodes, relations, evidence, coverage notices, quest tracking, map attachments and compiled procedure traces | Normalize once. Index producers of *values*, triggers and blockers. Preserve which facts the scan cannot establish. |
| `R/tools/plan.ts` | Ordered goal format, dialogue path reconstruction and spec output as a compatibility path | Search across actions and states. Its current procedure-only search chooses one speaker at a time and updates only the requested global. It can miss changes along the way and on exit. |
| `R/tools/watch.ts` | Temporary compilation, debounce, CE launch and run-copy checks | Watch the model and execution dependencies. The current roots come from talk steps, so a no-dialogue route cannot be watched. Compiled staging also starts from talk steps. |
| `R/USAGE.md` and `R/SPEC-GUIDE.md` | Play specs, pre-step recovery, named milestones, failure reports, digests and evidence rules | Add a controller that observes and repairs one section at a time. Make every successful action exportable as a stable spec step with its proof. |

Three correctness fixes should land early.

1. The planner substitutes zero for `local_var(N)`, `map_var(N)` and `script_variable[N]`, even on a resumed game. It seeds defaults for globals and intelligence without establishing the checkpoint state. This can both invent and hide routes.
2. The evaluator also executes transformed strings, and unknown conditions on effects or conversation exits can escape the notes. Replace that logic with a parser and explicit uncertainty. Treat intelligence limits as guards against Intelligence adjusted by Smooth Talker rank, including negative upper bounds.
3. The partial `quest:` implementation looks for an exact write of the parsed number. Retain the actual comparison, including strict inequalities and writes that pass a threshold.

The scanner can show a candidate connection even when a procedure never runs. The current export groups reads and writes by script, caps some edge evidence, and separates calls, replies, options and effects. Their cross-list execution order can be lost. Truncated expressions, early returns, loops, dynamic arguments, timers and other scripts can change the result. Source-only name matches and a map's script list give limited evidence about live targets. Map and local variable lifetimes, encounter behavior and object placement need further extraction or observation. Make coverage visible per decision.

## Build a model independent of the graph format

Use an adapter for each input shape. The first consumes `nodes`, `edges` and optional coverage metadata, including `props.procedures` where present. Accept a sparse graph. Validate unique IDs, references and schema support before indexing. Index whatever is available, mark gaps and enrich from the mod and CE. Resolve aliases, script indices, languages, overlays and resources against the selected installation. Record ambiguous bindings instead of picking the largest list or first message file. Preserve the original IDs as references. New scanners can emit the same internal records directly.

1. **Find candidate goals.** Index completion predicates, successful end triggers, acknowledgements, state transitions and their failure counterparts. Group equivalent outcomes, keep competing outcomes distinct and record the observable condition that would settle each. Rank explicit requested predicates first, then supported terminal effects and tracked milestones. Use labels and messages for search and interpretation. A mention, a shared location, an outgoing call or a read is a lead. Promote it to a requirement only with a guard, a physical access condition or observed causal evidence.
2. **Derive actions.** Start at player or world triggers such as interaction, dialogue entry, movement, map entry, item use, time, combat result or a scheduled callback. Trace reachable branches to effects. Model automatic dispatches as consequences of the triggering state. Never give the player an arbitrary procedure-call action. Summarize a dialogue segment only when intermediate choices, side effects, guards and exits can be replayed. Keep uncertain order explicit.
   Respect event order. Check gates before map entry, distinguish first visits, and allow map updates after dialogue or combat. Trace item use on a target through both scripts, including overrides and any item consumption. Match the actor on spatial triggers. Use one-based script list numbers for interaction and decode packed zero-based object references at the adapter boundary.
3. **Enrich selectively.** For high-value gaps, extend compiled extraction with basic blocks, branch offsets, returns, call sites, ordered writes and unresolved operands. Read maps, exits, elevations, placements, prototypes, entrances, inventory and travel data where available. Prioritize facts needed on the current frontier. Make scanner changes in `jookoi-fallout2-modder` and recopy per `R/AGENTS.md`. A separate runner adapter can ship first.

### Small versioned records

Use JSON with a schema version and stable IDs. Keep records addressable by ID so an explanation can point to evidence without copying its contents.

| Record | Minimum fields |
| --- | --- |
| Goal | ID, predicate, when to verify, forbidden outcomes, policy and evidence IDs |
| Fact | Scoped key, typed value or interval, known/unknown, origin, observed revision, validity and evidence IDs |
| Action | ID, verb, target selector, trigger, precondition, outcomes, estimated costs, retry limits, proof request, dependencies |
| Outcome | Guard, ordered changes, resource deltas, elapsed time, success/refusal/failure/terminal class, optional probability with source |
| Evidence | Source kind, build and resource hashes, graph pointer or script/procedure/offset, or session/step/action and readback revision |
| Candidate | Goal, start fingerprint, sections, ordered actions with expected outcomes, score components, alternatives, assumptions and unresolved facts |
| Result | Candidate and section IDs, status, last verified revision, proof references, divergence, repair history, remaining budget and stop reason |

Scope facts to the correct owner and lifetime. Distinguish global, map instance, object-local, script instance and call-frame slots. Also track the player, party, current map/elevation/tile, visited and discoverable locations, reachable exits, mode, time, pending events, affiliations, hostility, inventory by owner and quantity, equipment, quest flags and irreversible choices. Bind live handles to stable selectors again after load.

Map variables can survive a revisit on a saved map. Local slots belong to a script instance on that map. Program variables are lost on unload or game load. Timers can survive a save and fire on a target object's script. Retire facts when an owner disappears or a scope expires. Re-read affected facts after timers, map transitions and loading.

Use an expression tree with `all`, `any`, `not`, typed comparisons, arithmetic, bit tests and an opaque node that retains the original expression and reason. Each scanner `when` list is conjunctive. Preserve nesting within it. Keep guards on calls, options, effects and automatic outcomes. Use only supported engine semantics. Evaluate to true, false or unknown. False decides an AND, true decides an OR, and negating unknown yields unknown. Missing values never imply zero or absence. An effect with an unresolved guard creates alternatives or invalidates affected facts until observed.

Record each prerequisite as required, optional lead, possible blocker or unresolved. Link it to the exact guard or observation and the steps relying on it. If two sources conflict, retain both claims. For the present revision prefer a validated live read, invalidate the affected prediction and schedule a check before generalizing the observation.

**Synthetic example.** An exit requires `all(at(A), any(pass >= 1, skill >= 60), not(locked))`. The pass branch consumes one pass. A failed skill check can set `locked`. A conversation that merely names the destination is optional. A later action that also consumes a pass may make the shorter route infeasible. An object-local slot that controls the lock starts unknown. Query it or inspect the exit before committing. Prove arrival by reading back location and the branch consequence separately. Bind every identifier through data.

## Search for a route

**Work backward from the goal.** Index producers by changed fact and effect, consumers by guard, and threats by possible deletion, overwrite or lockout. Match assignments, increments and ranges against the requested comparison. Follow all necessary inputs for an AND and preserve alternatives for an OR. Include access, trigger, resource suppliers, ways to keep negative guards true and competing destructive effects. Share subgoals by ID, condense dependency cycles and flag cycles with no known entry. Keep open questions for missing producers. Never discard an entire branch merely because its entry is absent from the scan.

**Check forward from the actual start.** Seed a new game with declared defaults as predictions until the first live snapshot. For a checkpoint use its observed state and lineage. Propagate possible effects to a fixed point to prioritize the backward slice, separating supported facts from possibilities that require unknowns. A relaxed reachability pass may combine mutually exclusive histories. Use it for ordering. Bound numeric propagation with goal and guard thresholds so a repeatable gain cannot prevent convergence. Require a consistent state-by-state simulation before proposing execution. When the frontier stalls, widen to missing travel, preparation or discovery actions, inspect the relevant script or ask CE for observations.

**Search states without listing paths.** Begin with bounded best-first search over the slice. Keep a priority queue, predecessor links, a cache of evaluated predicates and a visited table keyed by all facts relevant to future guards, costs and proof, including consumed resources, time, irreversible flags, pending effects and outstanding assumptions. Revisit a procedure if its input state changed. Reopen states when cheaper or better-supported histories arrive. Apply dominance only under equivalent future conditions and proven monotonicity. Extra items can themselves block a route.

Reject forbidden outcomes, confirmed false guards and impossible budgets. Keep assumptions on speculative candidates. An unknown critical guard demands a read or a probe before the runner asserts that a step is feasible. Prioritize routes by unresolved critical conditions, irreversible risk, readiness shortfall, then expected play and replay cost. Include travel, waits, dialogue, combat, consumption and expected retries where estimable. Make trade-offs configurable and report the components. Use remaining relaxed subgoal cost as a heuristic, with stable IDs for ties. Keep a small number of alternatives with distinct decisive actions, such as a different entry or supplier.

Bound expansions, frontier size, wall time, observations and attempts. Return a verified prefix, best candidates, remaining blockers, pruning counts and exact stop reason on exhaustion. A bounded search cannot certify global impossibility or optimality.

**Choose probes by impact.** First query the live values most likely to decide among routes. Next use read-only inspection or a reversible player action from a compatible checkpoint in a separate run copy. For a hazardous unknown, prefer an alternative or save before the fork. Never assume a desired random result. Model refusal, partial success, consumed resources, changing odds, permanent failure and death separately. Retry only when repeatability and remaining costs permit. After a deterministic refusal require a relevant change. Cache discoveries by build, action and relevant state, preserving contrary observations.

## Estimate survival and progression

Derive hard requirements from actual checks. Estimate everything else from the selected build and difficulty, current and reachable XP, level thresholds, skill points and perks, effective stats, equipment, resistances, HP/AP, party, ammunition, healing, money, rest, travel time, encounter exposure and known opponent capabilities. Distinguish guaranteed rewards from mutually exclusive or random gains. Track when each becomes available. Compare low and high resource balances at each risky section against explicit reserves and deadlines.

Start with conservative ranges and missing-input flags. Use observed comparable attempts to refine damage, consumption, elapsed time and failure frequency. Report the sample count, build, conditions and uncertainty. Avoid invented win percentages or independent-roll assumptions. If a section falls short, search for resupply, recovery, equipment, training, safer travel, a different dialogue check or a different build from a new start. Charge the detour and recompute downstream readiness. Only an observed encounter establishes survival on that run.

## Close the loop in the CE fork

### Current test-agent inventory

Based on `jookoi-fallout2-ce-forked/docs/PROTOCOL.md` and `docs/FORK_FEATURES.md` in the same fork. These are documented capabilities. Probe the actual binary before planning around them.

| Facility | Available interface |
| --- | --- |
| Windows background or hidden mode | `--test-agent` uses local JSON lines. `loaded`, `speed`, `slot` and `screenshot` control the session. The runner manages saves and loads. |
| Input and navigation | `key`, `mouse`, `click`, `observe` on local or world map, `point`, `toward`, `center`. Runner verbs such as talk and travel compose these. |
| Telemetry | Heartbeat, screen, action completion, dialogue, monitor, floats, popups, issues, crashes, script dispatch and errors, hooks, global writes, doors, combat, attacks and fleeing |
| Protocol v2 reads | Request `hello` after the initial protocol 1 greeting. Negotiate `get_gvar`, current-map `get_mvar`, `get_stat`, `get_skill`, `get_perk` and `get_traits`. Missing or invalid responses leave the value unknown. |
| Diagnostic controls | `teleport`, `eval`, v2 `set_gvar`, `set_mvar`, `set_stat`, `set_traits`, `seed_rng` and deliberate `crash`. Exclude these from ordinary route execution. |

### Proposed additions

Build on v2 capability negotiation. Keep old commands compatible, account for the 4095-byte inbound limit and fixed field order, and page large requests. Add request IDs and structured errors. Preserve localized text with UTF-8. Existing text telemetry can drop non-ASCII bytes. Prefer option IDs over truncated text matching. Prioritize these facilities by the first failed proof they unlock.

1. **Snapshot and diff** with `read_state` and `state_delta`. Return a coherent revision at a safe engine boundary, with selective reads of scoped variables, entities, inventory, stats, quests, world-map knowledge, time, pending events and interaction mode. Distinguish absent, inaccessible, stale and unsupported. Report object identity, map generation and save lineage. Never initialize an unloaded map merely to observe it.
2. **Trace and discover** with `trace_branch`, `list_actions` and `path_query`. Correlate requests with action IDs, dispatch, script instance, procedure, branch offset, guard operands and results, writes, inventory transfers and delayed callbacks. List live options with stable IDs, valid targets, path costs, entrances, exits, blockers and combat choices. Scope tracing to the active question and record dropped events. Capture chance checks passively. Observation must preserve RNG and game time behavior.
3. **Act through normal game rules** with `perform_action`. Extend the runner and CE agent with target-bound movement, travel, dialogue, item transfer, barter, skills, rest, leveling, party management and combat actions as each slice needs them. Use the same validation, costs and consequences as player input. Resolve a target uniquely before acting. Stop on stale revisions and ambiguous choices. Keep setup, warps, direct writes, forced rolls and automatic healing in isolated runs. Explicitly disable the documented sturdy combat assistance for walkthroughs.

For each action compare the fresh pre-state, expected outcome and observed post-state. Wait for the relevant transition or bounded stabilization point. Distinguish an accepted command, movement, refusal, interruption and confirmed consequence. An opened container needs a separate inventory delta to prove transfer. A variable write may be overwritten on dialogue exit. Recheck durable goals after transitions. For an ending that unloads the world, capture the final predicate immediately before teardown and the matching terminal transition. Heartbeat and ambient dispatch provide no action proof.

On divergence, record the first differing fact, update the model and replan the remaining suffix from observed state. Invalidate affected cached decisions. Try an alternate section or roll back to the last compatible fork when necessary. Cap repair loops and detect repeated state/action/failure triples. Emit the smallest reproduction plus digest and proof references for unresolved engine or content failures. A successful exploration becomes a candidate regression spec. Replay from the declared start with normal actions and fresh evidence before marking it reproducible.

## Checkpoints, sections and reruns

Cut at safe, stable states after a major unlock, before an irreversible choice, or where replay cost becomes high. Avoid saving mid-dialogue or during a forced transition. Share a verified prefix between branches. Give each section an entry predicate, required resources, permitted actions, exit proof, recovery checkpoint and dependency list.

Extend the existing milestone manifest (spec and step, mod fingerprint, engine size and inherited `patched`) with parent and save hashes, engine binary hash, protocol capabilities, effective resource and configuration hashes, character/build, selected outcomes, assisted actions, RNG policy, observed facts, timers and proof references. Revalidate on load. A matching name or town is insufficient. A changed global layout can require a new game. A save can retain a visited map even after its source changes.

Select the latest compatible unassisted ancestor satisfying the section entry checks. On a missing or unverifiable manifest, stale input, wrong branch or failed readback, regenerate from an earlier compatible ancestor or new game. Keep isolated and assisted ancestry separate.

For watched runs, collect dependencies from all selected actions and their proofs, including non-dialogue triggers, headers, message files, map and prototype data, lists, configuration and source builds. Track the wider search inputs for ranking changes. Invalidate conservatively on additions, deletions or uncertain resolution. Stage only validated fresh outputs in a dedicated run copy, verify hashes and rebuild affected sections. Leave the input mod unchanged.

## Proposed interface and review budget

Commands below are design examples from inside `R`. A single `auto` command should eventually compose the stages. Keep the existing ordered planner available during migration.

```text
node tools/route.ts index --graph GRAPH --mod MOD --work WORK
node tools/route.ts goals --work WORK --limit 10
node tools/route.ts search --work WORK --request REQUEST --top 3
node tools/route.ts explain --work WORK --candidate ID --section ID --tokens 1200
node tools/route.ts auto --graph GRAPH --mod MOD --profile PROFILE --work WORK --request REQUEST
node tools/route.ts replay --work WORK --candidate ID --profile PROFILE
```

Use versioned JSON schemas in `R/tools/route/` for the request, normalized records, candidate, proof and result. Share validation between CLI and tests. Here is a synthetic request.

```json
{
  "version": 1,
  "start": { "checkpoint": "fork-a" },
  "goal": { "all": [
    { "gte": ["global:17", 3] },
    { "not": { "eq": ["global:29", 1] } }
  ] },
  "policy": { "mode": "walkthrough", "prefer": "low-risk" },
  "limits": { "expansions": 20000, "seconds": 900, "attemptsPerAction": 2 }
}
```

An omitted request means a new game, automatic goal ranking and documented finite defaults. Record the selected profile, effective request and all cutoffs. The workspace holds a reusable index, goal catalog, candidate records, section specs, manifests and proof ledger. Offline search needs no running game. Label speculative plans distinctly from live results. Return machine-readable outcomes such as `candidate`, `needs-observation`, `blocked`, `budget-exhausted`, `verified-once`, `replayed` or `failed`.

Keep graph traversal, evaluation, scoring and routine repair in code. The default human or model dossier should fit about 1,200 tokens. Show goal and start, ranked alternatives with decisive differences, current section, changed facts, critical unknowns, readiness margin, last divergence and next executable action. Include compact evidence IDs. Collapse repeated facts and show omitted counts. Expand one guard, action or dependency chain on request. Count tokens with the configured tokenizer or label a conservative character estimate. Preserve critical caveats even when paging is required. Start post-run review with `digest.txt` and the failed step's proof. Keep full graph text, raw sessions and screenshots out of routine prompts.

## Delivery order and pass checks

Keep `R/tools/route.ts` as a thin command adapter. Separate import, state evaluation, search, CE control, proof and rendering under `R/tools/route/`. Add modules only with their first working slice. Each row is a separately reviewable deliverable. Use two unrelated synthetic graphs with different IDs and file layouts. Later live checks run in disposable CE copies, with only the test harness and synthetic assertions checked in.

| Phase | Deliverable | Pass check |
| --- | --- | --- |
| 1 | Offline adapter, scoped predicates, objective index and explanations | Discover a terminal effect and a tracked threshold on both graphs. A write above the threshold qualifies. Unknown locals stay unknown, absent inputs are reported and ambiguous labels never merge owners. |
| 2 | Backward slice, forward reachability and bounded search | From a start and goal alone, find two distinct feasible alternatives, reject a consumed-item conflict and a known lockout, and terminate on a cyclic graph under budget. Explain the missing producer on a sparse graph. |
| 3 | First live loop using existing CE capabilities | Choose and execute one dialogue route from a new game. Resolve a guard through a negotiated read. Detect a write reverted on exit, repair the route and replay the successful choice without setup. |
| 4 | Targeted scanner enrichment and CE state/trace extensions | Match a live branch to its compiled offset, distinguish two instances of one script, observe a delayed effect across save/load and report a dropped or unsupported observation as unknown. Compare traced and untraced control runs. |
| 5 | Navigation, inventory and action execution | Discover and traverse an exit, earn an item and prove its transfer or consumption at a gate. Recover from an interrupted interaction without repeating a confirmed action. Export and replay a section with no dialogue. |
| 6 | Checkpoint compatibility, section repair and watched runs | Reuse a compatible prefix across two branches. Reject a patched ancestor and stale visited map. A non-dialogue dependency change rebuilds the affected section. A failed compilation cannot reuse old output. |
| 7 | Survival, progression and bounded chance handling | Discover a preparation detour, recalculate its cost, survive an unassisted fight and verify the requested result. A permanent failed check stops retries. Missing estimates remain visible. |
| 8 | Unattended end-to-end regression | From a graph, mod and profile, discover a finish, execute, verify, then replay from a clean start. Repeat on a second independent input without route-specific code. Report time, expansions, probes, repairs, checkpoint reuse, replay success and dossier size. |

Update `R/USAGE.md` alongside runner or agent changes, the fork's protocol and feature registry alongside engine changes, and `R/SPEC-GUIDE.md` when proof rules change. Keep agent additions inert outside test mode.

**Validation boundary.** Humans define what counts as a desired outcome when the available evidence leaves conflicting interpretations. Live CE runs establish physical access, timing, dialogue availability, costs, survival and the actual ending for a particular build. Repeated trials measure reliability under stated conditions. Preserve failed attempts in that denominator. A successful replay establishes one working route. It cannot establish complete coverage, unique necessity of every step, equivalence with another engine or the absence of other endings.
