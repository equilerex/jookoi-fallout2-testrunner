---
name: jookoi-fallout2-reproduce-issues
description: Systematically triage and reproduce Fallout 2 mod findings (from FINDINGS.md, static modder sweeps, or route discovery) inside a hidden CE test-runner session, classify real bugs vs CE-only gaps vs stale/fixed entries, and document minimal reproducible steps and root cause. Use when asked to reproduce findings, verify reported bugs in-game, or triage a mod's FINDINGS.md.
---

# Reproduce Issues

Verify whether entries in a mod's `FINDINGS.md` (or a static `jookoi-fallout2-modder` audit) are real, reproducible in-game bugs on the current build, and document what went wrong.

## Prerequisites

- A playable, up-to-date mod runtime folder configured in `f2.local.json` (never run against clean upstream clones).
- A dependency graph built for the current runtime (`build-dependency-graph.js <runtime> --engine ce --export <work>/graph.json`) and indexed (`npm run route:index -- --graph <work>/graph.json --mod <runtime> --work <work>`).
- Read `USAGE.md`, `SPEC-GUIDE.md`, and `TELEMETRY.md` before running live sessions.
- Never launch fullscreen: `tools/f2.ts` enforces `windowed=1` in `fallout2.cfg` for hidden/background sessions.

## Workflow (per finding)

Work through findings one at a time, starting with `status: seen` or `status: confirmed` entries that lack a verified reproduction on the current `- source:` build.

### 1. Check currency & static evidence first

- Compare the finding's `- source:` (folder, git commit/tag, graph hash) against the current runtime (`RUNTIME-SOURCE.txt` or `git describe`).
- If the finding is a static check (missing `.msg` file, duplicate `scripts.lst` entry, missing dialog line ID, script error at a specific `script.proc+offset`):
  - Verify against the current runtime files and `index.json` whether the condition still exists.
  - If it is already gone in the current runtime, mark `status: verified` (or `fixed`) and add a `- note:` citing the current commit/source.

### 2. Plan the smallest honest reproduction

- Prefer an **earned route** from a new game or compatible unassisted milestone (`tools/route.ts search --work <work> --goal ...`) when testing quest/dialogue/story state.
- Use an **isolated jump** (`tools/f2.ts start --map <map> --profile <profile>`) ONLY when the bug is purely local to a map/object/script init and cannot be confounded by missing story setup. Mark any isolated repro explicitly in the note (per `SPEC-GUIDE.md`, an isolated run is a lead, not a confirmed playthrough bug).
- For script errors (`script.proc+0xOffset`), check the script's attachment (`on a map`, `in a prototype`, `global`) in `index.json` / `graph.json` to know which map and trigger reaches that procedure.

### 3. Execute in a hidden CE session

```powershell
npm run f2 -- start --profile <profile>          # or --map <map> for isolated check
npm run f2 -- observe --profile <profile>
# drive minimal steps: talk / choose / use / walk / exit / travel
npm run f2 -- stop --profile <profile>
npm run digest -- latest --run <runtime-dir> --json yes
```

- Always read `digest.json` (never raw `session.jsonl`) to check red flags, `script_error` call sites (`script`, `proc`, `procOffset`, `offset`, `opcode`, `count`), and events.
- If the bug reproduces, export or save a minimal replayable spec in the run/mod workspace (never inside this repo) and rerun once from a clean start to confirm repeatability.

### 4. Classify and document in `FINDINGS.md`

Update the entry in the mod's `FINDINGS.md` (preserving existing history; only update `status`, `source`, `steps`, and add concise `- note:` lines):

| Classification | `status` | What to record in `- note:` |
| --- | --- | --- |
| **Confirmed real mod bug** | `confirmed` | Exact root cause (script, procedure, offset/line, missing asset, bad var/guard), minimal repro steps, session ID + `digest.json` flag, whether reproduced from earned play or isolated jump |
| **CE-only portability gap** | `confirmed` | Exact unsupported sfall opcode/hook/metarule (`src/sfall_opcodes.cc` etc.); mark explicitly as CE portability, not a mod bug on sfall |
| **Already fixed on current build** | `verified` | Current runtime commit/hash, steps rerun, and clean `digest.json` (`0` matching flags) |
| **Unreachable / setup-blocked** | `seen` | What blocked reproduction (missing producer, unreachable map, unknown guard) and what is needed next |

### 5. Summarize for handoff

Produce a concise JSON or Markdown triage summary (in the work folder, not committed to this repo) listing:
- Runtime source (`commit`, `ce_commit`, `ce_exe_sha256`)
- Counts by classification (`confirmed-mod-bug`, `ce-portability`, `fixed-verified`, `blocked`)
- Top actionable bugs with minimal reproducer paths and exact script/file locations.
