# Findings

Flaws seen while running the game. Written by the runner, one entry per distinct message.

Status: `seen` (one session) → `confirmed` (another session hit it too) → `fixed` (set by hand) → `verified` (set by hand after a clean rerun of the steps). A `fixed` or `verified` entry that shows up again becomes `reopened`. Edit `status` and add `note` lines freely, the runner only touches `status`, `sessions` and `last`.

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
- sessions: 2026-12-16T23-19-53-974Z, 2026-12-16T23-27-08-465Z, 2026-12-16T23-27-44-169Z, 2026-12-16T23-27-57-888Z, 2026-12-16T23-28-31-282Z, 2026-12-16T23-34-06-004Z, 2026-12-16T23-34-54-758Z, 2026-12-16T23-35-43-876Z, 2026-12-17T02-02-42-204Z, 2026-12-17T02-03-03-201Z, 2026-12-17T02-04-52-282Z, 2026-12-17T02-05-16-742Z, 2026-12-17T02-06-03-417Z, 2026-12-17T02-07-18-724Z, 2026-12-17T05-15-28-576Z, 2026-12-17T05-19-21-160Z, 2026-12-17T07-19-25-098Z
- first: 2026-12-16
- last: 2026-12-17
- map: start
- steps:
  - jump to CEDbase.map
- note: Seen after a direct runner jump to `CEDbase.map` under CE. The run did not follow a story path, and the required sfall runtime was not used. Preserve as a CE/setup lead; no target-engine or map-attachment confirmation yet.

## F005 Script Error: scripts\Animfrvr.int: op_reg_anim_animate_forever: obj is NULL

- status: confirmed
- sessions: 2026-12-16T23-19-53-974Z, 2026-12-16T23-27-08-465Z, 2026-12-16T23-27-44-169Z, 2026-12-16T23-27-57-888Z, 2026-12-16T23-28-31-282Z, 2026-12-16T23-34-06-004Z, 2026-12-16T23-34-54-758Z, 2026-12-16T23-35-43-876Z, 2026-12-17T02-02-42-204Z, 2026-12-17T02-03-03-201Z, 2026-12-17T02-04-52-282Z, 2026-12-17T02-05-16-742Z, 2026-12-17T02-06-03-417Z, 2026-12-17T02-07-18-724Z, 2026-12-17T05-15-28-576Z, 2026-12-17T05-19-21-160Z, 2026-12-17T07-19-25-098Z
- first: 2026-12-16
- last: 2026-12-17
- map: start
- steps:
  - jump to CEDbase.map
- note: Seen after a direct runner jump to `CEDbase.map` under CE. The run did not follow a story path, and the required sfall runtime was not used. Preserve as a CE/setup lead; no target-engine or map-attachment confirmation yet.

## F006 Script Error: scripts\ziGenGrv.int: op_obj_pid: obj is NULL

- status: confirmed
- sessions: 2026-12-16T23-19-53-974Z, 2026-12-16T23-27-08-465Z, 2026-12-16T23-27-44-169Z, 2026-12-16T23-27-57-888Z, 2026-12-16T23-28-31-282Z, 2026-12-16T23-34-06-004Z, 2026-12-16T23-34-54-758Z, 2026-12-16T23-35-43-876Z, 2026-12-17T02-02-42-204Z, 2026-12-17T02-03-03-201Z, 2026-12-17T02-04-52-282Z, 2026-12-17T02-05-16-742Z, 2026-12-17T02-06-03-417Z, 2026-12-17T02-07-18-724Z, 2026-12-17T05-15-28-576Z, 2026-12-17T05-19-21-160Z, 2026-12-17T07-19-25-098Z
- first: 2026-12-16
- last: 2026-12-17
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
- sessions: 2026-12-17T00-43-22-430Z, 2026-12-17T14-05-41-320Z, 2026-12-17T14-24-47-784Z, 2026-12-17T14-35-42-615Z, 2026-12-17T14-38-34-041Z, 2026-12-17T15-01-35-345Z, 2026-12-17T20-10-26-489Z, 2026-12-17T20-21-14-109Z, 2026-12-17T20-22-14-906Z, 2026-12-17T20-34-34-835Z
- first: 2026-12-17
- last: 2026-12-17
- source: forked-mutantsrising-runtime | path:D:\repos\Babylon-5\fallout-mods\forked-mutantsrising-runtime | profile:mutants-rising; d8b-chain-1 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\d8b-chain-1 | profile:mutants-rising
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
- sessions: 2026-12-17T01-02-59-655Z, 2026-12-17T01-05-02-586Z, 2026-12-17T02-50-38-755Z, 2026-12-17T02-51-26-544Z, 2026-12-17T03-02-08-076Z, 2026-12-17T03-07-32-766Z, 2026-12-17T03-13-00-865Z, 2026-12-17T03-24-50-456Z, 2026-12-17T13-17-11-759Z, 2026-12-17T13-19-34-951Z, 2026-12-17T14-00-37-755Z, 2026-12-17T14-05-41-320Z, 2026-12-17T20-10-26-489Z, 2026-12-17T20-30-41-515Z, 2026-12-17T20-31-03-469Z, 2026-12-17T20-32-13-248Z, 2026-12-17T20-32-41-477Z, 2026-12-17T20-33-08-000Z, 2026-12-17T20-36-24-058Z, 2026-12-17T20-37-45-857Z, 2026-12-17T20-38-28-755Z, 2026-12-17T20-39-12-159Z
- first: 2026-12-17
- last: 2026-12-17
- source: forked-mutantsrising-runtime | path:D:\repos\Babylon-5\fallout-mods\forked-mutantsrising-runtime | profile:mutants-rising; d8b-chain-1 | path:D:\repos\Babylon-5\fallout-mods\_runs\f2-instances\forked-mutantsrising-runtime\d8b-chain-1 | profile:mutants-rising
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
- sessions: 2026-12-17T03-36-00-596Z, 2026-12-17T03-38-34-600Z, 2026-12-17T03-46-28-399Z, 2026-12-17T03-47-13-046Z, 2026-12-17T03-47-34-718Z, 2026-12-17T04-46-27-670Z, 2026-12-17T05-14-28-359Z
- first: 2026-12-17
- last: 2026-12-17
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
