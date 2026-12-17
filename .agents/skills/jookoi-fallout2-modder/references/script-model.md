# Script model

How scripts are attached to the game, which part runs when, and what each variable kind keeps. Facts hold for Fallout 2 CE and for sfall on the original engine unless a line says otherwise. Functions that the index lists as `sfall opcode` or `metarule` exist on CE and on sfall, not on the plain original engine.

## The model

- A **script** is a compiled `.int` in `scripts\`. Its source is `.ssl`.
- `scripts\scripts.lst` is the numbered list of scripts. A script only exists for the game when it has a line there. The line number is the **script id**.
- Something must point at that id: an object `.pro`, a placed object in a `.map`, the map header, a spatial script record, or a function call such as `set_script`. A script that nothing points at never runs. The exception is the global script (`gl*.int`), which the engine finds by file name.
- The engine runs a script only by calling **event procedures** by fixed name (`use_p_proc`, `talk_p_proc` and so on). Your own helper procedures run only when an event procedure calls them.
- `text\<language>\dialog\<script name>.msg` is the message file of a script. The `message_str(list, id)` list number is the script id, so renaming or moving a script line breaks its messages.
- Four variable stores: LVAR (per script instance), MVAR (per map), GVAR (whole game), sfall global (whole game, no `.gam` edit).
- Who calls what: the player or the engine causes an event, the engine finds the script on the object involved, sets `self_obj`, `source_obj`, `target_obj`, `fixed_param`, and calls the procedure. The script reacts, and may call `script_overrides` to say "I handled it, skip the default".

## Script types

Pick the type by what the script is attached to. The attachment decides which events can reach it.

| Kind | Attached to | Gets these events | Notes |
|---|---|---|---|
| critter script | critter `.pro` or placed critter | `talk_p_proc`, `critter_p_proc`, `combat_p_proc`, `damage_p_proc`, `destroy_p_proc`, `push_p_proc`, `use_obj_on_p_proc`, `use_skill_on_p_proc`, `look_at_p_proc`, `description_p_proc`, `pickup_p_proc` (loot), `is_dropping_p_proc`, `timed_event_p_proc`, map events | has LVARs |
| item script | item `.pro` or placed item | `use_p_proc`, `use_obj_on_p_proc`, `pickup_p_proc`, `drop_p_proc`, `look_at_p_proc`, `description_p_proc`, `damage_p_proc` (explosion), `timed_event_p_proc`, map events | has LVARs |
| scenery script | scenery `.pro` (doors, containers, ladders) | `use_p_proc`, `use_obj_on_p_proc`, `use_skill_on_p_proc`, `look_at_p_proc`, `description_p_proc`, `pickup_p_proc` (loot of a container), `damage_p_proc`, `timed_event_p_proc`, map events | engine type is **item** |
| wall script | wall `.pro` | same as scenery | engine type is **item** |
| map script | map header, one per map | `map_enter_p_proc`, `map_update_p_proc`, `map_exit_p_proc`, `combat_p_proc`, `timed_event_p_proc` | no LVARs, use MVARs. `local_var` on a map script returns -1 and logs an error |
| spatial script | a tile and a radius on one elevation | `spatial_p_proc`, `timed_event_p_proc`, map events | made in the mapper or with `create_spatial` |
| global script | no object. File `scripts\gl*.int` | `start`, then map events and timers, see "Global scripts" | no `self_obj`. Not in `scripts.lst` |

Scenery and wall scripts are item-type scripts for the engine. The `.pro` script field of a scenery or wall carries type 3, the same as an item (checked in the mod prototypes). That is why explosion damage reaches scenery scripts through the item list.

The engine has no separate "door script". A door is scenery of subtype door and uses the scenery events.

## Event procedures

Declare every event procedure you use near the top (`procedure use_p_proc;`) and define it. Names are case-insensitive for the engine, write them in lower case. Context columns: `self` is `self_obj`, `src` is `source_obj`, `tgt` is `target_obj`, `fp` is `fixed_param`. "none" means the engine sets nothing and the value is null or stale, so do not read it.

| Procedure | Runs when | self | src | tgt | fp | `script_overrides` stops |
|---|---|---|---|---|---|---|
| `start` | the script is loaded (init code) and again at map load, see "Missing procedure" | owner | none | none | 0 | nothing |
| `spatial_p_proc` | any walking critter steps onto the tile or within the radius | hidden marker object | the walker | marker | 0 | nothing |
| `look_at_p_proc` | cursor moves onto the object in normal mode | object | looker | object | 0 | the default "You see..." line |
| `description_p_proc` | Look or examine on the object | object | looker | object | 0 | the default description text |
| `pickup_p_proc` | an item is picked up. Also when a loot window opens on a container or critter, and after a caught steal | owner | picker or looter | item, or none for loot | 0 | the pickup. For loot, the window |
| `drop_p_proc` | item is dropped (after `is_dropping_p_proc`) | item | holder | item | 0 | the drop |
| `is_dropping_p_proc` | on the holder, before the drop | holder | the item | none | 0 | the drop (`drop_p_proc` is not called) |
| `use_p_proc` | object used. Items, scenery, doors | object | user | object | 0 | the default use: door opening, ladder, default item effect |
| `use_obj_on_p_proc` | an item is used on a target. Runs on the item script first, then on the target script. Not for skill items such as First Aid Kit | item, then target | user | target, then item | 0 | on the target: the default use. On the item: set `scr_return` non-zero instead |
| `use_skill_on_p_proc` | a skill is used on the object. `action_being_used` is the skill | object | user | object | 0 | the default skill use (lockpick, repair and so on) |
| `talk_p_proc` | dialogue starts with the critter | critter | none, use `dude_obj` | none | 0 | nothing useful |
| `critter_p_proc` | background pass, see "How often" | critter | none | none | 0 | nothing |
| `combat_p_proc` on a critter | combat events of that critter | critter | none | victim for fp 2 | 2 hit succeeded (attacker script), 4 its turn, 5 turn of a critter not in the fight | with fp 4: the default turn handling |
| `combat_p_proc` on the map script | the player was knocked out | map object | none | none | team that did it | the default knock-out handling |
| `damage_p_proc` | object takes damage. Not for damage between party members | object | attacker | weapon | damage | nothing |
| `damage_p_proc` (explosion) | explosion radius reaches an item, scenery or spatial script | object | none | explosion source | 20 | nothing |
| `destroy_p_proc` | critter dies, or an object is destroyed | object | killer | none | 0 | kill experience and kill count |
| `push_p_proc` | player pushes the critter. Only a critter whose script has this procedure can be pushed | critter | pusher | critter | 0 | the push |
| `map_enter_p_proc` | map is entered | owner | none | none | 1 on first visit, else 0 | nothing |
| `map_update_p_proc` | see "How often" | owner | none | none | 0 | nothing |
| `map_exit_p_proc` | player leaves the map | owner | none | none | 0 | nothing |
| `timed_event_p_proc` | a timer from `add_timer_event` is due | the object whose script was targeted | none | none | the timer value | nothing |

Rules for reading the table:

- Never read `source_obj` in `talk_p_proc`, it is empty there. The player is `dude_obj`.
- A spatial script is not limited to the player. Test `source_obj == dude_obj` when only the player should trigger it.
- `fixed_param` outside the rows above is stale. Read it only where listed.
- The return value of a procedure (`return 5;`) is ignored by the engine. Use `scr_return(value)` where an event reads one. Only `use_obj_on_p_proc` on an item reads it: 0 no change, 1 remove the item, 2 drop it. The value is **not reset** between calls, so write it every time.
- `script_overrides` is reset to 0 before every call. Call it inside the procedure that handled the event. In the same procedure after it you can still run code.

### Names that exist but are never called

`create_p_proc`, `combat_is_starting_p_proc` and `combat_is_over_p_proc` are in the engine name table. Neither CE nor the original engine calls them. Code in them never runs (verified on CE). Use `map_enter_p_proc`, a hook, or your own call from the place that creates the object. Ids 9, 10, 19 and 20 are unused old slots, there is no procedure name for them.

## Missing procedure

When the engine raises an event and the script has no procedure of that name, it does not skip. It runs a fallback procedure.

| Engine | Runs for a missing event procedure |
|---|---|
| CE | `start`. If there is no `start`, nothing |
| original engine (and sfall on it) | procedure number 1 of the compiled table. This is `start` only when `start` is the first procedure named in the source (forward declaration counts) |

Examples: an item script without `drop_p_proc` runs `start` every time the item is dropped. A critter script without `critter_p_proc` runs `start` on every background pass for that critter (verified on CE, `script_action` is then 12; 21 for a missing `look_at_p_proc`). Code in `start` that must run only as setup has to check `script_action`. Global scripts are different, a missing procedure does nothing there.

Habit that avoids all of it, on both engines:

1. Write `procedure start;` first in the forward declarations and define it. Keep it empty, or make it safe to run many times.
2. Put setup in `map_enter_p_proc` or in `start` with a guard (an LVAR flag).
3. Define every event procedure your script depends on, even if it is empty.

`start` also runs when the program loads, through the compiler's init code, and again when the map loads. So an object script runs `start` twice at the first map load (found by reading the source, not seen in game). This is why `start` must be safe to run many times.

## Order of events

Map load (`map.cc`), in this order:

1. Map script is created from the header. Its `map_enter_p_proc` runs now, with spatial scripts switched off. `fixed_param` is 1 if the map was never saved.
2. Map objects load. Their scripts are created but not run yet.
3. `start` runs on every script (map script included, so a second time for it).
4. Global scripts get `map_enter_p_proc` (types 0 and 3), then every object script that has the procedure gets it. The map script is not called a second time.
5. `map_update_p_proc` runs once the same way: global, map script, object scripts.
6. Spatial scripts are switched on.

Map exit (player leaves through an exit grid or world map): global scripts get `map_exit_p_proc` first, then the map script, then object scripts. Then the map's objects and scripts are removed.

Only scripts with the procedure that are already loaded get map events. A freshly placed object script gets its events after its program loads, which happens at its first event.

### How often

| Procedure | Rate |
|---|---|
| `critter_p_proc` | One critter script per background pass, taken round robin. With N critter scripts each one runs every N passes. Not in dialogue, not in combat, not while a movie plays. There is no clock in the function, so the real rate follows the main loop. Do not assume 10 per second. Measured on CE, calls per critter in 5 seconds: about 11 with 1 added scripted critter, 10 with 4, 5 with 34 |
| `map_update_p_proc` | Every 30 seconds of the real-time clock when not in dialogue. Also after: elevation change, dialogue end, Pip-Boy close, item use, skill use, combat end |
| `timed_event_p_proc` | When game time reaches the timer. Outside combat game time advances 1 tick per 0.1 second. In combat it jumps 5 seconds per round, so timers also fire during a fight (a 3 second timer fires once per round) |
| global script `start` | Every `set_global_script_repeat` frames, see below |

`critter_p_proc` with heavy code on many critters is a common cause of slowdown. Test cheap conditions first.

## Variables

| Kind | Declared | Stored | Lost when | Limit | Read out of range |
|---|---|---|---|---|---|
| script variable | `variable x;` in the script. In a procedure it lives for the call. At top level it lives while the script is loaded | in the loaded program | procedure ends, script is unloaded (map change), game is loaded. Never saved | none practical | not applicable |
| LVAR | `# local_vars=N` on the `scripts.lst` line, plus `#define LVAR_X (n)`. Use `local_var(n)` and `set_local_var(n, v)` | slice of the map's LVAR array, saved with the map | the map is built again from its `.map` (first visit, or the map is not kept as saved), or the script instance is removed | `N` per script | see below |
| MVAR | in `maps\<mapname>.gam` under `MAP_GLOBAL_VARS:` as `name := 0;`, plus `#define MVAR_X (n)`. `map_var(n)`, `set_map_var(n, v)` | map state, saved with the map | the map is built again from its `.map`. A map whose saved copy exists keeps its values and the `.gam` is not read again | count in the `.gam` | CE -1, original 0 |
| GVAR | in `data\vault13.gam` under `GAME_GLOBAL_VARS:`, plus `#define GVAR_X (n)`. `global_var(n)`, `set_global_var(n, v)` | the save file | new game | count in `vault13.gam` | 0 on both |
| sfall global | none. `set_sfall_global(key, value)`, `get_sfall_global_int(key)`, `get_sfall_global_float(key)` | the save file (`sfallgv.sav`) | new game | key is a string of exactly 8 characters, or an int | 0 for a missing or bad key |
| exported variable | `export variable name;` in one script, `import variable name;` in another | in the exporting program | the exporting script is unloaded | none | not applicable |

Details that decide bugs:

- A header `#define LVAR_X (2)` only names the number. It does not create storage. Storage comes from `# local_vars=N` in `scripts.lst`. A GVAR name in a header does not exist until the `.gam` has that slot.
- LVAR out of range, CE: a map script, or a script with no `local_vars`, reads -1 and writes are ignored. Index above its own count but inside the whole array reads or writes **the neighbouring script's slot** (verified on upstream CE, the original engine has no per-script check either). Past the whole array reads 0. Upstream CE reads -1 there. Vanilla scripts with no `local_vars` that read one, so always get -1: `milstfnd`, `ecwarpty`, `etgoo`, `ncnikki`, `nicasmac`, `bcbrahmn`. Mutants Rising adds `fsbrodor`. Reasons: `docs/BEHAVIOUR_DECISIONS.md` in the fork.
- **A script with no `local_vars` has no variable at all.** `local_var` reads -1 and writes are dropped, so an `== 0` first-time check is never true and every bit flag reads as set. Same on the original game, upstream CE, sfall and the CE fork. `source`
- **Vanilla ships such scripts:** `milstfnd`, `ecwarpty`, `etgoo`, `ncnikki`, `nicasmac`, `bcbrahmn` (the last is unreachable code). Mutants Rising adds `fsbrodor`. Unofficial Patch and Restoration Project give `ecwarpty`, `etgoo`, `ncnikki` and `nicasmac` a `local_vars` count, which is the fix. An engine that returned 0 instead would repeat one-time events. `source` (`scripts.lst`, decompiled scripts, not played)
- MVAR and GVAR indexes are the position in the `.gam`, counted from 0, in file order. Reordering or inserting breaks old saves. Append at the end.
- Adding GVARs to `vault13.gam` changes the saved block size. Old saves are not safe, start a new game.
- Storing 0 in an sfall global deletes it. A key that is not 8 characters is silently ignored on write and returns 0 on read. Floats are kept as raw bits, read them with `get_sfall_global_float`.
- Keep sfall global keys short and prefixed with your mod name so two mods do not collide.
- A script that runs only on one map and needs a flag for the whole game uses a GVAR or sfall global. An LVAR is per script instance and an MVAR dies with the map copy.
- An exported variable needs the exporting script loaded first. Reading one that nobody exported stops the script with `External variable <name> does not exist` (verified on CE).
- On a `saved=No` map, MVARs are back at their `.gam` values on the next visit. A saved map keeps them (both verified on CE). Objects a script created there are gone too, with their LVARs. LVARs of an object placed in the map file are not tested.

## scripts.lst

One script per line. Line format:

```
zitem.int       ; short comment   # local_vars=1
```

| Part | Rule |
|---|---|
| name | text before the first `.int` (lower case `.int`). Starts at column 1, no indent |
| name length | 13 characters or fewer before `.int`. On CE a longer name stops the game from starting (verified on CE) |
| comment | after `;`, free text, not parsed |
| local_vars | read only if the line has `#`, then `local_vars=` and a decimal number. Missing means 0 |
| blank or odd line | still counts as one entry and shifts all later ids |
| order | append only. Inserting or sorting changes ids and breaks `.pro`, `.map`, saves and `.msg` lookups |

New script checklist: compile, copy `scripts\name.int`, add the line at the **end**, copy the dialogue `.msg` if any, then point something at the new line number. If the mapper does not list your script, check that `.int` and `scripts.lst` are in the same `scripts` folder.

Raising `local_vars=N` of a script that already exists in saved maps is a save risk. Saved maps keep the old layout, so use only new slots at the end.

### Script numbers: who counts from 0 and who from 1

Everything you type counts from 1. Only raw binary fields count from 0.

| Place | Value |
|---|---|
| line in `scripts.lst` (your editor) | 1 for the first line (`obj_dude.int`) |
| `SCRIPT_*` constants in headers, mapper script list | the line number, from 1 |
| map header script field | the line number, from 1, 0 means no script |
| `create_object_sid(..., sid)`, `set_script`, `get_script`, `create_spatial`, `message_str` list number | the line number, from 1. `get_script` returns 0 for no script |
| `.pro` script field (data) | `(type << 24) \| (line - 1)`. Type 3 item (also scenery and wall), 4 critter. Line 21 of a critter reads as `0x04000014` |
| `.map` object and script records (data) | the same packed value, line - 1 |

Why both exist: the engine loads `scripts.lst` into an array that starts at 0, so line 1 is entry 0. `.pro` files and map records hold the array position. Everything else holds the line number, and the engine subtracts 1 itself.

- Raw value to line number: add 1. `0x04000014` holds 20, which is line 21.
- Line number to raw value: subtract 1.
- Script functions and headers: use the line number as is.

A wrong conversion gives no error. You get the neighboring script.

## Attaching a script

| Target | How |
|---|---|
| critter or item type, all instances | set the script field in the `.pro` (mapper prototype editor) to the line number. New objects of that prototype get the script, including `create_object` at run time |
| one placed object | mapper: select the object, Edit, New Script, pick the script. Stored in the `.map`. Check with SCRIPTS, List all Scripts |
| scenery or wall | same as item. The type stored is item |
| map | map header script field in the mapper (Map Info). One per map |
| spatial | mapper: place a spatial script on a tile with a radius. At run time: `create_spatial(scriptId, tile, elevation, radius)` |
| at run time on an existing object | `set_script(obj, scriptId)` removes the old script, attaches the new one (critter type for critters, item type for everything else), runs `start`, then `map_enter_p_proc`. Add `0x80000000` to the id to skip `map_enter_p_proc`. Avoid it on `self_obj` |
| remove | `remove_script(obj)` |
| create with a script | `create_object_sid(pid, tile, elevation, scriptId)`. `-1` uses the prototype's script. Nothing calls `start` for the new object, its program loads at its first event |

`create_object_sid` and `set_script` give scenery the item type. Both ask for a line number of `scripts.lst`.

## Timer events

- `add_timer_event(obj, delay, fixed_param)` queues a call of `timed_event_p_proc` on the **script of `obj`**. It is not necessarily your own script. An object with no script does nothing, and there is no error.
- `delay` is in ticks. `game_ticks(seconds)` converts seconds to ticks (x10).
- In `timed_event_p_proc` read `fixed_param` and branch. Name the values with `#define`.
- `rm_timer_event(obj)` removes all queued events of that object, not one by value.
- Timers are saved with the game. Changing a timer value in an update means old saves fire the old value, so keep a branch for it.
- Timers also fire during combat, where game time jumps 5 seconds per round. Test `combat_is_initialized` if the event must not happen in a fight.
- Global scripts have no object. Use the `add_g_timer_event` and `remove_timer_event` metarules.

## Global scripts

A global script has no attached object. `self_obj` is not usable until `set_self` is called, and using it unset crashes the script.

Loading:

- File name starts with `gl` and sits in `scripts\` (`scripts\glmymod.int`). CE sorts the names and runs them in that order. Do not depend on the order on sfall.
- It must **not** be listed in `scripts.lst`. A listed name is treated as a normal object script and skipped as a global script. With a name of more than 8 characters, sfall and CE load it as a global script anyway. Upstream CE skips it. Leaving it out of the list gives the same result on both.
- CE reads only `scripts\gl*.int`. There is no path setting. sfall dropped `GlobalScriptPaths` too.
- The scripts are created after the game has loaded or a new game has started, so the first `map_enter_p_proc` of that first map is **not** delivered to them (the next map delivers it). Do setup in `start` and use `game_loaded()` to tell a fresh load (it returns 1 once per script after it is created).

Running:

- `start` runs once at creation. After that it runs again every `repeat` frames, only if `set_global_script_repeat(frames)` was called (0 disables, 1 is every frame). Call it in the first run of `start`. A repeating `start` is the loop, so guard setup with `game_loaded()` or a flag.
- Type (`set_global_script_type`) picks the loops it runs in. 0 local map, 1 player input, 2 world map, 3 both map loops. Mode 0 and 3 also run during combat. Default is 0.
- Map events `map_enter_p_proc`, `map_exit_p_proc`, `map_update_p_proc` reach global scripts of type 0 and 3 first, before the map and object scripts.
- A missing procedure in a global script does nothing. The fallback to `start` is for object scripts only.

## Traps

### My script does nothing

Check in this order. The list is ordered by how often it is the cause.

| Symptom | Cause | Fix |
|---|---|---|
| nothing at all | the object has no script. `.pro` script field is empty or the placed object has no script record | set the script, then `get_script(obj)` must return the line number, not 0 |
| nothing, script is attached | the `.int` is missing from `scripts\` of the mod folder, or the mod folder is not loaded | file must be at `scripts\name.int`, check the load order of the mod |
| the wrong script runs, or messages are wrong | `scripts.lst` line number is not what the header, `.pro` or `.map` says. Lines were inserted or sorted | append only. Re-read the number in the file, not the filename |
| the game exits during startup | a name of 14 or more characters in `scripts.lst` | shorten the name |
| the procedure exists but never runs | the compiler stripped a procedure nobody names, or the name is misspelled | write the exact event name, declare it, run `scripts/check_ssl.py`, it lists stripped procedures |
| the event procedure runs but not the one you wrote | the event name is `create_p_proc`, `combat_is_starting_p_proc` or `combat_is_over_p_proc`, which are never called | use a map event or a hook |
| it runs, the default action still happens | `script_overrides` is missing, or it is called in a path that did not run | call it first in the procedure |
| it runs on every event, unexpected code runs | the event procedure is missing and `start` ran in its place | define the event procedure, keep `start` empty |
| a talking critter does not answer | `talk_p_proc` missing or `start_gdialog` call wrong. `source_obj` is none there | Verify the procedure and the dialogue call. Use `dude_obj` |
| map event never fires | the script is on an object that is not on the map yet, or the map script is not set in the header | set the header script, `map_enter_p_proc` is called on the map script once at load |
| spatial script never fires | the tile is under 10, the object that walks is hidden or flat, or movement was a straight-line move | test with a normal walk. Check radius and elevation |
| spatial script fires for the wrong critter | any walker fires it | test `source_obj` |
| global script does nothing | the name does not start with `gl`, it is in `scripts.lst`, it has no `start` or map procedure, or `set_global_script_repeat` was never called for a loop | fix the name, unlist it, add `start` |
| global script crashes on `self_obj` | no attached object | `set_self` first, clear it after |
| timer never fires | `obj` has no script, the object is gone, or `rm_timer_event` removed it | add the timer on an object with a script, check `fixed_param` |
| LVAR value is wrong or shared | `local_vars=` too small or missing, so reads hit another script's slot | raise the count (new slots at the end) |
| value gone after leaving the map | stored in a script variable, or the map is rebuilt each visit | use an MVAR, GVAR or sfall global as fits |
| sfall global always 0 | key is not exactly 8 characters | fix the key |

### Other traps

| Symptom | Cause | Fix |
|---|---|---|
| a spawned item or critter has an inactive script | `create_object_sid` does not call `start` | set state in the first event, or call `set_script` which runs `start` |
| `use_obj_on_p_proc` returns an old result | `scr_return` value is kept between calls | set it every call |
| old saves break after a script change | script ids, `local_vars`, GVAR order or timer values changed | append, keep old slots, keep old timer branches |
| `map_update_p_proc` runs too often | it also runs after dialogue, Pip-Boy, item use, skill use, elevation change | keep it cheap, use a flag for once-only work |
| script runs twice at map load | `start` runs at program load and at map load | keep `start` empty or guarded |
| `critter_p_proc` heavy code slows the game | one pass per critter script with no clock | test cheap conditions first |
| script text not found | the `message_str` list number is the script id, so a moved line points at another `.msg` | keep ids stable |
