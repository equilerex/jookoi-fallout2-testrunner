# Mutants Rising 0.0.3: historical audit snapshot

> **Snapshot warning:** This document records a source and release audit of version 0.0.3. It is not the current bug list and its rows must not be applied to later builds without rechecking the actual files. In particular, the later CEDC13, NCRC19, `ziradio`, and `init_hook` states differ from this snapshot. Treat every status below as evidence about 0.0.3 only; confirm against the current release and the placed-script list before reporting a player-facing defect. No current-release status is established by this historical report.

Scope: what is wrong or fragile in the 0.0.3 scripts and config when the game runs on CE or sfall, and what to do about it.

Every finding comes from reading engine source, the compiled scripts and the mod files, plus tool runs. Nothing was played. No row says "tested in game". Treat each symptom as predicted, and ask the user to confirm it in game before telling them it is fixed.

## How to use this file

The release ships both executables: `fallout2.exe` with sfall (`ddraw.dll`) and `fallout2-ce.exe`. Ask the user which one they run before judging a symptom.

Main rule:

- Editing an existing mod script: keep its patterns (decompiled names, `sfall_func1("name", ...)` strings, `LVar0`, plain `register_hook`). A smaller diff is easier to check and does not change evaluation order.
- Exception: where a row below says the mod needs the old pattern, or says "do not copy into new code", follow the row.

Before you edit any script: read "Decompiling and editing" below. Mod files are read only unless the user asks for a change. Show the exact change and ask first.

**CE** means the fork (`jookoi-fallout2-ce-forked`). The game runs and scans quoted below were made on upstream CE, where rows 1 to 4 did occur.

## Known defects, most serious first

| # | Symptom the player sees | Where | Cause | sfall | CE |
|---|---|---|---|---|---|
| 1 | Game over (failure movie, back to the main menu) after being caught stealing from a Brotherhood member, at the next midnight or world map visit | `CEDC13`, `CEDC53`, `CEDC53B` (all on `CEDbase.map`), `pickup_p_proc` | Counter is written to GVAR 7 instead of LVAR 7 | Hidden by `DisableArroyoEvents=1`. The counter never rises, so the NPC never turns hostile on the last catch | Game over, unless `disable_arroyo_events=1` is in `game#patch.cfg`, then as sfall |
| 2 | Upstream CE only: extra ammo use and reload AP costs do nothing | `gl_ammopa` (hook 1), `gl_weapon_reload` (hook 2) | `init_hook` is missing on upstream CE | Works | Works (`init_hook` returns 0) |
| 3 | A world map place disappears and a faraway one appears as visited | `city.txt` areas 45 and 46, scripts `wendc8`, `ncrc4` | CE keeps the vanilla special handling for the fake Vault 13 areas unless `disable_special_areas=1` is set. `DisableSpecialAreas` is copied from `ddraw.ini` only when the game folder has no `config\game#patch.cfg` | Off | On, unless the key is set |
| 4 | A GVAR number is used as an LVAR number | `ziradio`, `NCRC19` | Script typo | Read gives 0 | Read gives 0 |
| 5 | NPCs may not notice the player when another critter stands in the line | 575 scripts call `obj_can_see_obj` | `ObjCanSeeObj_ShootThru_Fix=1` has no CE counterpart | Fix on | Fix missing |
| 6 | Fewer animations at once than the mod asked for | `ddraw.ini` `AnimationsAtOnceLimit=127` | CE limit is fixed at 64 | 127 | 64 |
| 7 | The text "Error" in place of a line | 28 scripts used on maps, see "Smaller defects" | `.msg` file lacks the id | Same | Same |

Rows 5 and 6 are predicted from missing settings only. Their effect on play is unknown.

### Row 1: steal counter (GVAR 7)

Chain on CE:

1. `pickup_p_proc` runs on the victim when the player is caught stealing.
2. The script tests `global_var(725)` (the Brotherhood state) for 1 to 4. Then it reads `local_var(7)` as the counter and picks the float text `150 + counter`.
3. In the `else` branch it does `set_global_var(7, global_var(7) + 1)`. GVAR 7 is `GVAR_ENEMY_ARROYO`. LVAR 7 is never written anywhere, so the counter is always 0 and the branch always runs.
4. CE tests GVAR 7 at midnight and on every world map frame. If it is not 0, it plays the failure movie and quits to the main menu. This repeats even when the movie was seen before.
5. On sfall the mod sets `DisableArroyoEvents=1`, which skips that whole check. So nobody sees it there. The texts say "initiates combat on third failed steal attempt" (second for `CEDC53`), and that path never runs on either engine.

Nothing else in the mod reads or writes GVAR 7. GVAR 494 (the other trigger of that check) is never set by a mod script.

Fix, same in the three scripts, in `pickup_p_proc`:

```
// before
set_global_var(7, global_var(7) + 1);
// after, LVar0 holds local_var(7) read just above
set_local_var(7, LVar0 + 1);
```

Check before you apply: `scripts.lst` `local_vars` must be at least 8 for each script. It is 15, 8 and 8.

Verified by compiling the three decompiled sources with the original flags (`-O0 -s` for `CEDC13`, `-O0` for the other two) and running `scripts/check_ssl.py <file>.ssl --original <file>.int`. Result: same instruction count as the original, exactly two differences per script, both in `pickup_p_proc`: the read of GVAR 7 became a read of `LVar0`, and `set_global_var` became `set_local_var`. The verdict reads `different` because of that intended change.

After the fix, the third catch (second for `CEDC53`) makes the NPC hostile as the texts say. That is a gameplay change on sfall too.

### Row 2: `init_hook` in two hook scripts

Verified on CE: with the 0.0.3 release files the game logs `Undefined opcode 81ea` when a game is loaded and again during a fight. The compiled files in the mod's repository use `register_hook_proc` without `init_hook` and log none. The mod has fixed this, the fix is not released yet.

`gl_ammopa` and `gl_weapon_reload` are global scripts. Their `start` runs once with `game_loaded` true to register the hook. Then the engine runs `start` again on each hook call, and the `else` branch starts with `if (not(init_hook))`. CE does not register that opcode, and an unknown opcode is a fatal script error. CE's source marks a script with a fatal error as exited. Whether it really never runs again is not settled: the error printed about ten times in one fight, without naming the script.

Upstream CE's scan (`fallout2-ce.exe --scan-unimplemented`, run 2026-12-16) named these two scripts. The fork registers `init_hook`, so the scripts run and the fix below is only needed for upstream CE. The scan also lists `gl_partycontrol` in `sfall.dat`: ignore it, CE does not load that archive.

What the two scripts do: `gl_ammopa` takes extra ammo for one weapon (PID 591) after an attack. `gl_weapon_reload` sets the reload AP cost to 3 or 4 for a list of weapon PIDs.

On sfall `init_hook` is 1 only while old `hs_*.int` hook scripts run their first pass. For a global script registered with `register_hook` it is always 0, so `not(init_hook)` is always true. Removing the test changes nothing there.

Fix for upstream CE: delete the line `if (not(init_hook)) then begin` and its matching `end`, keep the body in the `else` branch.

```
// before
else begin
    if (not(init_hook)) then begin
        <body>
    end
end
// after
else begin
    <body>
end
```

Verified: with flags `-O0` (`gl_ammopa`) and `-O0 -s` (`gl_weapon_reload`), `check_ssl.py ... --original` shows one difference per script, the four instructions of the test (push address, `init_hook`, `not`, jump). `check_ssl.py <file>.ssl --engine dual` exits 0 for both fixed sources.

After the fix the two effects apply on CE for the first time. Tell the user, because CE play balance changes.

For new code: use `game_loaded` to tell the first run from a hook call. Never use `init_hook`.

### Row 3: special areas 45 and 46

`wmCheckGameAreaEvents` in CE `worldmap.cc` runs after every map load. If the party's current world map area is 45, it forces area 45 to "unknown" (hidden), forces area 46 to "known" and marks it visited. In vanilla these are the two fake Vault 13 areas. sfall switches it off with `DisableSpecialAreas`. CE has `[worldmap] disable_special_areas` for it (default 0, copied from `ddraw.ini` only when there is no `game#patch.cfg` yet). Older CE builds have no key.

In this mod `data/city.txt` uses both as real places: area 45 is "Norman Vault" (sub-area of Wendover, `world_pos=792,248`, map `Raiders Camp 2` in `maps.txt`), area 46 is "NCR Farm" (sub-area of NCR15, `world_pos=123,972`). `wendc8` marks 45 known and `ncrc4` marks 46 known.

When it shows on CE: the player enters a map from area 45 on the world map, or loads a save made while the world map position is on area 45. Then Norman Vault disappears from the world map and NCR Farm appears as visited far away. Not seen in game.

The fork applies `DisableSpecialAreas=1`, so nothing needs changing there.

### Rows 4 and 5: LVAR typos and `obj_can_see_obj`

See "Smaller defects" for row 4 and "Settings lost on CE" for rows 5 and 6.

## What the mod depends on

### sfall functions and metarules

Status from `assets/api-index.tsv`. 165 scripts use 77 opcodes and 7 metarules.

| Group | Names | sfall | CE | Rule |
|---|---|---|---|---|
| Arrays | `create_array`, `set_array`, `get_array`, `len_array`, `resize_array`, `free_array`, `temp_array`, `fix_array`, `save_array`, `load_array`, `array_key`, `arrayexpr`, `list_as_array`, `scan_array` | yes | yes | Keep as is. Used in about 100 scripts |
| Hook plumbing | `register_hook`, `register_hook_proc`, `set_sfall_return`, `get_sfall_arg`, `get_sfall_arg_at` (metarule), `set_global_script_type`, `set_global_script_repeat`, `game_loaded` | yes | yes | Keep. New code: `register_hook_proc(hook, proc)` with the procedure named by identifier |
| `init_hook` | `init_hook` | yes | yes | Returns 0. Do not copy into new code |
| Items and critters | `get_weapon_ammo_count`, `set_weapon_ammo_count`, `get_weapon_ammo_pid`, `get_attack_type`, `get_critter_base_stat`, `set_critter_base_stat`, `get_critter_extra_stat`, `set_critter_extra_stat`, `get_pc_base_stat`, `set_pc_base_stat`, `get_pc_extra_stat`, `set_pc_extra_stat`, `set_critter_skill_mod`, `set_critter_pickpocket_mod`, `active_hand` | yes | yes | Keep |
| Inventory metarule | `critter_inven_obj2` | yes | yes | Keep. On CE a slot other than 0, 1, 2 or -2 is a fatal error. All mod calls use 0, 1, 2 |
| World and map | `objects_in_radius`, `tile_get_objs`, `obj_blocking_line`, `path_find_to`, `get_script`, `remove_script`, `get_proto_data`, `set_proto_data`, `force_encounter`, `in_world_map`, `set_can_rest_on_map`, `set_rest_mode`, `set_pipboy_available`, `mark_movie_played` | yes | yes | Keep. Both `set_can_rest_on_map` and `set_rest_mode` work on CE |
| Input and screen | `key_pressed`, `tap_key`, `get_cursor_mode`, `tile_under_cursor`, `get_game_mode`, `get_screen_width`, `get_screen_height`, `get_ini_setting`, `set_sfall_global`, `play_sfall_sound`, `stop_sfall_sound`, `reg_anim_destroy`, `stop_game`, `resume_game`, `force_aimed_shots`, `mod_skill_points_per_level`, `set_selectable_perk`, `get_perk_owed` | yes | yes | Keep |
| File swap | `fs_find`, `fs_delete`, `fs_copy`, `art_cache_clear` (metarule) | yes | partial | Keep. `gl_mutantsrising` only swaps `WRLDMP03.FRM` by alias, which CE supports. Do not copy into new code that needs virtual file contents (`fs_create`, `fs_read_*`, `fs_write_*` do not work on CE) |
| Perks | `has_fake_perk`, `perk_add_mode` | yes | partial | Keep. CE supports only mode 2 for `perk_add_mode`. `glperks` already uses it |
| Iface tags | `show_iface_tag`, `hide_iface_tag` | yes | partial | Keep. CE lacks built-in tags 1 and 2. `OBJ_DUDE` uses 5, 6, 7 |

Other mod calls: `get_ini_setting("ddraw.ini|Debugging|DebugNPC")` in `elkocdum`. The key is not in the mod's `ddraw.ini`, so both engines return -1 and the test `== 1` is false.

### Hooks

The mod registers every hook from a global script and uses no `hs_*.int` file.

| Hook | Scripts that register it | How | Handling |
|---|---|---|---|
| 1 `HOOK_AFTERHITROLL` | `gl_ammopa`, `glhmcrit` | `register_hook` | Keep. `gl_ammopa` is broken on CE, row 2 |
| 2 `HOOK_CALCAPCOST` | `gl_weapon_reload` | `register_hook` | Keep. Broken on CE, row 2 |
| 5 `HOOK_COMBATDAMAGE` | `glhmdmg`, `glvrax` | `register_hook` | Keep |
| 8 `HOOK_USEOBJON` | `gl_mentats`, `glhealit` | `register_hook_proc` in `gl_mentats`, `register_hook` in `glhealit` | Keep |
| 20 `HOOK_MOUSECLICK` | `gl_fo_farm` | `register_hook_proc`, procedure `click_handler` | Keep |
| 25 `HOOK_INVENWIELD` | `gl_Tesla_Lance_Glow` | `register_hook` | Keep |
| 40 `HOOK_STDPROCEDURE` | `gl_toothache` | `register_hook` | Keep |

sfall and CE both run the last registered script first. Hooks 1, 5 and 8 have two scripts each:

- Hook 1: neither script calls `set_sfall_return`. They touch different state (ammo, GVAR 1070). Order does not matter.
- Hook 5: `glhmdmg` only sets GVARs and a message. `glvrax` returns three values and changes damage only for two critter PIDs. Neither calls `set_sfall_arg`. Order does not matter.
- Hook 8: `gl_mentats` handles item PID 53 and returns 1, or -1 otherwise. `glhealit` returns nothing and handles other PIDs (642 to 645, 681, 704). The items do not overlap.

This is read from the decompiled handlers, not run. If you add a script on the same hook, redo the check: the last `set_sfall_return` wins, which is the oldest script.

### `ddraw.ini` settings

Per-key status is in the settings section below. In short: 71 `ddraw.ini` keys are migrated by CE only when `data/config/game#patch.cfg` is missing. The mod ships that file, so CE uses it as it is.

## Settings lost on CE and which config file counts

### Which file counts on CE

| File | On CE |
|---|---|
| `fallout2.cfg` (game folder) | Read. Keys are fixed by CE. Rewritten on exit, comments and unknown keys are kept |
| `data/config/game#patch.cfg` | Read, on top of `config\game.cfg` from `ce.dat`. The loose copy in `data` wins |
| `ddraw.ini` | Only these keys are read: `OverrideCriticalTable`, `OverrideCriticalFile`, `UnarmedFile`, `ElevatorsFile`, `BooksFile`, `PerksFile`, `SkillsFile`, `PatchFile`, `ConfigFile`, `Scripts.IniConfigFolder`. Scripts can still read any key with `get_ini_setting`. Everything else is a migration source only |
| `f2_res.ini` | Never read at run time. Only the one-time migration reads it |
| `mods/sfall-mods.ini` | Not read by the engine. The CE script `gl_highlighting` reads its `[Highlighting]` section. `[CombatControl]` belongs to the sfall script `gl_partycontrol`, which CE does not load, so it does nothing |
| `Books.ini`, `Elevators.ini`, `Perks.ini` (game folder) | Read from disk through the `ddraw.ini` names |

The one-time migrations (`ddraw.ini` and `f2_res.ini` to CE files) do not run for this mod, because the mod's `fallout2.cfg` already has `resolution_x` and `expand_world_map`, and `game#patch.cfg` exists. So values in `f2_res.ini` that differ from `fallout2.cfg` are lost, and CE uses `fallout2.cfg`:

| `f2_res.ini` | Value | `fallout2.cfg` | Value |
|---|---|---|---|
| `SCR_WIDTH` x `SCR_HEIGHT` | 1280 x 720 | `resolution_x/y` | 1920 x 1080 |
| `SCALE_2X` | 0 | `scale` | 2 |
| `IGNORE_PLAYER_SCROLL_LIMITS` | 1 | `ignore_scroll_limit` | 0 |
| `IFACE_BAR_SIDE_ART` | 1 | `iface_bar_side_art` | 2 |
| `ALTERNATE_AMMO_METRE` | 2 | `alternate_ammo_meter` | 1 |

Which side the mod author wants is unknown. Ask the user. Same pattern for `ddraw.ini` values that have a CE counterpart with another value: `PartyMemberExtraInfo=1` against `party_member_extra_info=0`, `SpeedToggleKey=1` against `toggle_key=0`, `AutoQuickSave=0` against `auto_quick_save=3` (meaning differs: sfall counts save pages, CE counts quick-save slots).

Load order of data on CE, highest first: `data\` (both patch folders), `mods\<entry>` of `mods\mods_order.txt` (mod: `mr`), `patchNNN.dat`, `ce.dat`, `f2_res.dat`, `critter.dat`, `master.dat`. Loose files in the game folder cannot override anything. A line in `mods_order.txt` with `;` or `#` anywhere is skipped whole on CE, and only the tail is cut on sfall.

### Settings with no CE effect

| Setting (mod value) | What it did on sfall | On CE | Handling |
|---|---|---|---|
| `DisableSpecialAreas=1` | Skips the fake Vault 13 handling | `[worldmap] disable_special_areas=1` does the same. Copied from `ddraw.ini` only when there is no `game#patch.cfg` yet. Older builds keep the handling on, row 3 | Set the key in `game#patch.cfg`, or decide with the user |
| `DisableArroyoEvents=1` | Skips the Arroyo check (areas 0 and 22, movies, GVAR 7) | `[misc] disable_arroyo_events=1` does the same. Copied from `ddraw.ini` only when there is no `game#patch.cfg` yet. Older builds keep the check on. Only GVAR 7 matters here, row 1. The mod sets the movie timers to 5000 days in `game#patch.cfg` | Fix row 1 |
| `AnimationsAtOnceLimit=127` | 127 animations at once | Fixed at 64 | Accept, no workaround |
| `ObjCanSeeObj_ShootThru_Fix=1` | `obj_can_see_obj` sees through critters and shoot-through objects | Not implemented (an open item in the CE issue tracker) | Accept. If NPCs go blind behind other critters, test with the user |
| `WorldMapEncounterFix=1`, `WorldMapEncounterRate=50` | Encounter rate independent of travel speed, rate 50 instead of 5 | `[worldmap] encounter_fix` and `encounter_rate` (default 0 and 5), copied from `ddraw.ini` only when there is no `game#patch.cfg` yet. One encounter check per `encounter_rate` travel updates. Older builds have no key | Set both in `game#patch.cfg` for the sfall pace |
| `FastShotFix`, `ReloadReserve=0`, `ItemCounterAutoCaps`, `EnableMusicInDialogue`, `FullItemDescInBarter`, `BoxBarColours=11100` | Quality of life and UI | No key found | Low impact `[unverified]` |
| `DebugMode=2` | Debug output | CE uses `fallout2.cfg` `[debug] mode` | Ignore |

Fine on CE (built in, or a CE key with the same value): `BoostScriptDialogLimit`, `ObjCanHearObjFix`, `UseFileSystemOverride`, `WorldMapFontPatch` (city names only), and the UI keys `ExpandInventory`, `ActionPointsBar`, `ExpandBarter`, `AllowSoundForFloats`, `DisplayBonusDamage`, `DontTurnOffSneakIfYouRun`. Migrated and equal in `game#patch.cfg`: start map and date, `PipBoyAvailableAtGameStart`, `DisableHorrigan`, `DisableSpecialMapIDs`, `ScienceOnCritters`, `RemoveCriticalTimelimits`, explosion damage, `CityRepsList`, `ExtraGameMsgFileList`, `Movie1` to `Movie19`, movie timers, `CheckWeaponAmmoCost`.

## Smaller defects

### Missing texts

A missing message id gives the text "Error" on CE and on the original engine. It is not fatal. 181 ids are missing, in 39 scripts.

- 124 ids are in 11 scripts that nothing uses: `V22c7` (81), `VLTC6` (24), `LVC9` (11), and one each in `ziwepcmp`, `ZIMRDOOR`, `SKRAPM2`, `sandsi16`, `mrndc28`, `LVC113`, `CEDC70b`, `CEDC71a`. Harmless leftovers. `V22c7` and `VLTC6` also lack their own `.msg` and borrow another script's list.
- 57 ids are in 28 scripts that sit on a map. The player can see "Error" if that line is reached. Which lines are reachable is not checked. Largest: `ziradio` 9 (map `GROarea`), `dgc23` 6, `v22i4` 6, `v22c3` 5, `v22c9` 3. The rest have 1 or 2 each, for example `CEDC38b`, `GROOMC46`, `khansc41`, `khansi19`, `wendc22`, `CEDC11`, `LVC12`, `LVI3`, `MORC5a`, `NCRI16`, `shfi7`.
- `LVC47` (`VEGstrip.map`) and `LVI50` (`VEGruins.map`) have no `.msg` anywhere and are in use. Looking at their objects prints "Error".
- 15 scripts without their own `.msg` are not defects when the file is inside `master.dat`: `BSPower`, `hcenchb`, `ZClManti`, `ziBlkJck`, `ZSWsign` are. The mod scan reported them because it looked only in the mod folder. Look in `master.dat` before you call a missing `.msg` a defect.

To fix a missing id: add `{id}{}{text}` to the right `.msg` file. The list is the `scripts.lst` line number of the script, and the first line is 1. The text has to come from the user, do not invent dialogue.

### Wrong local variable numbers

Seven scripts use a LVAR index at or above their `local_vars` count in `scripts.lst`. The engine has no per-script bound check. It only checks the length of the whole map array.

| Script | Uses | `local_vars` | Used on | Reading |
|---|---|---|---|---|
| `NCRC19` | 628 | 12 | `NCRdownt.map` | `set_local_var(628, ...)`. 628 is `GVAR_TOWN_REP_NCR15` in the mod's `Vault13.gam`. Likely `set_global_var(628, global_var(628) + 2)` |
| `ziradio` | 1327 and 961 | 10 | `GROarea.map` | `local_var(1327)` and `set_local_var(961, 1)`. 1327 is `GVAR_FENG_GOSSIPED`, 961 is `GVAR_DAYGLOW_SUPERMUTANT_GOSSIP`. Neighbour lines use `global_var(1327)` |
| `GROOMC69` | 5 | 5 | `GROeast.map` | Off by one. Writes the next script's block |
| `khansc41` | 10 | 10 | `KHAbaker.map` | Off by one |
| `khansi1` | 1 | 1 | `KHAarena.map` | Off by one |
| `CEDC8` | 13 | 1 | none | Unused |
| `DOPPC1` | 7 | 7 | none | Unused |

A read past the map array gives 0 on CE, the original engine and sfall (upstream CE: -1). A write is dropped on all.

An index past the script's own count but inside the map array reads and writes the next script's variables on that map. Blocks are given out in first-use order. It is harmless or it clashes, depending on the map.

Fix for `NCRC19` and `ziradio`: change the call to the GVAR function with the same number. This is a guess at intent, so confirm it with the user. Not compiled. For the off-by-one scripts: raise `local_vars` in `scripts.lst` on that line, which is safe and keeps the index. Saved games may keep the old count.

The scanning tool says "set at least `local_vars=629`" for `NCRC19`. Do not follow it, the index is the typo.

### Scripts in use and scripts nobody uses

A script runs only if a map or a prototype names its `scripts.lst` line, or it is a `gl*` global script. Check this before spending time on a finding.

- 1195 compiled scripts are listed in `scripts.lst`. 126 are not named by any map or prototype in the scanned set. 118 of them are mod scripts beyond line 1303 and look like leftovers. 8 are vanilla (`obj_dude`, `ZClManti`, `Vault15`, `vault15`, `ECTrvlr`, `hcenchb`, `BSPower`, `ECYakuza`) for maps that `maps.txt` does not list.
- 15 compiled scripts have no `scripts.lst` line, so nothing can attach them: `GROOMI36a`, `GROOMI36b`, `GROOMI36c`, `SKRAPM2`, `Vegasm1` to `Vegasm7`, `VLTC6`, `VLTC7`, `VLTC8`, `WENDCI5`. None is a global script name. Harmless leftovers.
- `scripts.lst` keeps the 1303 vanilla lines in order and appends 1223. Append at the end only, never insert or sort, or every id shifts.
- The mod's scripts created at run time use sid -1, which means the prototype's script. The set that was scanned does not cover maps outside `MAPS.TXT`, saved games, or objects made from scripts in other ways.

### Other

- `ENCcav02.map` has the header script value 16777215. Not looked at.
- CE and sfall both run `map_enter_p_proc` and `map_exit_p_proc` of global scripts, so `gl_mutantsrising` works on CE.

## Decompiling and editing

All 1227 mod scripts were decompiled and recompiled with the flags detected per script (`scripts/decompile.py`, `scripts/check_ssl.py --original`):

| Result | Count | Meaning |
|---|---|---|
| Identical | 1208 | Same instructions as the original. Safe to edit |
| Different, harmless | 12 | See below. Safe to edit |
| `LVC95` | 1 | Decompiler error. Correct it first, see below |
| Not decompilable | 6 | `CEDC1`, `CEDC2`, `GROOMC31`, `GROOMC32`, `GROOMC6`, `pelkc1` |

The 12 harmless differences:

- An empty `else`: the jump goes to the jump behind it, same end. `v22c8`, `dgi18`, `MORI9`, `dgc27`, `WENDC35`, `khansi13`, `glhealit`.
- A `break` in a `while`: the newer compiler reuses the exit address already on the stack. `elkoc12`, `gl_fo_farm`.
- The compiler adds a `return 0` at the end of a function. Only reached when no earlier return runs. `DOPPC1`, `VLTC4`.
- `LVC121`: one procedure of 10199 instructions, too long to align. Same length, only addresses differ.

`LVC95` has `and` and `or` swapped in two conditions of `use_obj_on_p_proc`, and the original also tests `or 16777280`, a bare number that is always true (the usual `x == a or b` mistake). The decompiler makes this mistake when the second value is a bare number in short-circuit code. Correct both conditions by hand before any edit, the one with PID 326 and the one with PID 437:

```
// decompiled, wrong
(obj_pid(obj_being_used_with) == 326) or ((obj_pid(self_obj) == 16777282) and 16777280) and
// what the compiled script does
(obj_pid(obj_being_used_with) == 326) and ((obj_pid(self_obj) == 16777282) or 16777280) and
```

With both corrected, `--original` says `identical`. The script is on six Las Vegas maps.

Rule before you edit a decompiled script: run `scripts/check_ssl.py <file>.ssl --original <file>.int`. Edit only when it says `identical`, or when every difference is explained. After the edit, run it again. The difference list must show only the lines you meant to change. This is how rows 1 and 2 above were checked.

Compile rules for edited decompiled scripts: use `-O0` so unused procedures stay, add `-s` where the tool says the original used it, and never name a procedure only by a string. The decompiler prints `andAlso` and `orElse` as plain `and` and `or`, so a wrong flag silently removes a null guard. The tool finds the flags.

The 6 scripts that do not decompile are all used on maps (`CEDC1` and `CEDC2` on `CEDbase.map`, the `GROOMC*` ones on `GRO*` maps, `pelkc1` on `BaxtrEnc.map`). The second decompiler fails the same way. Five fail on two jumps in a row inside a shared movement library (`transit_begin_a`), `pelkc1` on a jump after a return. What to do:

1. Do not touch them unless the user needs a change there.
2. If a change is needed, either rewrite the script from the dialogue file and the behaviour the user describes, or patch the compiled `.int` by hand. A hand patch needs a byte-level plan and a second check that the opcode count stays the same.
3. Do not ship a rewrite as "the same script". It is new code, so use the current patterns and run `scripts/check_ssl.py --engine dual`.

## What nobody tested

Every finding here comes from engine source, compiled code, the mod's files and tool runs. No game was started, on either engine. The two fixes compile and differ from the original only in the lines named above. That proves the compiled change, not the play result. Open items:

- Whether the 57 missing texts on maps are reachable.
- Whether the Norman Vault and NCR Farm change shows on CE as predicted.
- Whether encounter rate, animation limit and `obj_can_see_obj` differences change play.
- Which `fallout2.cfg` or `f2_res.ini` values the mod author wants.
- The behaviour of the 6 scripts that do not decompile.
