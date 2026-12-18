# Standardized test harness (Playwright-style driver, fixtures and assertions)

Date: 2026-12-18. Status: draft (awaiting owner approval).

## Problem

This repo currently has two disconnected test worlds:

| Layer | Files | How it works today | Gap |
|---|---|---|---|
| **Gameplay specs** | `tools/play.ts`, `tools/spec.ts` | High-level `Player` verbs (`talk`, `use`, `skill`, `walk`, `travel`, `fight`) with checkpoints and recovery | Missing loot/equip/hook verbs, no automatic step announcements (`float_msg`), still calls CLI/IPC indirectly |
| **Engine probes** | `tools/probe-fork-suite.ts`, `tools/probe-combat-matrix.ts` | Shells out to `node tools/f2.ts`, injects raw SSL, manually calls `banner()`, `click`, `drag`, `wait` | Every probe re-implements setup, announcements, timeouts and log parsing. Fixes in `Player` never reach probes |

That split makes tests hard to auto-generate and easy for AI agents to blur together (mixing patched test shortcuts with real gameplay actions).

## Core principles

1. **Strict split between Play and Fixture.**
   - `player.*` performs real player input (keys, cursor, clicks). Allowed in both earned walkthroughs and isolated tests.
   - `fixture.*` mutates state via `eval` / `teleport` (spawn items/enemies, refill AP, set stats/globals). Automatically marks the session `patched: true` and is blocked in non-isolated (`earned`) specs.
2. **Keyboard-first input.**
   - Prefer engine hotkeys over pixel coordinates so custom UI mods do not break tests: `a` (Take All in loot), `t` (Town map on worldmap), `1`-`7` (quick-travel list), `i` (Inventory), `s` (Skilldex), `c` (Character), `b` (Switch hands), `n` (Attack mode), `m` (Cursor), `space` (End turn).
   - Fall back to screen coordinates only where the engine has no shortcut (field target clicks, pickpocket drag).
3. **Automatic lifecycle hooks and announcements.**
   - Every `spec` step or named test action automatically announces its title (`float_msg(dude_obj, "Test: <title>", 0)` + `display_msg`) when `announce` is enabled (default on).
   - Every step automatically checks crash, player death, script errors and animation failures (`"Something went wrong with a ranged attack sequence!"`) without per-test boilerplate.
4. **One persistent HTTP transport.**
   - A shared `GameDriver` talks directly to `tools/f2.ts`'s localhost HTTP control endpoint with per-action watchdogs (no spawning `node tools/f2.ts` subprocesses per step).

## Target API shape

```text
Test / Spec / Auto-Generator / AI Agent
        │
        ▼
  TestContext (tools/harness.ts)
   ├── driver   (persistent HTTP client, watchdog, auto-restart on hang/crash)
   ├── player   (real input only: talk, choose, use, skill, walk, travel, fight, takeAll, equip, attackMode)
   ├── fixture  (patched setup only: spawnItem, spawnEnemy, refillAp, heal, setStats, teleport)
   └── expect   (assertions on feed/hooks/state: hookFired, monitorMatches, gvar, noScriptErrors, noAnimFail)
```

| Surface | Responsibility | Examples |
|---|---|---|
| `driver` | Session lifecycle, HTTP RPC, record tailing, per-step watchdog | `start()`, `stop()`, `restart()`, `step(title, fn)` |
| `player` | Real player actions (keyboard-first) | `talk()`, `use()`, `skill()`, `takeAll()`, `steal()`, `travel()`, `fight()`, `attackTarget()` |
| `fixture` | Patched test setup (blocked in earned specs) | `spawnItem(pid, count)`, `spawnEnemy(pid, slot)` (via `critter_attempt_placement`), `refillAp()`, `setAccuracy('low' \| 'high')` |
| `expect` | Structured assertions against the session record | `expect.hook(id, predicate)`, `expect.monitor(regex)`, `expect.noAnimFailures()`, `expect.noScriptErrors()` |

### Built-in `step(title, fn)` behavior

Wrapping any test step in `ctx.step("Flamer vs Robobrain [low]", async () => { ... })` automatically:

1. Announces `"Test: <title>"` above `dude_obj` (`float_msg` + `display_msg`) if on `field` or `combat-player-turn`.
2. Records a `step-start` marker in `session.jsonl` with a monotonic index.
3. Runs `fn` under a configurable watchdog timeout (catching infinite loops/hangs).
4. Checks the slice of `session.jsonl` produced during the step for crashes, player death, script errors and failed ranged attack sequences.
5. Emits a structured `StepResult` (`pass | fail | hang | crash | anim_fail`, `ms`, `detail`) for JSON reports and the desktop viewer.

## Phased rollout

- [ ] **Phase 1: `GameDriver` + automatic step announcements**
  - Extract a reusable HTTP `GameDriver` (`tools/driver.ts`) with watchdog + record slicing.
  - Wire `tools/spec.ts` `runStep()` to auto-announce `step.note` (or a generated action summary) via `float_msg` + `display_msg` when `announce !== false`.
- [ ] **Phase 2: Keyboard-first `Player` verbs**
  - Add `takeAll()` (`a`), `equip()`, `switchAttackMode()` (`n`), `openTown()` (`t`), and `useItem()` to `tools/play.ts`.
  - Keep `tools/spec.ts` JSON schema backward-compatible while adding `takeAll` and `equip` step types.
- [ ] **Phase 3: `Fixture` + `Expect` modules**
  - Build `tools/fixture.ts` (vault suit unlock, `spawnItem`, `spawnEnemy` with `critter_attempt_placement`, `refillAp`, `heal`, `setAccuracy`, knockback backstop) and enforce that `fixture.*` fails fast when `spec.isolated !== true`.
  - Build `tools/expect.ts` (`hook`, `monitor`, `gvar`, `noScriptErrors`, `noAnimFailures`).
- [ ] **Phase 4: Migrate matrix & probes**
  - Refactor `tools/probe-combat-matrix.ts` to use `TestContext` (`driver` + `player` + `fixture` + `expect`) as the reference example for auto-generated tests.
  - Incrementally migrate stages of `tools/probe-fork-suite.ts` onto the same harness (no big-bang rewrite).

## Non-goals

- Do not rewrite existing working `specs/*.json` files (keep full backward compatibility).
- Do not allow `fixture.*` calls inside earned campaign specs (preserves the proof boundary between real play and patched probes).

## Open decisions

1. **Announcements in earned specs:** should `float_msg(dude_obj, ...)` run by default in *all* specs, or only in `isolated` specs / when `--announce` is set (since `float_msg` uses `eval`, which touches the script engine)?
2. **Phase order:** start with Phase 1 + Phase 3 (so auto-generated matrix/probe tests immediately use the new harness), or Phase 1 + Phase 2 first (focused on gameplay specs)?
