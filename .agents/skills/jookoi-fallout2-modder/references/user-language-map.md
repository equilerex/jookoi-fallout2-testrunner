# User language map

For a symptom, keep more than one plausible cause open until a check distinguishes them. For a requested outcome, trace the dependent artifacts instead of editing only the file the user happened to mention. Ask which engine (CE or sfall) when the answer changes engine-specific implementation; otherwise inspect the project or give the portable path.

## Talking

| What the person says | Concept | Where it lives |
|---|---|---|
| "when I talk to him nothing happens" | `talk_p_proc` missing or never reached, no script on the critter, script not in `scripts.lst` | critter script, `.pro` script id, `scripts.lst` |
| "clicking on him does nothing, no dialogue window" | script stops at run time. On CE an unimplemented opcode in a helper procedure does this | critter script, debug log |
| "he should say something else" | reply text changes, the id stays | `.msg` line with the reply id |
| "add a new question I can ask" | new option and a node | `giq_option` in a node, new `.msg` lines |
| "only smart characters get this option" | IQ gate | first argument of `giq_option` |
| "the text just says Error" | message id missing in the message list. `message_str` returns "Error" | `.msg` file of the script |
| "he says different things to men and women" | stat check on the player | node, `get_critter_stat` |
| "he should react to my karma or reputation" | read a GVAR | `global_var` in a node |
| "make him talk when I walk up" | start dialogue from proximity | `critter_p_proc` or spatial script, `dialogue_system_enter` |
| "a message above his head" | float message | `float_msg`, `.msg` line |
| "a line in the message log" | display message | `display_msg` |
| "he should give me an item for the quest" | create and add object | `create_object_sid`, `add_obj_to_inven` |

## Trading

| What the person says | Concept | Where it lives |
|---|---|---|
| "I want him to sell things" | barter node plus a store box | `gdialog_mod_barter`, container `.pro`, critter script |
| "the shop should restock" | restock on a timer | store box script, `map_enter_p_proc`, `game_time` |
| "he should only sell these items" | store box content | container objects on the map |
| "prices are too high" | barter modifier or price hook | `gdialog_mod_barter(percent)`, `HOOK_BARTERPRICE` |
| "bottle caps disappear from the dialogue after barter" | engine or sfall display bug in an old version | check engine version first |

## Fighting

| What the person says | Concept | Where it lives |
|---|---|---|
| "I want the guard to attack if I steal" | critter script runs `pickup_p_proc` when the player is caught stealing | critter script, `attack_setup` |
| "change the chance to steal" | steal check hook, `HOOK_STEAL` (CE: yes) | global script |
| "attack me when I enter the room" | spatial script or `critter_p_proc` | spatial script, `attack_setup` |
| "make him an enemy" | team number and AI packet | `.pro`, map object, `critter_add_trait` |
| "he runs away when hurt" | AI packet value | `ai.txt`, critter `.pro` |
| "something happens when he is shot" | `damage_p_proc` | critter script |
| "something when he dies" | `destroy_p_proc`, or `HOOK_ONDEATH` | critter script, global script |
| "change to-hit chance" | `HOOK_TOHIT` | global script |

## Items

| What the person says | Concept | Where it lives |
|---|---|---|
| "something happens when I use this item" | `use_p_proc` | item script, item `.pro` script id |
| "use the key on the door" | `use_obj_on_p_proc` of the door | scenery script |
| "effect when I equip it" | `HOOK_INVENWIELD` | global script |
| "message when I pick it up" | `pickup_p_proc`. It also fires on stealing and looting | item script |
| "add or remove an item from the player" | inventory change | `add_obj_to_inven`, `rm_obj_from_inven` |
| "make a new weapon or armor" | new prototype plus name text | `.pro`, `pro_item.msg`, `.lst` |
| "describe the item differently" | `description_p_proc` with `script_overrides` | item script |
| "I put a script on the item but nothing runs" | item `.pro` has no script id | `.pro`, `scripts.lst` |

## Doors and containers

| What the person says | Concept | Where it lives |
|---|---|---|
| "lock or unlock this door" | lock state | `obj_lock`, `obj_unlock` |
| "door needs a key" | `use_p_proc` with carrying check | scenery script |
| "container with random loot" | container filled on map entry | `map_enter_p_proc`, `add_mult_objs_to_inven` |
| "trap on a chest" | `use_p_proc` or `use_skill_on_p_proc` | scenery script |
| "lockpick should do something else" | `use_skill_on_p_proc` plus `script_overrides` | scenery script |

## Quests

| What the person says | Concept | Where it lives |
|---|---|---|
| "add a quest to the Pip-Boy" | quest entry driven by a GVAR | `quests.txt`, `quests.msg`, `vault13.gam` |
| "quest should show as done" | GVAR reaches the done value in `quests.txt` | `set_global_var` in a node |
| "remember something for this NPC" | LVAR | `local_var`, `scripts.lst` |
| "remember something for this map" | MVAR | `map_var`, map `.gam` |
| "remember something for the whole game" | GVAR, or sfall global when no `.gam` edit is wanted | `global_var`, `set_sfall_global` |
| "giving XP or caps as a reward" | reward call in a node | `give_exp_points` |
| "a weird video plays when I set a variable" | GVAR index points at another entry | `vault13.gam` order, header |
| "variables are off after I added one" | `.gam` index is the line order | `vault13.gam`, `global.h` |

## Maps and travel

| What the person says | Concept | Where it lives |
|---|---|---|
| "I want a new location on the world map" | world map entry plus map entry | `city.txt`, `maps.txt`, `worldmap.txt` |
| "this door leads to another map" | exit grid | mapper, `.map` |
| "start the game on my map" | start map setting | sfall `StartingMap` in `ddraw.ini`, CE `[start] map` in `config\game.cfg` |
| "something happens when I enter the map" | `map_enter_p_proc` | map script |
| "only the first time I come here" | `map_first_run` macro | map script |
| "when I step on this spot" | spatial script | mapper, `.map` |
| "random encounter should do X" | `HOOK_ENCOUNTER` (CE: yes) | global script |
| "car fuel" | `car_gas_amount` reads the fuel, vanilla `metarule(METARULE_GIVE_CAR_GAS, amount)` changes it | any script |
| "change how the car travels" | `HOOK_CARTRAVEL` (CE: no) | not available on CE |
| "map script stopped running" | map procedure is not called, check name and script id | map script, `scripts.lst` |

## Party members

| What the person says | Concept | Where it lives |
|---|---|---|
| "he should join my party" | add to party | `party_add(self_obj)` in a node, `party.txt` |
| "join at game start" | call the join procedure from `map_enter_p_proc` | critter script |
| "remove him from the party" | `party_remove` | critter script |
| "companion forgets levels" | proto save state | `.pro`, sfall option |
| "control party member" | sfall option, not a script call | `ddraw.ini` [unverified on CE] |
| "intermittent: follow works then stops" | `critter_p_proc` heartbeat code | critter script |

## Time

| What the person says | Concept | Where it lives |
|---|---|---|
| "do something after 10 seconds, 3 days" | timer event or `game_time` compare | `add_timer_event`, `timed_event_p_proc` |
| "only at night" | hour check | `game_time_hour` |
| "check every few seconds" | `critter_p_proc` or global script repeat | `set_global_script_repeat` |
| "crash after resting 2+ hours" | rest hook script fault | `HOOK_RESTTIMER` handler |

## Interface

| What the person says | Concept | Where it lives |
|---|---|---|
| "pop-up message box" | `message_box` metarule | global script |
| "hide the interface" | `intface_hide` is sfall only (CE: no) | not available on CE |
| "a hotkey that does X" | `HOOK_KEYPRESS` | global script |
| "the hotkey does nothing in this sfall" | version or setting | `ddraw.ini` |
| "add a perk" | fake perk or `Perks.ini` | `set_fake_perk`, `Perks.ini` |
| "fake perk does nothing" | a fake perk only shows, it needs code | global script |
| "buttons or windows on screen" | window functions, crash risk | `create_win` |

## Mod does not work

| What the person says | Concept | Where it lives |
|---|---|---|
| "my script is in the mapper list but does nothing" | script not in the folder of `scripts.lst`, or the list line does not match the header | `scripts.lst`, `scripts.h` |
| "my last script overwrites the one before in the list" | known mapper list fault | `scripts.lst` |
| "works in sfall but not on CE" | engine difference | API index `ce` column |
| "Undefined opcode" in the log | function not registered on CE | `ce: no` in the index |
| "I changed the file and nothing changed" | wrong folder or an archive wins | mod folder, `.dat` load order |
| "my ddraw.ini setting is ignored on CE" | CE copies some keys once into its own config | `fallout2.cfg`, `config\game.cfg` |
| "the script compiles but a procedure is missing" | stripped procedure, or one named by a string | compiler `-O` |
| "decompiled script behaves differently" | lost short-circuit flag | `-s`, flag class |
| "compiler says Expecting ;" | syntax, often a missing `;` or a call before the declaration | `.ssl` |
| "undefined symbol" | missing include, declaration or typo | `.ssl` headers |
| "Required constant" in a switch | case value must be a constant. A define of `(91)`, `case (91):` and `case (80+11):` all compile, so parentheses are not the cause | `.ssl` |
| "game freezes at random with this mod" | updated sfall DLL, or a mod hook | engine version |
| "Mutants Rising crashes or a feature is missing" | mod depends on sfall or CE feature | mod audit |
| "which one should I use, CE or sfall" | engine choice | |
| "how do I set up the tools" | tools and paths | |

## Triage: symptom to first checks

| Symptom | Check in this order |
|---|---|
| Crashes when (action) | 1 Debug log with `[debug] mode=log` in `fallout2.cfg` on CE. 2 Which script ran last. 3 Function in the index with `ce: yes`. 4 Same save on the other engine. 5
| "Error" text in dialogue | 1 Message id exists in the list. 2 `NAME` constant matches the `.msg` file. 3 `.msg` file saved in the right folder and encoding. |
| Nothing happens | 1 Script id on the object (`.pro` or `.map`). 2 Line in `scripts.lst` is at the id. 3 `.int` in `scripts\` of the mod folder. 4 Event procedure name spelled exactly. 5 `script_overrides` missing when the default still runs. |
| Works in sfall but not on CE | 1 Each function against the `ce` column. 2 `init_hook` and other `no` or `stub` rows. 3 Hook order with two scripts on one hook. 4 `ddraw.ini` key not migrated. |
| Dialogue ends or skips | 1 Node procedure declared before use. 2 `end_dialogue` or `gsay_end` placement. 3 Option targets exist. |
| Variable has wrong value | 1 Which kind (LVAR, MVAR, GVAR, sfall global). 2 `local_vars` count in `scripts.lst`. 3 `.gam` index. 4 sfall global key length is 8. |
| Compiles but behaves odd | 1 Compile flags. 2 Stripped procedures. 3 `and`/`or` with a null object on the left. |
| Item or door has no effect | 1 Script id on the prototype. 2 Event procedure matches the action. 3 `script_overrides`. |

## Pairs that people mix up

| Pair | The difference |
|---|---|
| script and `.int` | `.ssl` is the text you edit, `.int` is what the game loads. The game never reads `.ssl` |
| script and prototype | The `.pro` says which script id an object kind gets. The script does the logic |
| prototype and object | `.pro` is the kind of thing (PID). An object is one placed copy with its own state |
| script id and SID | Script id is the `scripts.lst` line. SID is a live instance |
| LVAR, MVAR, GVAR | Per script instance, per map, whole game. Map scripts have no LVARs |
| GVAR and sfall global | GVAR index in `vault13.gam`. sfall global is a name set from scripts |
| global script and map script | Global script runs everywhere with no object. Map script belongs to one map |
| event procedure and hook procedure | The engine calls the first by fixed name. The second must be registered |
| function and macro | Macro expands from a header. A macro may not exist without that header |
| CE and sfall | CE is a new executable with most sfall features. sfall extends the original one. Not the same API |
| `display_msg` and `float_msg` | Message log against text above a critter |
| vanilla and sfall function | Vanilla works anywhere. Check sfall functions per engine |
