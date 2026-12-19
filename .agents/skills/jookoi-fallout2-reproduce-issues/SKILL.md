---
name: jookoi-fallout2-reproduce-issues
description: Use when driving this Fallout 2 runner to reproduce or probe a scenario, one or a batch. Shipped scripts first. A temporary edit of the run copy is allowed when they will not show the behavior. Not campaign planning.
---

# Reproduce scenarios

One scenario or a series. Each one needs a trigger and a result this runner can see. A later scenario may reuse the session and a checkpoint an earlier one saved.

Use the shipped scripts when they already expose the behavior. `setup`, `goto`, and an isolated spec are part of that. Edit the run copy when you need to see how a value or a branch behaves and the shipped script will not show it. Record the edit. That result is the edited copy, not the unmodified mod. Do not edit `../fo2-mutantsrising/` or the clean upstream clones. `setup` is the runner command that evals extra SSL. A source edit has no runner command.

The game folder comes from `--game-dir`, `F2_GAME_DIR`, `--profile` (`f2.local.json`), or `gameDir` in `f2.local.json`. The runner launches the configured `engineExe` from its build/bundle path with the selected game folder as working directory; it never copies over the game's executable. It does not launch sfall.

Pass `--session ID` on start and every later command when more than one session is open. Only one session may use a game folder. To request a parallel copy, pass `--session ID --instance yes`; the runner preserves and refuses an existing unmarked instance folder.

The runner always starts windowed. It always opens the desktop viewer after a successful start.

## Start order

`node tools/f2.ts start` begins a new game (N, then `--character` presses of Right, then T) and waits until the screen is `field`. After that, in this order:

1. `--map` teleports. This sets patched. Without `--tile` the tile is `-1` (the map entry). `--elevation` defaults to 0.
2. `--checkpoint NAME` loads that checkpoint, which replaces the map from step 1. Patched becomes whatever that checkpoint's manifest stored.
3. `--setup FILE.json` runs after both. It also sets patched, unless `--readonly yes`.

A guard that reads state as the map loads does not see a setup passed on the same `start --map`. Set it first, then jump:

```text
node tools/f2.ts start --profile NAME
node tools/f2.ts setup setup.json --profile NAME
node tools/f2.ts goto --map MAP.map --profile NAME
```

`setup` needs `compiler` in `f2.local.json`. It writes `setup-N.ssl`, compiles it, and evals the int. The script is `procedure start` plus:

- `items`: `[pid, count]` becomes `create_object_sid` and `add_mult_objs_to_inven` on `dude_obj`. Count defaults to 1.
- `globals`: `set_global_var(number, number)`.
- `experience`: `give_exp_points`.
- `heal`: `critter_heal(dude_obj, 9999)`.
- `script`: those SSL lines, unchanged.
- `declarations`: lines above the procedure.

`--readonly yes` runs the script and does not set patched.

## Stat caps and action points

Read the indexed stat definitions before changing stats. Fallout 2 uses `STAT_max_hp` (7) for maximum HP and `STAT_max_move_points` (8) for maximum AP. Maximum AP is capped at 99: setting it to 500 is clamped to 99. Keep fixture values within the cap and assert the resulting value, not the requested input. Verify the player's current and maximum AP in fresh `observe` output before driving combat.

Damage can trigger a hit-flinch animation that interrupts the next field click. In automated scenarios, finish and verify field movement before applying damage, or wait for the flinch to end before clicking.

For isolated weapon hit tests, cap the player's SPECIAL stats at 10, relevant weapon skills at 300, and the hit-chance ceiling/modifiers at 100. Read back Perception, Agility, Luck, and weapon skills before firing so a miss is not mistaken for a weapon-mode failure.

## Specs

`node tools/f2.ts run SPEC.json [--keep yes] [--profile NAME]`

If no session is running, it starts one with `start.map`, `tile`, `elevation`, `character`, and `checkpoint` only. Setup is a separate command after that start, so the same order as above applies. `--keep yes` leaves the game up. Otherwise the runner stops it.

If a session is already running, it does not start a new game. It `load`s `start.checkpoint`, or `goto`s `start.map`, then applies `start.setup`, then runs the steps.

`start.map`, `start.tile`, `start.elevation`, `start.setup`, or a `goto` step is refused unless the spec has `"isolated": true`. The error tells you to add that field.

Step `do` values: `talk`, `leave`, `choose`, `use`, `walk`, `exit`, `travel`, `goto`, `key`, `wait`, `fight`, `save`, `load`.

## Look

Look is cursor mode 1, the pointer (`GAME_MOUSE_MODE_ARROW`). There is no `do: "look"` step. `key m` switches walk and pointer. Out of combat, `m` never reaches attack (mode 2).

A click rests 300ms, then presses for 80ms. The rest calls `look_at_p_proc`. The press examines a wall or plain scenery (`description_p_proc`). The same press talks to a critter who can talk. Critter description is the held action menu, the Look entry. That hold is not a click. `use` on scenery is the examine path. Do not substitute `wait` alone.

`expect` is a case-insensitive regex for `dialog` (current reply plus options) and `heard`. `screen`, `map`, and `tile` are exact. `open` is the `open` field of the object on the acted tile. `event` matches one engine event where every given field is `===`. A refusal line fails the step unless `expect.heard` matches it. Combat that the step did not ask for fails it (`fight`, or `expect.screen` starting with `combat`, is the ask).

`talk` fails with `no dialog opened` when the screen is not `dialog` and the step has no `expect`. `choose` takes an option number (1-based) or a regex. `walk` fails when the player tile is not the tile it stopped on, unless the screen is already combat. `fight` defaults to `sturdy: false`; healing is opt-in. It spends available attacks and movement, yields with Space when no useful action remains, advances opponent turns, and resumes on the next player turn. It stops after 8 consecutive player turns with no hit, movement, flee, or target-state change. Explicit `limits` may add scenario-specific turn, combatant, or damage caps.

With `checkpoints` left on, the runner saves before each step while the screen is `field`. The name is `<spec file>-step-<N>`. A failed step prints `node tools/f2.ts start --checkpoint <name>`, writes `fail-step-N.png`, and stops the spec. The report is `<spec file>.report.json` in the session folder. `save` with a `name` is a milestone.

## Checkpoints

`save` and `load` work only on screen `field`. The name is letters, digits, `.`, and `-`. The copy is `<game folder>/f2-checkpoints/<name>/`, taken from save slot 10. The manifest beside it stores `patched`, the map, a mod hash, and the engine size plus SHA-256 fingerprint.

`load` copies it back, presses the load key, and warns when the manifest is missing, the mod hash differs, or the configured engine fingerprint differs. The mod hash covers `scripts`, `MAPS` or `maps`, and `proto` under `mods/`. A save keeps its own copy of every map it touched. Patched on the loaded session comes from the manifest, not from this process.

## What a session records

The record is `<game folder>/f2-sessions/<timestamp>/session.jsonl`. By default it keeps meaningful events and action evidence; `--verbose yes` on `start` persists the full stream. The active viewer receives the full in-memory stream either way. `run` prints the digest and writes `digest.json` and `digest.txt` next to it. Exit writes them again.

```text
node tools/digest.ts SESSION_FOLDER --run GAME_FOLDER
```

`latest` is the last session folder in that game folder. Use the folder name once another session exists. `--json` prints JSON. The file is still written either way.

`patched: true` means a teleport or a non-readonly setup happened. The text line says `PATCHED (a jump or setup was used)`.

Flags are `crash`, `error`, or `warn`. A `script_error` event is an `error` flag. Its `site` fields are `script`, `procedure`, `offset`, `procedureOffset`, `opcode`, `parent`, `firstMs`, `lastMs`, `findingId`. A spec failure is `failure.reason`, `failure.picture`, and `failure.checkpoint`. A runner timeout is a `warn` flag, not a script error.

The first `script_error` for a `script|offset|message` in that process appends `FINDINGS.md`. So does an engine log line `Error during execution`. The file is `F2_FINDINGS`, or `findings` in the run folder's `f2-defaults.json`, or this repo's `FINDINGS.md`. The runner sets `seen` on the first session, `confirmed` when a later session has the same title, and `reopened` when that title was `fixed` or `verified`. It rewrites `status`, `sessions`, `last`, and `source`. `source` is the game folder name, `git describe` when the folder is a repo, the path, and `profile:<name>` when `F2_PROFILE` is set.

Set `fixed` by hand after a fix, before the rerun. Set `verified` only after a rerun whose spec passed, or whose digest shows the trigger's event and not the old failure. A missing source line, or a digest with no matching flag, is not `verified`. The trigger may not have run. Do not invent a status. The offset in the finding title is where the error was reported.

When you edited the run copy, add a note with the file and the change. A CE session shows what that `fallout2-ce.exe` did. It does not show sfall.

## Route search

Use this only to pick a candidate when the guards are unknown. It does not run the game and it is not the reproduction.

```text
node .agents/skills/jookoi-fallout2-modder/scripts/build-dependency-graph.js MOD --export GRAPH.json --engine ce
node tools/route.ts index --graph GRAPH.json --mod MOD --work WORK
node tools/route.ts search --work WORK --goal ID --json
```

`search` status is `candidate`, `needs-observation`, `blocked`, or `budget-exhausted`. Play the candidate with `f2.ts` before treating it as what the game does.
