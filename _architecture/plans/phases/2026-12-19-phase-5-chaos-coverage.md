# Phase 5 — Measure bounded interactable chaos coverage

Roadmap: [`semantic live test runner roadmap`](../2026-12-19-semantic-live-test-runner-implementation-plan.md). Requirements: [goals brief](../2026-12-19-test-runner-requirements-and-goals.md).

**Purpose:** exercise broad target/action combinations to find crashes or surprising behavior, without confusing exploration with quest proof.

## Scope boundary

The universal combat matrix is a separate suite purpose. It can use current isolated setup plus ordinary player controls; optional announce or inventory protocol APIs must not block it. Mod-specific specs remain profile-scoped. Reuse shared session/action/evidence primitives where their contracts match.

## Work

- Choose a representative map and declare target classes, actions/verbs, budgets, exclusions, and expected outcomes where known.
- Enumerate objects by stable instance identity using script/prototype/map context as available. Preserve distinct same-named actors/objects.
- Use the shared live resolver/executor and session; do not create a separate chaos-only action stack.
- Track each target/action pair as attempted, verified expected behavior, expected refusal, unexplained, failed, or unattempted.
- Record the random seed or actual random choices. Use bounded, reason-specific retries only where the game mechanic permits retries; never convert repeated attempts into a silent pass.
- Capture pre/post state, relevant events, script/engine errors, crashes/hangs, and a concise evidence reference. Fetch raw details by ID only during triage.
- Promote valuable findings through the AI one-off workflow, then into a regression case when there is a stable oracle.

## Acceptance gate

The report reconciles against the declared map/target/action set; exclusions and unattempted pairs are visible; duplicate-name targets remain distinct; random choices and retry policy are recorded; expected refusals are not defects; a command/click alone is not correctness proof; and one confirmed finding can be replayed and explained.

## Out of scope

Exhaustive whole-game coverage in one pass, indiscriminate random clicking, claims that all interactables are correct from a partial sweep, and huge spec/report payloads as the default agent context.

## Owners

Coverage policy/reporting and promotion workflow: runner. Complete object enumeration or identity fields: CE fork. Source map placement index: modder workspace.
