# Using sfall extensions on CE

**CE** means the sfall-aligned fork (`jookoi-fallout2-ce-forked`). **Upstream CE** means official `fallout2-ce`.

## How the fork differs from upstream CE

The fork column matches sfall unless noted. Upstream values were last checked at `2577e1cc`; the fork has merged upstream through `b9d180c2`. Where CE and the fork cover the same feature, the fork uses CE's version.

| What | Upstream CE | Fork |
|---|---|---|
| Scripts on one hook | first registered runs first | last registered runs first |
| `register_hook_proc_spec` | same as `register_hook_proc` | runs after all normal hooks |
| Registering a hook the script already has | error | nothing happens |
| `gl*.int` listed in `scripts.lst`, name over 8 characters | not loaded | loaded as global |
| `game_loaded` in a non-global script | always 1 | 1 once after new game or load |
| `init_hook` | stops the script | as sfall |
| `hs_*.int` files | not loaded | loaded |
| `HOOK_KEYPRESS` return 0 | blocks the key | ignored |
| `HOOK_KEYPRESS` `arg2` | 0 | virtual key code |
| `HOOK_BARTERPRICE` `arg7`, party trade | offer value | 0 |
| `set_global_script_repeat(-1)` | runs every tick | flips the script type |
| `map_var` out of range | -1 | 0 |
| `local_var` past the map array, or in a global script (no sfall proof for global) | -1 | 0 |
| `local_var` in a map script, or with no `local_vars` | -1 | -1 |

Arroyo and special area switches are the same on both CE builds: `game.cfg` `[misc] disable_arroyo_events` and `[worldmap] disable_special_areas`. CE copies `DisableArroyoEvents` and `DisableSpecialAreas` from `ddraw.ini` only when the game folder has no `config\game#patch.cfg` yet.

CE implements many sfall scripting extensions, but not all of them. Check each extension your script depends on. This reference covers the differences that can change script behavior to choose targets.

## Global scripts

Global scripts have no object attached. Do not read `self_obj` unless you first set it with `set_self`.

Use the common mode values and a nonnegative repeat count:

| Mode | Runs in |
|---:|---|
| 0 | Main local-map loop |
| 1 | Input loop |
| 2 | World-map loop |
| 3 | Main local-map and world-map loops |

`set_global_script_repeat(frames)` schedules repeat calls. A value of `0` disables repetition. Use a positive frame count for recurring work.

**Do not use `-1` as a portable repeat value.** sfall and the CE fork keep the rate and flip the script type between 0 and 1. Upstream CE stores it as the repeat value, which makes the script run on every eligible update. Keep repeat values nonnegative.

`available_global_script_types()` works on the fork, not on upstream CE. Use the documented mode values `0` through `3`. CE ignores invalid mode values. sfall ignores values above `3`, but does not apply CE's same negative-value check.

Set a script's mode and repeat from that script. These settings apply to the calling global script.

## Arrays

Both engines support lists, maps, temporary arrays, permanent arrays, and saved arrays. **An array ID is not a permanent handle across a game load.**

| Creation or operation | Lifetime |
|---|---|
| `temp_array` or an array expression | Temporary. Freed after engine script processing. |
| `create_array` or `fix_array` | Permanent for the current game session. Not saved automatically. |
| `save_array(key, id)` | Stored in the save. Retrieve the current ID with `load_array(key)` after loading. |

Temporary-array cleanup runs at different points. sfall clears them after each global-script pass. CE clears them during its main script-processing turn. Do not retain a temporary array ID for a later global-script run or another update. Use `fix_array` for session-long data, or `save_array` and `load_array` for save data.

Setting a map value to the whole number `0` removes the key on both engines. Store `0.0` or text when the key must stay.

Permanent arrays are cleared when starting a new game or loading a save. Saved arrays are restored from the save under their keys, with new IDs. `load_array(key)` returns `0` when the key is not present. Key `0` to `save_array` removes the save association.

```ssl
#include "sfall.h"

procedure start begin
    variable state;

    state := load_array("my_mod_state");
    if (state == 0) then begin
        state := create_array(-1, 0);
        save_array("my_mod_state", state);
    end
end
```

This initializes a saved map on a new game and retrieves it on a loaded save. Keep the key stable across versions of your mod.

Do not use temporary arrays as a cross-update cache. If code needs data next time a global script runs, keep it in a permanent or saved array.

## sfall globals

Use sfall globals for a small value shared between scripts. A string key must be exactly **8 characters**. Integer keys are also accepted.

The following is a call fragment. Its names and syntax are covered by a complete dual-engine sample in the build checks.

```ssl
set_sfall_global("MYMOD001", 1);
if (get_sfall_global_int("MYMOD001") == 1) then begin
    // shared state is enabled
end
```

Setting an existing key to `0` removes it. Setting an absent key to `0` can create a zero-valued entry, but it reads the same as a missing key. Use a separate key or value when zero must mean "present but false". Store a float with `set_sfall_global(key, floatValue)` and read it with `get_sfall_global_float(key)`.

Use `variable` or arrays for ordinary script state. Reserve sfall globals for values that must be shared through the sfall global store. They are saved with game state, so treat key names as part of your save format.

## INI access

INI functions take a single string in `file|section|key` form. This is a call fragment:

```ssl
variable enabled;
enabled := get_ini_setting("mymod.ini|Settings|Enabled");
```

The file path is relative to the game folder, subject to the engine's configured INI folder. `ddraw.ini` and `f2_res.ini` are special system files. Use `set_ini_setting` to write a value; use `get_ini_string` for text.

| Read | Missing setting | Important limit |
|---|---|---|
| `get_ini_setting` | `-1` | Missing or malformed triplets return `-1`. A present empty value reads as `0`. |
| `get_ini_string` | Empty string | CE copies at most 255 characters; sfall's buffer allows up to 1023 characters plus the terminator. |

Keep the file part under **63 characters** and the section name under **32**. Longer names fail, and CE writes one byte past its buffer at exactly 63 or 32.

Both engines cache parsed INI files, including files they did not find. `set_ini_setting` clears the entry for that file. An edit made outside the game after the first read may not show up until a load or a restart.

Do not use `get_ini_string` when you must distinguish a missing setting from a present empty value. Use a numeric setting or a separate presence flag instead.

## Initialization

CE loads `hs_*.int` hook script files and starts them before global scripts, as sfall does. `init_hook` returns 1 only during that first run. New mods should still register hooks from a global script, as the sfall docs advise.

For one-time work in a global script, use `start`. Use `game_loaded()` when the script must tell a new game or save load from later calls. It returns `1` the first time that script calls it after a new game or load, then `0` for that script.

```ssl
#include "sfall.h"

procedure start begin
    if (game_loaded) then begin
        // restore per-save state or reset non-saved settings
    end
end
```

## Hooks

Register hooks in a global script, once, from `start` when `game_loaded` is true.

| Call | Meaning |
|---|---|
| `register_hook_proc(hook, proc)` | runs `proc` for the hook. The normal choice |
| `register_hook(hook)` | runs `start` for the hook |
| `register_hook_proc_spec(hook, proc)` | runs after all normal hooks |
| `register_hook_proc(hook, 0)` | removes the registration |

- One script can have one procedure per hook. A second registration changes nothing.
- `get_sfall_arg` gives the next argument, and 0 when none are left.
- `set_sfall_arg` changes an argument for the scripts that run after this one.
- The first `set_sfall_return` sets `ret0`, the second `ret1`. No call means the engine keeps its own result.
- A value set by an earlier script stays unless a later script sets the same slot.
- CE accepts only the number of return values listed in the hook table. More than that prints an error.
- sfall ignores return values that are not whole numbers or objects. `HOOK_DESCRIPTIONOBJ` is the exception and takes text.

Match the hook number or name in assets/hooks.tsv. Read that row's arguments, return values, and CE difference.

When multiple scripts register the same hook, sfall and CE run them **last registered, first called (LIFO)**. Registering the same procedure twice counts once, and `register_hook_proc(hook, 0)` unregisters it.

Global scripts load by name, so the file name decides registration order, and the script that sets the return value last wins.

**A damage hook that "does nothing"** can be overridden by another mod. With two other `HOOK_COMBATDAMAGE` scripts loading later, `set_sfall_return(0)` had no effect. Loading last, every hit did no damage (verified on CE). Check which other scripts register the same hook.

`HOOK_ADJUSTRADS` runs for the player only, on both engines.

One hook with a difference that is easy to miss:

- `HOOK_REMOVEINVENOBJ`: most `RMOBJ_*` values in `arg3` mean the same on both engines, but ten events give a different number, and sfall sends four numbers that have no constant. Check the hook table row before you compare `arg3`.

## Check support

One helper-macro trap: `interface_redraw_all()` and `interface_redraw_win(winType)` call CE's `intface_redraw` metarule with an argument, which stops the script. Use the supported zero-argument `intface_redraw()` form on both engines when a full redraw is needed. The API index records these wrapper macros as unsupported on CE.

Match the opcode or metarule name in the first column of assets/api-index.tsv. Its target column distinguishes supported, missing, and partial implementations. A function marked partial needs a behavior check for the specific use.

Use `metarule_exist("set_rest_option")` as a CE probe when a code path must distinguish CE from sfall. CE reports sfall version 4.3.4, so a version check cannot do it. Prefer probing the feature you need when the engines expose a direct capability check.

Compile dual-target scripts with `check_ssl.py --engine dual`. This checks names and engine availability. It does not prove runtime behavior. Test scripts in each engine when they depend on hooks, global-script timing, arrays across updates, or INI settings.
