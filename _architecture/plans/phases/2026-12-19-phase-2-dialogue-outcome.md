# Phase 2 — Prove one semantic dialogue consequence

Roadmap: [`semantic live test runner roadmap`](../2026-12-19-semantic-live-test-runner-implementation-plan.md). Requirements: [goals brief](../2026-12-19-test-runner-requirements-and-goals.md).

Foundation dependency: [make the dependency graph the semantic source](../2026-12-19-dependency-graph-semantic-source.md). The user requires live acceptance on vanilla Fallout 2 and library input support for both vanilla and mods.

**Purpose:** establish a vertical slice from a requested quest-state effect through automatic branch selection to live post-transition proof.

## Current footing and gap

The dependency graph builder already models procedures, guards, effects, dialogue option handlers, and message edges. Route adaptation currently scans loose files again, and the graph export omits exact option-to-message call-site data. The live CE API currently reports option IDs by menu position; route execution matches text and can fall back to option 1. The executor therefore lacks a profile-bound graph input, reliable live menu-scoped handler binding, and a live unsatisfied baseline for goal proof. Resolve these under the linked foundation plan before claiming the dialogue gate.

## Work

- Choose one small guarded dialogue path whose intended effect can be read back reliably.
- Use a compact spec containing goal ID, start assumptions, required/forbidden constraints, and optional semantic waypoints. Do not copy the full dialogue graph or message text into the spec.
- Trace from goal producer to procedure, option chain, guards, and effect. Provide an ID-based explain/fetch path for agents to inspect this detail as needed.
- Determine which live CE fields identify the dialogue speaker/script and current option-to-handler relation.
- If needed, specify a minimal CE addition: menu-scoped option ID, handler/procedure identity, and enough guard/branch metadata to disambiguate. Report incomplete or ambiguous menu data; do not silently choose option 1.
- Re-read active choices after every response. Verify state after dialogue/map transitions settle, including writes that are reverted on exit.
- Allow the planner to find another valid option chain if wording/order changes, unless the spec explicitly requires a branch or method.

## Acceptance gate

- The same semantic goal succeeds after dialogue wording and option ordering change while its underlying handler/effect remains equivalent.
- Stale, unavailable, incomplete, or ambiguous options stop safely with evidence.
- An absent or reverted state change fails even if expected text appeared.
- The compact spec stays readable; detailed graph/procedure information is fetched by ID when requested.

## Out of scope

Full dialogue-tree coverage, natural-language dialogue understanding, message text as the oracle, and a required fixed option sequence for general quest-completion tests.

## Owners

Graph-to-executor mapping and proof: runner. Missing live menu identity: CE fork. Missing source handler/guard data: modder workspace.

## Progress (19-12-2026 continuation)

- Cached vanilla graph reused without refresh: 5,290 owners, 110 goals, 110,590 outcomes across 51 delivery shards. Goal `goal:quest:1500-110-183` maps to `ACMynoc.Node026`, which sets `GVAR_ARROYO_SPEAR` (global 183) to 3.
- Added deterministic procedure-path walking and dialogue-flow effect classification. Commit `f663889`; `npm run test:route` passed 41/41 at that checkpoint.
- The first live `route act --verb dialog_option` was safely refused by CE as `incomplete_dialog_identity`: the operator sent only an option index. Runner now binds the selected live entry to menu generation, speaker, reply script, handler and available message identity; it waits for CE's consumed-choice token and handler confirmation, reports menu changes, and records patched setup history. Commit `8437800`.
- Vanilla live vertical slice succeeded on session `protocol-check`: baseline global 183 was 0; a clearly recorded map jump to Arroyo Bridge, two inventory items (PIDs 7 and 278), and Perception 6 prepared the branch. CE confirmed `Node020`, `Node021`, `Node023`, `Node024`, and `Node026`; global 183 advanced 0 -> 2 -> 3. The second handler (`Node026`) had no message IDs and bound by its unique live procedure identity. This proves the live handler/effect slice from a patched starting state, not an earned route.
- At end, session remains running on vanilla Bridge, field screen, global 183 = 3. The route attempt labels historical map/setup assistance as `stateOrigin: patched`.
- Full route suite passes 43/43; `node --check tools/route.ts` and `git diff --check` pass.
- Still needed for the Phase 2 gate: route `auto --live` through this objective from an explicit unsatisfied start, demonstrate handler-based replanning across changed wording/order, and run negative live controls for stale and ambiguous menu identities. Do not start Phase 3 until reviewed.
- 2026-12-19 auto-live follow-up: CE `list_actions` omitted most targets because path/hit-test helpers disturbed its shared object iterator; snapshotting map objects first fixed discovery. The fork built, and a fresh vanilla list returned Mynoc with `sid: 10`. CE commits: `501326e0` (dialogue identity and target snapshot), `f2d38c18` (cursor field), `bd3be890` (protocol docs).
- Runner commit `ce623fb` reconciles declared live start facts with CE before planning and switches walk cursor 0 to pointer cursor 1 before planned dialogue clicks; `npm run test:route` passes 44/44. Live `auto --live` now opens the real Mynoc dialogue, but the cached candidate planned `Node023` while the actual menu showed `Node002`/`Node003`/`Node004`. CE local reads for `ACMynoc` vars 1/4/5/6 return `absent` (`script instance not found on active elevation`), so the route cannot currently reconcile this branch and stops `budget-exhausted` after one failed candidate and 16 probes. The request had asserted later local state; live reconciliation correctly removed those assertions.
- Current vanilla session `phase2-auto-observed` remains open on Bridge with Mynoc's initial menu and patched global 183=2, PID 278 and Perception 6. Preserve it for observation; its attempt is `../_runs/phase2-auto-live-observed/attempts/att_20261219095254398_960930ff.json`.
- Phase 2 remains open. Next: improve CE local-state resolution or plan from live menu handler availability, then achieve `auto --live` goal proof and changed-order/text plus stale/ambiguous negative controls; review Phase 2 before Phase 3.
- 2026-12-19 traversal follow-up: the focused Phase 2 tests and full `npm run test:route` pass (46/46). A bounded adapter run on cached vanilla ACMynoc completed with 114 procedure frames and 125 effects. The effect-only index does not contain Node006 because that path has no state effect; the separate raw-graph static walker does preserve Node003 -> Node006 -> Node009 and reports its option call sites. Do not treat effect outcomes as dialogue coverage. Removing traversal bounds previously exhausted Node's heap at about 4 GB; do not retry an unbounded full vanilla index. The current vanilla session `phase2-auto-locals` remains running on Bridge/field. Automatic goal completion from an unsatisfied baseline and changed-order/text plus stale/ambiguous live controls remain open. No Phase 3 work until Phase 2 review.
- 2026-12-19 Phase 2 live-menu replan: each indexed choice now carries the guard accumulated since its preceding choice; outcomes retain the guard after their final choice, including the effect guard. When CE presents a live menu, the adapter can drop only the already-traversed prefix and preserve downstream requirements. Execution now uses that same rebased index, omits lone message-list IDs when no message ID exists, and records CE-confirmed dialogue handlers in proof records. Vanilla `auto --live` from a live `Node023` menu succeeded: confirmed `Node023 -> Node024 -> Node026`, observed GVAR 183 `2 -> 3`, and returned `verified-once` with no divergences. This attempt started from a patched map/character/inventory/GVAR state; it proves the live consequence segment, not an earned route. Evidence: `../_runs/phase2-auto-live-segmented-final/attempts/att_20261219103131277_4b6155e2.json` and `run-result.json`. Full route suite passes 47/47. Still open: wording/order changes and stale/ambiguous menu controls; review Phase 2 before Phase 3.
- 2026-12-19 control follow-up: the CE dispatch API rejected a live choice using `menuGeneration - 1` as `stale_dialog_identity`. The current vanilla menu exposed two `Node999` entries with distinct message IDs; dispatch with handler identity alone was refused as `ambiguous_or_missing_handler`, with menu generation and options unchanged. A fixture confirms renamed/reordered menu entries retain paths by handler identity. The focused route suite passes 48/48. Phase 2 is ready for review, subject to the known scope boundary: the consequence segment began from patched setup and an already-open live menu; no earned-route claim or in-game text/order mutation was tested. Do not start Phase 3 before review.
- 2026-12-19 lifecycle boundary: a fresh `auto --live` attempt from the current `Node020` menu with observed GVAR 183=0 and item/local facts stopped frontier-exhausted before any dispatch. Reaching GVAR 183=3 requires two separate conversations: Node020 -> Node021 sets GVAR 183=2; Node999 exits; a later talk exposes Node023 -> Node024 -> Node026 and sets 3. The tested auto path handles the latter consequence segment, but does not yet compose that multi-conversation lifecycle from GVAR 0. Added a live-loop integration fixture showing that renamed and reordered menu options still prove the same goal through stable handler IDs. Full route suite passes 49/49. Phase 2 review must settle whether this plan's acceptance is the guarded consequence segment or the full lifecycle; do not begin Phase 3 yet.

- 2026-12-19 session guardrail: unattended live loops terminate on repeated observed state/menu cycles, after 12 dialogue replans, or at 10 minutes elapsed. The terminal result preserves the stop reason and auto writes the run result and report. The synthetic time-budget test passes; full route suite passes 50/50. No live session was launched in this delivery.