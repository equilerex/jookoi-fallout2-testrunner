# Mutants Rising 0.0.3: map of the mod

Scope: where things are in the mod and how its numbers are built. Match the script ID or name in `assets/project-mutants-rising-scripts.tsv`.

Ask the user which engine they run (`fallout2.exe` with sfall or `fallout2-ce.exe`) before you judge any symptom. Nothing here was played.

## Folder layout

`<release>` is the folder with `fallout2.exe`. `<mod>` is `<release>/mods/mr`. Edit files in `<mod>`.

| Path | Holds |
|---|---|
| `<mod>/scripts/*.int` and `scripts.lst` | 1227 compiled scripts and the list. No `.ssl` source ships |
| `<mod>/text/english/dialog/<script name>.msg` | dialogue and examine text, one file per script |
| `<mod>/text/english/game/` | `gvar.msg`, `mvar.msg`, `quests.msg`, `map.msg`, `pipboy.msg`, `scrname.msg`, `pro_crit.msg`, `pro_item.msg` and the other game lists |
| `<mod>/text/english/cuts/` | subtitles of movies and slides (`MR_*.txt`, `NAR_*.TXT`) |
| `<mod>/data/` | `Vault13.gam` (GVARs), `quests.txt`, `holodisk.txt`, `party.txt`, `city.txt`, `MAPS.TXT`, `WORLDMAP.TXT`, `AI.TXT`, `genrep.txt`, `karmavar.txt`, `endgame.txt` |
| `<mod>/MAPS/` | `.map`, `.gam` (map variables), `.edg` |
| `<mod>/proto/` | `.pro` files in `critters/`, `items/`, `scenery/`, `walls/`, `misc/`, `tiles/` |
| `<mod>/art/`, `sound/`, `pcx/`, `premade/` | graphics, audio, letter pictures, character templates |
| `<release>/data/` | only `config/game#patch.cfg` and `worldmap.dat` |
| `<release>/mods/mods_order.txt` | one line, `mr` |

Trap: `fallout2.cfg` sets `master_patches=data` and `critter_patches=data`. `<release>/data` wins over `<mod>`. A file you put there hides the same file in `<mod>`. Do not use it for edits, except the two files that are already there. `<mod>/art/worldmap.dat` exists too.

The 1303 first lines of `scripts.lst` are the base game list. The mod added lines 1304 to 2526. Its own scripts all have a number above 1303. Base game scripts come from `master.dat`. 14 base game names have their own `.int` in `<mod>`.

## Find the script for a person, item or place

Columns of the TSV: `number`, `name`, `kind`, `description`, `maps`, `area`, `text_file`, `in_use`, `local_vars`, `origin`. `number` is the `scripts.lst` line, counted from 1.

Person:

```
rg -i -m 15 "garth" "<skill dir>/assets/project-mutants-rising-scripts.tsv"
```

The `description` is the comment of the `scripts.lst` line. It usually names the person or thing. Several rows can fit one person (a stage in a quest, a copy in another map). Compare `maps` and `in_use`.

If the description does not help, search the in-game names. `scrname.msg` gives the name a critter shows. Its id is the script number plus 100:

```
rg -i "garth" "<mod>/text/english/game/scrname.msg"
```

`{1526}{}{Head Knight Garth}` means script number 1426. Only critters use `scrname.msg`. Items and scenery take the name from their proto, in `pro_item.msg` or `pro_scen.msg`. Critter proto names are in `pro_crit.msg`, id is proto number times 100 (proto number is the PID minus 16777216).

Item or scenery:

```
rg -i -m 15 "^[0-9]+\t\w+\titem\t.*(door|safe|computer)" "<skill dir>/assets/project-mutants-rising-scripts.tsv"
```

`kind` `item` also covers scenery, doors and containers. The map record type is the same for both.

Place: use the area or the map file name.

```
rg -m 15 "\tCedar City\t" "<skill dir>/assets/project-mutants-rising-scripts.tsv"
rg -m 15 "CEDbase" "<skill dir>/assets/project-mutants-rising-scripts.tsv"
```

A map script has `kind` `map`. A spatial script (fires on tiles) has `spatial`. Rows with several kinds, like `critter+item`, are shared scripts.

Text of a script: the `text_file` column. It is empty when the file is in `master.dat` (base game names) or when the script has none. Dialogue ids are in the decompiled script as `message_str(<number>, id)` and `giq_option(.., <number>, id, ..)`. The first number is the `scripts.lst` line of the script.

Not seen by the TSV: scripts attached at run time with an explicit script number, critters made by other scripts, saved games. `in_use` `no` means no shipped map or prototype names the script. `obj_dude` shows `no` too, the engine uses it for the player.

Read what a script does with `python "<skill dir>/scripts/decompile.py" "<mod>/scripts/CEDC13.int" -o "<outdir>"`. The decompiled text uses numeric GVARs. Check its `.names.json` for name hints.

## Name prefixes per area

Pattern: prefix, one letter for the type, a number. `C` critter, `I` item or scenery, `M` map, `S` spatial. Example: `LVC2` is a Las Vegas critter, `LVM1` a Las Vegas map script. Case differs between files (`ELKOC1`, `elkoi20`). The `.msg` file name follows the case of the list line, Windows ignores case.

| Prefix | Area | Notes |
|---|---|---|
| `ELKO`, `PELK` | Elko, dead Elko | `PELK` is the destroyed town |
| `SHF` | Shufflestop | |
| `VLT` | Shelter (the Elko vault) | not Vault 22 |
| `DG`, `DGC`, `DGI` | Dayglow, Ackerman Ranch | |
| `WEND`, `WENDC`, `WENDI`, `WENDM`, `WENDS` | Wendover | `S` rows are spatial |
| `khansc`, `khansi`, `khansm`, `khanss` | Khans, Outpost, Armor Caravan, Fake Khans | `khansc` also on the Bakersfield outpost map |
| `V22` | Vault 22 | scripts are also placed on Khans maps (shared exits) |
| `sands`, `rs` | Red Sands | `rsfeld` forcefields, `rsemit` emitters |
| `MOR`, `morfld`, `moremit` | Radio Station, called Radiocity in texts | its GVARs use the group `RC` |
| `LV` | Las Vegas and the Vegas battle | `LVC` 116 critters, `LVI` items |
| `NCR` | NCR 15, Darwin Ranch, NCR Farm | |
| `CED` | Cedar City (Brotherhood base) | largest group, 173 scripts |
| `GROOM` | Groom Lake, Trapper Town, Area 51 | |
| `cafe`, `apes`, `farm`, `pit`, `spec` | special encounters | `farm` is the home base farm |
| `mrnd*` | random encounters | 21 `mrndc` scripts are on no shipped map |
| `z*`, `zi*`, `zc*` | shared scripts (vending, locks, radios, signs) | `zimrvend` vending machines |
| `gl*` | global scripts | see below |

`X`, `DJ`, `zzzzz`, `yyyy`, `xxxx` and `Test0` to `Test5` are test or debug scripts.

## Areas and their maps

`city.txt` has 50 areas, numbered from 0. `MAPS.TXT` has 153 maps, numbered from 0, no gaps. `map.msg` entry `1500 + area number` is the area name (used in `quests.txt`). Area names in the TSV `area` column come from `city.txt` entrances matched to `MAPS.TXT`.

| Area | Name | Maps |
|---|---|---|
| 0, 22 | Elko, ruined Elko | `ELKmain`, `ELKmike`, `ELKarroy`, `ELKdestr` |
| 1, 30 | Dayglow, Ackerman Ranch | `DAYtown`, `DAYdotso`, `DAYranch` |
| 2, 45 | Wendover, Norman Vault | `WENslave`, `WENdownt`, `WENairfi`, `WENvault` |
| 3 | Khans | `KHAentra`, `KHAbase`, `modbrah`, `modgard`, `KHAexcav`, `KHAarena` |
| 4 | Radio Station | `RADcity`, `RADtrain`, `RADbase`, `RADgraf` |
| 6 | Vault 22 | `V22surfa`, `V22lv1_3` |
| 8 | Red Sands | `SANlv0_2`, `SANlvl3` |
| 11 | Cedar City | `CEDentra`, `CEDmines`, `CEDcaves`, `CEDbase`, `CEDslums` |
| 12, 15, 46 | Darwin Ranch, NCR 15, NCR Farm | `NCRdarwi`, `NCRbattl`, `NCRdownt`, `NCRdiaz`, `NCRold`, `NCRvault`, `NCRroper` |
| 13, 18, 19 | Groom Lake, Trapper Town, Area 51 | `GROeast`, `GROwest`, `GROkrist`, `GROflats`, `GROtrapp`, `GROarea` |
| 14, 5, 7, 9 | Las Vegas, ruins, battleground, Junkjacker den | `VEGsign`, `VEGstrip`, `VEGindus`, `VEGcasin`, `VEGruins`, `VEGexpl`, `VEGjunkj` |
| 17, 20, 24, 25 | Armor Caravan, Outpost, Ambush Site, Fake Khans | `KHAarmor`, `KHAbaker`, `KHAambus`, `KHAfake` |
| 23 | Shelter | `ELKvault` |
| 48 | Shufflestop | `ELKshuff` |
| 31 to 43, 49 | special encounters (cafe, monster pit, home base, holy knights and others) | `SPEC*`, `HOME*`, `rnd*`, `SPECarch` |
| 26 to 29, 44, 47 | random encounter groups | `ENC*`, `bhrnd*`, shadow worlds |
| 10, 16, 21 | NCR, Enclave, car | base game maps, no mod scripts |

Base game maps named in the TSV `maps` column but not in the mod (such as `Newr4`) come from `master.dat`. The audit explains areas 45 and 46 on CE.

## Global variables (GVARs)

How the mod is built:

- `<mod>/data/Vault13.gam` lists the GVARs in order. The base game has 696, the mod has 1504 (numbers 0 to 1503). The mod added 696 to 1503.
- The number is the position in the file. Line 7 is number 0. Number = line minus 7. The comment `(N)` on each line is the same number, except for 102 to 129, where it is one too low (the base file has this quirk too). No mod script uses 101 to 129.
- `text/english/game/gvar.msg` repeats the names as `{number}{}{NAME}`. CE does not read it. Only people and tools use it.
- Names are `GVAR_<GROUP>_<WHAT>`. Quest and area groups: `ELKO`, `DG`, `WEND`, `KHANS`, `V22`, `RS`, `RC` (Radio Station), `LV`, `CED`, `GROOM`, `NCR15`, `A51`, `ENDGAME` (movie flags, 400 to 423 and 1400 to 1417). Many single-use names have no group, like `GVAR_BAXTER_STATUS` (934).
- 17 base game slots are renamed for the mod (47 to 56, 60, 61, 65 town reputation, 100, 214, 628, 633, 691, 692, 695). Their old meaning is gone.

Important groups:

| Numbers | Meaning |
|---|---|
| 0 | karma (`GVAR_PLAYER_REPUTATION`) |
| 1 to 3 | child killer, champion and berserker reputation |
| 37 to 45 | karma title, one set at a time from GVAR 0 |
| 47 to 66 | town reputation, renamed per mod town (below) |
| 628 | NCR 15 reputation (`GVAR_TOWN_REP_NCR15`) |
| 725 | Brotherhood rank at Cedar City (`GVAR_CED_RANK`) |
| 884, 904 to 907, 1070 to 1072 | wound and healing system, perks |
| 969 to 973 | Cassidy status and the times of her illness stages |
| 1244 | Cedar City reputation |
| 1128, 1349 | Las Vegas city state and attack timer |
| 1333 to 1503 | the last block, including 110 reserved names |

Town reputation names (set by scripts, in use): 47 Elko, 48 Wendover, 49 Dayglow, 52 Khans, 54 V22, 56 Groom City, 61 Las Vegas, 65 Shufflestop, 628 NCR 15, 1244 Cedar City. 53 Red Sands, 57 NCR and 60 are named but nothing uses them. Name `GVAR_TOWN_REP_NCR15` is on 60 and on 628. Scripts use 628.

Find a number and who touches it:

```
rg -n "GVAR_CED_RANK" "<mod>/data/Vault13.gam"
python "<skill dir>/scripts/decompile.py" "<mod>/scripts" -o "<outdir>"
rg -l "set_global_var\(725," "<outdir>"
rg -l "global_var\(725\)" "<outdir>"
```

The first line gives the line, subtract 7. Decompile the folder once, it holds 1227 scripts. The decompiled text has numbers only. Name check: the `.names.json` of each script.

Example, the NCR reputation (GVAR 628) is written by these scripts (also read by 40): `ncrc4`, `NCRC2`, `NCRC3`, `NCRC5` to `NCRC10`, `NCRC12`, `NCRC13`, `NCRC15`, `NCRC16`, `NCRC17`, `NCRC18`, `NCRC20` to `NCRC29`, `NCRC33`, `NCRI30`, `mrndc1`, `mrndc17`, `khansc3`, `khansc34`, `khansc35`, `LVC7`, `LVC20`, `LVC56`, `LVC57`, `LVC59`, `LVC121`. Patterns seen: `set_global_var(628, global_var(628) + 5)` or `- 15`. A value below 0 means the town dislikes the player.

Map variables (MVARs): per-map `.gam` files in `<mod>/MAPS/` and `mvar.msg`. In `mvar.msg` the id is `map index * 1000 + MVAR number`. Not read further for this map.

## Quests and Pip-Boy entries

- `data/quests.txt`: 156 lines `location, description, gvar, display_threshold, completed_threshold`. Location is a `map.msg` id (1500 plus area number). Description is an id in `text/english/game/quests.msg`. The entry shows when the GVAR reaches the display value and shows as done at the completed value.
- Groups and description id ranges (`quests.msg`): Elko 100, Shufflestop 150, Dayglow 200, Wendover 300, NCR 15 400, Las Vegas 500, Khans 600, Vault 22 700, Groom Lake 800, Red Sands 900, Cedar City 1200, Shelter 2400. Leave a gap between groups, the file says so.
- Find the GVAR of a quest with `rg -n "Sick Jonas" "<mod>/data/quests.txt"`. Match the number to the name in `Vault13.gam`. Quest GVARs are named in the area group, for example 696 `GVAR_ELKO_SICK_JONAS_QUEST`.
- Holodisks: `data/holodisk.txt`, 21 lines `gvar, title id, text start id`. Titles and text are in `pipboy.msg` (titles from 400, texts from 1000 in steps of 1000).
- `genrep.txt` and `karmavar.txt` hold the karma title thresholds of the character screen. Not read further.

## Party members

`data/party.txt` has 27 sections (0 to 26). Named ones: 1 Doc Camden, 11 Smith, 13 Baxter, 17 Paladin Edwards, 19 Dogmeat, 26 Paco. Sections 8 (Father Malkin) and 9 (Elvin) say "not implemented". The others say UNUSED. A section sets AI options and level-up protos for one critter PID.

A critter joins by calling `party_add(self_obj)` in its script. 20 scripts do it: `WENDC30` (Doc Camden), `LVC10` (Smith), `LVC4` (Paco), `LVC25` (Elvin), `CEDC7` (Edwards), `CEDC8`, `elkoc1`, `dgc20`, `GROOMC2`, `GROOMC4`, `MORC1`, `MORC14`, `MORC14m`, `NCRC5`, `NCRC9`, `LVC17b`, `shfc1`, `wendc10`, `wendc11`, `wendc37`. CE `partyMemberAdd` does not look at `party.txt`. It only limits the party to the number of sections plus 20. Which section belongs to which script was not joined.

## Global scripts

Run on both engines from `scripts\gl*.int`. They are not in `scripts.lst`. Hook numbers and engine status are in the audit.

| Script | Does |
|---|---|
| `gl_mutantsrising` | swaps the world map picture `WRLDMP03.FRM` by GVAR 1290 on map enter and exit |
| `gl_encounter` | on the world map starts forced encounters: Baxter (GVAR 934), the Vegas battle (1128, timer 1349), the Cafe of Fulfilled Dreams (617) |
| `glmovies` | steps GVAR 969 when game time passes GVAR 970 to 973 and plays a movie each step (`GVAR_CASSIDY_STATUS`) |
| `gl_morrowbomb` | Radio Station bomb countdown from GVAR 830, shows the time left |
| `gl_fo_farm` | farming at the home base maps 98 to 101: shovel click, fruit growth |
| `gl_opendoors`, `glaimwep`, `glkeys` | helpers: party passes doors (`gl_opendoors`), forced aimed shots for weapons 399 and 679 (`glaimwep`), closes the Elko letter window on Esc, GVAR 692 (`glkeys`) |
| `glperks` | adds the fake perks Low Blood Pressure and Wolverine when stats allow, applies them |
| `glhealit`, `glhmcrit`, `glhmdmg` | wound and healing system when GVAR 884 is 1: healing items (hook 8), critical flag (1), damage and bleeding count (5) |
| `glvrax` | damage rules for two critter PIDs (16777713 and 16777893, the second only when GVAR 744 is 10 and 1035 above 1) |
| `gl_mentats` | special use of item 53 (Mentats) while GVAR 802 is 1 |
| `gl_toothache` | the toothache quest effect on talking, GVAR 691 equals 2 |
| `gl_Tesla_Lance_Glow` | light around the player while item 590 or 591 is wielded |
| `gl_ammopa` | extra ammo use for item 591 (broken on CE, audit row 2) |
| `gl_weapon_reload` | reload AP costs (broken on CE, audit row 2) |

## Shared patterns in the mod's scripts

The scripts are generated from a common template. Expect the same shapes:

- Event procedures plus numbered `node` procedures for dialogue. `talk_p_proc` opens with `start_gdialog(<script number>, self_obj, ...)`. Texts are `message_str(<script number>, id)`.
- Karma change: a script writes GVAR 0, clears GVARs 37 to 45 and sets one of them by the thresholds 1000, 750, 500, 250 and so on down. The block is in 541 scripts. Copy it from a neighbour, do not write a new variant.
- Disliked check: `(global_var(1) > 0) or (global_var(0) < -100) or (global_var(628) < 0)` style conditions, with the town reputation of the area. Used to refuse service or help.
- Shop: a stock box. The script calls `move_obj_inven_to_obj(box, self_obj)` before `start_gdialog` and moves the stock back after `end_dialogue`. A procedure `barter` (36 scripts) calls `gdialog_mod_barter` with a percent and returns to a node. Example `ELKOC3` (Steve Corben, box script `ELKOI6`).
- Cedar City Brotherhood rank: procedures `update_bos_rank`, `is_dude_bos_initiated`, `is_bos_hostile_towards_dude` and `set_bos_hostile_towards_dude` are copied into 62 scripts (`CEDC`, `CEDI`) and `is_dude_bos_initiated` into 70. They read and write GVAR 725. Values 1 to 4 mean initiated, 4 and 5 mean hostile. Change the logic in all copies, or none.
- `checkPartyMembersNearDoor` (106 scripts) lets party members through doors. `transit_*` and `__transit_*` (83 scripts) are one NPC patrol library. `pick_success` and `pick_fail` (54 scripts) and `Lockpick_Door` with the other lock and trap procedures (35 scripts) look like the base game pickpocket and door code.
- Party join: `party_add(self_obj)` in the dialogue node, see above.

## Add a script, GVAR or text without moving numbers

Script:

1. Append `NAME.int      ; description        # local_vars=N` to `<mod>/scripts/scripts.lst`. Keep the basename at 13 characters or fewer. With a longer one CE does not start. The new number is the new last line. Preserve existing line positions.
2. Put `NAME.int` in `<mod>/scripts/`.
3. For dialogue, create `<mod>/text/english/dialog/NAME.msg`. Use the new line number as the first argument of `start_gdialog` and `message_str`.
4. For a critter name, add `{line+100}{}{Name}` to `scrname.msg`.
5. Attach it: set the script in the `.pro` of the critter or item, or on the object in the map. This skill has no tool for that, the user needs their map editor. Check the source with `scripts/check_ssl.py` first.
6. The TSV in this skill does not list the new script. Say so when you answer from it.

GVAR: the mod ships 168 names that no script uses, `GVAR_RESERVED_VAR0` to `VAR57` (633 to 690) and 110 `GVAR_MR_RESERVED_nnn` (1333 to 1503). Rename one in `Vault13.gam` and in `gvar.msg`. The number stays. If you need more, append lines at the end of `Vault13.gam`. Every line after `GAME_GLOBAL_VARS:` that is not empty and does not start with `//` is one variable, in order. A blank line with spaces or a Windows line end counts as a variable and moves everything after it. The file has no final newline, add one before you append. The default value is the number after `:=`.

Quest: add a line to `quests.txt`, its text to `quests.msg` inside the area's id range, and a GVAR as above. Holodisk: a line in `holodisk.txt` and texts in `pipboy.msg`.

Map or area: append at the end of `MAPS.TXT` (next index 153, no gaps) and `city.txt` (next area 50), add the name to `map.msg` as `1500 + area` and to the area text list.

Changing a saved game's variables is out of scope. Existing saves keep their old script and GVAR counts.
