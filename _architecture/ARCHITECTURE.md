# Runner architecture

## Runtime flow

`profile.ts` resolves game data and engine paths. `route/graph-cache.ts` builds or reuses a profile-keyed graph; `route.ts` adapts it into an objective index, searches paths, and can attach to a live session. `f2.ts` owns the session service, protocol, CLI, viewer, and spec startup. `driver.ts` bounds protocol requests; `play.ts` turns them into game actions; `spec.ts` executes steps and interruption recovery. Incoming CE messages feed the live viewer, filtered durable session log, digest, and reports.

The graph builder is maintained with the sibling modder skill, not in this runner: `.agents/skills/jookoi-fallout2-modder/scripts/build-dependency-graph.js` in the modder source workspace. Vanilla and mod profiles are separate graph inputs. Cache provenance is validated by `route/graph-cache.ts`; refresh only on changed inputs or explicit request.

## Code owners

| Area | Owner |
|---|---|
| Session start, command dispatch, protocol, live service/viewer | `tools/f2.ts` |
| Filtered live agent feed projection | `tools/agent-feed.ts`; `/agent-feed` endpoint and `listenAgentFeed` in `tools/f2.ts` |
| Profile and game-directory resolution | `tools/profile.ts`, `tools/f2.ts` |
| Player actions, movement, dialogue, combat | `tools/play.ts` |
| Spec steps, evidence, interruption recovery | `tools/spec.ts` |
| Protocol timeout and restart policy | `tools/driver.ts` |
| Route CLI, live attach/actions, bulk goal survey | `tools/route.ts`, `tools/route/survey.ts` |
| Graph cache, adaptation, objectives, route search | `tools/route/graph-cache.ts`, `adapter.ts`, `objectives.ts`, `search.ts` |
| Procedure path traversal and route proof | `tools/route/paths.ts`, `proof.ts`, `trace.ts` |
| Durable telemetry filtering | `tools/telemetry-policy.ts`; integration in `tools/f2.ts` |
| CE observation and action protocol | `../jookoi-fallout2-ce-forked/src/test_agent.cc` |

## Question index

Search these anchors first; inspect only the function and its relevant dependencies.

| Question | Anchor |
|---|---|
| Where are runner commands and protocol actions dispatched? | `tools/f2.ts`: `parse`, `start`, request dispatch via `request.command`, `serve` protocol `switch (command)` |
| How are specs started and executed? | `tools/f2.ts`: `runSpecFile`; `tools/spec.ts`: `runStep`, `runStepWithInterruptions`, `runSpec` |
| How does a player action or dialogue choice work? | `tools/play.ts`: `Player`, `walkThroughDialog`; `tools/spec.ts`: `runStep` cases `talk`, `choose`, `skill`, `useItem` |
| What does the runner know about the live world and targets? | `tools/route.ts`: `cmdInspect`, `cmdAct`; CE: `testAgentHandleReadState`, `testAgentHandlePerformAction` |
| How are requests bounded or sessions monitored? | `tools/driver.ts`: `GameDriver`; `tools/f2.ts`: `ask`, `runMonitor`, `statusSnapshot` |
| How are graph snapshots selected or rebuilt? | `tools/route/graph-cache.ts`: `resolveProfileGraph`; builder path above |
| How are graph nodes and outcomes normalized and searched? | `tools/route/adapter.ts`: `adaptGraph`; `objectives.ts`: `indexObjectives`; `search.ts`: `searchRoutes`; `paths.ts`: `walkProcedurePaths` |
| Why is an event present in a saved log? | `tools/telemetry-policy.ts`: `isMeaningfulMessage`, `DurableRecordPolicy`; `tools/f2.ts`: message recording and viewer feed |
| How do I select compact live telemetry? | `tools/agent-feed.ts`: `createAgentFeedPage`, `parseAgentFeedList`, `projectAgentFeedPage`; `tools/f2.ts`: `listenAgentFeed`, `/agent-feed` |

## Working rules

- Start from the active Paper Trail item and plan. Keep objective, phase, next action, and stop condition visible.
- Use symbol/identifier searches and targeted code slices; do not reread unchanged files without a reason.
- Live runs require one research or validation question, evidence, a decision, provenance, and finite budgets. Details and phase gates: `_architecture/plans/2026-12-19-agent-work-process-architecture-and-telemetry.md`.
- Preserve the full live viewer. Durable logs default to meaningful events; `--verbose yes` retains the full stream. The configurable agent feed projects selected fields and event types while the live viewer remains full.
- Keep this map concise. Update ownership and anchors when code boundaries change.
