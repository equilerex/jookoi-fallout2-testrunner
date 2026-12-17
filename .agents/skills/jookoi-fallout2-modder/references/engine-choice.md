# Choosing an engine

Write for the engine your players use, or support both when the benefits justify the extra testing. **Neither engine is the default for every mod.** Community Edition (CE) implements broad, incomplete compatibility with sfall scripting extensions.

## What differs

| | sfall | Community Edition |
|---|---|---|
| Engine model | A `ddraw.dll` extender that modifies the original Fallout 2 executable in memory. | A native reimplementation of the Fallout 2 engine. |
| Platforms | The supplied runtime targets the original Windows game. Some users run it through compatibility layers. | Native builds are available for Windows, macOS, Linux, Android, and iOS. |
| Scripting | Full sfall extension set for the selected sfall release. | Many sfall extensions are implemented, but some are missing, partial, or behave differently. |
| Configuration | Primarily `ddraw.ini` and `sfall-mods.ini`. | CE uses its own config files. Some sfall settings moved to `fallout2.cfg` or `config/game.cfg`. |

CE is the newer native reimplementation of the old engine, not a newer sfall release. Their version numbers describe different projects and cannot be compared directly. CE reports an sfall compatibility version for scripts. That value does not identify CE reliably.

Match the extension by name in assets/api-index.tsv or the hook by name or number in assets/hooks.tsv. Read the matched support or difference field. Behavior can differ even when both engines implement the feature.

## Pick a target

- **Target sfall** when the mod depends on an sfall feature CE does not implement, such as direct memory access, shader APIs, or parts of its virtual file system.
- **Target CE** when native support on macOS, Linux, Android, or iOS is a requirement, and the mod uses features available there.
- **Target both** when wider reach is worth maintaining two tested paths. Keep the shared code within the common feature set. Guard unavoidable engine-specific code.

An extension marked partial needs its own review. A successful compile only checks names and syntax. It does not prove that the engine implements the feature as the mod expects.

## What CE does not have

| Area | Missing on CE | Portable way |
|---|---|---|
| Memory | `read_short`, `read_int`, `read_string`, all `write_*`, all `call_offset_*`. `read_byte` knows one address only | none, look for a normal function that gives the value |
| Shaders and view | `load_shader`, `activate_shader`, the other shader functions, `set_viewport_x`, `set_viewport_y`, `set_palette` | none |
| Files | `fs_read_*`, `fs_write_*`, `fs_size`, `fs_seek`. `fs_create` does nothing | none for binary files. `set_ini_setting` or a saved array can keep values |
| Combat | `block_combat`, `get_last_target`, `get_last_attacker`, the knockback setters, `set_hit_chance_max` | `HOOK_TOHIT` for the hit chance, `HOOK_COMBATDAMAGE` (`ret4`) for knockback, none for the rest |
| Perks and skills | `hide_real_perks`, `set_perkbox_title`, `has_fake_trait`, `set_base_skill_mod`, `set_xp_mod` | `set_skill_max` for `set_base_skill_mod` |
| Interface | `intface_hide`, `intface_show`, `interface_print`, the `overlay_*` metarules | none |
| Locks and map entry | `lock_is_jammed`, `unjam_lock`, `set_map_enter_position` | none |
| Startup | `init_hook` | `game_loaded` |
| Hooks | `HOOK_DEATHANIM1`, `HOOK_FINDTARGET`, `HOOK_CARTRAVEL`, `HOOK_SETGLOBALVAR`, `HOOK_ONEXPLOSION`, `HOOK_SUBCOMBATDAMAGE`, `HOOK_SETLIGHTING`, `HOOK_SNEAK`, `HOOK_TARGETOBJECT`, `HOOK_ADJUSTPOISON`, `HOOK_ROLLCHECK`, `HOOK_BESTWEAPON`, `HOOK_BUILDSFXWEAPON` | none |

This table is a selection. Match the needed API by name and read its CE status. On CE a missing function stops the script. A missing metarule prints an error and returns 0. Guard both.

`set_rest_option`, `rest_option_msgs` and `set_party_member_cc_msg_ids` are metarules that exist on CE only.

## Detect CE

Use a CE-only metarule as a feature probe. `metarule_exist("set_rest_option")` is true on CE and false on sfall in the checked implementations.

```ssl
#include "sfall.h"

procedure start begin
    if (metarule_exist("set_rest_option")) then begin
        // Community Edition path
    end else begin
        // sfall path
    end
end
```

Do not use the reported sfall compatibility version as the engine check. CE reports `4.3.4` for compatibility, so a version comparison can misidentify it.

Prefer feature probes close to the feature you need. A CE check tells you which engine is running. It does not prove that every other sfall extension is present.

## Supporting both

Most ordinary SSL scripts can be shared. Differences appear at the extension boundary and in engine behavior:

- A function or metarule can be absent, partial, or differently implemented on CE. Check support before calling it.
- Hook callbacks run in a different order when multiple scripts register the same hook. CE runs the first registered script first. sfall runs the last registered script first. Test the combined result on both.
- Configuration keys can live in different files. Keep separate configuration for each engine. CE's compatibility list names settings it moved from `ddraw.ini`.
- An engine-specific feature may need a fallback, or may force you to choose one target. Do not silently skip required gameplay when a feature probe fails.

Test each supported engine with its own executable and configuration. Keep a separate game-folder copy while developing. CE and sfall use different runtime files and configuration conventions, so one folder can make it unclear which engine or settings produced a result.

Keep separate save backups while testing. This guide does not establish save portability between engines. Do not promise that players can move a save between them unless the mod has tested that path.

If you distribute or bundle engine files, check the license for each project. A mod that only distributes its own scripts has a different packaging question from one that includes an engine runtime.

## Check sources when versions change

The engines change independently. Match the feature in the bundled data and verify uncertain behavior on the installed engine version.
