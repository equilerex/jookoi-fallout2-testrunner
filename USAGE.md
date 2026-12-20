# Using the test runner

Reference for people and AI agents driving the Fallout 2 CE test runner. State as of `2026-12-17`. Keep current with every change to `tools/f2.ts` or the engine agent.

## Contents

- [Setup](#setup)
- [Sessions and manual control](#sessions-and-manual-control)
- [Commands](#commands)
- [Output, events, and cursors](#output-events-and-cursors)
- [Interactive play and character setup](#interactive-play-and-character-setup)
- [Test specs](#test-specs)
- [Level-up](#level-up)
- [Crawl, sweep, watch, and digest](#crawl-sweep-watch-and-digest)
- [Route planning and discovery](#route-planning-and-discovery)
- [Probes, parity, and combat matrix](#probes-parity-and-combat-matrix)
- [TypeScript harness](#typescript-harness)
- [Records, findings, and status](#records-findings-and-status)

---

## Setup

**Requirements:** Node 24, Windows, and the bundled engine in `engine/fallout2-ce.exe`.

**Fastest setup:** Run `npm start` to open the viewer, then click **Set up folders** (also auto-opens when a game folder is missing, or via `test:ce` / `test:fork`). Writes `f2.local.json`.

### Manual setup

1. **Rebuild engine bundle (optional):** Use Visual Studio Build Tools CMake on the test-agent fork, set `F2_ENGINE_BUNDLE_SOURCE` to the resulting executable and run the bundle command from this checkout:

```powershell
npm run engine:bundle
```

2. **Prepare game folder:** Pick an existing install. Set `windowed=1` in `fallout2.cfg` and `WINDOWED=1` in `f2_res.ini`.
3. **Create `f2.local.json`** (repo root, gitignored, paths relative to repo):

```json
{
  "gameDir": "_runs/vanilla",
  "engineExe": "engine/fallout2-ce.exe"
}
```

- **Non-destructive launch:** The runner launches `engineExe` from its own build/bundle folder with `gameDir` as working directory. It never overwrites the game install. If `engineExe` is omitted, it launches `engine/fallout2-ce.exe`.
- **`compiler`:** Only needed for `setup` and Vault Suit/Pip-Boy unlock.

> [!WARNING]
> Clicks fail in fullscreen. Always keep `windowed=1` in `fallout2.cfg` and `WINDOWED=1` in `f2_res.ini`.

The bundled modder scripts read `compiler`, `headers` and `gameDir` from the same file. An optional `modder` object can override these with `compiler`, `headers`, `game_dir`, `mod_dir` and `decompiler`.

Interactive CLI starts and runs also open setup when configuration is missing. Saving creates the ignored local file. Headless runs can pass --game-dir. The viewer preselects the bundled Windows engine.

Session records, recordings and checkpoint copies live under _runs/games/<id>/, keyed by the absolute game directory. Existing logs and checkpoints stay where they were. Game saves still use the selected installation. Use npm run test:ce:build only with a configured CMake build directory (F2_BUILD_DIR or buildDir in the local config). Parity uses parity-tests by default. Set parityDir or pass --dir to parity.ts to include an additional suite.

### Profiles and multiple folders

Group `gameDir`, `engineExe`, and optional `speed` (`100` to `1000`, default `1000`) under `"profiles"` in `f2.local.json`:

```json
{
  "profiles": {
    "vanilla": {
      "gameDir": "_runs/vanilla",
      "engineExe": "engine/fallout2-ce.exe"
    },
    "mymod": { "gameDir": "_runs/mymod" }
  },
  "profile": "vanilla"
}
```

- **Select profile:** `--profile NAME`, `F2_PROFILE=NAME`, or `"profile"` in `f2.local.json`.
- **Override precedence:** `--game-dir`, `--engine`, `F2_GAME_DIR`, and `F2_ENGINE_EXE` override profiles. A profile `engineExe` overrides `<run folder>/f2-defaults.json`.
- **Multiple folders:** Set `F2_GAME_DIR` per command so each folder gets its own session. `<run folder>/f2-defaults.json` (e.g. `{"speed": 100}`) overrides speed or pins `engineExe` for that folder.

---

## Sessions and manual control

### Start a session

Run `node tools/f2.ts sessions` first. Match a live ID, profile and resolved game folder against `profiles` in `f2.local.json`. Reuse the intended session. For Mutants Rising use `mutants-rising`. Use `vanilla` only for standard Fallout 2. If only vanilla is running, leave it alone and use a distinct ID for MR. Check for overriding `--game-dir` or `F2_GAME_DIR` before launch. Never fall back to vanilla when the mod profile is missing.

For a new MR session use `node tools/f2.ts start --profile mutants-rising --session mr-check --speed 1000`. Check `sessions` again before sending actions. The window may open behind others with the title **FALLOUT II**. New-game lines can play before the initial teleport even on MR.

For a [quick fix check](.agents/skills/jookoi-fallout2-reproduce-issues/SKILL.md), use one map and one trigger. Check for an existing actor before spawning one. Earlier spawns can persist across `goto` and consume the same trigger. At speed 1000 try `wait 12` for a timed `map_update_p_proc`, then observe. This is a starting estimate. Report only what the prepared state demonstrated. If the compiled script is stale, identify the mismatch and use an authorized fixed runtime or report unverified. Skip installation changes.

```powershell
node tools/f2.ts start --map <map-name.map> --session <id>
node tools/f2.ts start --map <map-name.map> --tile <tile> --elevation 0 --character 1 --session <id>
```

| Flag | Effect |
|---|---|
| `--session <id>` | Session ID (or `F2_SESSION=<id>`). Pass on `start` and every follow-up command. Own session file and port. |
| `--map NAME.map` | Teleport to a map file from the mod's `maps/` folder. Recorded as `patched` (forbidden in story routes). Without it, starts a normal new game. |
| `--tile N`, `--elevation E` | Landing hex/elevation. Without `--tile`, uses the map's entry point. Get tiles from `observe`. |
| `--character N` | Press "next" `N` times among premade characters. |
| `--checkpoint NAME` | Start from a saved checkpoint instead of a new game. |
| `--setup FILE.json` | Prepare character/world state before control returns. |
| `--speed N` | Game speed `100` to `1000` (default `1000`). Clicks always run at normal speed. Change later with `speed N`. |
| `--verbose yes` | Persist full telemetry to `session.jsonl`. Default saves meaningful events and action evidence (live viewer always gets full in-memory stream). |
| `--instance yes` | Approve a parallel run copy under `_runs/f2-instances/<game>/<id>`. Each parallel copy needs its own `--instance yes` and session ID. |
| `--label TEXT` | Label written on line 1 of `session.jsonl`. Fallback order: `--label`, `F2_RUN_LABEL`, session ID (`run` uses `spec: <name>`, `npm run test:ce` uses `test:ce`, viewer uses `manual`). |
| `--shared yes` | Legacy alias for direct-folder mode (default). |

### Session rules and window behavior

- **One session per game folder:** Conflicting starts are refused. Stop the active session or use `--instance yes`.
- **New run in the current window:** `node tools/f2.ts run <spec.json>` returns an active game to the main menu through the test-agent protocol, then starts New Game in that process. The viewer never silently redirects controls to another live session; session labels show profile and game-folder scope.
- **Unmarked instance folders:** Existing instance folders without a valid runner marker are preserved and refused. Inspect before picking another ID.
- **Background window:** Opens windowed behind other windows (`--test-window=shown`, `windowed=1` enforced) and never steals focus while loading. Click it to bring forward. Hidden mode is disabled.
- **Desktop helper:** `start` opens the Python/Tkinter helper as soon as the engine process launches (before game readiness), then selects the new session when it appears. It reuses the existing helper window.
  - Retains ended sessions in the dropdown, stays on top by default (toggle **Always on top**), and restores window position.
  - Browses logs on Windows/macOS/Linux. Live controls require the same host. Override Python via `F2_VIEWER_PYTHON` (default `pythonw`/`python` on Windows, `python3` on macOS/Linux).
- **Jump caveats:** Unearned areas (rank, affection) react wrongly to jumps. Prefer an earned save. Forced globals test one handler, not reachability. Set variables before jumping so map-load guards see them. Fresh characters may be attacked on sight in hostile maps.

### Hold, manual mode, interrupt, and stop

| Command | Effect |
|---|---|
| `node tools/f2.ts hold on\|off` | Stops auto-close on timeout, hang, or end of `run`/`crawl`. `stop` still works. `status` shows `held`. Enabled by viewer manual controls. See [desktop-helper.md](docs/desktop-helper.md). |
| `node tools/f2.ts manual on\|off --session ID` | Enables real mouse/keyboard, sets speed `100`, holds session, refuses test commands (`interrupted: manual takeover`, exit `75`). Ends any running `run`/`crawl`/probe. Needs fork `control` command. |
| `node tools/f2.ts interrupt` | Stops the `run`, `crawl`, `sweep`, or probe driving the session (exit `75`). Leaves the game open. Used by viewer **Run test**. |
| `node tools/f2.ts stop [--force yes]` | Closes game and session. Settles active automated combat first. In manual mode, refuses during combat unless `--force yes` is passed (`--force yes` also skips automated settlement). |

- **Vault Suit / Pip-Boy unlock:** Entering manual mode, jumping (`start --map`/`goto`), or running a non-readonly `setup` unlocks the Vault Suit and Pip-Boy once (`set_pipboy_available(1); refresh_pc_art;`) when `compiler` is configured. Prevents missing-FRM errors on the Tribal sprite. Clean walkthroughs and equipped armor are untouched.
- **Viewer recovery.** Finishing a check does not require `stop`. It ends the game and can take the viewer down too. If only the viewer is missing, use `pythonw tools/f2-viewer.py --session-file .f2-session-id-ID.json` with the live session ID from the repo root. Leave the game running.
- **Runner log:** `.f2-runner.jsonl` (gitignored) records starts, start failures, verdicts, manual mode, interrupts, and stops (shown as **RUNNER** rows in viewer). A runner exits 30s after its game closes. You can reuse the session ID during that interval. Delayed cleanup checks the runner token before removing the session file.

---

### Record a session

On Windows, install a recent FFmpeg with `gdigrab` and `hwnd=` support on PATH or run `python -m pip install imageio-ffmpeg`. The runner checks PATH first.

```powershell
node tools/f2.ts video on --session ID
node tools/f2.ts video off --session ID
```

Replace `ID` with the running session name. Recording is off by default. Use `video on --speed 200 --session ID` to change the recording speed (100 to 1000 percent, default 100). Stop recording before changing speed again. Recording leaves manual control and automatic test shutdown unchanged. The widget's **Record video** and **Stop video** use these same commands.

The runner captures the game window at 30 fps without audio. Keep it unminimized. Each clip goes to `_runs/games/<id>/f2-sessions/<timestamp>/video-<milliseconds>.mp4`. Stop returns the file path and restores the session speed. Ending the game also ends capture.

## Commands

Run `node tools/f2.ts help` or `<command> --help` (`-h`) for CLI help without starting a game.

| Command | Action |
|---|---|
| `observe [--radius N]` | Player state and nearby objects. Reachable exits include `id`, `toMap`, `toElevation` (named route exits require matching identity in CE action list). |
| `click X Y [--right]` | Left click, or right click to switch cursor. Returns `reason`, start tile, end tile. |
| `drag X1 Y1 X2 Y2` | Hold left button between points (inventory, loot, steal). Get coordinates from `screenshot`. |
| `key K` | Single char or `space`, `enter`, `esc`, `up`, `down`, `left`, `right`. |
| `goto --map NAME.map [--tile N] [--elevation E]` | Teleport to another map (`patched`). |
| `center TILE` | Scroll view to tile. |
| `screenshot FILE.png` | Save PNG in the session folder. |
| `speed PERCENT` | Change game speed (`100` to `1000`). |
| `save NAME`, `load NAME` | Create or load checkpoint. Saving requires walking around. `load` works during unexpected fights and warns if mod/engine changed. |
| `saves [--all yes]` | List milestones with date, map, `patched`, and staleness reason. |
| `point TILE [--beside yes]` | Screen point of a hex, or the hex next to it. |
| `toward TILE` | Farthest on-screen hex toward an off-screen tile. |
| `setup FILE.json` | Patch character or world state. |
| `raw --json '<cmd>' [--expect TYPE]` | Send raw v2/v3 test-agent JSON command and wait for reply `TYPE`. |
| `run SPEC.json` | Start fresh new game (or `start.checkpoint`), execute spec, leave session open. |
| `fight [--sturdy yes]` | Settle current combat on named live session (also auto-invoked by ordinary runner actions). |
| `sweep [--minutes N] [--targets N] [--fight no]` | Try every reachable target on current map. |
| `wait SECONDS` | Collect game output for N seconds. |
| `status` | Current screen, heartbeat age, last action, latest meaningful event. |
| `monitor [--seconds N]` | Watch heartbeat and progress during long runs without reading raw logs. |
| `listen [options]` | Stream filtered live NDJSON feed from in-memory buffer. |
| `sessions [--prune yes]` | List active session IDs, PIDs, and game folders. |
| `stop [--force yes]` | End game and session. |

### `listen` options

```powershell
node tools/f2.ts listen --session <id> --types event:door-opened,observe --fields name,reply,map,player.tile,objects[].name --from now --seconds 30
```

- **Range:** `--from now` (default) or `--from start` (replays in-memory buffer). Duration `--seconds` `1` to `600` (default `30`). Poll interval `100` to `5000` ms.
- **Default types:** Dialog, meaningful events, errors, action results, intent, sparse heartbeat. Excludes noise (music, ambient floats).
- **Filtering:** `--types event` selects all events. `--types event:music,observe` selects specific ones. `--fields` supports dotted paths and `[]` array projection (`time` and `type` are always emitted). Does not affect viewer or saved-log policy.

---

## Output, events, and cursors

Every command prints lines emitted by the game, then its result. Ambient shouting prints once per speaker per command (full stream is in `session.jsonl`).

### Output line types

| `type` | Source |
|---|---|
| `monitor` | Message window. `"You cannot get there"` means refused. |
| `dialog` | NPC reply and options. Choose with `key 1` to `key 9`. |
| `float` | Overhead text. |
| `popup` | Message box. |
| `event` | Engine action (reliable proof). |
| `issue` | Debug log line matching an error pattern. |
| `crash`, `error` | Process exit or refused command. |
| `heartbeat` | Current screen and agent liveness (every 5s and on screen changes). |

### `observe` fields

Returns map, player (`tile`, `hp`, `ap`, `cursor`, `hand`, `ammo`), and objects sorted nearest by walking distance:

| Field | Meaning |
|---|---|
| `kind` | `critter`, `corpse`, `door`, `container`, `item`, `scenery`, `exit` |
| `dist`, `steps` | Straight-line hexes, walking hexes to stand beside it (`steps: -1` = unreachable) |
| `at` | Screen point for `click`. Missing = off-screen or covered (`center` tile, then `observe` again) |
| `talk`, `open`, `walkAp` | Can talk, door open state, AP cost to walk there (combat) |
| `side`, `hostile` | `ally`, `hostile`, `neutral`. `hostile: true` in combat only (`fight` attacks hostiles only) |

### Engine events (`type: "event"`)

Events are authoritative proof. UI text may arrive before, after, or not at all. `action-done` also reports `from` and `tile`.

| `name` | Fields | Meaning |
|---|---|---|
| `script` | `proc`, `script`, `tile`, `target` | Engine started a procedure (`talk_p_proc`, `use_p_proc`, `pickup_p_proc`, `use_obj_on_p_proc`, `use_skill_on_p_proc`, `spatial_p_proc`, `damage_p_proc`, `destroy_p_proc`, ...) |
| `door-opened`, `door-closed` | `tile` | Door state changed |
| `variable` | `id`, `from`, `to` | Global variable changed (quest/world state) |
| `combat-start`, `combat-end` | `combatants` (on end) | Fight started/ended. End list has `side`, `hp`, `dead`, `knockedOut`, `fled` for everyone on level |
| `attack` | `by`, `at` (name, `side`, `team`, `hp` after, `tile`), `hit`, `damage` | Any attack, including NPC vs NPC |
| `flee` | `who` | Critter started fleeing |

💡 To diagnose a fight, read `event` and `monitor` lines in order. Failed spec steps keep their events in the report.

### Cursor modes and Look behavior

`cursor` maps to `gameMouseGetMode()` (`game_mouse.h`). Out of combat, `key m` cycles `0` and `1` (`2` is combat-only).

| Value | Engine | Runner | Click action |
|---|---|---|---|
| `0` | `MOVE` | walk | Walk |
| `1` | `ARROW` | pointer | Talk, use, pick up, look |
| `2` | `CROSSHAIR` | attack | Attack (combat only) |

- **Hover vs examine:** A pointer click rests 300ms (`kMoveMs`), then presses 80ms (`kPressMs` in `test_agent.cc`).
- **Hover (`look_at_p_proc`):** 300ms rest triggers the engine's 250ms hover (`objectLookAt`).
- **Short press:** Calls `objectExamine` (`description_p_proc`) on walls/plain scenery, or talks to talkable critters.
- **Critter description:** Needs the held action menu (Look entry). A normal click is too short.

---

## Interactive play and character setup

### Interactive loop

- **Text first:** Decide from `observe` and command output. Screenshots cost tokens (use only when text is insufficient or for evidence).
- **Act and verify:** `observe` -> pick one action and expectation -> act -> compare output.
- **Monitor long runs:** Run `node tools/f2.ts monitor --seconds 60` in another terminal. Review via `digest.txt` and viewer `errors only` / `engine log` filters.
- **Refusals:** Never repeat a refused action unchanged. Stop and report after two surprises.
- **Engine mapping:** See [_architecture/docs/gameinteraction-engine-map.md](_architecture/docs/gameinteraction-engine-map.md).

Example (talk to an NPC):

```powershell
node tools/f2.ts observe          # get NPC screen coordinates
node tools/f2.ts key m            # switch to pointer cursor
node tools/f2.ts click 352 49     # walk and open dialog
node tools/f2.ts key 1            # pick option 1
```

### Prepared character (`setup`)

Test setup, not play. Recorded as `patched`.

```json
{
  "experience": 5000,
  "items": [[41, 100], [40, 3]],
  "globals": { "961": 1 },
  "heal": true,
  "script": ["critter_heal(dude_obj, 10);"]
}
```

- `items`: `[pid, count]` pairs.
- `globals`: global variable index to value.
- `script`: raw SSL lines.

---

## Test specs

See [SPEC-GUIDE.md](SPEC-GUIDE.md) for authoring rules and `specs/` for examples. Select **vanilla** and **Arroyo opening** to run [the generated opening](specs/campaign/vanilla/arroyo-opening.json) from New Game. Live validation is incomplete. Regenerate with `node tools/plan.ts specs/campaign/vanilla/arroyo.route.json --graph <vanilla-snapshot.json> --out specs/campaign/vanilla/arroyo-opening.json`. The [campaign map](specs/campaign/vanilla/main-quest-map.md) provides context. **Runner usage** opens USAGE.md. The test picker shows only specs for the selected profile with `picker.include: true`, a start object (including `{}` for New Game) and steps. Unmarked diagnostics stay hidden.

- **Play by default:** Starts at new game or checkpoint and walks. `start.map`, `tile`, `elevation`, `setup`, and `goto` are refused unless `"isolated": true` (isolated specs do not prove reachability).
- **Profiles:** Set `"profile": "<name>"` from `f2.local.json`. `run` refuses a session running another game. Omitted = `vanilla` in viewer. `specs/*.json` is gitignored unless unignored by name.
- **Failure handling:** Stops on first failed step, takes screenshot, writes `<spec>.report.json`.
- **Dialog discipline:** Pick options intentionally from the dependency graph and assert the reply. Random picking is for `sweep` only.
- **Per-step checkpoints:** Off by default (~6s per quick save). Set `"checkpoints": true` to save before each allowed step (failure prints restart command). `save` steps always save.

```json
{
  "name": "Talk to an NPC",
  "isolated": true,
  "start": { "map": "<map-name.map>", "tile": 12345, "setup": { "heal": true } },
  "steps": [
    {
      "do": "talk",
      "who": "Example NPC",
      "expect": { "dialog": "Example greeting", "event": { "name": "script", "script": "EXAMPLE.int" } }
    },
    { "do": "choose", "option": "I want information" }
  ]
}
```

### Step actions (`do`)

| `do` | Fields and rules |
|---|---|
| `talk` | `who`, `tile`, or `script` (`scripts.lst` line number) |
| `choose` | `option`: text pattern or number |
| `leave` | Finish a conversation with only its final exit option left |
| `use` | `name`, `tile`, `kind`, `pid`. For doors, pair `beforeOpen` with `expect.open` on the same live object. `reachable: true` filters unreachable objects (ignores traps). |
| `loot` | Unique reachable container by `pid`, `name`, or `tile`. Requires `expect.itemGain` (`pid`, positive `count`). Uses Take All (transfers other items too) and checks exact top-level inventory delta. |
| `skill` | `skill` (skilldex name), `tile` or `name`, `kind`. Door lockpicking (`expect.locked: false`) also supports `pid`, `script`, `attempts` (default `1`, max `10`). |
| `walk` | `tile` (fixed geometry) or semantic `who`/`name`/`script`/`pid` + optional `kind` (`reachable: true` filters unreachable). |
| `exit` | `to`: map name from `observe` or `"world map"`. Walks onto exit grid. `expect.mapIndex` and `expect.elevation` constrain selection and verify arrival. |
| `travel` | `to`: known town on the world map. |
| `save`, `load` | `name` (milestone checkpoint). |
| `goto` | `map`, `tile`, `elevation` (jump, requires `isolated: true`). |
| `key`, `wait`, `fight` | `key`, `seconds`, or `sturdy` (diagnostic setup healing, default `false`), optional `survivalAid`, and `limits`. |

**`expect` fields:** `dialog`, `heard` (text patterns), `screen`, `map`, `mapIndex`, `elevation`, `tile`, `open`, `locked`, `itemGain`, `event` (every given field must match one engine event).

### Semantic walk, lockpick, and fight rules

- **Semantic `walk`:** Re-resolves the moving actor after each segment (up to 8 replans). Refuses ambiguous names or repeated script IDs before moving. Fails with a reason if unreachable or stalled.
- **Lockpick (`specs/vanilla/foyer-lockpick.json`):** Door observations include `locked`, `jammed`, and script index.
  - Requires a unique reachable locked door, same object ID after skill use, and a matching skill event on scripted doors.
  - Retries only after confirmed dispatch while still locked and unjammed. Opening is a separate step.
- **New-game door proof:** `node tools/f2.ts run specs/vanilla/foyer-door.json --session foyer-proof` (then `stop`) proves exit grid, arrival, door ID, and open transition on English vanilla.
- **`fight` driver:** Advances all opponent turns, ends player turns with `space` when no attack/move fits current AP (preserving AP carryover), walks toward hostiles while AP allows, and picks torso on `combat-called-shot` (engine key codes `0` to `7`).
- **`fight` caps and stalls:** No default total-turn, combatant-count, or damage cap. Player death always fails.
  - Default stall guard: **8 consecutive player turns** with no hit, movement, flee, or hostile position/count change (enemy turns do not count).
  - Override via `"limits": { "maxTurns": 30, "maxIdleTurns": 8 }` (`maxTurns` counts player turns).

### Milestones

The engine has 10 save slots. Checkpoints copy a slot into `_runs/games/<id>/f2-checkpoints/NAME/` with no limit.

- **Create:** Spec step `{ "do": "save", "name": "elko-after-corben" }` or route node `{ "save": "elko-after-corben" }`.
- **Metadata (`NAME.json`):** Source spec/step, mod fingerprint (scripts, maps, protos), engine size, and `patched` (inherited from starting save. Missing history is `null` and reported as unknown in route attempts).
- **Stale warning:** Loading prints `WARNING` if the mod or engine changed (saves cache visited maps). Fix by rerunning the spec named in the warning.

### Route-wide interruption recovery

Add a root `interruptions` policy for incidental dialog and combat instead of scripting recovery at every waypoint:

```json
"interruptions": { "dialog": "advance", "combat": "fight", "seed": 7, "maxStepResumes": 2 }
```

- **`dialog` (opt-in):** `"advance"` (recognized leave option, else option 1) or seeded `"random"`.
- **`combat`:** Uses the shared fight driver (`"fight"` accepted for clarity). Optional `survivalAid` uses a real item below its health threshold and replenishes it when empty; the proof reports aid use/refills. It also checks HP after each route action while on the field, so delayed damage can trigger aid before the next step. It marks the run as assisted. Do not combine with `sturdy` or AP cheats for gameplay routes.
- **Resume scope:** Settles and resumes interrupted `walk`, `exit`, and `travel` within `maxStepResumes`. Never blindly replays `talk`, `use`, or target actions. Keep consequential dialogue as graph-planned `talk`/`choose` steps.

---

## Level-up

Pending level-ups are spent on the field before the first step and after every step (crawl does the same on the field). Dialog, combat, and the world map wait.

- **Disable (probes only):** `"leveling": "ignore"` skips pressing `c`. Never use in walkthroughs.
- **Escape is not opt-out:** Escape restores the character but still clears the level-up flag, re-granting points on the next open.

Default policy (replaced by a spec's `leveling` object):

```json
"leveling": {
  "skills": [
    { "name": "speech", "until": 120 },
    { "name": "science", "until": 100 },
    { "name": "repair" }
  ],
  "perks": "random",
  "seed": 1
}
```

| Field | Behavior |
|---|---|
| `skills` | Spend in order. `until` is a ceiling. Omitted `until` fills to game max. Names are lowercase `skill_defs.h` (Science `12`, Repair `13`, Speech `14`). Leftovers go to the first listed skill accepting them. |
| `perks` | `"random"`, `"skip"` (leaves perk owed, spends skills), or array of perk IDs (takes first offered). Tag (`51`) and Mutate (`52`) are never picked (if only options, presses Escape and fails). |
| `seed` | Deterministic random perk pick (`crawl` uses `--seed`). Chosen perk logs as `levelUp` in `session.jsonl`. |

### Level-up proof and low-level protocol

`prove` is checked after steps (not `action-done`):

| `prove` field | Pass condition |
|---|---|
| `skillUp` | Each named skill increased from start |
| `skillSame` | Each named skill unchanged (`ignore`) |
| `unspent` | `0` |
| `perkUp` | Taken perk has a higher rank |
| `screen` | `field` |

- **Editor state (`editor`):** Reads `open`, `creation`, `perkDialog`, `unspent`, `level`, `owed`, `levelUp`, `options`, `current`.
- **Spend (`skill_add N`):** Spends one purchase only while editor is open, creation is off, and perk list is closed. Done = `d`, Cancel = `Escape`.

---

## Crawl, sweep, watch, and digest

### Crawl (chaos monkey)

```powershell
node tools/f2.ts crawl [--allow VERBS] [--deny VERBS] [--config FILE.json] [--minutes N] [--maps N] [--stay yes] [--targets N] [--walks N] [--seed N]
```

- **Behavior:** Talks to every NPC (trying options), uses objects, applies inventory items, uses skilldex skills, and walks to reachable places once. Skips previously blocked targets. Same seed repeats choices.
- **Safety and map flow:** Saves a recovery checkpoint on the first safe map. On unexpected combat (without `fight`), logs target/door state, reloads checkpoint, and stops. Moves maps until `--maps` limit unless `--stay yes` (waits in bounded intervals after visiting unique places).
- **Default verbs:** `talk use items walk maps`. `--allow` sets exact list, `--deny` removes from default. Config JSON accepts `{ "allow": [...], "deny": [...], "seed": 5, "minutes": 10 }`.
- **Action verbs:** `talk`, `use` (doors/containers/scenery), `items` (script call, `patched`), `heal` (drugs on self/NPCs), `walk`, `maps`, `fight`.
- **Skill verbs:** `sneak`, `lockpick`, `steal`, `traps`, `firstaid`, `doctor`, `science`, `repair`. Opens skilldex (`s`) and clicks matching target (brought on screen first because skilldex cursor cannot scroll).
- **Output:** Prints digest, writes `crawl.report.json`, routes flags to digest and findings.
- **Not built yet:** Held action-menu Look, plant (reverse steal), shoot, throw, companions (`ek04`).

### Sweep

`node tools/f2.ts sweep [--minutes N] [--targets N] [--fight no]`

- Stress-tests all reachable critters, doors, containers, items, and scenery on the current map. Stops if the map changes.
- Reports findings, `unreachable` targets, and `stayedShut` doors (with game message).
- Not a quest-coverage measure (can loop on background chatter). Use a guided route for dependency-graph coverage.

### Watch a planned route

```powershell
node tools/watch.ts <route.json> --mod <staged-mod> --game-dir <run-copy> [--source <editable-scripts>] [--plan-only]
```

- Compiles available SSL sources to a temp folder, extracts CE graph/conditions, plans route, stages `.int`/`.msg` into `<run-copy>`, runs once, and watches only the route's script, header, `.msg`, and `scripts.lst` inputs.
- `--mod` stays read-only. Use `--source` if editable SSL files live outside `--mod`. `--plan-only` prints route and watched files without launching the game. Uses the run folder's CE fork build.

### Digest

Raw sessions emit ~1,000 lines/minute. Always read the digest first, never the full `session.jsonl`.

```powershell
node tools/digest.ts [latest|FOLDER]
```

- **Output (~15 lines):** Verdict, failed step/screenshot, deduplicated red flags (counts + prior action), script-error call sites/counts, maps, dialogs, events, milestones.
- **Auto-written:** `run` prints digest at end. Game exit writes `digest.json` and `digest.txt` in the session folder. Panel groups repeated script errors by call site with cumulative counts. See [TELEMETRY.md](TELEMETRY.md).

---

## Route planning and discovery

### Goal-node planner (`tools/plan.ts`)

Goal/dialog planner, not a full campaign autopilot. Review generated specs for starting state, combat readiness, local movement, hazards, and proof. See [SPEC-GUIDE.md](SPEC-GUIDE.md).

```powershell
node tools/plan.ts <route.json> --graph <graph.json> --mod <mod-folder> --out <spec.json>
node tools/f2.ts run <spec.json>
```

Route JSON has `start` (spec start + `town`, `state` e.g. `{"696": 0}`), optional `character` (`intelligence`), and `nodes`:

| Node | Effect |
|---|---|
| `variable:<id>=<value>` | Talks to whoever sets that variable to that value (cheapest path), then leaves. Add `by <script>` to constrain to one script. |
| `talk:<script>` | Opens dialog with the actor running that script. |
| `town:<town-name>` | Opens world map and travels there. |

- **Filtering:** Skips options impossible under known state, avoids offending options, and prints assumed conditions (read them).
- **Defaults:** Generated specs enable `interruptions` (`dialog: "advance"`, `combat: "fight"`, up to 3 movement resumes). Override with `route.interruptions`. Travel/exit helpers advance incidental dialog and bound encounters.
- **Semantic dialog matching:** Uses CE live menu generation, speaker/script identity, and handler procedure.
  - Matches a unique handler without a message ID. Disambiguates duplicates via message-list/message ID. Proc `0` is not dispatchable.
  - CE rechecks the token on consumption and the runner waits for the handler report + fresh menu generation. Never falls back to displayed text or menu index.
- **Not built yet:** Intra-town `map:`, `quest:`, non-dialog goals (items, fights).

### Automated route discovery (`tools/route.ts`)

```powershell
node tools/route.ts index   --graph <graph.json> [--mod <mod>] --work <dir> [--lang english] [--request <req.json>] [--findings <FINDINGS.md>]
node tools/route.ts index   --profile vanilla --work <dir> [--lang english] [--refresh]
node tools/route.ts paths   --profile vanilla --from <script-node::proc> [--to <node::proc> | --goal-effect <eff> | --mode shortest-exit|coverage] [--forbid-effect <eff>] [--request <req.json>] --work <dir> [--limit 24] [--visits-per-procedure 2]
node tools/route.ts goals   --work <dir> [--limit 10] [--json]
node tools/route.ts search  --work <dir> [--request <req.json>] [--goal <id>] [--top 3] [--json]
node tools/route.ts survey  --work <dir> [--request <req.json>] [--goals all|id,id] [--search-goals all|id,id | --graph-only] [--expansions N] [--max-seconds 300] [--stall-seconds 60] [--top N] [--out <dir>]
node tools/route.ts explain --work <dir> [--goal <id>] [--candidate <id>] [--expand <id>] [--tokens 1200]
node tools/route.ts auto    --graph <graph.json> [--mod <mod>] --work <dir> [--request <req.json>] [--findings <FINDINGS.md>] [--json]
node tools/route.ts auto    --profile vanilla --work <dir> [--request <req.json>] [--refresh] [--json]
node tools/route.ts auto    --live --session <id> [--profile <name>] --graph <graph.json> [--mod <mod>] --work <dir> [--request <req.json>] [--json]
node tools/route.ts inspect --session <id> [--profile <name>] [--json]
node tools/route.ts act     --session <id> --verb <verb> --work <dir> [--profile <name>] [--target name|exit:dest|tile:N|id:N|pid:N|sid:N] [--option N|--code N]
node tools/route.ts export  --work <dir> [--candidate <id>] [--profile <name>] [--out <spec.json>]
node tools/route.ts attempt --work <dir> --id <attempt-id> [--action <id>|--target <id>|--goal <id>|--evidence <id>]
```

`index` also writes `route-mapping-<graphHash>-2.json`: beside the cached graph for `--profile`, or in `--work` for `--graph`. In the dependency viewer, choose one mapping directly or open its folder to select among several.

| Subcommand | Behavior |
|---|---|
| `index` | Validates graph, normalizes owners without merging ambiguous labels, keeps unknown locals/map/script vars as `unknown`, reports absent inputs/ambiguous bindings, indexes terminal effects and quest thresholds (exact operators). Large indexes shard into `outcome-deliveries/` (manifest in `index.json`, auto-reloaded). Revisit-bounded branches still report as coverage gaps. |
| `paths` | Accepts exact refs (`script:cedi1b::node043`). Evaluates `--request` (INT, SPECIAL, skills, perks, state facts) against `giq_option`, `get_critter_stat`, `has_skill`, and globals -> hidden/visible/speculative. `--visits-per-procedure` defaults to `2`. Live CE menu stays authoritative. |
| `search` | Backward slice, forward relaxed reachability, and bounded best-first search. Rejects consumed-resource conflicts/lockouts, reports missing producers and cycles. |
| `survey` | Child-process watchdog stops after five minutes total or 60 seconds without progress. Per-stage counters, elapsed time and memory go to `survey-telemetry.jsonl`; graph reports are checkpointed before search and each goal afterward. Writes goal, producer, blocker CSVs and JSON. `--graph-only` skips outcome shards. Bulk discovery, not route proof. Keep reusable reports in `specs/campaign/<profile>/`, caches/shards in `_runs/`. |
| `explain` | Token-bounded dossier that preserves critical caveats even when goals/candidates collapse. |
| `inspect` | Live observation + action list from named session: `liveMenu` (shown options, speaker/script, menu generation, handler proc, msg ID), target IDs, PIDs, script-list indices, path steps, enumeration completeness. |
| `act` | Executes one CE action and reads back state. Selectors: `id:N` (live runtime object), `pid:N`/`sid:N` (unique in complete list), `exit:<dest>` (e.g. `exit:Temple: Foyer`), name/tile (require complete list). Auto-centers off-screen reachable targets and refreshes identity/click point. Refuses unreachable, unclickable, or partial-list ambiguous targets. `dialog_option` sends generation, speaker, script, msg ID and verifies invoked handler. |
| `auto` (offline) | Searches and writes spec/report without touching a game. |
| `auto --live` | Attaches to named session (load checkpoints explicitly with `f2.ts load` first), runs one attempt, detaches without starting/stopping/resetting. Writes attempt ID + byte window under `<work-dir>/attempts/` (query via `attempt`). |
| `export` | Writes a route spec without executing it. |

- **Graph cache (`--profile NAME`):** Uses builder copy from `.agents/skills/jookoi-fallout2-modder`.
  - Scans runtime resources + root archives. The full graph keeps every script from selected inputs; Route uses referenced/placed/global base scripts by default. Set profile `"graphIncludeBase": true` to make Route include all base archive scripts. Excludes save/session folders; `"graphProject": "empty"` is for archive comparison only, loose test scripts can affect vanilla.
  - Cached under `_runs/f2-graph-cache/` with SHA-256 manifests (catches same-size/same-mtime edits). Pass `--refresh` to force rescan.
- **Live loop budgets (`auto --live`):** Defaults: `16` fact probes, `5` repairs, `12` dialogue replans, `10` min elapsed. Repeated state + dialogue menu stops as `no-progress-live-dialogue-cycle`. Writes `run-result.json` and `report.json`. Change start state or route before resuming. Never relaunch an unchanged frontier.
- **Live conversation switching (`auto --live`):** May pick a statically verified neutral empty-handler option to close the first menu, then open a unique visible goal-producing actor without choosing an option, replanning from the live menu. Never picks empty handlers with bad, unknown, or effectful branches.
- **Provenance (`--findings`):** Logs static ambiguities, missing `.msg` files, and live divergences to `<FINDINGS.md>` with `- source:` provenance (folder, git commit/tag, profile, graph hash).

### Manual dialog tree inspection (`tools/dialog.ts`)

```powershell
node .agents/skills/jookoi-fallout2-modder/scripts/build-dependency-graph.js <mod-folder> --export <graph.json> --engine ce
node tools/dialog.ts <graph.json> <script-name> --mod <mod-folder>
```

- Prints per-procedure lines, called procs, effects (variables, locks, items, map marks, fights), and options (`good`/`neutral`/`bad`, INT limit, target, conditions).
- `script` nodes carry the NPC name as `title`.
- **Limit:** Early `return` is not followed, so trailing conditions may be missed. Keep `graph.json` out of the repo (contains mod text).

---

## Probes, parity, and combat matrix

### CE fork compatibility and parity

- **Compatibility sweep:** `node tools/run-fork-probes.ts` (excludes shooting range).
- **Weapon shooting range:** `node tools/test-weapons.ts [--no-build]` (takes several minutes, vanilla profile + CE fork, primary and supported secondary modes, 5-turn kill limit per mode).
- **Parity ledger:** `docs/SFALL_SYNC.md` in the engine fork. One test per item in `parity-tests/gl_test_s1_NN_*.ssl`. `sfall_testing/` guards regressions.
- **Run parity:** `node tools/parity.ts --label ce [--engine EXE]` runs `parity-tests/` and any additional suite configured with `--dir` in one CE start, dismisses popups, scores `DONE` lines, writes `parity/<label>.json`. Stages fixtures in run copy. Never launches sfall.
- **Parity caching and flags:** Keyed by source hash + exe size (second run skips unchanged). `--force` reruns, `--only a,b` filters, `--from-session FOLDER` scores offline, `--compare ce ce-aligned` diffs builds. Crashes/hangs bisect automatically and log culprits to `parity/known-quitters.json`.
- **Parity labels:** `ce` and `ce-aligned` are historical CE fork builds (`parity/RESULTS.md`). Pin via `engineExe` in `<run folder>/f2-defaults.json` or `--engine`.

| Parity outcome | Meaning |
|---|---|
| `pass`, `fail` | Assertions passed or failed |
| `aborted` | Started, stopped by engine error |
| `no-result` | Loaded quietly (hook scripts: loaded without error, does not prove hook fired) |
| `crash`, `does-not-compile`, `manual` | Process crash/hang, SSL compile failure, or manual check |

### Universal combat matrix

```powershell
node tools/probe-combat-matrix.ts [--weapons 11,12] [--critters 10,75] [--accuracy low|high|both] [--limit N]
node tools/probe-combat-matrix.ts --session matrix --reuse --weapons 11 --accuracy low
```

- Runs weapon x critter probes via standard runner setup/action APIs (no new CE protocol).
- Leaves session running. `--reuse` attaches to that live session and refuses to launch another game.
- Reports set `universal: true` (viewer lists it as a universal test, mod specs stay scoped to their profile).

### Engine probes

- `node tools/probe-messages.ts`: Tests broken/oddly encoded `.msg` files (writes and removes synthetic files). Check the screenshot (monitor output strips non-ASCII bytes).
- **Scripted probes:** `probe-scripts.ts`, `probe-facts.ts`, `probe-events.ts`, `probe-hooks.ts`, `probe-critters.ts`, `probe-combat.ts`, and `probe-data-*.ts` (backs up and restores data files).
- **Authoring:** Build new probes on `tools/probe-lib.ts`. Global hook-return scripts must sort after the mod's own (`glzz...`). Write results to `_runs/findings/`.

---

## TypeScript harness

| Module | Role |
|---|---|
| `tools/driver.ts` | Wraps `Ask` transport with watchdogs, `ManualTakeoverError` (exit `75`), and byte-offset record slicing. |
| `tools/harness.ts` | `createContext({ ask, recordFile, isolated, stepTimeoutMs })`. `ctx.step(title, fn)` logs `step-start`/`StepResult` and checks slice for crashes, script errors, player death, and ranged-attack animation failures. |
| `tools/fixture.ts` | Rejects state changes unless `isolated: true`. |
| `tools/expect.ts` | Assertions over the active step's record slice. |

```ts
import { createContext } from './harness.ts';

const ctx = createContext({ ask, recordFile, isolated: true });
await ctx.step('prepare isolated encounter', async ({ fixture }) => {
  await fixture.heal();
  await fixture.spawnEnemy(16777216 + 11, 12345);
});
```

- **Failure classification:** Failed steps classify source as `test utility`, `runner/transport`, `game setup`, `mod script`, `Fallout engine`, or `unknown` (never guesses). Engine crashes are marked critical (prominent in digest, red in viewer).
- **Expected script errors (negative tests):** Declare via `expectedErrors` on `createContext`, `ctx.declareExpectedErrors([...])`, `expectErrors` on `ctx.step`, or a `{"expected-errors": [{ script, proc, pattern, reason }]}` note. Matching errors skip `noScriptErrors`/digest red flags and render as `EXPECTED ERROR` in the viewer. Add `matchUnattributed: true` only for a specific engine log line without script/procedure fields; tagged script-error events still have to match the declared script/procedure.
- **Inventory and input helpers:** `player.equip` and untargeted `player.useItem` use CE `inventory_equip`/`inventory_use` by PID (field-only, targeted use and throwing unsupported).
  - Explosives accept `useItem.seconds` (`10` to `180` in 10s steps).
  - `announce` still needs engine-side support. Keyboard verbs (`takeAll`, `openTown`, `switchHand`, `switchAttackMode`) need no new protocol.

---

## Records, findings, and status

### Session records and timeouts

- **Path:** `_runs/games/<id>/f2-sessions/<time>/session.jsonl` (records `intent`, commands, output, engine debug log, jumps, exit code, hangs).
- **Crashes:** Leave `test-agent-crash.dmp` in the game folder.
- **Timeouts:** On action or screen timeout, runner requests a screenshot, kills CE, logs action + reason + screenshot path, and ends the session. Never send commands after a timeout.

### Findings lifecycle (`FINDINGS.md`)

Tracks every distinct engine error, crash, and hang with repro steps:

`new` -> `confirmed` (seen in 2nd session) -> `fixed` -> `verified` (repro rerun passes) -> `reopened` (seen again)

### Current status

Plan and order: `_architecture/plans/2026-12-16-in-game-test-runner.md`.

- **✅ Done:**
  - Engine agent: background window ignoring real input, driver mouse, map view, screenshots, teleport, speed, text/event feeds, crash dump.
  - CLI commands above.
  - Proven in-game: hidden window (`run`, `setup`, `screenshot`), fight giving up on combatant limit and failing on death, walk, look, door open, talk/choose, map jumps, XP setup (HP rose), passing/failing specs, engine events, 16-target East Side sweep, max speed (walk+talk 3.2s -> 1.3s).
- **⚠️ Not yet proven:**
  - `exit` to West Side from East Side (exit grid past scroll limit).
  - Winning a fight, player hit, fleeing, `walkAp`, multi-turn combat.
  - Browser live panel, `setup` `items`/`globals` arriving, `toward` as sole path (2 targets stayed covered/unshown in last sweep).
  - Hang detection and crash reporting, two parallel runs side by side, real mouse/keyboard ignored during active PC use.
- **🔧 Still to build:**
  1. Held action-menu Look (critter description), plant, shoot, throw, companions (`ek04`).
  2. Planner: `map:` and `quest:` nodes, `use` and item goals, replanning on interruption.
  3. Faster dialog (engine switch to skip fades and head animation).
  4. Parity tests for remaining ledger items (tier 1 S1-02, 03, 05, 06, 07, 10 to 14, tier 2 S2-01 to S2-07).

For declared Stimpak assistance, the runner uses a carried item below half HP on the field or during a player turn. In combat CE must allow the inventory action and charge its AP first. If inventory stays closed, healing is deferred. Both HP gain and item consumption are checked.
`.f2-runner.jsonl` (gitignored) records what the test tools do: game starts, start failures, test verdicts, manual mode, interrupts, stops. The viewer shows these as **RUNNER** rows. A runner whose game closed exits 30s later.

## Side-by-side recording

Render a single side-by-side MP4 (gameplay on the left, synced telemetry feed on the right) with `tools/render-side-by-side.py`. By default it writes `side-by-side.mp4`, deduplicates echoed monitor/log lines, collapses consecutive identical error bursts (`(xN)`), and deletes the raw gameplay-only clip after a successful render:

```powershell
python tools/render-side-by-side.py --session-dir <session-dir> [--video <clip.mp4>] [--start-iso <ISO-8601>] [--out <out.mp4>] [--keep-raw]
```

Session recording is available on main. Use node tools/f2.ts video on/off --session ID, then pass the clip to tools/render-side-by-side.py.
