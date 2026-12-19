# Phase 3 — Resolve targets and navigate from current world state

Roadmap: [`semantic live test runner roadmap`](../2026-12-19-semantic-live-test-runner-implementation-plan.md). Requirements: [goals brief](../2026-12-19-test-runner-requirements-and-goals.md).

**Purpose:** keep routes working as actors move or maps are rearranged, without fixing target identity to a tile or pixel.

## Current footing and gaps

`play.ts` and `route/ce-control.ts` observe and navigate targets, but route target fallback can use names or `tile:<n>`. CE `list_actions` currently caps target enumeration at 64; incomplete enumeration must not be reported as complete coverage. Existing graph/checkpoint dependency tracking can help identify map changes but does not by itself provide dynamic rebinding.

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
