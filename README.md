# jookoi-fallout2-testrunner

[Demo](https://youtu.be/i5HbrLMcAiE)
Unattended Fallout 2 mod test runner and automated route discovery driver. Runs a mod inside a background windowed Community Edition (CE) instance (no fullscreen, no focus stealing, clickable to monitor or record), discovers objectives and feasible routes from a dependency graph, verifies in-game outcomes, records findings with source provenance, and replays verified walkthroughs from a clean start.

The runner is mod-agnostic. The tracked examples and automated checks target the original Fallout 2 game or the CE test interface; campaign routes, game installs, saves, and mod-specific findings belong in the separate mod workspace.

## Architecture

```text
Human CLI / AI Agent (JSON reports: report.json, dossier.json, digest.json)
        │
        ├── tools/route.ts + tools/route/*   (offline graph adapter, scoped 3-valued logic,
        │                                     objective index, bounded search, repair & replay)
        └── tools/f2.ts + tools/spec.ts      (live session driver, specs, crawl, milestones, findings)
        │
        │  JSON lines over localhost TCP (--test-agent=<port> --test-window=shown)
        ▼
Fallout 2 Community Edition fork ([jookoi-fallout2-ce-forked](https://github.com/equilerex/jookoi-fallout2-ce-forked), branch: `test-agent`)
```

## Prerequisites

- **Node.js 24+** (runs `.ts` files directly via native type stripping; zero npm dependencies).
- **Python 3** with Tkinter, on the `PATH` as `python`, for the viewer.
- **CE fork binary** built from [`jookoi-fallout2-ce-forked`](https://github.com/equilerex/jookoi-fallout2-ce-forked), on the `test-agent` branch. The runner depends on that branch's test-agent interface; a stock CE build will not work for live runs.
- A **playable mod copy** outside this repository (never point the runner at clean upstream clones).

## Start it

Once the fork is built (see Setup) and you have a copy of the game:

```powershell
npm start
```

This opens the viewer. No `npm install` is needed. If it finds no saved game folder, the **Set up folders** window opens. Pick:

| Field | What to pick | Needed for |
|---|---|---|
| Target | a name such as `vanilla` or a mod name | always |
| Game folder | a **copy** of a Fallout 2 install with `master.dat`, tests write into it | always |
| Engine | `fallout2-ce.exe` built from the fork | always |
| SSL compiler | `compile.exe` (sslc) | test scripts |
| sfall script headers | the `artifacts/scripting/headers` folder of an sfall checkout | test scripts |

The choice is saved to `f2.local.json`, which is gitignored. Add one target per mod.

Then pick a target under **Game** and press **Start game**, or pick an entry under **Test** and press **Run test**. **MANUAL** stops a running test and hands you the game.

From a terminal:

```powershell
npm run test:ce              # every stage, on the vanilla target
npm run test:fork:combat     # one stage: every gun and fire mode in one fight
npm run test:ce:list         # the stage names
```

These need a target named `vanilla` and ask for it when it is missing.

## Setup (once)

Keep the engine as a separate checkout. From the directory containing this repository, clone the fork and check out the required branch:

```powershell
git clone https://github.com/equilerex/jookoi-fallout2-ce-forked.git
cd jookoi-fallout2-ce-forked
git checkout test-agent
```

Build the fork using its documented Windows build instructions. Then create a local gitignored `f2.local.json` in this repo pointing at a playable game copy and the built executable:

```json
{
  "gameDir": "../my-mod-runtime",
  "engineExe": "../jookoi-fallout2-ce-forked/out/build/windows-x64/RelWithDebInfo/fallout2-ce.exe",
  "profiles": {
    "my-mod": {
      "gameDir": "../my-mod-runtime",
      "engineExe": "../jookoi-fallout2-ce-forked/out/build/windows-x64/RelWithDebInfo/fallout2-ce.exe"
    }
  }
}
```

## Quick Start (npm shortcuts)

Run the full synthetic route-discovery test suite (no game install required):

```powershell
npm run test:route
```

Build a dependency graph for any mod (outside this repo) and index its objectives:

```powershell
node .agents/skills/jookoi-fallout2-modder/scripts/build-dependency-graph.js ..\my-mod-runtime --engine ce --export ..\work\graph.json
npm run route:index -- --graph ..\work\graph.json --mod ..\my-mod-runtime --work ..\work --findings ..\my-mod-runtime\FINDINGS.md
npm run route:goals -- --work ..\work --limit 15
```

Search for routes to a goal and inspect a token-bounded dossier:

```powershell
npm run route:search -- --work ..\work --goal <goal-id> --top 3
npm run route:explain -- --work ..\work --tokens 1200 --json
```

Run unattended discovery + report generation (`report.json`, `dossier.json`, `replay-spec.json`); add `--live --game-dir ..\my-mod-runtime` to execute and verify against a background windowed CE session:

```powershell
npm run route:auto -- --graph ..\work\graph.json --mod ..\my-mod-runtime --profile my-mod --work ..\work --findings ..\my-mod-runtime\FINDINGS.md --json
npm run route:auto -- --live --graph ..\work\graph.json --game-dir ..\my-mod-runtime --profile my-mod --work ..\work --json
npm run route:replay -- --work ..\work --candidate cand:1 --profile my-mod
```

Drive a live background windowed CE session directly:

```powershell
npm run f2 -- start --profile my-mod --session agent-a
npm run f2 -- observe --profile my-mod --session agent-a
npm run f2 -- sessions
npm run f2 -- stop --profile my-mod --session agent-a
npm run digest -- latest --run ..\my-mod-runtime --json yes
```

Open the cross-platform desktop telemetry viewer and manual controller (Python 3 + Tkinter):

```text
python tools/f2-viewer.py
```

See [the desktop helper guide](docs/desktop-helper.md) for session browsing and manual control details.

> Parallel agents should pass distinct `--session <id>` flags (or set `F2_SESSION=<id>`) so each agent gets its own `.f2-session-id-<id>.json` and ephemeral TCP/HTTP ports without colliding. All CE sessions are hardcoded to background windowed mode (`--test-window=shown`, `windowed=1` in `fallout2.cfg` and `f2_res.ini`; never fullscreen, never hidden).

## Machine-Readable Outputs (for AI Agents)

Every automated command emits structured JSON (never `.txt`-only reports):

| Artifact | Produced by | Contents |
| --- | --- | --- |
| `index.json`, `goals.json` | `route.ts index` | Normalized owners, facts, actions, ranked goals, ambiguities, gaps, evidence IDs |
| `search-result.json`, `candidates/*.json` | `route.ts search` | Backward slice (missing producers, threats, cycles), ranked candidates, pruning stats |
| `dossier.json` | `route.ts auto` / `explain --json` | Token-bounded summary preserving critical caveats (collapsed with omitted counts) |
| `report.json`, `replay-spec.json` | `route.ts auto` | Metrics (`elapsedMs`, `expansions`, `probes`, `repairs`, `replaySuccess`, `dossierTokens`) and clean replay spec |
| `digest.json` | `tools/digest.ts` | Session flags, script error call sites, events, maps, milestones |
| `FINDINGS.md` | `tools/findings.ts` | Per-mod deduplicated defects with `- source:` provenance (folder, git commit/tag, profile, graph hash) |

## Repository Layout

- `tools/route.ts` — thin CLI adapter for automated route discovery (`index`, `goals`, `search`, `explain`, `auto`, `replay`).
- `tools/route/` — modular route engine (`schema.ts`, `predicate.ts`, `adapter.ts`, `objectives.ts`, `search.ts`, `ce-control.ts`, `proof.ts`, `loop.ts`, `trace.ts`, `checkpoints.ts`, `survival.ts`, `auto.ts`, `explain.ts`) and synthetic pass-check tests (`phase1.test.ts`–`phase8.test.ts`, `campaign-e2e.test.ts`).
- `tools/f2.ts`, `tools/play.ts`, `tools/spec.ts`, `tools/crawl.ts`, `tools/digest.ts`, `tools/findings.ts` — live CE session driver, spec runner, chaos crawler, session digest and findings ledger.
- `.agents/skills/jookoi-fallout2-reproduce-issues/SKILL.md` — workflow for triaging a mod's `FINDINGS.md` and reproducing defects in CE sessions.
- [USAGE.md](USAGE.md) — full command reference and session workflow.
- [SPEC-GUIDE.md](SPEC-GUIDE.md) — writing play specs, milestones and proof rules.
- [TELEMETRY.md](TELEMETRY.md) — session folder layout, red-flag severities and script error telemetry.
- `_architecture/` — paper-trail work items (`items.yaml`) and active plans (`plans/`).
