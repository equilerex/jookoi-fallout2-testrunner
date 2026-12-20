# Mutants Rising final static sweep

**Review date:** 2026-12-20  
**Mutants Rising source:** `forked-mutantsrising` trunk, `3dc41b61`  
**Runtime:** `forked-mutantsrising-runtime`, CE executable SHA-256 `897aab686fcc5028fe21ff4349a35cac16ee2941e4d48780b488a0c34b6d054c`  
**Result:** one cross-file quest-state mismatch; one placed local-variable bounds mismatch carried from the previous sweep; two previously reported message syntax defects remain. No live play was performed.

## Definite data defect

### DOPPC1 allocates too few local variables — carried forward, placement now confirmed

- `trunk/mods/mr/scripts/scripts.lst:2008` declares `DOPPC1.int # local_vars=7`.
- The compiled `DOPPC1.int` uses local variable index `7`, which is the eighth slot. Seven slots cover indices `0` through `6`.
- The current dependency graph classifies DOPPC1 as **on a map**. The previous sweep noted the mismatch but left placement unresolved.
- Fallout 2 local variables are stored in the map's LVAR array. An out-of-range index can read or write another script's slot on CE implementations without a per-script bounds check. The actual player-visible effect has not been reproduced on this runtime.

**Next check:** a narrow live probe on the map containing DOPPC1. Trigger the procedure that uses local 7 and inspect whether DOPPC1 state or the neighboring script's state changes unexpectedly. Keep the current `scripts.lst` count unchanged for the probe; correcting it first would hide the failure mode.

## Quest-flow red flags

### Cedar City: “Investigate Red Sands for mutant activity” has inconsistent completion states

- `trunk/mods/mr/data/quests.txt:369` maps GVAR 1235 (`GVAR_CED_INTO_LIONS_DEN`) to display threshold `1`, completion threshold `2`.
- `mapper/scripts/HEADERS/MR/Location/CedarCity.h:183-186` defines `Started = 1` and `Completed = 8`.
- The current source search finds one write to this GVAR: `mapper/scripts/Cedar City/CEDC9.ssl:576` sets it to `Started` (1). No completion write to 8 was found in the checked mapper scripts.
- The writer marks Red Sands on the world map, then the dialogue can continue into the investigation. The static route model finds no later transition for this quest variable.

**Why investigate:** the Pip-Boy completion threshold does not match the script's declared completion value, and the visible script flow appears to start the quest without completing it. This could leave it perpetually active, or mark it complete at an unintended intermediate value if another writer exists outside the statically traced source.

**Next check:** inspect the full Red Sands return route and all runtime-assignment or computed-GVAR writes. A runner check can record GVAR 1235 and the Pip-Boy state before accepting, after visiting Red Sands, and after reporting back. Do not treat a patched GVAR value as proof that the earned route completes.

### Main quest tracker may have no completion route in this build

- The quest “Find out why mutants attacked Elko and stop them.” is tracked by GVAR 959 and is marked complete at value `5` in `data/quests.txt`.
- The graph finds two writes, both in `VLTC2` acceptance branches, and both set the value to `1`. No later write to this GVAR was found in the checked mod source.

**Why investigate:** if the main quest is intended to be completable in this release, the tracked state has no visible path to its completion threshold. The current Mutants Rising build may intentionally leave this main quest unfinished, so treat this as a release-scope question rather than a confirmed defect.

**Next check:** ask the project owner whether the current release is intended to complete this quest. If yes, trace later Elko/Shelter objectives and dynamic GVAR writes before attempting a long runner route.

## Previously reported issues still present

These are not new findings; they are retained here to record current status and avoid duplicate reports.

- `text/english/game/CMBATAI2.msg:1786` and `:1856` still lack closing braces for IDs `32020` and `32143`. The effective `.msg` parser reports recovery at each following entry. This can corrupt interpretation of subsequent records. It was already listed in the 2026-12-17 sweep.
- Several missing dialogue IDs from the 2026-12-17 report remain in the fresh scan, including `DGC20` ID 0, `DGC23` IDs 281 and 1612, `khansi19` IDs 104-105, `LVC44` ID 101, `SHFI7` ID 105, and `WENDC22` IDs 104-105. Their scripts are statically placed on maps, but these exact message gaps were already reported. Recent source commits fixed other reported gaps, including several Vault 22 and dialogue-ID cases.
- `DOPPC1` local variable 7 vs. `local_vars=7` was also in the previous sweep. It remains unfixed; this pass confirmed its map placement.

## General observations

- The release-aware audit completed with 1,229 compiled scripts, 1,733 effective English message files, and six resource layers. Its 86 errors, 388 warnings, and 526 not-checked items include base-game resources and scripts without static placement. These totals are scan workload, not player-visible bug counts.
- The audit found no new CE API or hook-support errors. It reports three multiple-registration hook-order warnings; the previous sweep had already reviewed those hook pairs. This does not establish parity with every current CE feature.
- The scan reports 284 non-ASCII warnings and 97 duplicate-ID warnings across the effective message set. Non-ASCII bytes are informational and are not, on their own, an encoding defect. Duplicate IDs need per-file context; many base-game records and ID 0 entries are intentional or inherited.
- Previous route exports use graph hash `d5b3a2e34ac0e7b8`. This pass regenerated the graph and route mapping with hash `8f93dab111fc5d55`; use the fresh `_runs/final-mutants-rising-audit/` artifacts for any follow-up.

## Engine and evidence limits

- The runtime's `RUNTIME-SOURCE.txt` still records the 2026-12-17 source commit `0d6baf97` and an executable hash prefix that does not match the current runtime binary (`897aab...`). Runtime provenance therefore needs refreshing before making exact fork-source parity claims.
- The available forked CE source checkout is at `d5e2403a` (2026-12-20); the separate upstream CE checkout is at `2577e1cc` (2026-12-14). The current validator run used the actual runtime binary above and found no active API-support errors, but this sweep did not perform a full symbol-by-symbol diff of those two engine trees against both modder-skill variants.
- Dependency graphs show static placement and literal dependencies; they do not prove player reachability. Computed script/GVAR IDs and some dynamic assignments remain outside full coverage. No gameplay or quest completion was claimed as verified.

## Reproducible audit artifacts

Generated in `_runs/final-mutants-rising-audit/`:

- `audit-triage.md` — validator findings joined with graph placement context
- `validate-mod.md` and `validate-mod.json` — effective-resource validation
- `graph.json` and `route-mapping-8f93dab111fc5d55-2.json` — current graph and quest-variable route mapping

