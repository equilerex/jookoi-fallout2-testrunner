# Using the test runner

For people and AI agents. State as of 2026-12-17. Meant to become a skill later, so keep it current with every change to the tool or agent.

## Setup (once)

Easiest: `npm start` opens the viewer, then **Set up folders** (it opens by itself when a game folder is missing, also from the `test:ce` and `test:fork` npm scripts). It writes the `f2.local.json` described below.

Needs Node 24, Windows, and the bundled test-agent engine in `engine/fallout2-ce.exe`. The runner launches this executable directly from the selected game's working directory; it does not overwrite the game installation. To refresh the bundle after building the fork, run `npm run engine:bundle` (or set `F2_ENGINE_BUNDLE_SOURCE` to another built executable).

1. To rebuild the engine bundle, build the test-agent fork with the CMake that ships with Visual Studio Build Tools:
   `cmake --preset windows-x64`, then `cmake --build --preset windows-x64-release`.
2. Select an existing game install as the game folder. The runner uses that folder directly and launches the configured engine executable with the game folder as its working directory. It does not replace the game's executable. Set `windowed=1` in `fallout2.cfg` and `WINDOWED=1` in `f2_res.ini`. Clicks do not work in fullscreen.
3. Create `f2.local.json` in this repo (gitignored), paths relative to the repo:

```json
{ "gameDir": "D:/Games/Fallout 2",
  "engineExe": "engine/fallout2-ce.exe",
  "compiler": "../_research/sslc-bin/compile.exe" }
```

`compiler` is only needed for `setup`.

### Profiles

A profile names a game folder and an engine build, so one flag switches the whole setup. Add to `f2.local.json`:

```json
{ "profiles": { "vanilla": { "gameDir": "../_runs/vanilla", "engineExe": "../my-fork/out/build/windows-x64/RelWithDebInfo/fallout2-ce.exe" },
                "mymod": { "gameDir": "../_runs/mymod" } },
  "profile": "vanilla" }
```

Pick with `--profile NAME`, `F2_PROFILE=NAME`, or the `profile` key. `--game-dir`, `--engine`, `F2_GAME_DIR` and `F2_ENGINE_EXE` still win. A profile with an `engineExe` overrides a pin in the run folder's `f2-defaults.json`.
 Optional `"speed"`: 100 to 1000, default 1000.

## Start anywhere

```text
node tools/f2.ts start --map <map-name.map>
node tools/f2.ts start --map <map-name.map> --tile <tile> --elevation 0 --character 1
```

`--checkpoint NAME` starts from a saved checkpoint instead. Without `--map` the player stays where a new game begins. With `--map` it is a jump (teleport), for checking one thing: story routes must not use it.

Starts the game, makes a new character (`--character` = how many times to press "next" among the premade ones), jumps to the map and prints what is around. The session stays up until `stop`. `start` prints the address of a live panel that shows the session record in a browser, and always opens the Python desktop helper (including when that session is already running). Later starts reuse its existing window and select the new session. The session dropdown refreshes and retains ended sessions for browsing; the window stays open until closed manually. The helper stays above other windows by default; move it by dragging its title bar, toggle **Always on top** as needed, and its window position is restored next time. Set `F2_VIEWER_PYTHON` to override the Python executable (`pythonw`/`python` on Windows, `python3` on macOS/Linux by default).

The helper needs Python 3 and Tkinter. It browses records on Linux, macOS and Windows; live controls require it to run on the same host as the runner session.

- Speed is the maximum by default. Watching: `--speed 100`, or change it any time with `speed 100`. Clicks themselves run at normal speed.
- `--setup FILE.json` prepares the character, see below.
- Pass `--session <id>` (or `F2_SESSION=<id>`) on `start` and every follow-up command. Each id gets its own session file and port.
- Session records default to meaningful events and action evidence; `--verbose yes` on `start` persists the full telemetry stream. The live viewer always reads the full in-memory stream for the active session.
- A session uses the profile/game folder directly. Only one session may use a game folder at a time; a conflicting start is refused with instructions to stop the active session or explicitly choose a second copy.
- To approve a parallel copy, pass `--session <id> --instance yes`. It lives under `../_runs/f2-instances/<game>/<id>`. Each additional simultaneous copy requires its own explicit `--instance yes` choice and session id.
- An existing instance folder without a valid runner marker is preserved and refused; inspect it before choosing a different session id.
- The configured `engineExe` is launched from its own build/bundle directory while the selected game folder is its working directory. If no engine is configured, the runner launches `<gameDir>/fallout2-ce.exe`. `--shared yes` is retained as a direct-folder alias.
- `node tools/f2.ts sessions [--prune yes]` lists session id, pid and game folder.
- `node tools/f2.ts listen [--types LIST] [--fields LIST] [--from now|start] [--seconds N]` streams a compact, filtered NDJSON feed from the named live session; default duration is 30 seconds (max 600).
- The game window always opens windowed in the background behind your other windows (`--test-window=shown`, `windowed=1` enforced in `fallout2.cfg` and `f2_res.ini`) and cannot take focus while loading. After that, click it to bring it forward. Hidden mode is intentionally disabled so you can always see and monitor running instances.

- Map names are the file names in the mod's `maps` folder.
- Without `--tile` you land on the map's own entry point. Get tile numbers from `observe`.
- A jump is test setup, not play. It is recorded as `patched`.
- A place the character has not earned (rank, affection) reacts wrongly to a jump. Prefer a save with that state earned. A forced variable checks one script handler, not that play reaches it. Set the variable first, jump after: guards read it as the map loads.
- A fresh character may be attacked immediately in a hostile area; use an appropriate checkpoint or setup when testing one specific interaction.

## Commands

Run `node tools/f2.ts help` or add `--help`/`-h` to any command to print the command reference without starting or controlling a game session.

| Command | Does |
|---|---|
| `observe [--radius N]` | player status and nearby objects. Reachable exit grids include object `id`, destination `toMap` and `toElevation`. Named route exits require a matching identity in the CE action list. |
| `click X Y [--right]` | left click, or right click to switch the cursor. Returns the engine's action result (`reason`, start tile and end tile) |
| `drag X1 Y1 X2 Y2` | hold the left button from one point to another: inventory, loot and steal screens. Read the points from a `screenshot` |
| `key K` | one character, or `space`, `enter`, `esc`, `up`, `down`, `left`, `right` |
| `goto --map NAME.map [--tile N] [--elevation E]` | jump again |
| `center TILE` | scroll the view |
| `screenshot FILE.png` | saved in the game folder |
| `speed PERCENT` | change the game speed |
| `save NAME`, `load NAME` | checkpoint, and back to it. Saving requires walking around; a load can restore the checkpoint during an unexpected fight. `load` warns when the mod or engine changed since the save |
| `saves [--all yes]` | milestones with date, map, whether jumps were used (`patched`) and why one is stale |
| `point TILE [--beside yes]` | screen point of a hex, or of the hex next to it |
| `toward TILE` | farthest on-screen hex on the way, for places the view cannot scroll to |
| `setup FILE.json` | change the character or world, see below |
| `raw --json '<cmd>' [--expect TYPE]` | send a raw test-agent protocol JSON command (v2/v3 direct state/action/branch/path) and wait for reply `TYPE` |
| `run SPEC.json` | start a fresh new game for this test (on the current game folder), run the spec, and leave the session open. An explicit `start.checkpoint` reuses that checkpoint instead. |
| `fight` | settle a current combat on the named live session; ordinary runner actions automatically invoke the same script when combat begins |
| `sweep [--minutes N] [--targets N] [--fight no]` | try everything reachable on this map |
| `wait SECONDS` | collect what the game says |
| `status` | current screen, heartbeat age, last action and latest meaningful engine event |
| `monitor [--seconds N]` | watch heartbeat and meaningful progress during a long run; reports changes without reading the raw record |
| `listen [--types LIST] [--fields LIST] [--from now|start] [--seconds N]` | filtered live agent feed from the full in-memory stream; fields can use dotted paths and `[]` array projection |
| `stop` | end the game and session |

`listen` starts at the current end by default and polls for 30 seconds. `--from start` replays the current session's in-memory buffer. Default types include dialog, meaningful events, errors, action results, intent and sparse heartbeat; noise such as music and ambient floats is excluded. Select events with `--types event:music,event:door-opened,observe`; `event` selects every event. Select fields with `--fields name,reply,map,player.tile,objects[].name`. `time` and `type` are always emitted. Duration is 1–600 seconds; poll interval is configurable from 100–5000 ms. The agent feed does not change viewer or saved-log policy.

## Reading the output

Every command prints the lines the game produced, then its result.

| Line `type` | Source |
|---|---|
| `monitor` | message window: the main feedback. "You cannot get there" means refused |
| `dialog` | NPC reply and options. Choose with `key 1` to `key 9` |
| `float` | text over someone's head |
| `popup` | a message box |
| `event` | what the engine did, not what it printed, see below |
| `issue` | a debug log line that looks like an error |
| `crash`, `error` | the game exited or refused a command |
| `heartbeat` | current screen and that the CE agent is still responsive; samples are recorded every five seconds and at screen changes |

`observe` gives the map, the player (`tile`, `hp`, `ap`, `cursor`, `hand`, `ammo`) and objects, nearest by walking first:

| Field | Meaning |
|---|---|
| `kind` | `critter`, `corpse`, `door`, `container`, `item`, `scenery`, `exit` |
| `dist`, `steps` | hexes in a straight line, hexes to walk to stand next to it. `steps: -1` = no way there |
| `at` | screen point to `click`. Missing = off screen or covered: `center` on its tile and observe again |
| `talk`, `open`, `walkAp` | can talk, door open, AP to walk there (combat) |
| `side`, `hostile` | `ally` (your team), `hostile` (targeting your team), `neutral`. `hostile: true` in combat only. `fight` attacks hostiles only |

Ambient shouting is printed once per speaker per command. The session record has all of it.

`event` lines are the reliable proof that something happened. Text can come before or after the action finishes, or not at all.

| `name` | Fields | When |
|---|---|---|
| `script` | `proc` (`talk_p_proc`, `use_p_proc`, `pickup_p_proc`, `use_obj_on_p_proc`, `use_skill_on_p_proc`, `spatial_p_proc`, `damage_p_proc`, `destroy_p_proc`, ...), `script`, `tile`, `target` | the engine starts that script procedure |
| `door-opened`, `door-closed` | `tile` | the door changed |
| `variable` | `id`, `from`, `to` | a game (global) variable changed: quest and world state |
| `combat-start`, `combat-end` | `combatants` (only on end) | a fight began or finished. The end list has everyone on the level with `side`, `hp`, `dead`, `knockedOut`, `fled` |
| `attack` | `by`, `at` (name, `side`, `team`, `hp` after, `tile`), `hit`, `damage` | every attack, also between others |
| `flee` | `who` | a critter starts running away |

To learn why a fight ended or went wrong, read the `event` and `monitor` lines of the session record in order. A failed spec step keeps its events in the report.

`action-done` also reports `from` and `tile`, the player's position before and after.

`cursor` is `gameMouseGetMode()` (`game_mouse.h`). Out of combat, `m` cycles 0 and 1. Mode 2 is skipped until combat.

| Value | Engine | Runner name | What a click does |
|---|---|---|---|
| 0 | `MOVE` | walk | walk |
| 1 | `ARROW` | pointer | talk, use, pick up, and look |
| 2 | `CROSSHAIR` | attack | attack. Combat only |

Look is not its own mode. A click in pointer mode rests 300ms, then holds the button for 80ms (`kMoveMs` and `kPressMs` in `test_agent.cc`). The rest is long enough for the engine's 250ms hover, which calls `objectLookAt` (`look_at_p_proc`). The short press then calls `objectExamine` (`description_p_proc`) on a wall or plain scenery. The same press talks to a critter who can talk. Description on a critter is the held action menu, the Look entry. A click is too short to open that menu.

## How to play through it

- Decide from text. Screenshots cost many tokens: only when text is not enough, and as evidence.
- Loop: `observe`, pick one action, state what you expect, act, read the lines, compare. For a long action sequence, run `node tools/f2.ts monitor --seconds 60` in another terminal. It reports screen, heartbeat age, last action and the latest meaningful engine event; `digest.txt` and the panel's `errors only`/`engine log` filters are the review path.
- Talking or using needs the pointer cursor: `key m` switches. Walking needs the walk cursor.
- Refused: try something else, never the same thing unchanged. Two surprises: stop and report.

Talk to someone:

```text
node tools/f2.ts observe          # find the target NPC and its screen coordinates
node tools/f2.ts key m            # pointer cursor
node tools/f2.ts click 352 49     # walks there; dialog lines appear
node tools/f2.ts key 1            # pick option 1
```

More on how actions map to the engine: `_architecture/docs/gameinteraction-engine-map.md`.

## Setup: a prepared character

Test setup, not play. Recorded as `patched`.

```json
{ "experience": 5000, "items": [[41, 100], [40, 3]], "globals": { "961": 1 }, "heal": true, "script": ["critter_heal(dude_obj, 10);"] }
```

`items` are `[pid, count]`, `globals` are variable number to value, `script` is raw SSL lines.

## Test specs

What kind of test to write and when: `SPEC-GUIDE.md`.

Dialog options have consequences: offending someone, starting a fight, locking out a quest result. A route with a goal picks each option on purpose, from the dependency graph, and asserts the reply. Random picking is for `sweep` only.

A spec is play by default: it starts at a new game or a checkpoint and walks. `start.map`, `tile`, `elevation`, `setup` and `goto` are refused unless the spec says `"isolated": true`, for testing one spot on its own. Isolated results say nothing about whether a player can get there.

A spec is a JSON file with a start and steps. The run stops at the first failed step, takes a screenshot and writes `<spec>.report.json`. Incidental combat is settled by the shared fight driver; a root `interruptions` policy can recover incidental dialogue and configure combat recovery on route steps. Examples: `specs/`.

```json
{ "name": "Talk to an NPC",
  "start": { "map": "<map-name.map>", "tile": 12345, "setup": { "heal": true } },
  "steps": [
    { "do": "talk", "who": "Example NPC", "expect": { "dialog": "Example greeting", "event": { "name": "script", "script": "EXAMPLE.int" } } },
    { "do": "choose", "option": "I want information" }
  ] }
```

| `do` | Fields |
|---|---|
| `talk` | `who` or `tile` |
| `choose` | `option`: text pattern or number |
| `use` | `name`, `tile`, `kind`, `pid`. For doors, pair `beforeOpen` with `expect.open` to prove the transition on the same live object. |
| `loot` | Select a unique reachable container by `pid`, `name` or `tile`. Requires `expect.itemGain` with item `pid` and positive `count`. Uses Take All, which transfers other contents too. Verifies the exact change in top-level player inventory. |
| `skill` | `skill` (skilldex name), `tile` or `name`, `kind`. Door lockpicking with `expect.locked: false` also supports `pid`, `script` and `attempts`. |
| `walk` | `tile`, or semantic `who`/`name`/`script`/`pid` with optional `kind` |
| `exit` | `to`: a map name from `observe`, or `world map`. Walks onto the exit grid |
| `travel` | `to`: a known town, on the world map |
| `save`, `load` | `name` |
| `goto` | `map`, `tile`, `elevation` (a jump, not play) |
| `key`, `wait`, `fight` | `key`; `seconds`; `sturdy` (setup healing, default false) |

A `fight` step advances every opponent turn and ends the player's turn with `space` when no attack or movement can be made with current AP, preserving unused AP carryover. It keeps walking toward a hostile while movement spends AP, then retries attacking from the new position. Combat is settled automatically when it interrupts a spec step and after an ordinary runner action; manual-control mode stays user-driven. The shared `node tools/f2.ts fight --session <id>` command can also settle the current encounter. The script does not use setup healing by default; `sturdy: true` or `--sturdy yes` is an explicit test aid. It does not have a default total-turn, combatant-count, or damage cap. The default stall guard is 8 consecutive **player turns** with no successful hit, movement, flee, or hostile position/count change. Enemy turns do not count as player turns or trigger this guard while still underway. Optional `limits` can impose scenario-specific caps: `{ "do": "fight", "limits": { "maxTurns": 30, "maxIdleTurns": 8 } }`; `maxTurns` counts player turns. The player dying always fails the step.

The isolated [Foyer lockpick example](specs/vanilla/foyer-lockpick.json) jumps near a scripted door. Door observations include `locked`, `jammed` and the script index when present. The lockpick proof requires a unique reachable locked door, checks the same identity after using the skill, and requires a matching skill event on scripted doors. Attempts default to one (maximum ten). Retry only after confirmed dispatch with the door still locked and unjammed. Opening the door is a separate action.

Run `node tools/f2.ts run specs/vanilla/foyer-door.json --session foyer-proof` on English vanilla, then `node tools/f2.ts stop --session foyer-proof`. This New Game example ends at the first open door. The report records the exit grid and arrival, then the door ID and both states. `expect.mapIndex` and `expect.elevation` constrain exit selection and verify arrival. On `walk` and `use`, `reachable: true` filters out objects without a known path. Reachability alone says nothing about trap exposure.

A tile `walk` keeps an explicit geometry target. A semantic `walk` such as `{ "do": "walk", "script": 751, "kind": "critter" }` re-resolves the actor from live observations after each movement segment and walks toward its current tile, up to eight replans. Ambiguous names or repeated script identities are refused before movement. If the actor becomes unreachable or stops allowing progress, the step fails with a reason instead of looping indefinitely.

Per-step checkpoints are off: each quick save costs about 6 s. `"checkpoints": true` saves one before each step when the game allows it, and a failure then prints the command that restarts from there. `save` steps (milestones) always save.

### Level-up

On the field, before the first step and after every step, a pending level-up is spent. Crawl does the same when it is back on the field. Dialog, combat, and the world map wait.

`"leveling": "ignore"` does not press `c`. That is for a probe. A walkthrough does not use it. Escape is not the opt-out. Escape restores the character and still clears the level-up flag, so the next open grants the points again.

Absent `leveling` uses this policy. A spec object replaces it.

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

| Field | Meaning |
|---|---|
| `skills` | Spend in order. `until` is a ceiling. No `until` fills until the skill is maxed |
| `perks` | `"random"`, `"skip"`, or a list of perk ids. The first listed id that is offered is taken |
| `seed` | Random perk pick. The same seed picks the same perk. Crawl uses `--seed` |

Names are `skill_defs.h` in lowercase: Science 12, Repair 13, Speech 14. When every listed skill is at its ceiling or the game max, leftover points go to the first listed skill that still accepts them. Tag (`51`) and Mutate (`52`) are never chosen. If they are the only options, the run presses Escape and fails. `"skip"` leaves the perk owed and still spends the skills.

The chosen perk id is a `levelUp` line in `session.jsonl`.

Proof is not `action-done`. `prove` is read after the steps:

| Field | Pass |
|---|---|
| `skillUp` | each named skill is higher than at the start |
| `skillSame` | each named skill is unchanged (`ignore`) |
| `unspent` | `0` |
| `perkUp` | a taken perk has a higher rank |
| `screen` | `field` |

`editor` reads `open`, `creation`, `perkDialog`, `unspent`, `level`, `owed`, `levelUp`, `options`, `current`. `skill_add N` spends one purchase while the editor is open, creation is off, and the perk list is closed. Any other state changes nothing. Done is `d`. Cancel is Escape.

### Crawl (chaos monkey)

`node tools/f2.ts crawl [--allow VERBS] [--deny VERBS] [--config FILE.json] [--minutes N] [--maps N] [--stay yes] [--targets N] [--walks N] [--seed N]`. An optimistic script on each map: talks to everyone and tries every dialog option, uses every object, uses every inventory item on every person, uses skills through the skilldex, and walks to reachable places once. It records blocked targets and does not repeat those interactions. At the first safe map, it makes a recovery checkpoint. If an unexpected fight interrupts a standalone crawl, it records the target action and door state when relevant, reloads that checkpoint, and stops the crawl. By default it moves to another map while under the map limit. `--stay yes` keeps exploring the current map until the time limit, then waits in bounded intervals after unique reachable places have been visited. The digest prints at the end; `crawl.report.json` contains the seed, verbs, map results, and actions.

Verbs say what it may do. `--allow talk,use` is exactly those. `--deny walk` removes from the default. A config file `{ "allow": [...], "deny": [...], "seed": 5, "minutes": 10 }` does the same. Default: `talk use items walk maps`.

- `talk` every NPC and option. `use` every object (doors, containers, scenery). `items` every inventory item on every person (script call, a patch). `heal` drugs on everyone and self. `walk` to random things. `maps` leave for another map or town afterwards. `fight` fight when combat starts, otherwise a hostile ends the map and is reported.
- Skills, one verb each: `sneak lockpick steal traps firstaid doctor science repair`. Each opens the skilldex (`s`), picks the skill, then clicks a fitting thing: doors and containers for lockpick, people for steal and first aid. The target is brought on screen first, because the skilldex cursor cannot scroll.
- Not built yet: held action-menu Look (critter description), plant (reverse steal), shoot, throw, companions. See the backlog item `ek04 Test runner: later improvements list`. Pointer hover already calls `look_at_p_proc`. A pointer click already examines plain scenery.

The flags go to the digest (engine errors) and to the findings list (unreachable things, doors that stay shut, stuck screens). The same seed picks the same things.

### Watch a planned route

`node tools/watch.ts <route.json> --mod <staged game mod> --game-dir <run copy> [--source <editable scripts>]` builds available script sources into a temporary folder, extracts the CE dependency graph and conditions, plans the route, stages its current `.int` and `.msg` dependencies into the run copy, runs it once, then watches only the route's script, header, message-file and `scripts.lst` inputs. A change to one of those files rebuilds the graph and route before rerunning. `--mod` is read-only; generated `.int` files and graph/spec data stay in temporary storage. Use `--source` when editable SSL files live outside the staged mod. Game launches use the CE fork build configured for that run folder. `--plan-only` prints the route and watched files without starting the game.

### Digest

The raw record of a session is about 1000 lines a minute. `node tools/digest.ts [latest|FOLDER]` boils it to about 15 lines: verdict, failed step and screenshot, red flags (crash, error, warn, deduplicated with counts and what the runner was doing before), script-error call sites and counts, maps, dialogs, engine events, milestones. The panel groups repeated script errors by call site and updates the row as the engine sends cumulative counts. `run` prints the digest at the end, and game exit writes `digest.json` and `digest.txt` into the session folder. Names, folders and severities: `TELEMETRY.md`. An AI reads the digest first, never the whole record.

### Milestones

The game has ten save slots. Checkpoints are copies of a slot kept in `<run folder>/f2-checkpoints/NAME/`, so there is no limit. A spec step `{ "do": "save", "name": "elko-after-corben" }` or a route node `{ "save": "elko-after-corben" }` makes a milestone: the checkpoint plus `NAME.json` with the spec and step that made it, the mod fingerprint (scripts, maps, protos), the engine size and `patched` (a jump or setup was used on the way, inherited from the save it started from). Later specs start from it with `start.checkpoint`. Loading a milestone prints `WARNING` when the mod or engine changed, because a save keeps its own copy of every map it visited. Fix: rerun the spec in the warning to make it again. Milestones stay in the run folder. Missing patch history is recorded as `null` on descendant saves and reported as unknown in route attempts.

`expect`: `dialog` and `heard` (text patterns), `screen`, `map`, `tile`, `open` (the used door), `event` (every given field must equal one engine event).

### Route-wide interruption recovery

Walkthrough specs may set one root-level `interruptions` policy for incidental dialog and combat instead of scripting recovery into each waypoint:

```json
"interruptions": { "dialog": "advance", "combat": "fight", "seed": 7, "maxStepResumes": 2 }
```

Dialog modes are `advance` (recognized leave option, otherwise option 1) and seeded `random`. Combat always uses the shared fight driver with unassisted combat by default; `combat: "fight"` is accepted for clarity. If dialogue/combat interrupts `walk`, `exit`, or `travel`, the runner settles it and resumes that movement step within the retry budget. It does not blindly replay a `talk`, `use`, or other target action. Dialog recovery remains opt-in. Graph-planned `talk`/`choose` steps remain the right way to control consequential dialogue; use route-wide fallback for incidental branches.

## Routes from goal nodes

Pick the points to pass, the planner writes the spec between them from the dependency graph:

`tools/plan.ts` and `tools/route.ts` are goal/dialog planners, not a full campaign autopilot. The generated steps still need review for starting state, combat readiness, local map movement, hazards, and proof. `travel` automates town marker travel, arrival-marker entry, and the first town entrance; `talk`/`use` approach local targets. During travel/exit, incidental dialog is advanced by the helper and encounters are bounded. A root `interruptions` policy extends recovery to incidental dialog/combat on route steps. See `SPEC-GUIDE.md` for the operator walkthrough and automation boundaries.

Semantic dialogue selection uses CE's live menu generation, reply script and speaker identity, and each option's handler procedure. The runner matches a unique handler even when message IDs are absent; when handlers repeat, it uses message-list/message ID to disambiguate. Procedure index `0` is not dispatchable. CE rechecks the token when the queued choice is consumed and the runner waits for its actual handler report and a fresh menu generation. It never uses displayed wording or menu position as a semantic fallback.

```text
node tools/plan.ts <route.json> --graph <graph.json> --mod <mod-folder> --out <spec.json>
node tools/f2.ts run <spec.json>
```

A route file has `start` (as in a spec, plus `town` and `state` for what is already true, such as `"state": {"696": 0}`), optional `character` (`intelligence`) and `nodes`:

| Node | Does |
|---|---|
| `variable:<id>=<value>` | talks to whoever sets that variable to that value, choosing the cheapest options, then leaves. `by <script>` limits it to one script |
| `talk:<script>` | opens the conversation with whoever runs that script |
| `town:<town-name>` | world map, then travel there |

The planner reads each dialog's options with their conditions, skips options that cannot be true from what is known, avoids options that offend, and prints what it had to assume (conditions it cannot judge). A `talk` step can use `"script": <line in scripts.lst>`: the game says who runs that script, so the name in the graph does not have to match the name on screen. `{ "do": "leave" }` finishes a conversation that only has its last option left.

Generated specs default to route-wide incidental-dialog and combat recovery (`dialog: "advance"`, `combat: "fight"`, up to three movement-step resumes). Override it with `route.interruptions` in the input JSON. Consequential graph-planned conversations still use their explicit selected options. See [Route-wide interruption recovery](#route-wide-interruption-recovery) for policy and resume behavior.

Not yet: moving between maps inside a town (`map:`), `quest:` nodes, goals that are not a dialog (items, fights). Planner results mark every assumed condition, read them.

## Automated route discovery (`tools/route.ts`)

Offline indexing, scoped predicate evaluation, objective discovery, bounded search, live observe/repair/replay and token-bounded dossiers:

```text
node tools/route.ts index   --graph <graph.json> [--mod <mod-folder>] --work <work-dir> [--lang english] [--request <request.json>] [--findings <FINDINGS.md>]
node tools/route.ts index   --profile vanilla --work <work-dir> [--lang english] [--refresh]
node tools/route.ts paths   --profile vanilla --from <script-node-id::procedure> [--to <script-node-id::procedure> | --goal-effect <effect-name> | --mode shortest-exit|coverage] [--forbid-effect <effect-name>] [--request <request.json>] --work <work-dir> [--limit 24] [--visits-per-procedure 2]
node tools/route.ts goals   --work <work-dir> [--limit 10] [--json]
node tools/route.ts search  --work <work-dir> [--request <request.json>] [--goal <id>] [--top 3] [--json]
node tools/route.ts survey  --work <work-dir> [--request <request.json>] [--goals all|id,id] [--expansions 600] [--seconds 1] [--top 1] [--out <dir>]
node tools/route.ts explain --work <work-dir> [--goal <id>] [--candidate <id>] [--expand <id>] [--tokens 1200]
node tools/route.ts auto    --graph <graph.json> [--mod <mod-folder>] --work <work-dir> [--request <request.json>] [--findings <FINDINGS.md>] [--json]
node tools/route.ts auto    --profile vanilla --work <work-dir> [--request <request.json>] [--refresh] [--json]
node tools/route.ts inspect --session <id> [--profile <name>] [--json]
node tools/route.ts act     --session <id> --verb <verb> --work <work-dir> [--profile <name>] [--target name|exit:destination|tile:N|id:N|pid:N|sid:N] [--option N|--code N]
node tools/route.ts auto    --live --session <id> [--profile <name>] --graph <graph.json> [--mod <mod-folder>] --work <work-dir> [--request <request.json>] [--json]
node tools/route.ts export  --work <work-dir> [--candidate <id>] [--profile <name>] [--out <spec.json>]
node tools/route.ts attempt --work <work-dir> --id <attempt-id> [--action <id>|--target <id>|--goal <id>|--evidence <id>]
```

`index` validates the graph, normalizes owners without merging ambiguous labels, keeps unknown locals/map/script variables as `unknown`, reports absent inputs and ambiguous bindings, and indexes terminal effects plus tracked quest thresholds (retaining exact comparison operators). `search` runs a backward slice, forward relaxed reachability and bounded best-first state search to find distinct feasible alternatives, reject consumed-resource conflicts and lockouts, and report missing producers or cycles. Offline `auto` searches and writes a spec/report without touching a game. `inspect` reads a fresh observation and action list from a named `f2.ts` session; its `liveMenu` reports exactly the options currently shown, speaker/script, menu generation, handler procedure and message identity. This is the live source for conditional menu visibility; static walker results remain candidate reachability. `act` performs one CE protocol action and reads status/observation back from the same process. For `--verb dialog_option`, `act` resolves the selected current menu entry to its handler and sends menu generation, speaker, script and available message identity; it refuses absent or ambiguous handlers and reports success only after CE confirms which handler it invoked. Attempt records include menu changes and note whether session telemetry records patched setup. `auto --live --session` attaches to that exact named descriptor, performs one route attempt, and detaches without starting, stopping, resetting, or loading a checkpoint; each attempt gets a stable ID and record byte window under `<work-dir>/attempts/`. Use `attempt` to retrieve its compact summary or an action, target, goal, or evidence detail by ID. `export` creates a route spec; it does not execute it. Load a checkpoint explicitly with `f2.ts load` before attaching when the scenario requires one. Passing `--findings <FINDINGS.md>` logs static ambiguities, missing dialog `.msg` files and live divergences into that mod's findings file with `- source:` provenance (folder, git commit/tag when present, profile and graph hash). `explain` writes a token-bounded dossier that preserves critical caveats even when objectives or candidates are collapsed.
`inspect` also reports live target IDs, prototype PIDs, script-list indices, current path steps and target enumeration completeness. For `act --target`, `id:N` selects a current runtime object; `pid:N` and `sid:N` require a unique match in a complete list. `exit:<destination>` selects one observed map exit by its destination label, such as `exit:Temple: Foyer`. Names and tiles also require complete enumeration. A partial target list refuses selectors that cannot prove uniqueness. If the selected target has a path but is off-screen, `act` centers the view and refreshes the target identity and click point before acting; it refuses targets with no known path or no refreshed click point.

Unattended live loops have finite defaults: 16 fact probes, 5 repairs, 12 dialogue replans, and 10 minutes elapsed time. A repeated observed state plus dialogue script/handler menu stops as `no-progress-live-dialogue-cycle`; exhausted limits return a terminal result and `auto` writes `run-result.json` and `report.json`. Resume from that evidence after changing the start state or route; do not relaunch the same unchanged frontier.

`index --profile NAME` and offline/live `auto --profile NAME` use the dependency-graph builder copy maintained from `../jookoi-fallout2-modder-ce-fork/.agents/skills/jookoi-fallout2-modder`. Profiles including vanilla scan runtime resources and root archives with save/session folders excluded. Set `"graphProject": "empty"` only for an archive comparison. Loose test scripts may affect gameplay even when the profile is named vanilla. Snapshots and manifests stay under `../_runs/f2-graph-cache/`, outside the repository. The builder's shared selector emits SHA-256 input manifests; each profile command checks them (including same-size/same-mtime edits), reuses a matching snapshot, and refreshes when inputs or builder identity change. Pass `--refresh` to force a scan. Cache output reports whether it reused or refreshed and why.

`paths` accepts exact builder procedure references such as `script:cedi1b::node043`. Use `--to` for bounded start/end paths, `--goal-effect` for goal-directed producer paths, `--forbid-effect` to exclude an exact effect name, `--mode shortest-exit` for a shortest no-effect procedure exit, or `--mode coverage` to inventory statically reachable option call sites. An optional route `--request` supplies the starting character's Intelligence, SPECIAL stats, skills, perks and known state facts; supported conditions such as `giq_option`, `get_critter_stat`, `has_skill` and global-variable checks are evaluated against those assumptions. False-guarded options are counted as hidden, true-guarded as visible under the assumptions, and unknown guards stay speculative. `--visits-per-procedure` bounds hub revisits (default 2). The live CE menu remains authoritative for what is actually displayed; static coverage never claims that CE showed or the player chose an option.

`survey` loads the index once, runs a bounded recursive backward search for each selected goal, and writes `goal-survey.csv`, `goal-producers.csv`, `producer-blockers.csv`, and compact `goal-survey.json`. The CSVs retain guard expressions, missing producers, cycles and matched goal IDs; they are bulk discovery output, not proof of a playable route. Use one-goal `search`/`explain` only for consequential gaps left by the survey.

Large route indexes store outcomes as checksummed parts under `outcome-deliveries/` and keep their manifest in `index.json`; the route CLI reloads all parts before searching. Parts are transport/storage chunks, not discarded route results. The traversal still reports branches bounded by its per-procedure revisit limit as a coverage gap.

## Choosing dialog options

A route with a goal picks options from the dialog tree, not by trying.

```text
node .agents/skills/jookoi-fallout2-modder/scripts/build-dependency-graph.js <mod-folder> --export <graph.json> --engine ce
node tools/dialog.ts <graph.json> <script-name> --mod <mod-folder>
```

Per procedure: lines said, procedures called, effects (variables, locks, items, map marks, fights) and options with `good`/`neutral`/`bad`, intelligence limit and target, each with the conditions under which it happens. Script names: `script` nodes in the graph carry the NPC name as `title`. Limits: early `return` is not followed, so a condition can be missing after one. The graph holds mod text, keep it out of the repository.

## CE fork compatibility probes

The weapon shooting range is kept out of the default compatibility sweep because it takes several minutes. Run it on its own with `node tools/test-weapons.ts` (add `--no-build` to use the current engine build). This uses the vanilla game profile with the test-agent CE fork and runs one target at a time through each weapon's primary and supported secondary modes, with a five-turn kill limit per mode. The rest of the compatibility probes remain available through `node tools/run-fork-probes.ts`.

The list of differences is the ledger `docs/SFALL_SYNC.md` in the engine fork. One test per item (`parity-tests/gl_test_s1_NN_*.ssl`, own folder, no clash with the fork). Existing scripts in `sfall_testing/` only guard against regressions.

`node tools/parity.ts --label ce [--engine EXE]` runs the CE probes from `sfall_testing/` and `parity-tests/` together in ONE CE fork game start (about 10 s for 60 scripts), dismisses message boxes, scores each script from its `DONE` lines and writes `parity/<label>.json` (names and counts only). It stages upstream test fixtures in the run copy, not the supplied install. A script is measured once per CE build: the result key is the source hash plus the exe size, a second call runs nothing. `--force` measures again, `--only a,b` limits, `--from-session FOLDER` scores a record without starting the game. A real crash (nonzero exit, hang) searches by halves over the scripts without a result and writes the culprit to `parity/known-quitters.json`. `node tools/parity.ts --compare ce ce-aligned` compares two CE fork builds. This runner does not launch sfall.

Outcomes: `pass`, `fail` (assertions), `aborted` (started, engine error stopped it), `no-result` (loaded, said nothing: hook scripts), `crash`, `does-not-compile`, `manual`. Hook scripts only register hooks, so `no-result` there says it loaded without error, not that the hook works.

Engine labels `ce` and `ce-aligned` both refer to CE fork builds. The recorded builds are historical and named in `parity/RESULTS.md`. Pin a run folder with `engineExe` in `<run folder>/f2-defaults.json`, or pass a CE fork executable with `--engine`.

## Universal combat matrix

`node tools/probe-combat-matrix.ts` runs the universal Fallout 2 weapon × critter probe set. Narrow it with `--weapons 11,12`, `--critters 10,75`, `--accuracy low|high|both`, or `--limit N`. The matrix uses existing runner setup and in-game action interfaces; it does not require new CE protocol commands.

The matrix leaves its game session running. To run another selected batch on that same game, use `node tools/probe-combat-matrix.ts --session matrix --reuse --weapons 11 --accuracy low`. `--reuse` attaches to the named live session and refuses to start another game. Matrix reports carry `universal: true`, leaving mod-specific specs scoped to their own profile. The test viewer offers this matrix as a universal test choice; mod-specific specs remain grouped under their profile.

## Engine probes

`node tools/probe-messages.ts` shows how the engine reads broken or oddly encoded `.msg` files. It writes synthetic files into the run folder and removes them. Text in monitor lines loses non-ASCII bytes, so check rendering on the screenshot it takes.

The other probes run scripts and report what printed: `probe-scripts.ts`, `probe-facts.ts`, `probe-events.ts`, `probe-hooks.ts`, `probe-critters.ts`, `probe-combat.ts`, and `probe-data-*.ts` for checks that change data files (they back up and restore). New ones use `tools/probe-lib.ts`. A global test script that returns a hook value needs a name sorting after the mod's own (`glzz...`). Results go to `../jookoi-fallout2-modder/findings/`.

## More than one game folder

Set `F2_GAME_DIR` to the run folder for every command. Each folder gets its own session, so two agents do not take over each other's game. `<run folder>/f2-defaults.json` (`{"speed": 100}`) overrides the speed for that folder.

## Sweep

Talks to every reachable critter, trying options it has not tried, and uses every reachable door, container, item and scenery. This is a stress pass, not a quest-coverage measure; it can spend many minutes on repeated-looking background dialogue without proving useful branches. Prefer a guided route for dependency-graph coverage. It reports findings, what had no way to it (`unreachable`) and doors that did not open (`stayedShut`, with what the game said). It stops if the map changes.

## Findings

`FINDINGS.md` keeps every distinct engine error, crash and hang with the steps before it. Seen in a second session it becomes `confirmed`. After a fix set `fixed`, rerun the steps, then set `verified`. A later sighting turns it `reopened`.

## Session records

Each session writes `f2-sessions/<time>/session.jsonl` inside the game folder: what was about to be done (`intent`), every command sent, every line received (including the engine's debug log), jumps, exit code and hangs. A crash also leaves `test-agent-crash.dmp` in the game folder.

If an action or screen timeout fires, the runner requests a screenshot before terminating the CE process and records the action, timeout reason and screenshot path. A timeout ends that session; do not keep sending actions into an uncertain state.

## Done

- Engine agent: background window that ignores the real mouse and keyboard, driver-set mouse, map view, screenshots, teleport, speed, text and event feeds, crash dump.
- Tool: the commands above.
- Shown working in game: hidden window (run, setup, screenshot), a fight giving up on a combatant limit and failing on death, walk, look, open a door, talk and choose, jump between maps, setup by experience (HP rose), a passing and a deliberately failing spec, engine events, sweep of 16 targets in East Side, maximum speed (walk and talk 3.2 s to 1.3 s; a short run is mostly start-up).

## Not yet proven

- `exit` to West Side from East Side: the exit grid lies past where the view scrolls, no click reaches it.
- Combat: winning a fight, a hit by the player, fleeing, `walkAp`, and several turns.
- Live panel in a browser.
- Setup `items` and `globals` arriving.
- `toward` as the only way to a target. In the last sweep two targets stayed "covered or cannot be shown".
- The tool's hang detection and its report of a crash.
- Two test runs side by side.
- That real mouse and keyboard stay ignored while someone uses the PC.

## Still to build

1. Held action-menu Look (critter description), plant, shoot, throw, companions (list in `ek04`). Pointer hover already calls `look_at_p_proc`. A pointer click already examines plain scenery. Level-up is the handler above.
2. Planner: `map:` and `quest:` nodes, `use` and item goals, replanning on interruption.
3. Faster dialog (engine switch to skip fades and head animation).
4. Parity: tests for the other ledger items (tier 1 S1-02, 03, 05, 06, 07, 10 to 14, tier 2 S2-01 to S2-07 need runner actions or mod files for some).

Plan and order: `_architecture/plans/2026-12-16-in-game-test-runner.md`.

## Manual control hold

`node tools/f2.ts hold on|off` (viewer manual controls turn it on) stops the runner from ending a session by itself: no kill on timeout or hang, no automatic stop after `run` or `crawl`. `stop` still works. `status` shows `held`. See [docs/desktop-helper.md](docs/desktop-helper.md).

## Run labels

The first line of `session.jsonl` names the run: `start --label TEXT`, else `F2_RUN_LABEL`, else the session id. `run` uses `spec: <name>`, `npm run test:ce` uses `test:ce`, viewer starts use `manual`. The viewer lists sessions by this label and start time.

## Manual mode

`node tools/f2.ts manual on|off --session ID`: real mouse and keyboard work, speed 100, the session is held, and every command from a test is refused (`interrupted: manual takeover`, exit 75). That ends a running `run`, `crawl` or probe. Entering manual mode, jumping to a map (`start --map` / `goto`), or running a non-readonly `setup` also unlocks the Vault Suit and Pip-Boy once (`set_pipboy_available(1); refresh_pc_art;`) when `compiler` is configured, so patched tests and manual play do not hit missing-FRM errors on the Tribal sprite (clean unpatched walkthroughs and equipped armor are untouched). `node tools/f2.ts stop` settles an active automated combat before closing the session. In manual-control mode, stop refuses while combat is active; finish combat yourself or pass `--force yes` to close immediately. `stop --force yes` also bypasses combat settlement for automated sessions. Needs the fork engine with the `control` command.

## Stopping a running test

`node tools/f2.ts interrupt` makes the `run`, `crawl`, `sweep` or probe driving the session quit (exit 75). The viewer's **Run test** uses it before it starts the picked test. Automated runs leave the game window open for another test. Use `node tools/f2.ts stop` when you want to close it.

A `fight` step picks the torso when an aimed hit mode opens the body part window (screen `combat-called-shot`, engine key codes 0-7 pick a part).

## Specs and mods

A spec names the mod it needs with `"profile": "<name from f2.local.json>"`. `run` starts that profile and refuses a session running another game. Without `profile` the viewer treats the spec as `vanilla`. `specs/*.json` is gitignored unless unignored by name, so a mod's specs stay local.

## Standardized TypeScript harness

`tools/driver.ts` wraps the runner `Ask` transport with watchdogs, manual-takeover detection (`ManualTakeoverError`, exit code 75), and byte-offset record slicing. `tools/harness.ts` exports `createContext({ ask, recordFile, isolated, stepTimeoutMs })`; each `ctx.step(title, fn)` records `step-start` and `StepResult` notes and checks the new record slice for crashes, script errors, player death, and ranged attack animation failures. `tools/fixture.ts` rejects state changes unless `isolated: true`. `tools/expect.ts` provides assertions over the active step's records.

Failed step results include a source classification when telemetry supports one: test utility, runner/transport, game setup, mod script, or Fallout engine. Unattributed failures stay `unknown` instead of guessing. Engine crash records are marked critical and shown prominently in the digest and red in the viewer.

Intentional negative tests can declare expected script errors via `expectedErrors` on `createContext(...)`, `ctx.declareExpectedErrors([...])`, `expectErrors` on a `ctx.step({ ... })` spec, or a `{"expected-errors": [{ script, proc, pattern, reason }]}` note. Matching errors do not trip `noScriptErrors` or digest red flags, and `f2-viewer.py` renders them as calm `EXPECTED ERROR` rows with the declared reason instead of red `SCRIPT ERROR` alerts.

```ts
import { createContext } from './harness.ts';

const ctx = createContext({ ask, recordFile, isolated: true });
await ctx.step('prepare isolated encounter', async ({ fixture }) => {
  await fixture.heal();
  await fixture.spawnEnemy(16777216 + 11, 12345);
});
```

`player.equip` and untargeted `player.useItem` use the CE test-agent's `inventory_equip` / `inventory_use` commands. They resolve a carried item by PID and are field-only; targeted use and throwing remain unsupported. For explosives, `useItem.seconds` selects a 10–180 second fuse in 10-second increments; CE applies that choice through its normal item-use handler. `announce` still needs its engine-side test-agent addition. Keyboard verbs (`takeAll`, `openTown`, `switchHand`, `switchAttackMode`) need no new engine protocol.

## Runner log

`.f2-runner.jsonl` (gitignored) records what the test tools do: game starts, start failures, test verdicts, manual mode, interrupts, stops. The viewer shows these as **RUNNER** rows. A runner whose game closed exits 30s later.

When the route needs another conversation, uto --live may use a statically verified neutral option whose handler is empty to close the first menu, then open a unique visible goal-producing actor without choosing a menu option. It replans from the actual live menu. It does not choose empty handlers with a bad, unknown, or effectful branch.
