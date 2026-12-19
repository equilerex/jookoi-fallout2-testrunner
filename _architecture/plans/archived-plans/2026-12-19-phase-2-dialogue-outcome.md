# Phase 2 — Prove one semantic dialogue consequence

Status: done.

Roadmap: [`semantic live test runner roadmap`](../2026-12-19-semantic-live-test-runner-implementation-plan.md). Requirements: [goals brief](../2026-12-19-test-runner-requirements-and-goals.md).

Foundation dependency: [make the dependency graph the semantic source](2026-12-19-dependency-graph-semantic-source.md). The user requires live acceptance on vanilla Fallout 2 and library input support for both vanilla and mods.

**Purpose:** establish a vertical slice from a requested quest-state effect through automatic branch selection to live post-transition proof.

## Implemented foundation and remaining boundary

The maintained dependency graph builder is the shared source for vanilla and mod profiles. The runner caches snapshots by builder identity and SHA-256 input manifest, walks bounded procedure paths, exposes start/end and goal-effect search, and stores large outcome sets in checksummed shards. Dialogue execution binds choices to the live menu generation, speaker, script and handler, then verifies CE's consumed choice and invoked handler. Empty handlers and effect-free dialogue paths remain visible to path coverage.

The remaining boundary is intentional: Phase 2 demonstrates a live consequence from an explicitly patched starting state. It does not claim an earned quest route or complete coverage of every consequential dialogue effect; those belong to later phases and scenario-specific evidence.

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

## Review result (19-12-2026)

- **Gate passed with scoped evidence.** Vanilla `auto --live` began from a live unsatisfied global (183 = 0), opened the current Mynoc menu, composed a verified neutral exit with a second conversation, confirmed handler sequence `Node020 -> Node021 -> Node023 -> Node024 -> Node026`, and proved global 183 advanced through 2 to 3. Starting map/items/Perception were patched and recorded; this is a live mechanism proof, not an earned route.
- **Adaptive behavior covered.** Tests prove replanning from an already-visible handler, renamed/reordered options preserving routes by handler identity, stale entry-guard removal, and refusal of ambiguous dispatch. Proof tests reject missing or reverted writes. These menu mutation cases are fixture-based; the vanilla resource itself was not modified.
- **Graph foundation delivered.** Vanilla snapshot reused with 5,290 owners, 110 goals and 110,590 outcomes across 51 shards. Mutants Rising index held 209,067 outcomes across 105 shards without delivery truncation; bounded traversal reports unexpanded contexts as gaps. Graph path coverage remains separate from consequence routes.
- **Review verification:** `npm run test:route` passes 55/55; changed TypeScript/JavaScript syntax checks and `git diff --check` pass. Builder viewer HTML rebuilt. The modder demo graph rebuild and browser UI check remain environment-blocked: local `demo_graphs.local.json` and Chrome/Edge are unavailable. Fixture-based builder/cache tests pass, including same-size/same-mtime content change detection.
- **Review findings fixed:** `run SPEC --instance yes` previously dropped `--instance` when forwarding start options. It is now forwarded. Starting an explicit instance now refuses an existing unmarked folder instead of recursively deleting it, and has a preservation regression test. The outcome writer enforces shard limits including serialization overhead. Runner usage and engine provenance text were reconciled with current behavior/build.
- Phase 2 is complete. Phase 3 is the next review-gated phase; do not broaden into earned quest completion until its dynamic-world target/navigation gate is met.

## Fold-out

Graph inputs and cache contract live in _architecture/ARCHITECTURE.md and the archived graph-source plan; current phase status lives in the semantic live runner roadmap.

