# Parity results

Scope: these results are from CE fork executables only. No sfall executable will be run. The later focused CE hook/metarule run is documented in `../jookoi-fallout2-ce-forked/docs/SFALL_PARITY_TEST_RESULTS.md` (17/17); consult that report before repeating probes.

Source of truth: `parity/<label>.json` (per script: outcome, suite counts, first failure line, cache key). This file is the readable summary. Refresh it after every new measurement.

## Builds measured

| Label | Engine | Date |
|---|---|---|
| `ce` | `engines/ce-baseline.exe`, fork `test-agent` at `44b143f6`, 7,439,872 bytes | 2026-12-17 |
| `ce-aligned` | fork Debug build at `ac81d311`, 13,317,632 bytes (`engines/ce-aligned-ac81d311.exe`) | 2026-12-17 |
| `ce-aligned-f8a55de7` | fork Debug build at `f8a55de7`, 13,413,376 bytes | 2026-12-17 |

`ce-aligned-f8a55de7-r2` is a repeat measurement of the same size/build and has no result differences. The later focused CE hook/metarule probes are separate from this cached script batch.

Latest aligned batch: 26 pass, 8 fail, 25 no-result, 2 aborted, 3 manual. Against `ce-aligned` at `ac81d311`, the only changed result is `gl_test_inventory`, which fell from 9/9 to 7/9. The r2 measurement is identical.

## Ledger tests (`parity-tests/`)

| Ledger item | Test | `ce` | `ce-aligned` (`ac81d311`) | `ce-aligned-f8a55de7` |
|---|---|---|---|---|
| S1-01 init_hook | `gl_test_s1_01_init_hook` | aborted (opcode 81ea) | pass 1/1 | pass 1/1 |
| S1-04 var range | `gl_test_s1_04_var_range` | fail 0/2 | fail 1/2: `map_var` out of range still -1 | fail 1/2: same |
| S1-08 intface_redraw | `gl_test_s1_08_intface_redraw` | aborted (not implemented) | pass 1/1 | pass 1/1 |
| S1-09 ini length | `gl_test_s1_09_ini_length` | fail (255 != 600) | pass 1/1 | pass 1/1 |
| S2-01 virtual file system | `gl_test_s2_01_vfs` | aborted (fs_create) | pass 12/12 | pass 12/12 |
| S2-03 kill counters | `gl_test_s2_03_kill_counter` | aborted (opcode 818c) | pass 4/4 | pass 4/4 |
| S2-04 clear_selectable_perks | `gl_test_s2_04_clear_selectable_perks` | aborted (opcode 81c4) | pass 1/1 | pass 1/1 |
| S2-07 fake traits | `gl_test_s2_07_fake_traits` | aborted (set_fake_trait) | pass 4/4 | pass 4/4 |

These are CE-vs-CE regression checks. They do not claim a result from the original sfall engine; that comparison is out of scope.

## Fixture-aware triage

`ce-triage-fixtures.json` is one follow-up run on the existing RelWithDebInfo test-agent binary (7,537,152 bytes; its source revision is not proven to match the latest fork commit). The runner now stages the upstream test mod data, `Test0.int`, and the extra message file in their documented paths. Three of the six earlier common failures pass with those fixtures: `gl_test_add_extra_msg_file` 7/7, `gl_test_ini` 45/45, and `gl_test_skill_max` 4/4.

The remaining three need different treatment:

- `gl_test_npc_level` (274/360): its source requires vanilla `party.txt`, Myron's vanilla level prototypes, and a disposable save where Myron has never joined; this run used the Mutants Rising mod. The runner now marks it `requires-fixture` by default. To include it, provide that save as a named checkpoint and pass both `--include-npc-level --checkpoint <name>`.
- `gl_test_script_manipulation` (8/10): the test expects `Test0.map_enter_p_proc` to set `T0MAPEN1`; `parity.ts` now adds that procedure to the generated fixture, but this corrected fixture has not been measured in-game yet.
- `gl_test_stats` (28/32): all four failures are Luck base-stat update/reset assertions on the player and `dude_obj`. This remains an unresolved CE result; pursue it only if a target-mod scenario depends on it.

## Existing fork scripts (`sfall_testing/`)

Regression guard only. The first aligned build (`ac81d311`) raised `inventory` from 7/9 to 9/9; `f8a55de7` regressed it to 7/9. The r2 measurement is identical, so retain this as a CE regression to investigate only if the target-mod route depends on it.

Fail on both builds (not in the ledger, cause unknown):

| Script | Result | First failure |
|---|---|---|
| `gl_test_add_extra_msg_file` | 4/7 | "auto id is not load error": -2 == -2 |
| `gl_test_ini` | 42/45 | "TC8 get_ini_config_db size": -1 != 2 |
| `gl_test_npc_level` | 274/360 | "absent increments did not alter initial level": -1 != 0 |
| `gl_test_script_manipulation` | 8/10 | "set_script normal map_enter global": 0 != 22 |
| `gl_test_skill_max` | 2/4 | "skill raised to vanilla cap": 0 != 300 |
| `gl_test_stats` | 27/32 | first line not captured |
| `gl_test_create_spatial` | aborted | started, never finished |
| `gl_object_data_attack` (ce-aligned: aborted, ce: aborted) | aborted | started, never finished |

Pass on both: arrays, math, sprintf, iface_tag, unique_id, tile_path, terrain_name, stat bounds, fake perks, map rest, set_self, sfall global float, reg_anim_callback, pipboy_available, metarule_exists, misc, critter skill mods, combat_inventory_misc, hook_adjustrads.

`no-result` (25 scripts, mostly hook scripts): loaded with no engine error. It does not show the hook fires.

## Historical CE follow-ups

1. S1-04 `map_var` out of range on the aligned builds.
2. `inventory` regressed from 9/9 on `ac81d311` to 7/9 on `f8a55de7` (same in r2).
3. Ledger items without a test: S1-02, 03, 05, 06, 07, 10 to 14, S2-02, 05, 06. Add CE-only checks only when a real target-mod case needs them; do not extend the compatibility campaign by default.
