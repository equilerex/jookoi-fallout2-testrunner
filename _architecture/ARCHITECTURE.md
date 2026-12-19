# Runner architecture

## Execution path

`profile` selects the game data and CE executable. The graph builder reads that profile and reuses a cache until its inputs or builder change. Route search proposes paths; specs define bounded executable checks. `tools/f2.ts` drives the game through CE's test-agent protocol. `GameDriver` bounds requests; `Player` implements game actions; `spec.ts` handles steps and recovery. CE observations and events feed the report, digest, and session record.

## Code owners

| Area | Entry points |
|---|---|
| CLI, session and protocol | `tools/f2.ts` |
| Game actions | `tools/play.ts` |
| Spec steps and recovery | `tools/spec.ts` |
| Request timeout/restart policy | `tools/driver.ts` |
| Graph cache and route search | `tools/route.ts`, `tools/route/` |
| Durable telemetry filter | `tools/telemetry-policy.ts` |
| CE observations and commands | sibling `jookoi-fallout2-ce-forked/src/test_agent.cc` |
| Graph extraction | sibling modder skill `scripts/build-dependency-graph.js` |

## Targeted code index

Search symbols before opening a file; read only the matching function and its direct dependency when needed.

| Question | Search |
|---|---|
| CLI command handling | `rg -n "case 'COMMAND'" tools/f2.ts` |
| Spec action dispatch | `rg -n "switch \(step.do\)|case 'ACTION'" tools/spec.ts` |
| Player behavior | `rg -n "async (ACTION|methodName)" tools/play.ts` |
| Request watchdog | `rg -n "class GameDriver|async request" tools/driver.ts` |
| CE protocol boundary | `rg -n "testAgentHandle(Command|PerformAction|ReadState)" ../jookoi-fallout2-ce-forked/src/test_agent.cc` |
| Persisted telemetry rules | `rg -n "class DurableRecordPolicy|isMeaningfulMessage" tools/telemetry-policy.ts` |

## Working rules

- Every live run names one question, expected evidence, and finite limits. Use it for research or validation; do not explore maps manually.
- A failed run updates the spec or underlying tool before rerun. Commit work-in-progress checkpoints without waiting for tests; label unverified changes.
- Keep the live viewer complete. Durable session files default to meaningful events; `--verbose yes` keeps the full stream. A configurable AI-only live feed is planned separately.
- Keep this map short. Update ownership or search anchors when module boundaries change.
