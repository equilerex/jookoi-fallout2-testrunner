<div align="center">

<h1><a href="https://youtu.be/i5HbrLMcAiE"><img src="docs/banner.svg" alt="Fallout 2 Test Runner: live telemetry, manual helper and scenario probes" width="100%"></a></h1>

**Run, watch and test Fallout 2 mods in a background window.**<br>
Drive scenarios with an AI agent, or play manually side by side with live telemetry and zero AI.

[![Status: MVP / work in progress](https://img.shields.io/badge/status-MVP%20%2F%20WIP-4a4234)](#honest-status)
[![Engine: CE fork test-agent](https://img.shields.io/badge/engine-CE%20fork%20(test--agent)-4a4234)](https://github.com/equilerex/jookoi-fallout2-ce-forked)
[![Runtime: Node 24+ zero deps](https://img.shields.io/badge/node-24%2B%20(zero%20deps)-4a4234)](#setup)
[![Viewer: Python 3 + Tkinter](https://img.shields.io/badge/viewer-Python%203%20%2B%20Tkinter-4a4234)](docs/desktop-helper.md)

[Status](#honest-status) · [Three repos](#part-of-a-three-repo-setup) · [Start it](#start-it) · [Setup](#setup) · [CLI & routes](#cli-and-route-discovery) · [Docs](#docs)

<br>

[![F2 Runner desktop helper showing live telemetry feed, variable changes, selected event details and manual controls](docs/runner-viewer.jpg)](https://youtu.be/i5HbrLMcAiE)

<a href="https://youtu.be/i5HbrLMcAiE"><img src="https://img.shields.io/badge/%E2%96%B6%20WATCH%20THE%20DEMO-c99a24?style=for-the-badge" alt="Watch the demo on YouTube" height="48"></a>

<sub>The F2 Runner desktop helper: live telemetry feed on top, manual game controls and item/enemy spawner below.</sub>

</div>

## Honest status

> [!NOTE]
> **Early MVP, work in progress.** It works, it is rough, and it may get more love later (to be seen).

- ✅ **Small scenarios and short quest lines:** runs reliably with a bit of hand-holding.
- ✅ **Works with no AI at all:** launch the desktop helper side by side with the game to watch live telemetry (variables, hooks, script events), spawn items or enemies, and control the environment.
- ✅ **Background windowed mode:** never goes fullscreen and never steals focus.
- ⚠️ **Long autonomous quest paths:** route tooling is basic and still burns too many tokens to run hands-off end to end.

## Development roadmap

The [semantic live test runner roadmap](_architecture/plans/2026-12-19-semantic-live-test-runner-implementation-plan.md) is the central phase index and authoritative current-work status. It links the requirements brief, phase plans, and active cross-cutting work. Keep it continuously current: update it when work starts, pauses, resumes, completes, or changes focus, and before commits, phase transitions, or handoffs. Keep implementation detail in the linked plan.

<p align="center"><img src="docs/divider.svg" alt="" width="100%"></p>

## Part of a three-repo setup

This runner is mod-agnostic. It plugs into two companion repositories:

| Repo | Role |
|---|---|
| **jookoi-fallout2-testrunner** (this repo) | Live session driver, desktop helper, scenario specs and route probes |
| [jookoi-fallout2-ce-forked](https://github.com/equilerex/jookoi-fallout2-ce-forked) (`test-agent` branch) | Fallout 2 Community Edition fork exposing the localhost JSON-lines test protocol. Required for live runs |
| [jookoi-fallout2-modder](https://github.com/equilerex/jookoi-fallout2-modder) | Fallout 2 modding skill, sfall vs CE references, and the dependency graph used for route discovery |

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#4a4234', 'primaryTextColor': '#ffffff', 'lineColor': '#8d8268'}}}%%
flowchart LR
    human["You (Desktop Helper)<br>or AI Agent"] --> runner["Test Runner<br>(tools/f2.ts, route.ts)"]
    modder["jookoi-fallout2-modder<br>(dependency graph)"] -. "graph.json" .-> runner
    runner -- "JSON lines<br>localhost TCP" --> ce["jookoi-fallout2-ce-forked<br>(test-agent branch)"]
    classDef accent fill:#c99a24,color:#0e0b07,stroke:none
    class runner accent
```

<p align="center"><img src="docs/divider.svg" alt="" width="100%"></p>

## Start it

No `npm install` needed (zero npm dependencies). Once the [CE fork](#setup) is built:

```powershell
npm start
```

This opens **F2 Runner**, the desktop helper. Pick how you want to use it:

| Mode | What it does |
|---|---|
| **MANUAL (no AI)** | Play the game yourself while watching live telemetry, spawning items or enemies, and running quick actions |
| **OBSERVE (tests / agents)** | Watch automated probes, specs or an AI agent drive the game. Hit **MANUAL** anytime to interrupt and take over |

If no saved game folder exists yet, **Set up folders** opens automatically and writes a gitignored `f2.local.json`:

| Field | What to pick | Needed for |
|---|---|---|
| Target | A name such as `vanilla` or your mod name | Always |
| Game folder | A **disposable copy** of Fallout 2 with `master.dat` (tests write into it) | Always |
| Engine | `fallout2-ce.exe` built from the CE fork | Always |
| SSL compiler | `compile.exe` (`sslc`) | Test scripts |
| sfall headers | `artifacts/scripting/headers` from an sfall checkout | Test scripts |

Run built-in checks from a terminal:

```powershell
npm run test:route           # offline synthetic route tests (no game install needed)
npm run test:ce              # full CE probe suite on the vanilla target
npm run test:fork:combat     # one stage: every gun and fire mode in one fight
npm run test:ce:list         # list available probe stages
```

<p align="center"><img src="docs/divider.svg" alt="" width="100%"></p>

## Setup

### Requirements

- **Node.js 24+** (runs `.ts` files natively, zero npm packages).
- **Python 3** with Tkinter (`python` on `PATH`) for the desktop helper.
- **CE fork binary** from [jookoi-fallout2-ce-forked](https://github.com/equilerex/jookoi-fallout2-ce-forked) (`test-agent` branch). Stock CE will not work for live runs.
- **A disposable Fallout 2 / mod copy** outside this repo. Never point the runner at a clean upstream clone.

### Build the engine once

1. Clone the engine fork next to this repo and check out `test-agent`:

   ```powershell
   git clone https://github.com/equilerex/jookoi-fallout2-ce-forked.git
   cd jookoi-fallout2-ce-forked
   git checkout test-agent
   ```

2. Build `fallout2-ce.exe` using the Windows build instructions in that repo.
3. Run `npm start` in this repo and pick your folders in **Set up folders**.

<details>
<summary><b>Manual <code>f2.local.json</code> example</b> (if you prefer editing the config by hand)</summary>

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

</details>

<p align="center"><img src="docs/divider.svg" alt="" width="100%"></p>

## CLI and route discovery

Drive a live background windowed session from a terminal or agent:

```powershell
npm run f2 -- start --profile my-mod --session agent-a    # launch CE against the configured game folder
npm run f2 -- observe --profile my-mod --session agent-a  # read map, actors, tiles and click points
npm run f2 -- sessions                                    # list active sessions
npm run f2 -- stop --profile my-mod --session agent-a     # stop session
npm run digest -- latest --run ..\my-mod-runtime --json yes
```

> [!TIP]
> Running parallel sessions? Pass a unique `--session <id>` (or set `F2_SESSION=<id>`) so each session gets its own state file and ephemeral ports.

<details>
<summary><b>Route discovery commands</b> (build graph, index goals, search and replay)</summary>

```powershell
# Export dependency graph from a mod copy
node .agents/skills/jookoi-fallout2-modder/scripts/build-dependency-graph.js ..\my-mod-runtime --engine ce --export ..\work\graph.json

# Index objectives and inspect ranked goals
npm run route:index -- --graph ..\work\graph.json --mod ..\my-mod-runtime --work ..\work --findings ..\my-mod-runtime\FINDINGS.md
npm run route:goals -- --work ..\work --limit 15

# Search routes and build a token-bounded dossier
npm run route:search -- --work ..\work --goal <goal-id> --top 3
npm run route:explain -- --work ..\work --tokens 1200 --json

# Offline discovery, named-session inspection and live execution
npm run route:auto -- --graph ..\work\graph.json --mod ..\my-mod-runtime --profile my-mod --work ..\work --findings ..\my-mod-runtime\FINDINGS.md --json
node tools/route.ts inspect --session my-live-session --profile my-mod --json
node tools/route.ts act --session my-live-session --verb wait --work ..\work --profile my-mod
npm run route:auto -- --live --session my-live-session --graph ..\work\graph.json --mod ..\my-mod-runtime --profile my-mod --work ..\work --json
npm run route:export -- --work ..\work --candidate cand:1 --profile my-mod
node tools/route.ts attempt --work ..\work --id <attempt-id>
```

Start the game explicitly with `node tools/f2.ts start --profile my-mod --session my-live-session` before inspecting or running a route. Live route auto attaches to the exact session descriptor, records an attempt window, and detaches without starting, stopping, resetting, or loading a checkpoint. `export` creates a route spec only; use `f2.ts load` explicitly when a checkpoint is needed before a later attached attempt.

</details>

<details>
<summary><b>Machine-readable JSON outputs</b> (for AI agents and scripts)</summary>

| Artifact | Produced by | Contents |
|---|---|---|
| `index.json`, `outcome-deliveries/`, `goals.json` | `route.ts index` | Index manifest plus checksummed outcome parts; the route CLI reloads all parts before search |
| `paths.json` | `route.ts paths` | Bounded procedure paths or static option callsite coverage, with guards, effects and unresolved destinations |
| `search-result.json`, `candidates/*.json` | `route.ts search` | Backward slice, ranked candidates and pruning stats |
| `dossier.json` | `route.ts auto` / `explain --json` | Token-bounded summary keeping critical caveats |
| `report.json`, `replay-spec.json` | `route.ts auto` | Route outcome, metrics and exported route spec |
| `attempts/<id>.json`, `attempts/<id>.evidence.json` | `route.ts auto --live --session` or `act` | Stable attempt summary and evidence from that record window |
| `digest.json` | `tools/digest.ts` | Session flags, script error call sites, maps and milestones |
| `FINDINGS.md` | `tools/findings.ts` | Per-mod deduplicated defects with source provenance |

</details>

<p align="center"><img src="docs/divider.svg" alt="" width="100%"></p>

## Docs

| File | Covers |
|---|---|
| [docs/desktop-helper.md](docs/desktop-helper.md) | Desktop viewer, telemetry filters, spawning and manual mode |
| [USAGE.md](USAGE.md) | Full `f2.ts` CLI reference, profiles and session workflow |
| [docs/live-control.md](docs/live-control.md) | UI controls, skilldex, inventory and hands |
| [SPEC-GUIDE.md](SPEC-GUIDE.md) | Writing play specs, milestones and proof rules |
| [TELEMETRY.md](TELEMETRY.md) | Session folder layout, red flags and script error telemetry |
| [docs/agent-workflow.md](docs/agent-workflow.md) | Portable agent workflow for plans, targeted reading, live tools and handoffs |
| [docs/campaign-planning-notes.md](docs/campaign-planning-notes.md) | Campaign-planning lessons and future route-family candidates |
| [docs/system-lifecycle.md](docs/system-lifecycle.md) | Short profile-to-graph-to-spec-to-evidence lifecycle summary |
| [jookoi-fallout2-reproduce-issues](.agents/skills/jookoi-fallout2-reproduce-issues/SKILL.md) | Agent skill for triaging `FINDINGS.md` and reproducing bugs live |

<sub>No game files or saves are included in this repository. You need your own copy of Fallout 2.</sub>
