# Findings

This file has two parts:
1. **Human Summary (below):** The actual bugs our automated tests caught, what they mean in plain English, what is already fixed on our fork, and what is still broken in upstream `fallout2-ce`.
2. **Raw Runner Log (`F001`+ further down):** Auto-appended by `tools/findings.ts` to deduplicate raw engine log lines. Most of those old entries are noisy Mutants Rising jump-in warnings or already-fixed errors from earlier builds.

### Real Engine Bugs Caught & Fixed (Still Broken in Upstream `fallout2-ce`)

| ID | What Broke (Plain English) | Upstream `fallout2-ce` | Our Fork (`test-agent`) |
|---|---|---|---|
| **F056** (`EF-001`) | **Instant game crash when tuning explosives:** Any mod script calling `set_dynamite_damage`, `set_plastic_damage`, or `set_explosion_max_targets` immediately crashed the game (`0xE06D7363`) because the engine forgot to push a return value onto the script stack. | **Still broken** (ready for upstream PR) | **Fixed & verified** (`5b362ff7`) |
| **F057** (`EF-003`) | **Poisoned & Radiated HUD tags ignored scripts:** Calling `show_iface_tag(1)` or `(2)` on a healthy player did nothing, and `is_iface_tag_active(1)/(2)` kept returning `0`. | **Still missing** (upstream PR candidate) | **Fixed & verified** (`5b362ff7`) |

### Fork-Only Fixes (Historical Reference)

| ID | What Broke (Plain English) | Why It Mattered | Status |
|---|---|---|---|
| **F058** (`EF-002`) | **Town perception log flood:** Walking into Klamath Downtown dumped ~9,600 identical perception lines into `session.jsonl` because Fallout 2 polls perception on every NPC tick. | Made logs and the live viewer unreadable. Now `test_agent` only logs first sight and range changes (~99% smaller), while real mod hooks still run on every tick. | **Fixed & verified** (`b5c77a7a`) |
| **F003** | **Could not run two games at once:** Launching a second test game exited immediately with code 1 due to single-instance mutex locks. | Blocked parallel testing and debugging. | **Fixed** on `test-agent` |

### Still Open / Known Engine Limits

- **Swapping weapons inside `HOOK_ONDEATH` (`EF-005`):** Equipping a weapon on the player while a death animation is still finishing freezes combat permanently (`screen: "combat"`). Present in upstream `fallout2-ce` and our fork. Workaround in tests: swap weapons on `HOOK_COMBATTURN` instead.
- **`set_obj_visibility` during save/map load (`F009`):** CE ignores visibility changes while loading a save and logs an error. Needs verification against sfall (`S1-13`).

### What to Ignore in the Raw Log Below

- **`F001`, `F007` (`Undefined opcode 81ea`):** Old `init_hook` crashes from before our fork implemented `init_hook`. No longer occur on our fork.
- **`F002`, `F004`–`F006`, `F010`–`F055`:** Raw script warnings from early Mutants Rising teleport-in probes (missing normal quest setup) and runner experiments. Keep them untouched only so `tools/findings.ts` does not re-create them.

For the full engine-side technical notes and upstream PR checklist, see [ENGINE_FINDINGS.md](file:///D:/repos/Babylon-5/fallout-mods/jookoi-fallout2-ce-forked/docs/ENGINE_FINDINGS.md).

---

### Raw Runner Log (Auto-Managed)

Status: `seen` (one session) -> `confirmed` (another session hit it too) -> `fixed` (set by hand) -> `verified` (set by hand after a clean rerun of the steps). A `fixed` or `verified` entry that shows up again becomes `reopened`. Edit `status` and add `note` lines freely, the runner only touches `status`, `sessions`, `last` and `source`.

## F001 Error during execution: Undefined opcode 81ea. Current script: scripts\gl_weapon_reload.int, procedure start

- status: confirmed
- sessions: 2026-12-16T23-16-31-883Z, 2026-12-16T23-09-39-078Z, 2026-12-16T23-08-47-072Z, 2026-12-16T23-08-18-781Z, 2026-12-16T23-07-57-207Z, 2026-12-16T23-06-46-108Z, 2026-12-16T23-06-20-263Z, 2026-12-16T22-59-50-564Z, 2026-12-16T23-18-53-136Z, 2026-12-16T23-19-53-974Z, 2026-12-16T23-26-42-782Z, 2026-12-16T23-27-08-465Z, 2026-12-16T23-27-44-169Z, 2026-12-16T23-27-57-888Z, 2026-12-16T23-28-31-282Z, 2026-12-16T23-34-06-004Z, 2026-12-16T23-34-54-758Z, 2026-12-16T23-35-43-876Z, 2026-12-16T23-53-37-999Z, 2026-12-16T23-56-22-285Z, 2026-12-16T23-57-19-564Z, 2026-12-16T23-58-55-981Z, 2026-12-16T23-59-42-277Z, 2026-12-17T00-02-00-400Z, 2026-12-17T00-03-24-734Z, 2026-12-17T00-05-07-379Z, 2026-12-17T00-40-36-629Z, 2026-12-17T00-43-22-430Z, 2026-12-17T01-02-59-655Z, 2026-12-17T01-05-02-586Z, 2026-12-17T01-11-50-301Z, 2026-12-17T01-13-43-367Z, 2026-12-17T01-19-32-967Z, 2026-12-17T02-02-42-204Z, 2026-12-17T02-03-03-201Z, 2026-12-17T02-04-52-282Z, 2026-12-17T02-05-16-742Z, 2026-12-17T02-06-03-417Z, 2026-12-17T02-07-18-724Z, 2026-12-17T02-48-40-930Z, 2026-12-17T02-50-38-755Z, 2026-12-17T02-51-26-544Z, 2026-12-17T03-02-08-076Z, 2026-12-17T03-07-32-766Z, 2026-12-17T03-13-00-865Z, 2026-12-17T03-24-50-456Z, 2026-12-17T03-27-42-777Z, 2026-12-17T03-28-14-097Z, 2026-12-17T03-28-40-560Z, 2026-12-17T03-29-02-195Z, 2026-12-17T03-29-23-824Z, 2026-12-17T03-29-45-430Z, 2026-12-17T03-30-07-207Z, 2026-12-17T03-30-28-717Z, 2026-12-17T03-30-50-289Z, 2026-12-17T03-31-11-723Z, 2026-12-17T03-31-33-156Z, 2026-12-17T03-31-54-606Z, 2026-12-17T03-32-16-103Z, 2026-12-17T03-32-27-122Z, 2026-12-17T03-32-38-154Z, 2026-12-17T03-32-59-357Z, 2026-12-17T03-33-20-757Z, 2026-12-17T03-33-31-550Z, 2026-12-17T03-33-38-881Z, 2026-12-17T03-33-55-491Z, 2026-12-17T03-34-03-042Z, 2026-12-17T03-34-22-319Z, 2026-12-17T03-34-41-760Z, 2026-12-17T03-35-01-129Z, 2026-12-17T03-36-00-596Z, 2026-12-17T03-36-08-402Z, 2026-12-17T03-36-15-935Z, 2026-12-17T03-36-23-367Z, 2026-12-17T03-36-30-901Z, 2026-12-17T03-36-38-636Z, 2026-12-17T03-36-46-166Z, 2026-12-17T03-36-53-623Z, 2026-12-17T03-37-10-182Z, 2026-12-17T03-38-34-600Z, 2026-12-17T03-38-42-563Z, 2026-12-17T03-38-50-226Z, 2026-12-17T03-38-57-788Z, 2026-12-17T03-39-06-815Z, 2026-12-17T03-39-14-710Z, 2026-12-17T03-39-22-462Z, 2026-12-17T03-39-29-944Z, 2026-12-17T03-39-46-269Z, 2026-12-17T03-40-44-233Z, 2026-12-17T03-40-51-678Z, 2026-12-17T03-41-11-761Z, 2026-12-17T03-41-31-935Z, 2026-12-17T03-42-24-679Z, 2026-12-17T03-42-44-853Z, 2026-12-17T03-43-37-602Z, 2026-12-17T03-43-45-040Z, 2026-12-17T03-43-52-466Z, 2026-12-17T03-44-00-072Z, 2026-12-17T03-47-13-046Z, 2026-12-17T03-47-34-718Z, 2026-12-17T03-49-28-517Z, 2026-12-17T06-16-31-250Z, 2026-12-17T13-17-11-759Z, 2026-12-17T13-19-34-951Z, 2026-12-17T14-00-37-755Z
- first: 2026-12-16
- last: 2026-12-17
- note: Confirmed in the test-agent Community Edition runtime only. CE does not implement sfall opcode 0x81ea (`init_hook`) (`src/sfall_opcodes.cc`), so this is expected under CE. The MegaMod's required runtime is sfall; this is not evidence of a MegaMod defect under its target engine. Keep only as a CE-portability finding unless CE support is a project goal. Do not edit the mod based on this CE-only run.
- map: start
- steps:
- note: also fires again and again during a fight, several times per attack (2026-12-17 combat probe).
- note: 2026-12-17, gone with the mod repository's compiled `gl_ammopa` and `gl_weapon_reload`. Still in release v0.0.3.

## F002 Script Error: scripts\DGC18.int: op_move_obj_inven_to_obj: obj is NULL

- status: confirmed
- sessions: 2026-12-16T23-16-31-883Z, 2026-12-16T23-09-39-078Z, 2026-12-16T23-08-47-072Z, 2026-12-16T23-08-18-781Z, 2026-12-16T23-07-57-207Z, 2026-12-16T23-06-46-108Z, 2026-12-16T23-06-20-263Z, 2026-12-16T22-59-50-564Z, 2026-12-16T23-18-53-136Z, 2026-12-16T23-26-42-782Z
- first: 2026-12-16
- last: 2026-12-16
- note: Repeated CE diagnostic while talking to Pete (`DGC18.int`, East Side), after a runner jump directly to `DAYtown.map`. The direct map start may omit story/setup state, and the runner uses CE while this mod requires sfall. The null inventory argument is not traced to source or reproduced under sfall. Keep as an unresolved test lead, not a confirmed MegaMod bug.
- map: East Side
- steps:
  - jump to DAYtown.map
  - press m
  - click (pointer) door Door at tile 18457
  - click (pointer) scenery Desk at tile 16852
  - click (pointer) critter Pete at tile 16650

## F003 CE: a test run exits with code 1 while another game is running

- status: fixed
- first: 2026-12-16
- last: 2026-12-16
- note: Test-agent-only change: skips single-instance locks `GNW95MUTEX` (`src/win32.cc`) and the window-title mutex (`src/window_manager.cc`) so the utility can start alongside another game. This is test-runner behavior, not a MegaMod defect. The change is on the test-agent branch; do not call it verified for a public CE build.

## F004 Script Error: scripts\ZSWsign.int: op_set_obj_visibility: obj is NULL

- status: confirmed
- sessions: 2026-12-16T23-19-53-974Z, 2026-12-16T23-27-08-465Z, 2026-12-16T23-27-44-169Z, 2026-12-16T23-27-57-888Z, 2026-12-16T23-28-31-282Z, 2026-12-16T23-34-06-004Z, 2026-12-16T23-34-54-758Z, 2026-12-16T23-35-43-876Z, 2026-12-17T02-02-42-204Z, 2026-12-17T02-03-03-201Z, 2026-12-17T02-04-52-282Z, 2026-12-17T02-05-16-742Z, 2026-12-17T02-06-03-417Z, 2026-12-17T02-07-18-724Z, 2026-12-17T05-15-28-576Z, 2026-12-17T05-19-21-160Z, 2026-12-17T07-19-25-098Z, 2026-12-18T22-11-27-171Z
- first: 2026-12-16
- last: 2026-12-18
- source: manual | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\manual | profile:mutants-rising
- map: start
- steps:
  - jump to CEDbase.map
- note: Seen after a direct runner jump to `CEDbase.map` under CE. The run did not follow a story path, and the required sfall runtime was not used. Preserve as a CE/setup lead; no target-engine or map-attachment confirmation yet.

## F005 Script Error: scripts\Animfrvr.int: op_reg_anim_animate_forever: obj is NULL

- status: confirmed
- sessions: 2026-12-16T23-19-53-974Z, 2026-12-16T23-27-08-465Z, 2026-12-16T23-27-44-169Z, 2026-12-16T23-27-57-888Z, 2026-12-16T23-28-31-282Z, 2026-12-16T23-34-06-004Z, 2026-12-16T23-34-54-758Z, 2026-12-16T23-35-43-876Z, 2026-12-17T02-02-42-204Z, 2026-12-17T02-03-03-201Z, 2026-12-17T02-04-52-282Z, 2026-12-17T02-05-16-742Z, 2026-12-17T02-06-03-417Z, 2026-12-17T02-07-18-724Z, 2026-12-17T05-15-28-576Z, 2026-12-17T05-19-21-160Z, 2026-12-17T07-19-25-098Z, 2026-12-18T22-11-27-171Z, 2026-12-20T18-36-38-758Z
- first: 2026-12-16
- last: 2026-12-20
- source: manual | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\manual | profile:mutants-rising; mr-unified-100 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-unified-100 | profile:mutants-rising
- map: start
- steps:
  - jump to CEDbase.map
- note: Seen after a direct runner jump to `CEDbase.map` under CE. The run did not follow a story path, and the required sfall runtime was not used. Preserve as a CE/setup lead; no target-engine or map-attachment confirmation yet.

## F006 Script Error: scripts\ziGenGrv.int: op_obj_pid: obj is NULL

- status: confirmed
- sessions: 2026-12-16T23-19-53-974Z, 2026-12-16T23-27-08-465Z, 2026-12-16T23-27-44-169Z, 2026-12-16T23-27-57-888Z, 2026-12-16T23-28-31-282Z, 2026-12-16T23-34-06-004Z, 2026-12-16T23-34-54-758Z, 2026-12-16T23-35-43-876Z, 2026-12-17T02-02-42-204Z, 2026-12-17T02-03-03-201Z, 2026-12-17T02-04-52-282Z, 2026-12-17T02-05-16-742Z, 2026-12-17T02-06-03-417Z, 2026-12-17T02-07-18-724Z, 2026-12-17T05-15-28-576Z, 2026-12-17T05-19-21-160Z, 2026-12-17T07-19-25-098Z, 2026-12-18T22-11-27-171Z
- first: 2026-12-16
- last: 2026-12-18
- source: manual | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\manual | profile:mutants-rising
- map: start
- steps:
  - jump to CEDbase.map
- note: Seen after a direct runner jump to `CEDbase.map` under CE. The run did not follow a story path, and the required sfall runtime was not used. Preserve as a CE/setup lead; no target-engine or map-attachment confirmation yet.

## F007 Error during execution: Undefined opcode 81ea. Current script: scripts\gl_ammopa.int, procedure start

- status: confirmed
- sessions: 2026-12-16T23-19-53-974Z, 2026-12-16T23-27-08-465Z, 2026-12-16T23-27-44-169Z, 2026-12-16T23-27-57-888Z, 2026-12-16T23-28-31-282Z, 2026-12-16T23-34-06-004Z, 2026-12-16T23-34-54-758Z, 2026-12-16T23-35-43-876Z, 2026-12-17T02-02-42-204Z, 2026-12-17T02-03-03-201Z, 2026-12-17T02-04-52-282Z, 2026-12-17T02-05-16-742Z
- first: 2026-12-16
- last: 2026-12-17
- map: start
- steps:
  - jump to CEDbase.map
- note: Same root cause as F001: CE does not implement sfall opcode 0x81ea (`init_hook`), so this is expected under CE. The MegaMod's required runtime is sfall; this is not evidence of a MegaMod defect under its target engine. Keep only as a CE-portability finding unless CE support is a project goal. Do not edit the mod based on this CE-only run.

## F008 Error locking transition...

- status: confirmed
- sessions: 2026-12-17T00-43-22-430Z, 2026-12-17T14-05-41-320Z, 2026-12-17T14-24-47-784Z, 2026-12-17T14-35-42-615Z, 2026-12-17T14-38-34-041Z, 2026-12-17T15-01-35-345Z, 2026-12-17T20-10-26-489Z, 2026-12-17T20-21-14-109Z, 2026-12-17T20-22-14-906Z, 2026-12-17T20-34-34-835Z, 2026-12-18T18-22-15-912Z, 2026-12-18T18-24-37-506Z, 2026-12-18T18-28-32-691Z, 2026-12-18T18-32-32-392Z, 2026-12-18T18-35-12-556Z, 2026-12-18T18-43-03-956Z, 2026-12-18T18-46-51-793Z
- first: 2026-12-17
- last: 2026-12-18
- source: forked-mutantsrising-runtime | path:D:\repos\Babylon-5\fallout-mods\forked-mutantsrising-runtime | profile:mutants-rising; d8b-chain-1 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\d8b-chain-1 | profile:mutants-rising; mr-elko-extended | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-elko-extended | profile:mutants-rising; mr-jonas | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-jonas | profile:mutants-rising; mr-elko-extended2 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-elko-extended2 | profile:mutants-rising; mr-elko-extended3 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-elko-extended3 | profile:mutants-rising; mr-elko-extended4 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-elko-extended4 | profile:mutants-rising
- map: Main Street
- steps:
  - click (pointer) scenery Staircase at tile 18726
  - click (pointer) screen 702,288
  - say " Sure thing."
  - say " Yes, I remember."
  - say " Sure, tell me what I need to do."
- note: The session log contains one `Error locking transition...` message. It does not record a crash or a second hit. The exact cause and target-sfall behavior are unknown; keep as a one-off CE test lead, not a confirmed MegaMod defect.

## F009 Error: attempt to set_obj_visibility in load/save-game: scripts\elkocdum.int!

- status: confirmed
- sessions: 2026-12-17T01-02-59-655Z, 2026-12-17T01-05-02-586Z, 2026-12-17T02-50-38-755Z, 2026-12-17T02-51-26-544Z, 2026-12-17T03-02-08-076Z, 2026-12-17T03-07-32-766Z, 2026-12-17T03-13-00-865Z, 2026-12-17T03-24-50-456Z, 2026-12-17T13-17-11-759Z, 2026-12-17T13-19-34-951Z, 2026-12-17T14-00-37-755Z, 2026-12-17T14-05-41-320Z, 2026-12-17T20-10-26-489Z, 2026-12-17T20-30-41-515Z, 2026-12-17T20-31-03-469Z, 2026-12-17T20-32-13-248Z, 2026-12-17T20-32-41-477Z, 2026-12-17T20-33-08-000Z, 2026-12-17T20-36-24-058Z, 2026-12-17T20-37-45-857Z, 2026-12-17T20-38-28-755Z, 2026-12-17T20-39-12-159Z, 2026-12-18T18-24-37-506Z, 2026-12-18T18-29-18-714Z, 2026-12-18T18-30-28-697Z, 2026-12-18T18-31-08-039Z, 2026-12-18T18-31-49-611Z, 2026-12-18T18-32-48-171Z, 2026-12-18T18-34-55-710Z, 2026-12-18T18-36-43-692Z, 2026-12-18T18-37-31-771Z, 2026-12-18T18-39-08-597Z, 2026-12-18T18-40-13-483Z, 2026-12-18T18-41-34-743Z
- first: 2026-12-17
- last: 2026-12-18
- source: forked-mutantsrising-runtime | path:D:\repos\Babylon-5\fallout-mods\forked-mutantsrising-runtime | profile:mutants-rising; d8b-chain-1 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\d8b-chain-1 | profile:mutants-rising; mr-jonas | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-jonas | profile:mutants-rising
- map: Basement
- steps:
- note: CE source (`interpreter_extra.cc`, `opSetObjectVisibility`) logs this when `_isLoadingGame()` and returns without applying the visibility change. The repeated log is confirmed CE behavior; it does not establish sfall behavior or a MegaMod defect in the required runtime. Keep as an unresolved engine-compatibility lead.

## F010 press X to cycle mode: observe, interrupt, invalid_ret, ignore_esc

- status: confirmed
- sessions: 2026-12-17T03-31-33-156Z, 2026-12-17T03-36-00-596Z, 2026-12-17T03-38-34-600Z, 2026-12-17T03-46-28-399Z, 2026-12-17T03-47-13-046Z, 2026-12-17T03-47-34-718Z, 2026-12-17T04-46-27-670Z, 2026-12-17T05-14-28-359Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F011 Error during execution: get_terrain_name() - invalid number of arguments (1), must be 0 or 2. Current script: scripts\gl_terrain_name.int, procedure start

- status: confirmed
- sessions: 2026-12-17T03-32-16-103Z, 2026-12-17T03-36-00-596Z, 2026-12-17T03-38-34-600Z, 2026-12-17T03-46-28-399Z, 2026-12-17T03-47-13-046Z, 2026-12-17T03-47-34-718Z, 2026-12-17T04-46-27-670Z, 2026-12-17T05-14-28-359Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F012 Error during execution: get_terrain_name() - invalid x/y coordinates for the sub-tile. Current script: scripts\gl_terrain_name.int, procedure start

- status: confirmed
- sessions: 2026-12-17T03-32-16-103Z, 2026-12-17T03-36-00-596Z, 2026-12-17T03-38-34-600Z, 2026-12-17T03-46-28-399Z, 2026-12-17T03-47-13-046Z, 2026-12-17T03-47-34-718Z, 2026-12-17T04-46-27-670Z, 2026-12-17T05-14-28-359Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F013 Error during execution: add_extra_msg_file() - error loading message file. Current script: scripts\gl_test_add_extra_msg_file.int, procedure start

- status: confirmed
- sessions: 2026-12-17T03-32-27-122Z, 2026-12-17T03-36-00-596Z, 2026-12-17T03-38-34-600Z, 2026-12-17T03-46-28-399Z, 2026-12-17T03-47-13-046Z, 2026-12-17T03-47-34-718Z, 2026-12-17T04-46-27-670Z, 2026-12-17T05-14-28-359Z, 2026-12-17T08-05-27-196Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F014 FAIL "auto id is not load error": -2 == -2

- status: confirmed
- sessions: 2026-12-17T03-32-27-122Z, 2026-12-17T03-36-00-596Z, 2026-12-17T03-38-34-600Z, 2026-12-17T03-46-28-399Z, 2026-12-17T03-47-13-046Z, 2026-12-17T03-47-34-718Z, 2026-12-17T04-46-27-670Z, 2026-12-17T05-14-28-359Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F015 FAIL "auto message": Error != auto extra msg

- status: confirmed
- sessions: 2026-12-17T03-32-27-122Z, 2026-12-17T03-36-00-596Z, 2026-12-17T03-38-34-600Z, 2026-12-17T03-46-28-399Z, 2026-12-17T03-47-13-046Z, 2026-12-17T03-47-34-718Z, 2026-12-17T04-46-27-670Z, 2026-12-17T05-14-28-359Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F016 All tests finished with 0 errors.

- status: confirmed
- sessions: 2026-12-17T03-32-38-154Z, 2026-12-17T03-36-00-596Z, 2026-12-17T03-38-34-600Z, 2026-12-17T03-46-28-399Z, 2026-12-17T03-47-13-046Z, 2026-12-17T03-47-34-718Z, 2026-12-17T04-46-27-670Z, 2026-12-17T05-14-28-359Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F017 Error during execution: get_ini_config() - cannot read config file from DAT: config\config_from_db.cfg Current script: scripts\gl_test_ini.int, procedure ini_test_suite

- status: confirmed
- sessions: 2026-12-17T03-34-22-319Z, 2026-12-17T03-36-00-596Z, 2026-12-17T03-38-34-600Z, 2026-12-17T03-46-28-399Z, 2026-12-17T03-47-13-046Z, 2026-12-17T03-47-34-718Z, 2026-12-17T04-46-27-670Z, 2026-12-17T05-14-28-359Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F018 Error during execution: set_can_rest_on_map() - invalid map number. Current script: scripts\gl_test_map_rest.int, procedure start

- status: confirmed
- sessions: 2026-12-17T03-35-01-129Z, 2026-12-17T03-36-00-596Z, 2026-12-17T03-38-34-600Z, 2026-12-17T03-46-28-399Z, 2026-12-17T03-47-13-046Z, 2026-12-17T03-47-34-718Z, 2026-12-17T04-46-27-670Z, 2026-12-17T05-14-28-359Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F019 Error during execution: set_can_rest_on_map() - invalid map elevation. Current script: scripts\gl_test_map_rest.int, procedure start

- status: confirmed
- sessions: 2026-12-17T03-35-01-129Z, 2026-12-17T03-36-00-596Z, 2026-12-17T03-38-34-600Z, 2026-12-17T03-46-28-399Z, 2026-12-17T03-47-13-046Z, 2026-12-17T03-47-34-718Z, 2026-12-17T04-46-27-670Z, 2026-12-17T05-14-28-359Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F020 Error during execution: get_can_rest_on_map() - invalid map elevation. Current script: scripts\gl_test_map_rest.int, procedure start

- status: confirmed
- sessions: 2026-12-17T03-35-01-129Z, 2026-12-17T03-36-00-596Z, 2026-12-17T03-38-34-600Z, 2026-12-17T03-46-28-399Z, 2026-12-17T03-47-13-046Z, 2026-12-17T03-47-34-718Z, 2026-12-17T04-46-27-670Z, 2026-12-17T05-14-28-359Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F021 Error during execution: Undefined opcode 81ea. Current script: scripts\gl_test_s1_01_init_hook.int, procedure start

- status: confirmed
- sessions: 2026-12-17T03-36-00-596Z, 2026-12-17T03-38-34-600Z, 2026-12-17T03-47-13-046Z, 2026-12-17T03-47-34-718Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F022 ERROR: attempt to reference map var out of range: 9999

- status: confirmed
- sessions: 2026-12-17T03-36-00-596Z, 2026-12-17T03-38-34-600Z, 2026-12-17T03-46-28-399Z, 2026-12-17T03-47-13-046Z, 2026-12-17T03-47-34-718Z, 2026-12-17T04-46-27-670Z, 2026-12-17T05-14-28-359Z, 2026-12-18T20-42-40-542Z
- first: 2026-12-17
- last: 2026-12-18
- source: matrix-smoke | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\matrix-smoke | profile:vanilla
- map: start
- steps:

## F023 Error during execution: mf_intface_redraw: not implemented Current script: scripts\gl_test_s1_08_intface_redraw.int, procedure start

- status: confirmed
- sessions: 2026-12-17T03-36-00-596Z, 2026-12-17T03-38-34-600Z, 2026-12-17T03-47-13-046Z, 2026-12-17T03-47-34-718Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F024 use/open a map scenery or container object; press N to cycle vanilla / skip / stand / ignored_invalid; press M to report

- status: confirmed
- sessions: 2026-12-17T03-47-13-046Z, 2026-12-17T03-47-34-718Z, 2026-12-17T03-47-43-228Z, 2026-12-17T04-46-27-670Z, 2026-12-17T05-14-28-359Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F025 Error during execution: fs_create: not implemented! Current script: scripts\gl_test_s2_01_vfs.int, procedure start

- status: seen
- sessions: 2026-12-17T03-49-28-517Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F026 Error during execution: Undefined opcode 8200. Current script: scripts\gl_test_s2_01_vfs.int, procedure start

- status: seen
- sessions: 2026-12-17T03-49-28-517Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F027 Error during execution: Undefined opcode 818c. Current script: scripts\gl_test_s2_03_kill_counter.int, procedure start

- status: seen
- sessions: 2026-12-17T03-49-28-517Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F028 Error during execution: Undefined opcode 81c4. Current script: scripts\gl_test_s2_04_clear_selectable_perks.int, procedure start

- status: seen
- sessions: 2026-12-17T03-49-28-517Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F029 Error during execution: set_fake_trait: not implemented! Current script: scripts\gl_test_s2_07_fake_traits.int, procedure start

- status: seen
- sessions: 2026-12-17T03-49-28-517Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F030 Error during execution: Undefined opcode 81c2. Current script: scripts\gl_test_s2_07_fake_traits.int, procedure start

- status: seen
- sessions: 2026-12-17T03-49-28-517Z
- first: 2026-12-17
- last: 2026-12-17
- map: start
- steps:

## F031 Error: Critter Kill: Can't match fid!

- status: confirmed
- sessions: 2026-12-17T21-11-51-020Z, 2026-12-17T21-18-18-568Z
- first: 2026-12-17
- last: 2026-12-17
- source: mr-audit-vegas-strip | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip | profile:mutants-rising; mr-audit-vegas-strip-confirm | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip-confirm | profile:mutants-rising
- map: start
- steps:
  - jump to VEGstrip.map

## F032 Script Error: scripts\LVC96.int: op_obj_pid: obj is NULL

- status: confirmed
- sessions: 2026-12-17T21-11-51-020Z, 2026-12-17T21-18-18-568Z
- first: 2026-12-17
- last: 2026-12-17
- source: mr-audit-vegas-strip | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip | profile:mutants-rising; mr-audit-vegas-strip-confirm | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip-confirm | profile:mutants-rising
- map: The Strip
- steps:
  - click (pointer) screen 861,406
  - say " Uh, no, I don't think so [Leave]"
  - click (walk) screen 1168,368
  - click (pointer) door Door at tile 33072
  - click (pointer) scenery Nuka-Cola Machine at tile 33271
  - click (walk) screen 1232,512
  - click (pointer) door Curtain at tile 35076
  - click (walk) screen 576,260

## F033 op_obj_pid: obj is NULL [scripts\LVC96.int.do_float+0x58 (bytecode 0x100e, opcode 33024)]

- status: confirmed
- sessions: 2026-12-17T21-11-51-020Z, 2026-12-17T21-18-18-568Z
- first: 2026-12-17
- last: 2026-12-17
- source: mr-audit-vegas-strip | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip | profile:mutants-rising; mr-audit-vegas-strip-confirm | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip-confirm | profile:mutants-rising
- map: The Strip
- steps:
  - click (pointer) screen 861,406
  - say " Uh, no, I don't think so [Leave]"
  - click (walk) screen 1168,368
  - click (pointer) door Door at tile 33072
  - click (pointer) scenery Nuka-Cola Machine at tile 33271
  - click (walk) screen 1232,512
  - click (pointer) door Curtain at tile 35076
  - click (walk) screen 576,260

## F034 op_obj_pid: obj is NULL [scripts\LVC96.int.do_float+0x7c (bytecode 0x1032, opcode 33024)]

- status: confirmed
- sessions: 2026-12-17T21-11-51-020Z, 2026-12-17T21-18-18-568Z
- first: 2026-12-17
- last: 2026-12-17
- source: mr-audit-vegas-strip | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip | profile:mutants-rising; mr-audit-vegas-strip-confirm | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip-confirm | profile:mutants-rising
- map: The Strip
- steps:
  - click (pointer) screen 861,406
  - say " Uh, no, I don't think so [Leave]"
  - click (walk) screen 1168,368
  - click (pointer) door Door at tile 33072
  - click (pointer) scenery Nuka-Cola Machine at tile 33271
  - click (walk) screen 1232,512
  - click (pointer) door Curtain at tile 35076
  - click (walk) screen 576,260

## F035 op_obj_pid: obj is NULL [scripts\LVC96.int.do_float+0xa0 (bytecode 0x1056, opcode 33024)]

- status: confirmed
- sessions: 2026-12-17T21-11-51-020Z, 2026-12-17T21-18-18-568Z
- first: 2026-12-17
- last: 2026-12-17
- source: mr-audit-vegas-strip | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip | profile:mutants-rising; mr-audit-vegas-strip-confirm | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip-confirm | profile:mutants-rising
- map: The Strip
- steps:
  - click (pointer) screen 861,406
  - say " Uh, no, I don't think so [Leave]"
  - click (walk) screen 1168,368
  - click (pointer) door Door at tile 33072
  - click (pointer) scenery Nuka-Cola Machine at tile 33271
  - click (walk) screen 1232,512
  - click (pointer) door Curtain at tile 35076
  - click (walk) screen 576,260

## F036 op_obj_pid: obj is NULL [scripts\LVC96.int.do_float+0xc4 (bytecode 0x107a, opcode 33024)]

- status: confirmed
- sessions: 2026-12-17T21-11-51-020Z, 2026-12-17T21-18-18-568Z
- first: 2026-12-17
- last: 2026-12-17
- source: mr-audit-vegas-strip | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip | profile:mutants-rising; mr-audit-vegas-strip-confirm | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip-confirm | profile:mutants-rising
- map: The Strip
- steps:
  - click (pointer) screen 861,406
  - say " Uh, no, I don't think so [Leave]"
  - click (walk) screen 1168,368
  - click (pointer) door Door at tile 33072
  - click (pointer) scenery Nuka-Cola Machine at tile 33271
  - click (walk) screen 1232,512
  - click (pointer) door Curtain at tile 35076
  - click (walk) screen 576,260

## F037 Script Error: scripts\LVC88.int: op_obj_pid: obj is NULL

- status: confirmed
- sessions: 2026-12-17T21-11-51-020Z, 2026-12-17T21-18-18-568Z
- first: 2026-12-17
- last: 2026-12-17
- source: mr-audit-vegas-strip | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip | profile:mutants-rising; mr-audit-vegas-strip-confirm | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip-confirm | profile:mutants-rising
- map: The Strip
- steps:
  - click (pointer) screen 861,406
  - say " Uh, no, I don't think so [Leave]"
  - click (walk) screen 1168,368
  - click (pointer) door Door at tile 33072
  - click (pointer) scenery Nuka-Cola Machine at tile 33271
  - click (walk) screen 1232,512
  - click (pointer) door Curtain at tile 35076
  - click (walk) screen 576,260

## F038 op_obj_pid: obj is NULL [scripts\LVC88.int.do_float+0x12 (bytecode 0xefa, opcode 33024)]

- status: confirmed
- sessions: 2026-12-17T21-11-51-020Z, 2026-12-17T21-18-18-568Z
- first: 2026-12-17
- last: 2026-12-17
- source: mr-audit-vegas-strip | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip | profile:mutants-rising; mr-audit-vegas-strip-confirm | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip-confirm | profile:mutants-rising
- map: The Strip
- steps:
  - click (pointer) screen 861,406
  - say " Uh, no, I don't think so [Leave]"
  - click (walk) screen 1168,368
  - click (pointer) door Door at tile 33072
  - click (pointer) scenery Nuka-Cola Machine at tile 33271
  - click (walk) screen 1232,512
  - click (pointer) door Curtain at tile 35076
  - click (walk) screen 576,260

## F039 op_obj_pid: obj is NULL [scripts\LVC88.int.do_float+0x36 (bytecode 0xf1e, opcode 33024)]

- status: confirmed
- sessions: 2026-12-17T21-11-51-020Z, 2026-12-17T21-18-18-568Z
- first: 2026-12-17
- last: 2026-12-17
- source: mr-audit-vegas-strip | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip | profile:mutants-rising; mr-audit-vegas-strip-confirm | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip-confirm | profile:mutants-rising
- map: The Strip
- steps:
  - click (pointer) screen 861,406
  - say " Uh, no, I don't think so [Leave]"
  - click (walk) screen 1168,368
  - click (pointer) door Door at tile 33072
  - click (pointer) scenery Nuka-Cola Machine at tile 33271
  - click (walk) screen 1232,512
  - click (pointer) door Curtain at tile 35076
  - click (walk) screen 576,260

## F040 op_obj_pid: obj is NULL [scripts\LVC88.int.do_float+0x5a (bytecode 0xf42, opcode 33024)]

- status: confirmed
- sessions: 2026-12-17T21-11-51-020Z, 2026-12-17T21-18-18-568Z
- first: 2026-12-17
- last: 2026-12-17
- source: mr-audit-vegas-strip | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip | profile:mutants-rising; mr-audit-vegas-strip-confirm | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip-confirm | profile:mutants-rising
- map: The Strip
- steps:
  - click (pointer) screen 861,406
  - say " Uh, no, I don't think so [Leave]"
  - click (walk) screen 1168,368
  - click (pointer) door Door at tile 33072
  - click (pointer) scenery Nuka-Cola Machine at tile 33271
  - click (walk) screen 1232,512
  - click (pointer) door Curtain at tile 35076
  - click (walk) screen 576,260

## F041 op_obj_pid: obj is NULL [scripts\LVC88.int.do_float+0x7e (bytecode 0xf66, opcode 33024)]

- status: confirmed
- sessions: 2026-12-17T21-11-51-020Z, 2026-12-17T21-18-18-568Z
- first: 2026-12-17
- last: 2026-12-17
- source: mr-audit-vegas-strip | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip | profile:mutants-rising; mr-audit-vegas-strip-confirm | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-audit-vegas-strip-confirm | profile:mutants-rising
- map: The Strip
- steps:
  - click (pointer) screen 861,406
  - say " Uh, no, I don't think so [Leave]"
  - click (walk) screen 1168,368
  - click (pointer) door Door at tile 33072
  - click (pointer) scenery Nuka-Cola Machine at tile 33271
  - click (walk) screen 1232,512
  - click (pointer) door Curtain at tile 35076
  - click (walk) screen 576,260

## F042 Script Error: f2-sessions/2026-12-17T21-48-21-171Z/setup-1.int: op_use_obj_on_obj: obj is NULL

- status: seen
- sessions: 2026-12-17T21-48-21-171Z
- first: 2026-12-17
- last: 2026-12-17
- source: fast-action | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\fast-action | profile:vanilla
- map: Temple Entrance
- steps:
  - say " I see. I guess I'll be going then."
  - click (pointer) critter Klint at tile 21101
  - say " I have some questions of you."
  - say " Very well."
  - click (pointer) critter Klint at tile 21101
  - say " All right, I'm off to take the test."
  - click (pointer) critter Klint at tile 21101
  - say " All right, I'm off to take the test."

## F043 op_use_obj_on_obj: obj is NULL [f2-sessions/2026-12-17T21-48-21-171Z/setup-1.int.start+0x128 (bytecode 0x1e6, opcode 33093)]

- status: seen
- sessions: 2026-12-17T21-48-21-171Z
- first: 2026-12-17
- last: 2026-12-17
- source: fast-action | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\fast-action | profile:vanilla
- map: Temple Entrance
- steps:
  - say " I see. I guess I'll be going then."
  - click (pointer) critter Klint at tile 21101
  - say " I have some questions of you."
  - say " Very well."
  - click (pointer) critter Klint at tile 21101
  - say " All right, I'm off to take the test."
  - click (pointer) critter Klint at tile 21101
  - say " All right, I'm off to take the test."

## F044 Script Error: f2-sessions/2026-12-17T21-49-38-541Z/setup-1.int: op_use_obj_on_obj: obj is NULL

- status: seen
- sessions: 2026-12-17T21-49-38-541Z
- first: 2026-12-17
- last: 2026-12-17
- source: fast-action | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\fast-action | profile:vanilla
- map: Temple Entrance
- steps:
  - say " I see. I guess I'll be going then."
  - click (pointer) screen 503,605
  - say " I have some questions of you."
  - say " Very well."
  - click (pointer) critter Klint at tile 21101
  - say " All right, I'm off to take the test."
  - click (pointer) critter Klint at tile 21101
  - say " All right, I'm off to take the test."

## F045 op_use_obj_on_obj: obj is NULL [f2-sessions/2026-12-17T21-49-38-541Z/setup-1.int.start+0x128 (bytecode 0x1e6, opcode 33093)]

- status: seen
- sessions: 2026-12-17T21-49-38-541Z
- first: 2026-12-17
- last: 2026-12-17
- source: fast-action | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\fast-action | profile:vanilla
- map: Temple Entrance
- steps:
  - say " I see. I guess I'll be going then."
  - click (pointer) screen 503,605
  - say " I have some questions of you."
  - say " Very well."
  - click (pointer) critter Klint at tile 21101
  - say " All right, I'm off to take the test."
  - click (pointer) critter Klint at tile 21101
  - say " All right, I'm off to take the test."

## F046 inven_wield failed! ERROR ERROR ERROR!

- status: confirmed
- sessions: 2026-12-17T21-49-38-541Z, 2026-12-17T22-23-15-738Z, 2026-12-18T14-22-26-031Z
- first: 2026-12-17
- last: 2026-12-18
- source: fast-action | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\fast-action | profile:vanilla; desert-brawl-2 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\desert-brawl-2 | profile:vanilla; weapon-mode-probe | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\weapon-mode-probe | profile:vanilla
- map: Temple: Foyer
- steps:
  - click (attack) critter Giant Ant at tile 25502
  - click (walk) screen 400,224
  - click (attack) critter Giant Ant at tile 25502
  - click (attack) critter Giant Ant at tile 25502
  - click (pointer) screen 383,206
  - click (walk) screen 352,260
  - click (pointer) corpse Giant Ant at tile 26105
  - click (pointer) screen 382,209

## F047 Script Error: f2-sessions/2026-12-17T21-49-38-541Z/setup-5.int: op_wield_obj_critter: follows

- status: seen
- sessions: 2026-12-17T21-49-38-541Z
- first: 2026-12-17
- last: 2026-12-17
- source: fast-action | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\fast-action | profile:vanilla
- map: Temple: Foyer
- steps:
  - click (attack) critter Giant Ant at tile 25502
  - click (walk) screen 400,224
  - click (attack) critter Giant Ant at tile 25502
  - click (attack) critter Giant Ant at tile 25502
  - click (pointer) screen 383,206
  - click (walk) screen 352,260
  - click (pointer) corpse Giant Ant at tile 26105
  - click (pointer) screen 382,209

## F048 op_wield_obj_critter: follows [f2-sessions/2026-12-17T21-49-38-541Z/setup-5.int.start+0x90 (bytecode 0x14c, opcode 32986)]

- status: seen
- sessions: 2026-12-17T21-49-38-541Z
- first: 2026-12-17
- last: 2026-12-17
- source: fast-action | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\fast-action | profile:vanilla
- map: Temple: Foyer
- steps:
  - click (attack) critter Giant Ant at tile 25502
  - click (walk) screen 400,224
  - click (attack) critter Giant Ant at tile 25502
  - click (attack) critter Giant Ant at tile 25502
  - click (pointer) screen 383,206
  - click (walk) screen 352,260
  - click (pointer) corpse Giant Ant at tile 26105
  - click (pointer) screen 382,209

## F049 Script Error: f2-sessions/2026-12-17T22-23-15-738Z/setup-3.int: op_wield_obj_critter: follows

- status: seen
- sessions: 2026-12-17T22-23-15-738Z
- first: 2026-12-17
- last: 2026-12-17
- source: desert-brawl-2 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\desert-brawl-2 | profile:vanilla
- map: Desert
- steps:
  - jump to desert1.map
  - click (walk) screen 410,310
  - click (walk) screen 390,289

## F050 op_wield_obj_critter: follows [f2-sessions/2026-12-17T22-23-15-738Z/setup-3.int.start+0x60 (bytecode 0x10a, opcode 32986)]

- status: seen
- sessions: 2026-12-17T22-23-15-738Z
- first: 2026-12-17
- last: 2026-12-17
- source: desert-brawl-2 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\desert-brawl-2 | profile:vanilla
- map: Desert
- steps:
  - jump to desert1.map
  - click (walk) screen 410,310
  - click (walk) screen 390,289

## F051 Script Error: f2-sessions/2026-12-17T22-23-15-738Z/setup-4.int: op_wield_obj_critter: follows

- status: seen
- sessions: 2026-12-17T22-23-15-738Z
- first: 2026-12-17
- last: 2026-12-17
- source: desert-brawl-2 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\desert-brawl-2 | profile:vanilla
- map: Desert
- steps:
  - jump to desert1.map
  - click (walk) screen 410,310
  - click (walk) screen 390,289
  - drag 340,345 to 455,435
  - drag 340,450 to 555,435

## F052 op_wield_obj_critter: follows [f2-sessions/2026-12-17T22-23-15-738Z/setup-4.int.start+0x42 (bytecode 0xec, opcode 32986)]

- status: seen
- sessions: 2026-12-17T22-23-15-738Z
- first: 2026-12-17
- last: 2026-12-17
- source: desert-brawl-2 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\desert-brawl-2 | profile:vanilla
- map: Desert
- steps:
  - jump to desert1.map
  - click (walk) screen 410,310
  - click (walk) screen 390,289
  - drag 340,345 to 455,435
  - drag 340,450 to 555,435

## F053 ERROR: wmSetupCritterObjs: wmSetupRndNextTileNum:

- status: seen
- sessions: 2026-12-18T03-06-54-269Z
- first: 2026-12-18
- last: 2026-12-18
- source: combat-playtest | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\combat-playtest | profile:vanilla
- map: start
- steps:
  - jump to desert1.map
  - click (walk) screen 410,310

## F054 Script Error: f2-sessions/2026-12-18T14-22-26-031Z/setup-1.int: op_wield_obj_critter: follows

- status: seen
- sessions: 2026-12-18T14-22-26-031Z
- first: 2026-12-18
- last: 2026-12-18
- source: weapon-mode-probe | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\weapon-mode-probe | profile:vanilla
- map: Desert
- steps:
  - jump to desert2.map

## F055 op_wield_obj_critter: follows [f2-sessions/2026-12-18T14-22-26-031Z/setup-1.int.start+0xa6 (bytecode 0x162, opcode 32986)]

- status: seen
- sessions: 2026-12-18T14-22-26-031Z
- first: 2026-12-18
- last: 2026-12-18
- source: weapon-mode-probe | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\weapon-mode-probe | profile:vanilla
- map: Desert
- steps:
  - jump to desert2.map

## F056 CE Crash (0xE06D7363): metarule2_explosions missing stack push in sfall_opcodes.cc

- status: verified
- sessions: 2026-12-18T04-23-30-637Z
- first: 2026-12-18
- last: 2026-12-18
- source: vanilla | profile:vanilla | engine:jookoi-fallout2-ce-forked (test-agent)
- map: Desert
- note: Upstream CE bug in `src/sfall_opcodes.cc:1623-1632`. `EXPL_SET_DYNAMITE_EXPLOSION_DAMAGE`, `EXPL_SET_PLASTIC_EXPLOSION_DAMAGE`, and `EXPL_SET_EXPLOSION_MAX_TARGET` omitted `programStackPushInteger(program, 0)`, underflowing the SSL VM stack and crashing `fallout2-ce.exe` with `0xE06D7363`. Fixed on `test-agent`; tracked in `../jookoi-fallout2-ce-forked/docs/ENGINE_FINDINGS.md` (`EF-001`) for upstream PR cherry-pick.

## F057 Fork S2-06: is_iface_tag_active(1)/(2) checks dudeHasState instead of interface tag bar

- status: verified
- first: 2026-12-18
- last: 2026-12-18
- source: vanilla | profile:vanilla | engine:jookoi-fallout2-ce-forked (test-agent)
- note: `op_show_iface_tag(1)/(2)` called `dudeEnableState`, which was a no-op for `DUDE_STATE_POISONED`/`RADIATED` (`src/critter.cc:1214-1229`). Fixed in `src/interface.cc` (`gManualPoisonedTag`/`gManualRadiatedTag`) and `src/sfall_opcodes.cc`; regression test added to `specs/fork-features/gl_f2features.ssl`. Tracked in `../jookoi-fallout2-ce-forked/docs/ENGINE_FINDINGS.md` (`EF-003`).

## F058 test_agent: HOOK_WITHINPERCEPTION (23) floods session.jsonl with ~9,600 duplicate polls

- status: verified
- sessions: 2026-12-18T04-23-30-637Z, 2026-12-18T04-26-42-339Z
- first: 2026-12-18
- last: 2026-12-18
- source: vanilla | profile:vanilla | engine:jookoi-fallout2-ce-forked (test-agent)
- map: Downtown
- note: Fallout 2 polls `objectWithinPerception` every AI tick. Added edge-triggered `(watcher, target, type) -> result` dedupe in `ScriptHookCall::reportToTestAgent()` (`src/sfall_script_hooks.cc`) while keeping real hook execution unchanged for mod scripts. Tracked in `../jookoi-fallout2-ce-forked/docs/ENGINE_FINDINGS.md` (`EF-002`).

## F059 runner timeout: never reached field, screen is dialog (screenshot f2-timeouts/timeout-1797618551070.png)

- status: seen
- sessions: 2026-12-18T18-24-37-506Z
- first: 2026-12-18
- last: 2026-12-18
- source: mr-jonas | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-jonas | profile:mutants-rising
- map: Main Street
- steps:
  - load checkpoint elko-earned-feng
  - click (walk) screen 1232,82
  - click (walk) screen 1024,46
  - click (walk) screen 1216,46
  - click (walk) screen 816,322
  - click (pointer) critter Kyle at tile 19852

## F060 add_trait() - invalid trait id. [scripts\gl_f2features.int.run_checks+0x7c8 (bytecode 0x15da, opcode 33399)]

- status: seen
- sessions: 2026-12-18T20-42-40-542Z
- first: 2026-12-18
- last: 2026-12-18
- source: matrix-smoke | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\matrix-smoke | profile:vanilla
- map: start
- steps:

## F061 Error during execution: add_trait() - invalid trait id. Current script: scripts\gl_f2features.int, procedure run_checks

- status: seen
- sessions: 2026-12-18T20-42-40-542Z
- first: 2026-12-18
- last: 2026-12-18
- source: matrix-smoke | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\matrix-smoke | profile:vanilla
- map: start
- steps:

## F062 interface_print() - the game interface window is not created or invalid window type number. [scripts\gl_f2features.int.run_checks+0x10c2 (bytecode 0x1ed4, opcode 33403)]

- status: seen
- sessions: 2026-12-18T20-42-40-542Z
- first: 2026-12-18
- last: 2026-12-18
- source: matrix-smoke | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\matrix-smoke | profile:vanilla
- map: start
- steps:

## F063 Error during execution: interface_print() - the game interface window is not created or invalid window type number. Current script: scripts\gl_f2features.int, procedure run_checks

- status: seen
- sessions: 2026-12-18T20-42-40-542Z
- first: 2026-12-18
- last: 2026-12-18
- source: matrix-smoke | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\matrix-smoke | profile:vanilla
- map: start
- steps:

## F064 Script Error: scripts\gl_f2nullprobe.int: op_obj_pid: obj is NULL

- status: seen
- sessions: 2026-12-18T20-42-40-542Z
- first: 2026-12-18
- last: 2026-12-18
- source: matrix-smoke | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\matrix-smoke | profile:vanilla
- map: start
- steps:

## F065 op_obj_pid: obj is NULL [scripts\gl_f2nullprobe.int.null_probe_target+0xa (bytecode 0xe6, opcode 33024)]

- status: seen
- sessions: 2026-12-18T20-42-40-542Z
- first: 2026-12-18
- last: 2026-12-18
- source: matrix-smoke | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\vanilla\matrix-smoke | profile:vanilla
- map: start
- steps:

## F066 op_set_obj_visibility: obj is NULL [scripts\ZSWsign.int.map_enter_p_proc+0x60 (bytecode 0x462, opcode 32995)]

- status: seen
- sessions: 2026-12-18T22-11-27-171Z
- first: 2026-12-18
- last: 2026-12-18
- source: manual | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\manual | profile:mutants-rising
- map: start
- steps:
  - jump to CEDbase.map

## F067 op_reg_anim_animate_forever: obj is NULL [scripts\Animfrvr.int.map_enter_p_proc+0x18 (bytecode 0x8e0, opcode 33062)]

- status: confirmed
- sessions: 2026-12-18T22-11-27-171Z, 2026-12-20T18-36-38-758Z
- first: 2026-12-18
- last: 2026-12-20
- source: manual | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\manual | profile:mutants-rising; mr-unified-100 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-unified-100 | profile:mutants-rising
- map: start
- steps:
  - jump to CEDbase.map

## F068 op_obj_pid: obj is NULL [scripts\ziGenGrv.int.map_enter_p_proc+0x28 (bytecode 0xd18, opcode 33024)]

- status: seen
- sessions: 2026-12-18T22-11-27-171Z
- first: 2026-12-18
- last: 2026-12-18
- source: manual | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\manual | profile:mutants-rising
- map: start
- steps:
  - jump to CEDbase.map

## F069 op_obj_pid: obj is NULL [scripts\ziGenGrv.int.map_enter_p_proc+0x2e (bytecode 0xd1e, opcode 33024)]

- status: seen
- sessions: 2026-12-18T22-11-27-171Z
- first: 2026-12-18
- last: 2026-12-18
- source: manual | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\manual | profile:mutants-rising
- map: start
- steps:
  - jump to CEDbase.map

## F070 op_obj_pid: obj is NULL [scripts\ziGenGrv.int.map_enter_p_proc+0x42 (bytecode 0xd32, opcode 33024)]

- status: seen
- sessions: 2026-12-18T22-11-27-171Z
- first: 2026-12-18
- last: 2026-12-18
- source: manual | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\manual | profile:mutants-rising
- map: start
- steps:
  - jump to CEDbase.map

## F071 op_obj_pid: obj is NULL [scripts\ziGenGrv.int.map_enter_p_proc+0x48 (bytecode 0xd38, opcode 33024)]

- status: seen
- sessions: 2026-12-18T22-11-27-171Z
- first: 2026-12-18
- last: 2026-12-18
- source: manual | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\manual | profile:mutants-rising
- map: start
- steps:
  - jump to CEDbase.map

## F072 op_reg_anim_animate_forever: obj is NULL [scripts\Animfrvr.int.map_update_p_proc+0x2a (bytecode 0x932, opcode 33062)]

- status: confirmed
- sessions: 2026-12-18T22-11-27-171Z, 2026-12-20T18-36-38-758Z
- first: 2026-12-18
- last: 2026-12-20
- source: manual | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\manual | profile:mutants-rising; mr-unified-100 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-unified-100 | profile:mutants-rising
- map: start
- steps:
  - jump to CEDbase.map

## F073 crash: exception 3221225477

- status: seen
- sessions: 2026-12-19T02-13-47-641Z
- first: 2026-12-19
- last: 2026-12-19
- source: phase2-protocol-smoke | path:../_runs/f2-instances/vanilla/phase2-protocol-smoke | profile:vanilla
- map: Temple Entrance
- steps:
  - click (walk) critter Klint at tile 21101

## F074 Stop command can terminate an active encounter before settlement

- status: fixed
- sessions: 2026-12-19T12-52-10-061Z, 2026-12-19T12-57-52-398Z, 2026-12-19T12-59-37-638Z
- first: 2026-12-19
- last: 2026-12-19
- source: phase3-live-exit / phase3-combat-settle / phase3-fight-recovery | path:../_runs/vanilla | profile:vanilla
- map: Temple: Foyer
- steps:
  - semantic exit from Temple Entrance reached Temple: Foyer
  - delayed combat began on destination; a stop request shut down the process before normal post-command combat settlement
  - in the recovery run, the fight driver settled one encounter in two player turns (HP 41/41), then a second delayed encounter began
  - the second encounter was active when the stop request ended the process; its outcome is unresolved and must not be reported as a completed fight
  - runner now preflights stop: automated combat is settled before shutdown; manual combat refuses unless `--force yes` is supplied
  - pure stop-policy tests and full route suite pass (64/64); live stop-during-combat integration remains unverified

## F075 Error during execution: add_trait() - invalid trait id.

- status: seen
- sessions: 2026-12-20T00-19-35-449Z
- first: 2026-12-20
- last: 2026-12-20
- source: Fallout 2 | path:C:\Program Files (x86)\Steam\steamapps\common\Fallout 2 | profile:vanilla
- map: Temple Entrance
- steps:
## F076 runner timeout: never reached field, screen is main-menu (screenshot f2-timeouts/timeout-1797791597839.png)

- status: seen
- sessions: 2026-12-20T18-33-01-352Z
- first: 2026-12-20
- last: 2026-12-20
- source: real-unified-demo | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\real-unified-demo | profile:mutants-rising
- map: start
- steps:

## F077 runner timeout: never reached field, screen is main-menu (screenshot f2-timeouts/timeout-1797791618518.png)

- status: seen
- sessions: 2026-12-20T18-33-22-241Z
- first: 2026-12-20
- last: 2026-12-20
- source: real-unified-demo | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\real-unified-demo | profile:mutants-rising
- map: start
- steps:

## F078 runner timeout: never reached field, screen is main-menu (screenshot f2-timeouts/timeout-1797791655408.png)

- status: seen
- sessions: 2026-12-20T18-33-59-011Z
- first: 2026-12-20
- last: 2026-12-20
- source: real-unified-demo | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\real-unified-demo
- map: start
- steps:

## F079 runner timeout: never reached field, screen is main-menu (screenshot f2-timeouts/timeout-1797791685782.png)

- status: seen
- sessions: 2026-12-20T18-34-29-328Z
- first: 2026-12-20
- last: 2026-12-20
- source: mr-real-all | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-real-all | profile:mutants-rising
- map: start
- steps:

## F080 runner timeout: never reached field, screen is main-menu (screenshot f2-timeouts/timeout-1797791761249.png)

- status: seen
- sessions: 2026-12-20T18-35-44-849Z
- first: 2026-12-20
- last: 2026-12-20
- source: mr-unified-100 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-unified-100 | profile:mutants-rising
- map: start
- steps:

## F081 Error connecting object to script!

- status: seen
- sessions: 2026-12-20T18-36-38-758Z
- first: 2026-12-20
- last: 2026-12-20
- source: mr-unified-100 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-unified-100 | profile:mutants-rising
- map: Casino Upper Floor
- steps:
  - jump to WENdownt.map tile 11089

## F082 Script Error: scripts\ziSlots.int: op_add_timer_event: pobj is NULL!

- status: seen
- sessions: 2026-12-20T18-36-38-758Z
- first: 2026-12-20
- last: 2026-12-20
- source: mr-unified-100 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-unified-100 | profile:mutants-rising
- map: Casino Upper Floor
- steps:
  - jump to WENdownt.map tile 11089

## F083 Script Error: scripts\ziSlots.int: op_add_timer_event: pobj is NULL! [scripts\ziSlots.int.map_enter_p_proc+0x2b4 (bytecode 0x1de4, opcode 33008)]

- status: seen
- sessions: 2026-12-20T18-36-38-758Z
- first: 2026-12-20
- last: 2026-12-20
- source: mr-unified-100 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-unified-100 | profile:mutants-rising
- map: Casino Upper Floor
- steps:
  - jump to WENdownt.map tile 11089

## F084 Script Error: scripts\wendc44.int: op_set_critter_stat: follows

- status: seen
- sessions: 2026-12-20T18-36-38-758Z
- first: 2026-12-20
- last: 2026-12-20
- source: mr-unified-100 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-unified-100 | profile:mutants-rising
- map: Casino Upper Floor
- steps:
  - jump to WENdownt.map tile 11089

## F085 op_set_critter_stat: follows [scripts\wendc44.int.map_enter_p_proc+0xdc (bytecode 0xf9a, opcode 32971)]

- status: seen
- sessions: 2026-12-20T18-36-38-758Z
- first: 2026-12-20
- last: 2026-12-20
- source: mr-unified-100 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-unified-100 | profile:mutants-rising
- map: Casino Upper Floor
- steps:
  - jump to WENdownt.map tile 11089

## F086 op_set_critter_stat: follows [scripts\wendc44.int.map_enter_p_proc+0xee (bytecode 0xfac, opcode 32971)]

- status: seen
- sessions: 2026-12-20T18-36-38-758Z
- first: 2026-12-20
- last: 2026-12-20
- source: mr-unified-100 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-unified-100 | profile:mutants-rising
- map: Casino Upper Floor
- steps:
  - jump to WENdownt.map tile 11089

## F087 Error: can't find message: List: 1760, Num: 2320!

- status: seen
- sessions: 2026-12-20T18-36-38-758Z
- first: 2026-12-20
- last: 2026-12-20
- source: mr-unified-100 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-unified-100 | profile:mutants-rising
- map: Downtown
- steps:
  - jump to WENdownt.map tile 11089
  - click (pointer) critter Brother Aznik at tile 10689

## F088 KHANSI14_2320=Error

- status: seen
- sessions: 2026-12-20T18-36-38-758Z
- first: 2026-12-20
- last: 2026-12-20
- source: mr-unified-100 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\mr-unified-100 | profile:mutants-rising
- map: Downtown
- steps:
  - jump to WENdownt.map tile 11089
  - click (pointer) critter Brother Aznik at tile 10689
