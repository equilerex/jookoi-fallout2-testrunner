# Game interaction, mapped to the engine

Companion to `gameinteraction.md` (player view). Paths are in `jookoi-fallout2-ce-forked/src/`. Read from source 2026-12-16, not tried in game.

## How the agent acts

**Drive the real cursor.** The agent already replaces the mouse device (`mouseDeviceGetData`, `dinput.cc`), with a position and button state the driver sets (`mouse`, `click`). The engine's own pipeline does the rest: `_mouse_simulate_input` → `_gmouse_handle_event`. Every screen works unchanged: map, menus, inventory drag, loot, barter, world map.

The driver still thinks in objects. `talk <critter>` runs inside the agent as:

1. Scroll the view to the target (`_tile_scroll_to`).
2. Set cursor mode (`gameMouseSetMode`, or key `m`).
3. Move the cursor onto it (`objectGetRect`).
4. Check `gameMouseGetObjectUnderCursor` returns the target. If not, try another point, else report "covered".
5. Left button down, then up, over separate frames.
6. Watch the success and refusal signals.

Calling `actionTalk` and friends directly skips checks a player cannot skip. Owner call 2026-12-16: engine functions only **read**, the cursor and keys **act**.

Limits: windowed mode only (fullscreen uses relative mouse movement). Real keys are dropped, so held Shift or Ctrl needs a synthetic key.

## Message window: the main feedback feed

Owner call 2026-12-16: the driver reads it all the time and decides the next step from it.

- Source: `displayMonitorAddMessage` (`display_monitor.cc`). The agent sends every line as `{"type":"monitor"}` (built, not tried in game).
- Each action opens a slice of the feed. Lines that arrive before the action ends belong to it: success, refusal, skill result, damage, XP, quest note.
- A refusal line ends the action at once. Pick something else, do not wait, do not repeat unchanged.
- Lines with no action open (someone else's doing: combat, scripts, warnings) can raise an interrupt.
- Match known lines against the game's `.msg` files, not hard-coded English. Unknown lines are kept in the run record.
- Not enough alone: a blocked walk prints nothing. Also watch screen, player tile, dialog, floating text over heads (`float`, from `textObjectAdd`) and pop-up boxes (`popup`). Owner call 2026-12-16: shouts and dialog text are context for decisions too.

## World actions

| Player does | Input | Engine | Success | Refusal |
|---|---|---|---|---|
| Walk | move cursor mode, click hex | `_dude_move` | player tile changes | no path: silent, hex shows X (`_make_path` = 0) |
| Run | click same hex twice, or Shift+click | `_dude_run` | same | same |
| Talk | arrow, click critter (out of combat) | `actionTalk` | dialog screen | message line "You cannot get there" |
| Open, use, climb | arrow, click scenery | `_action_use_an_object` | object state or map changes | message line (unverified) |
| Pick up | arrow, click item | `actionPickUp` | item in inventory | message line (unverified) |
| Loot body | arrow, click it | `actionLootCritter` | loot screen | message line (unverified) |
| Look | arrow. Hover 250ms, or click a wall or plain scenery | hover is `objectLookAt` (`look_at_p_proc`). Click is `objectExamine` (`description_p_proc`) | message line | none |
| Verb menu | arrow, hold button, drag up or down (10 px per entry), release | `_gmouse_handle_event` | chosen action runs | entry not offered |
| Use skill | key `1` sneak, `2` lockpick, `3` steal, `4` traps, `5` first aid, `6` doctor, `7` science, `8` repair, then click target | `actionUseSkill` | message line or screen | cursor stays in skill mode |
| Use item on | verb menu, backpack entry, click item | `inventoryOpenUseItemOn` | message line | message line (unverified) |
| Use hand item on | click weapon box, then target | `_action_use_an_item_on_object` | message line | same |
| Push | verb menu, push entry | `actionPush` | critter moves | entry not offered |
| Leave map | walk onto exit grid | map transition | map name changes | as walk |

## Keys (`gameHandleKey`, `game.cc`)

- `m` cycle cursor, `b` swap hands, `n` cycle weapon mode
- `a` start combat, `Space` end turn, `Enter` try to end combat
- `i` inventory, `s` skilldex, `c` character, `p` Pip-Boy, `z` rest
- `F6` quick save, `F7` quick load, `Home` centre on player, arrows scroll

## Screens

| Screen | Inputs | Read for state |
|---|---|---|
| Dialog | keys `1`-`9` pick, `b` barter. Ends by picking a farewell option | reply and options (agent sends them) |
| Inventory | drag with mouse, `Esc` or `i` closes | hands, armor, items |
| Loot | `a` take all, arrows switch container, `Esc` closes | both item lists |
| Barter | drag, `m` offer, `t` back to talk | both tables, value |
| World map | click destination, arrows scroll | position, known areas |
| Combat | cursor cycles move → arrow → crosshair. Click target attacks (`_combat_attack_this`) | AP, HP, hands, ammo, hostiles, to-hit (`_combat_to_hit`) |

Combat facts: turn ends on `Space` or when AP and free move are 0 (`_combat_input`). Hovering a hex shows the AP cost, `X` means not enough or no path. Opening inventory in combat costs AP.

## Differences from `gameinteraction.md`

- No `R` reload key in `gameHandleKey`. Reload through the weapon box mode (`n` or right-click on it).
- Run is the same hex clicked twice, the Shift modifier, or the "always run" setting.
- Combat crosshair is skipped in the cycle when the active hand holds a non-weapon.

## Map view the agent reports (`observe`)

Player tile, elevation, HP, AP, hands, ammo, cursor mode. Per object nearby (critter, door, container, item, exit grid): id and tile, name, distance, reachable, on screen position, offered verbs (same rules as the verb menu).
