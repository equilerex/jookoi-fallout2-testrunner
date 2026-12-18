# Standardized test harness (Playwright-style driver, fixtures and assertions)

Date: 2026-12-18. Status: revised draft (post-review).

Unifies automated playthroughs and matrix/auto-generated probes behind one persistent HTTP driver, programmatic engine controls (no hardcoded pixel coordinates), and a strict split between real play (`player.*`) and patched setup (`fixture.*`).

## Scope and boundaries

- **No legacy `specs/*.json` compatibility.** Existing spec files are throwaway quick tests and will be rewritten onto the new harness.
- **Keep `tools/probe-fork-suite.ts` custom.** It tests low-level engine/sfall internals with custom global scripts (`tools/probe-lib.ts`). It may share `GameDriver` where helpful, but is not forced into the playthrough harness.
- **Target users of this harness:** automated playthrough specs, matrix/auto-generated tests (`tools/probe-combat-matrix.ts`), and AI-driven reproduction scripts.

## Problem today

| Layer | Files | Current state | Gap |
|---|---|---|---|
| **Gameplay specs** | `tools/play.ts`, `tools/spec.ts`, `tools/f2.ts` | Direct HTTP `Ask` via `f2.ts`; `Player` verbs (`talk`, `use`, `skill`, `walk`, `travel`, `fight`) | No programmatic inventory/equip/use/throw/loot verbs; no non-invasive step announcements; no watchdog/auto-restart |
| **Matrix / probes** | `tools/probe-combat-matrix.ts`, `tools/probe-fork-suite.ts` | `probe-combat-matrix.ts` uses direct HTTP `fetch` (`rpc()`) + raw SSL; `probe-fork-suite.ts` shells out via `probe-lib.ts` | Re-implements RPC, watchdogs, announcements, and log parsing; ignores manual takeover (`exit 75`); `Player` fixes never reach probes |

## Core principles

1. **Strict split between Play and Fixture.**
   - `player.*` performs real player actions only (hotkeys, cursor clicks, and engine-enforced inventory actions on items the player actually owns). Allowed in both earned playthroughs and isolated tests.
   - `fixture.*` mutates state via `eval` / `teleport` (spawn items/enemies, refill AP, set stats/globals). Marks the session `patched: true` and throws immediately in non-isolated (`earned`) specs.
2. **Programmatic and keyboard-first input (never hardcoded X/Y).**
   - Screen resolutions and custom UI mods shift pixel layouts, so hardcoded coordinates break.
   - Prefer engine hotkeys (`a` Take All, `t` Town map, `1`-`7` quick-travel, `i` Inventory, `s` Skilldex, `c` Character, `b` Switch hands, `n` Attack mode, `m` Cursor, `space` End turn).
   - For inventory and item use (equipping weapons/armor, using stimpaks/drugs, throwing grenades, spending caps), expose programmatic engine commands in `test_agent.cc` that verify the player actually owns the item and respect game rules (slots, combat AP).
   - Fall back to dynamic screen coordinates from `observe` only where the engine has no hotkey or programmatic action (field target clicks).
3. **Engine-native announcements and automatic failure checks.**
   - Announcements use a built-in CE test-agent command (`{"cmd":"announce","text":"..."}`), not `setup`/`compile.exe`/`eval`. Why: `setup` requires `compile.exe`, runs SSL on every step, flips `patchedState`, triggers `ensureVaultSuit()`, and injects `monitor` lines that can trip `refusal` checks.
   - Every `step(title, fn)` automatically checks crashes, hangs, player death, script errors, and ranged attack animation failures (`"Something went wrong with a ranged attack sequence!"`).
4. **One persistent HTTP transport with manual-takeover safety.**
   - `GameDriver` (`tools/driver.ts`) implements `Ask` (`{ ok, result, error, feed, screen }`), passes `client` for `f2.ts` interrupt tracking, enforces per-step watchdogs, and auto-restarts on hang/crash.
   - **Never fight the human.** On `{ takeover: true }` (`interrupted: manual takeover`), `GameDriver` throws `ManualTakeoverError`, exits with code `75`, and never auto-restarts or force-stops the game.

## Target API shape

```text
Playthrough / Matrix / Auto-Generator / AI Agent
        │
        ▼
  TestContext (tools/harness.ts)
   ├── driver   (tools/driver.ts: persistent HTTP Ask, watchdog, takeover exit 75, auto-restart)
   ├── player   (tools/play.ts: real actions only — talk, use, skill, walk, travel, fight, takeAll, equip, useItem, throwItem)
   ├── fixture  (tools/fixture.ts: patched setup only — spawnItem, spawnEnemy, refillAp, heal, setAccuracy, teleport)
   └── expect   (tools/expect.ts: assertions — hook, monitor, gvar, noScriptErrors, noAnimFailures)
```

| Surface | Responsibility | Key methods |
|---|---|---|
| `driver` | Session lifecycle, HTTP `Ask`, record slicing, watchdog, takeover handling | `start()`, `stop()`, `restart()`, `ask()`, `sliceSince(index)` |
| `player` | Real player actions (hotkeys + programmatic owned-inventory actions) | `talk()`, `choose()`, `use()`, `skill()`, `walk()`, `travel()`, `openTown()`, `takeAll()`, `equip()`, `useItem()`, `switchHand()`, `switchAttackMode()`, `fight()` |
| `fixture` | Patched test setup (throws when `isolated !== true`) | `spawnItem(pid, count)`, `spawnEnemy(pid, tile)` (via `critter_attempt_placement`), `refillAp()`, `heal()`, `setAccuracy('low' \| 'high')`, `teleport()` |
| `expect` | Structured assertions over the step's `session.jsonl` slice | `hook(id, predicate)`, `monitor(regex)`, `gvar(id, value)`, `noScriptErrors()`, `noAnimFailures()` |
| `harness` | Top-level `TestContext` + `step(title, fn)` wrapper | `createContext(opts)`, `ctx.step(title, fn)` |

### Built-in `ctx.step(title, fn)` lifecycle

1. Sends `announce` (`Test: <title>`) to the engine if on `field` or `combat-player-turn` (zero SSL/eval, safe in earned runs).
2. Records a `step-start` marker in `session.jsonl` via `note` with a monotonic index and captures the current record offset.
3. Runs `fn` under a configurable watchdog timeout (catching infinite loops/hangs).
4. Scans the `session.jsonl` slice produced during the step for crashes, hangs, player death, script errors, and ranged attack animation failures.
5. Emits a structured `StepResult` (`pass | fail | hang | crash | anim_fail`, `ms`, `detail`) via `note` for JSON reports, `tools/digest.ts`, and `tools/f2-viewer.py`.

## Phased rollout

- [ ] **Phase 0: Engine test-agent additions (`../jookoi-fallout2-ce-forked`)**
  - Add `{"cmd":"announce","text":"..."}` in `src/test_agent.cc` calling Fallout 2's float-text and monitor display directly (no SSL/eval, no `patchedState` mutation).
  - Add programmatic inventory commands in `src/test_agent.cc` operating strictly on `gDude->data.inventory` (no spawning): `inventory_list` (backpack, left/right hand, armor, caps), `inventory_equip` (by PID/slot, respecting ownership and combat AP), and `inventory_use` (use/consume item on self or target tile).
  - Rebuild CE fork and sync exe to runtime folder.
  - **Verify:** Send `announce`, `inventory_list`, `inventory_equip`, and `inventory_use` over `tools/f2.ts raw` in a live `vanilla` session; confirm `inventory_equip` refuses a PID not in inventory and `announce` does not mark `patched: true`.

- [ ] **Phase 1: `GameDriver` + viewer/digest step records**
  - Build `tools/driver.ts` exposing an `Ask`-compatible HTTP client with per-action watchdog, record slicing, `client` registration, and `ManualTakeoverError` (`exit 75`, never restarts or force-stops on takeover).
  - Wire `tools/f2.ts` `runSpecFile` / `runSweep` / `runCrawl` to reuse `GameDriver` (one HTTP client instead of separate `ask()`/`rpc()` copies).
  - Update `tools/f2-viewer.py` and `tools/digest.ts` to decode `step-start` and `StepResult` `note` records cleanly.
  - **Verify:** Run a live session with `GameDriver`, trigger MANUAL in the viewer to confirm clean `exit 75` without closing the game, and confirm `step-start`/`StepResult` render in `f2-viewer.py` and `digest.ts`.

- [ ] **Phase 2: Programmatic & keyboard-first `Player` verbs**
  - Add `takeAll()` (`a`), `openTown()` (extracted from existing `travel()` `t` + `1` flow), `switchHand()` (`b`), `switchAttackMode()` (`n`), `equip(pid, slot)` (via `inventory_equip`), and `useItem(pid, target?)` (via `inventory_use`) to `tools/play.ts`.
  - Update `tools/spec.ts` to use the new step types cleanly (no legacy schema shims needed) and update `USAGE.md` / `SPEC-GUIDE.md`.
  - **Verify:** Run an earned playthrough script that loots a container (`takeAll`), equips a weapon from inventory (`equip`), uses a healing item (`useItem`), and switches attack modes (`switchAttackMode`) with `patched: false` in `digest.txt`.

- [ ] **Phase 3: `Fixture`, `Expect`, and `TestContext` (`tools/harness.ts`)**
  - Build `tools/fixture.ts` (`spawnItem`, `spawnEnemy`, `refillAp`, `heal`, `setAccuracy`, `teleport`, knockback backstop) and fail fast when `isolated !== true`.
    - Use `critter_attempt_placement` in `spawnEnemy`: stacking 3 critters on the same tile and firing a flamethrower caused a real multi-hex crash in earlier testing.
    - Reuse `tools/f2.ts`'s existing `ensureVaultSuit()` instead of duplicating it.
    - Handle `setAccuracy` cleanly (avoid delta-stacking bugs from repeated `set_critter_stat` / `critter_mod_skill` calls).
  - Build `tools/expect.ts` (`hook`, `monitor`, `gvar`, `noScriptErrors`, `noAnimFailures`).
  - Build `tools/harness.ts` (`createContext`, `TestContext`, `ctx.step(title, fn)`).
  - **Verify:** Unit-test `fixture.*` rejection when `isolated !== true` and `expect.*` against a recorded `session.jsonl`; live-test `spawnEnemy` with multi-hex critters (Brahmin, Robobrain, Deathclaw).

- [ ] **Phase 4: Migrate combat matrix (and optional suite cleanup)**
  - Refactor `tools/probe-combat-matrix.ts` onto `TestContext` (`driver` + `player` + `fixture` + `expect`) as the reference template for auto-generated tests.
  - Optionally swap `tools/probe-fork-suite.ts` transport helpers onto `GameDriver` where it reduces boilerplate, without forcing its custom engine checks into the playthrough harness.
  - **Verify:** Run `node tools/probe-combat-matrix.ts --limit 5` and confirm pass/hang/anim_fail reporting, auto-restart on simulated hang, and clean `exit 75` on manual takeover.

## Non-goals

- Do not allow `fixture.*` calls inside earned campaign specs (preserves the proof boundary between real play and patched probes).
- Do not hardcode screen X/Y coordinates for inventory or UI controls.
- Do not force `tools/probe-fork-suite.ts` into the playthrough spec format.
