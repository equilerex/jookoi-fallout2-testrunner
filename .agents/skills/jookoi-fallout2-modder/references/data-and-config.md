# Data and config

Use this reference to find the data, text, map, prototype, or config files behind a requested change. These formats often link through numeric indexes, so check connected files before editing.

## Find the files from the goal

| Goal | Start with | Check with it |
|---|---|---|
| Change an item, critter, scenery object, or wall | `proto/<type>/<type>.lst` and matching binary `.pro` | `pro_<type>.msg`, attached script ID, map instances |
| Add a global or map variable | `data/vault13.gam` or `maps/<map>.gam` | matching `GVAR_` or `MVAR_` definitions and scripts |
| Place or change map objects, exits, or spatial scripts | mapper-authored `.map` | object prototypes, script list, map metadata and `.gam` |
| Change a companion's level-up data or behavior | `party.txt`, `ai.txt`, and the companion's `.pro` | companion script and engine support |
| Change AI behavior | `ai.txt` packet referenced by the critter `.pro` | `party.txt` override, engine interpretation, critter script |
| Add a quest to the Pip-Boy | `quests.txt` and quest text files | game global variable, script that changes its value |
| Add a world-map location or travel route | `maps.txt`, `city.txt`, `worldmap.txt` | map index, city/area index, location text |
| Change runtime or engine settings | `fallout2.cfg`, `ddraw.ini`, `f2_res.ini`, or CE content config | exact engine, version, config source and current key support |

The requested feature may cross several rows. Trace every index and lookup before editing. A file with a familiar extension may be binary or may use a specialized parser.

## Choose the right config file

| File | Owner | Use it for |
|---|---|---|
| `fallout2.cfg` | Original engine and CE | Game paths, language, display, sound, preferences and saved options |
| `mapper2.cfg` | Mapper | Mapper settings |
| `ddraw.ini` | sfall | sfall settings, patches and script-facing config values |
| `f2_res.ini` | High-resolution patch | Resolution and scaling settings handled by that patch |
| `config/game.cfg` | CE | Content configuration read through CE's virtual filesystem |
| `config/game#patch.cfg` | CE | Selective mod overlay for supported content settings |

CE reads a compatibility subset of `ddraw.ini`; CE support does not make the entire sfall config portable. `f2_res.ini` keys also depend on the high-resolution patch version. Check the target engine and version before recommending a setting.

CE's content configuration is separate from the user's `fallout2.cfg`. Current CE source migrates selected legacy values into `config/game#patch.cfg`, then reads `config/game.cfg` followed by the patch file. The patch file overrides supported fields. It is read through the VFS after database initialization. Do not copy CE content keys into sfall INI files or assume old CE builds support current keys.

Keys added to CE in December 2026, in both upstream CE and the fork (not in older builds). CE copies the first four from the `ddraw.ini` name only when the game folder has no `config\game#patch.cfg` yet:

| `ddraw.ini` | CE file | Section and key | Default |
|---|---|---|---|
| `[Misc] DisableArroyoEvents` | `game.cfg` | `[misc] disable_arroyo_events` | 0 |
| `[Misc] DisableSpecialAreas` | `game.cfg` | `[worldmap] disable_special_areas` | 0 |
| `[Misc] WorldMapEncounterFix` | `game.cfg` | `[worldmap] encounter_fix` | 0 |
| `[Misc] WorldMapEncounterRate` | `game.cfg` | `[worldmap] encounter_rate` | 5 |
| none | `fallout2.cfg` | `[ui] movie_filter`: bilinear filtering when scaling fullscreen movies | 0 |
| none | `fallout2.cfg` | `[qol] melee_move_and_attack`: preview and click to walk up and attack with melee or unarmed | 1 |

- `encounter_fix=1` runs the encounter check once per `encounter_rate` travel updates instead of by elapsed time.
- `Elevators.ini`: `ButtonKeys` also works on custom elevator sections 24 to 49. `Image` is followed one step only. Letter shortcuts are case-insensitive, so `g` and `G` count as a duplicate.

### Shared INI syntax

Keep lines portable across the original engine and CE:

- Keep each line under **256 bytes**. The original parser uses a 256-byte buffer. Current CE uses a larger 2048-byte buffer.
- Put section headers on their own lines. Original source searches for `[` anywhere in a line. CE only accepts it at the first non-whitespace character.
- Use `;` for comments. Original source only recognizes semicolons. CE also recognizes `#` when the line has no semicolon.
- Avoid semicolons in values. The parser truncates at the first one.
- Avoid quotes and escape sequences. They are literal characters, not a way to preserve delimiters.
- Use one `key=value` per line. The first `=` separates key and value. Later definitions replace earlier definitions within the same config layer.

Defaults, file values, and command-line overrides may be layered differently by each engine. Original game config applies command-line values after the file. CE initializes sfall config before game config because sfall's `ConfigFile` can select the game config filename. Check the startup path and logs when a value appears ignored. Do not assume the same key lives in the same file on both engines.

## Load order and file overrides

When two sources contain the same virtual path, the higher-priority source wins. The current checked-in implementations differ:

| Runtime | Current source behavior |
|---|---|
| CE | `master_patches > critter_patches > mods > patchXXX.dat > ce.dat > f2_res.dat > critter.dat > master.dat` |
| Original engine | Registers base archives and patches through a prepend-based search path. Later `patchNNN.dat` archives override earlier ones. Other roots do not match CE's chain. |
| sfall on original engine | Patches the engine's archive loading and adds configured extra patch sources. The resulting order depends on current sfall code and configuration. Do not infer it from one INI key. |

The CE order is documented beside `gameDbInit` in current source. Original `xaddpath` prepends each path. Current sfall's `LoadOrder::init` applies its data-load patch unconditionally in the checked source, despite the old `DataLoadOrderPatch` condition being commented out. These are source observations, not promises for every released build.

If an override works in one installation but not another:

1. Identify the exact executable and mod setup.
2. Find every copy of the resource in loose folders and archives.
3. Check that the virtual paths and filename case match.
4. Change one test value, then verify the resource in each target engine.
5. Record the observed result with the engine version. Do not generalize one installation's order to all setups.

## Edit prototype data safely

`.pro` files are binary records. Use a Fallout prototype editor that preserves fields it does not expose. Do not edit bytes by hand based on a text dump.

The PID selects both object type and a one-based row in that type's `.lst`:

| Type | Directory | List | Name/description messages |
|---|---|---|---|
| Item | `proto/items/` | `items.lst` | `pro_item.msg` |
| Critter | `proto/critters/` | `critters.lst` | `pro_crit.msg` |
| Scenery | `proto/scenery/` | `scenery.lst` | `pro_scen.msg` |
| Wall | `proto/walls/` | `walls.lst` | `pro_wall.msg` |
| Tile | `proto/tiles/` | `tiles.lst` | `pro_tile.msg` |
| Misc | `proto/misc/` | `misc.lst` | `pro_misc.msg` |

The list row, not a filename generated from the PID, determines which file loads. The engine cuts each list entry at the first space, so filenames cannot contain spaces. Preserve list positions when adding content unless you have checked every dependent reference.

When adding an object, verify the full chain:

- PID type and list row.
- Binary `.pro` filename and object type.
- `pro_<type>.msg` name and description IDs.
- Script ID and the corresponding `scripts.lst` row, if the object runs a script.
- Any map object that references the PID.

## Preserve GAM variable indexes

`data/vault13.gam` defines game globals under `GAME_GLOBAL_VARS:`. `maps/<map>.gam` defines map globals under `MAP_GLOBAL_VARS:`. Scripts use numeric positions, not variable names. Reordering or deleting a row can make existing script code read or write a different variable.

Use these rules when editing:

- Append new variables when compatibility matters.
- Keep obsolete rows as unused placeholders instead of deleting them.
- Update the matching `GVAR_` or `MVAR_` definitions and every related script.
- Keep names and numeric comments for people and tools, but do not assume the engine reads them.
- Use explicit signed decimal initial values. Do not use hex or symbolic names in a value field.
- Keep comments at column 0 and use `//`. An indented comment may be counted as a variable.
- Avoid blank or malformed rows inside the section. A non-skipped row can shift every later index.
- Keep lines short. The original and CE implementations read GAM lines into fixed buffers.

The parser scans for the requested 16-character section prefix. For each following row, it skips only a line whose first character is newline and a `//` comment at column 0. It strips text at `;`, then reads a decimal integer after the first `=`. A row without `=` still counts and initializes to zero. `:=` examples work only because the parser finds the `=` after the colon.

The original `VAULT13.GAM` has a misleading comment run: two entries are both commented as 101, and comments for entries 102–129 are one lower than their actual positions. The engine uses row position, not these numeric comments. When checking a base-game GVAR number, count the rows and verify the corresponding definition rather than trusting that comment.

Game globals load from `vault13.gam`. Map globals load from the map's `.gam` when the map is clean. A saved map restores its serialized state instead. If a map variable seems to reset or shift, check whether the player is loading a saved map or a clean map before changing script logic.

**Section failure is easy to miss.** In both checked implementations, opening a `.gam` clears the current variable list before scanning for its requested section. If the file opens but the section is absent or misspelled, the loader reads no rows. A file-open failure returns before that clearing step. Check the exact section name and path when a clean map unexpectedly has no map variables.

## Treat MAP files as binary and stateful

`.map` is a mapper-authored binary file, not a text list. Use the mapper or a format-aware tool to change objects, exits, tiles, or spatial triggers. Current original and CE source accept MAP versions 19 and 20.

The game also saves map state separately. A clean `.map` describes the mapper's starting state. A saved `.SAV` map contains runtime changes such as moved items, open doors, object state, map variables, and script-local data. Saved maps carry a flag that changes how the engine initializes map variables and script state.

Do not replace a player's saved map to apply a mapper edit unless the user intends to reset that map. Test edits on a clean new game or an explicitly reset test save, and back up the target save before changing it.

If an exit or placed object points to the wrong destination, inspect the linked identifiers together:

- Destination map name and world-map row.
- Elevation and tile coordinates.
- Exit grid or mapper object in the `.map`.
- Any associated script or map-global variable.

Coordinates, object ordering, record sizes, and header fields are format-sensitive. Leave binary parsing to a validated tool rather than inventing offsets from documentation examples.

## Edit structured text data

Several game-data files look like INI text but use domain-specific sections and indexes. Identify the parser before editing. Preserve unknown keys and neighboring formatting unless source proves they are ignored.

| File | Use it for | Check the linked data |
|---|---|---|
| `ai.txt` | AI packet behavior such as combat choices, distance, fleeing, and drug use | Critter `.pro` AI packet ID and `party.txt` values |
| `party.txt` | Party member definitions, behavior settings, and level-up data | Critter PID, AI packet, companion script, custom message IDs |
| `quests.txt` | Quest display and state text | `quests.msg`, GVAR index/value, scripts that update it |
| `maps.txt` | Map names, indexes, flags, and travel metadata | Map files, entrances/exits, world-map config |
| `city.txt` | World-map areas and their display properties | `maps.txt`, town-map art, location text |
| `worldmap.txt` | World-map travel and encounter data | city/map indexes, map art, encounter tables |

Section numbers and positional fields can be indexes into other files. Do not insert or reorder rows until you have traced all consumers. Text displayed to the player may be stored in a separate `.msg` file rather than in the data table itself.

For AI changes, identify the packet ID stored in the critter prototype before editing `ai.txt`. For party members, check whether `party.txt` or runtime script code overrides the prototype packet. Follow the target engine's implementation. Syntax alone does not establish behavior, so test combat changes in game when the outcome matters.

For a quest, follow the state from the script's GVAR write to the matching row in `vault13.gam`, the state mapping in `quests.txt`, and the displayed text in `quests.msg`. The label alone does not change quest state. Never reuse an existing GVAR index based only on a matching name.

For a world-map location, follow its map row through city and world-map tables. Validate row numbering, map names, coordinates, and message IDs as one change. Do not copy a row from another engine or mod without checking the target build's table limits and parser.

## Match the check to the file

| Change | Available check |
|---|---|
| Dialogue `.msg` files and translations | Run `scripts/msg_lint.py` and `scripts/msg_compare.py` on the mod's `text/` root. Save Markdown reports with `--report-md`. |
| Script names, engine API and literal message bindings | Run `scripts/check_ssl.py` with target engine, `scripts.lst`, and the correct message directory. |
| Compiled script set plus one language | Run `scripts/validate_mod.py` for the whole-mod `.int` scan; it includes available `scripts.lst`, dialogue structure, and literal message references. |
| Prototype, map, GAM, AI, party, quest, or world-map data | No bundled validator checks all cross-file rules. Use the correct editor, inspect connected indexes, trace links manually, and test in each target engine. |

Reports are evidence for review, not proof that the game behaves correctly. If a check recovers from malformed input, treat findings after the recovery point as provisional. Fix the source, then rerun the full check and keep the clean report. The whole-mod script scan is not archive-aware: check missing message files or IDs against `master.dat` and `patch000.dat` before treating them as definite errors. Report which file types and relationships remain unchecked.

## Critter stat and skill ranges

Default engine clamps from `stat.cc` (`gStatDescriptions`). Values written via `set_critter_stat`, `set_pc_base_stat`, or `set_pc_extra_stat` are clamped to these limits unless a script raises the ceiling first with `set_pc_stat_max` / `set_npc_stat_max` / `set_stat_max` (or `set_skill_max` for skills).

| Stat / ID | Min | Max | Notes |
|---|---:|---:|---|
| SPECIAL (`0..6`: ST, PE, EN, CH, IN, AG, LK) | `1` | `10` | Base + extra clamped to `1..10` |
| `STAT_MAXIMUM_HIT_POINTS` (`7`) | `0` | `999` | Current HP (`35`) allows `0..2000` |
| `STAT_MAXIMUM_ACTION_POINTS` (`8`) | `1` | `99` | Requests above `99` clamp to `99` unless `set_pc_stat_max(8, N)` is called |
| `STAT_ARMOR_CLASS` (`9`) | `0` | `999` | - |
| `STAT_MELEE_DAMAGE` (`11`) | `0` | `500` | Unarmed damage (`10`) is `0..INT_MAX` |
| `STAT_CARRY_WEIGHT` (`12`) | `0` | `999` | Over-encumbrance blocks field and combat walking |
| `STAT_SEQUENCE` (`13`) | `0` | `60` | - |
| `STAT_HEALING_RATE` (`14`) | `0` | `30` | - |
| `STAT_CRITICAL_CHANCE` (`15`) | `0` | `100` | Better Criticals (`16`) is `-60..100` |
| `STAT_DAMAGE_THRESHOLD*` (`17..23`) | `0` | `100` | All damage types |
| `STAT_DAMAGE_RESISTANCE*` (`24..28`, `30`) | `0` | `90` | EMP (`29`) is `0..100` |
| `STAT_RADIATION_RESISTANCE` (`31`), `STAT_POISON_RESISTANCE` (`32`) | `0` | `95` | - |
| `STAT_AGE` (`33`), `STAT_GENDER` (`34`) | `16` / `0` | `101` / `1` | - |
| `STAT_CURRENT_POISON_LEVEL` (`36`), `STAT_CURRENT_RADIATION_LEVEL` (`37`) | `0` | `2000` | - |
| `PC_STAT_LEVEL` | `1` | `99` | - |
| Skills (`0..17`) | `0` | `300` | Default ceiling `300`, overridable with `set_skill_max` |

## Common failures

| Symptom | Likely cause | Next check |
|---|---|---|
| Wrong item's name, image, or behavior | PID points at a different list row, or the wrong type list was edited | Check PID type, type `.lst`, binary `.pro`, and `pro_<type>.msg` |
| Existing scripts start using another variable | A GAM row was inserted, removed, or reordered | Compare the entire ordered table with GVAR/MVAR definitions and script references |
| Change appears on CE but not sfall | CE-only content config or different resource precedence | Check engine, version, config owner, and duplicate resource files |
| Map edit is missing after returning | A saved map restored old serialized state | Test with a clean map or reset test save |
| Quest label changed but quest status did not | Display mapping changed without the script's GVAR state change | Trace script write, GAM index, `quests.txt`, and `quests.msg` |
| Companion behavior ignores `ai.txt` edit | Prototype packet ID or `party.txt` override selects another packet/value | Trace the loaded critter PID and party configuration |
| New content loads on one engine only | List index, load-order source, path case, or engine-specific parser differs | Compare connected list rows and test resource resolution on both engines |

## Source checks

- Config parsing: original `fallout2-re/src/game/config.c`; CE `fallout2-ce/src/config.cc`.
- Config startup and overrides: original `fallout2-re/src/game/gconfig.c`; CE `fallout2-ce/src/game_config.cc`, `sfall_config.cc`, and `content_config.cc`.
- Resource order: original `fallout2-re/src/game/game.c` and `src/plib/xfile/xfile.c`; CE `fallout2-ce/src/game.cc`; sfall `sfall/sfall/Modules/LoadOrder.cpp`.
- Prototype lookup: original `fallout2-re/src/game/proto.c`; CE `fallout2-ce/src/proto.cc`.
- Script-list parsing: original `fallout2-re/src/game/scripts.c`; CE `fallout2-ce/src/scripts.cc`.
- GAM and map initialization: original `fallout2-re/src/game/game.c` and `map.c`; CE `fallout2-ce/src/game.cc` and `map.cc`.

These are source observations for the checked-out versions. They are not runtime tests and may differ in other releases or total conversions.
