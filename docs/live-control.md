# Fast live control reference

All commands use the runner's CE test-agent session. Read `USAGE.md` for complete CLI behavior and `.agents/skills/jookoi-fallout2-reproduce-issues/SKILL.md` for scenario workflow.

For higher-level route authoring, planner selection, and the limits of automatic recovery, see `SPEC-GUIDE.md` and `.agents/skills/jookoi-fallout2-e2e-test-planning/SKILL.md`.

## Session loop

```powershell
node tools/f2.ts start --profile vanilla --session quick-demo --speed 1000 --map desert1.map
node tools/f2.ts observe --session quick-demo
node tools/f2.ts status --session quick-demo
```

`vanilla` starts in an isolated profile instance. `1000` is maximum speed. Use the same `--session` on every command. Stop disposable sessions with `node tools/f2.ts stop --session quick-demo`.

## Movement and interaction

- `observe` provides nearby objects, screen coordinates, player tile, cursor and combat state. The shared fight driver uses available attacks/movement, then presses Space to yield when actions are exhausted; it repeats on the next player turn until combat ends or a no-progress stall is confirmed.
- The world map is for physical travel, not teleportation. Click a location marker to travel there; after arrival, click the small green triangle at its marker to enter the local map. `goto --map ...` is a test teleport and only works from a field map. Confirm `observe` reports the intended local map before proceeding.
- Cursor `0` walks; cursor `1` is pointer; cursor `2` attacks in combat. Press `m` or right-click to cycle modes.
- `click X Y` uses an observed screen point. Double-click a destination hex to run.
- `center TILE` recenters the camera; `toward TILE` finds an on-screen step toward a distant target.
- A pointer click on a talkable critter starts dialogue. Avoid `crawl` with `talk` for short action demos; choose a purposeful option with `key 1`–`key 9` or end the test.
- A map transition is confirmed by observing the destination after walking onto its exit.

## Skilldex

Bring the target on screen first. Press `s`, choose a skill, then click the target. Spec step `skill` does this. By hand, `key <code>` picks the button on any screen size (digit keys do nothing):

| Skill | Key code |
|---|---:|
| Sneak | 501 |
| Lockpick | 502 |
| Steal | 503 |
| Traps | 504 |
| First Aid | 505 |
| Doctor | 506 |
| Science | 507 |
| Repair | 508 |

Keys are context-sensitive. Close dialogue and other modal screens first. Verify targeted skill results instead of treating a selected button as success.

## Inventory and hands

- `key i` opens inventory; `key i` or `key esc` closes it.
- Screenshot before dragging: `node tools/f2.ts screenshot inventory.png --session quick-demo`.
- Use `drag X1 Y1 X2 Y2`. The left column is the backpack. Drag to ITEM1 (primary hand), ITEM2 (secondary hand), or the armor slot. At 1024x768, the supplied trial placed ITEM1 near `(455,435)` and ITEM2 near `(555,435)`; prefer the live screenshot coordinates.
- `key b` switches active hands once both are equipped. `key n` cycles attack/reload modes. This build has no `r` reload key; use the weapon's reload mode. Opening inventory in combat costs AP.
- Inventory grants do not auto-equip armor or extra weapons. Confirm `hand` and `ammo` with `observe`.

## Batch setup

`setup` only runs on the active test game and is recorded as patched. Apply it on the field before combat. The exact JSON schema is in `USAGE.md`.

```powershell
# Gear and heal in one setup call; then equip extra items from inventory as needed.
node tools/f2.ts setup --json '{"heal":true,"items":[[12,1],[13,1],[120,1],[25,3],[26,3],[27,3],[3,1],[115,1],[235,1],[7,1],[30,2],[35,2],[36,2],[14,2],[37,2],[38,2],[40,5]],"script":["variable gun;","gun := create_object_sid(8,0,0,-1); if (gun != 0) then begin add_obj_to_inven(dude_obj,gun); wield_obj_critter(dude_obj,gun); end"]}' --session quick-demo
```

The curated IDs are in `tools/f2-vanilla-catalog.json`; query them with `node tools/f2-catalog.ts search rocket`.

To spawn a hostile, use an open test area, a clear observed tile, and `attack_setup`. The critter PID is `16777216 + prototype index`. Example for a Deathclaw Spawn at a nearby hex in direction 0, distance 6:

```powershell
node tools/f2.ts setup --json '{"heal":true,"script":["variable foe; variable tile;","tile := tile_num_in_direction(tile_num(dude_obj),0,6); if (tile >= 0) then begin foe := create_object_sid(16777301,tile,elevation(dude_obj),-1); if (foe != 0) then begin attack_setup(foe,dude_obj); end end"]}' --session quick-demo
```

Check `observe` after spawning. A PID creates a prototype instance; it does not restore a quest character's inventory, local state, relationships or party behavior. Hostility and friendliness are contextual; do not infer them from the name alone.

## Teleports and map lookup

`goto --map FILE.map [--tile N]` is patched test setup and proves nothing about normal reachability. Start with `desert1.map` for an open encounter area; inspect occupants and free space before spawning. For other destinations use `node tools/f2-catalog.ts list maps`. The full base-game map index lives in `MASTER.DAT/data/MAPS.TXT`; `MASTER.DAT/data/city.txt` supplies world-map entrance details. Do not unpack full archives for a normal lookup; consult only selected text or prototype members.

## Evidence

Run `observe` after each important change. For appearance, capture a screenshot. For session results, run `node tools/digest.ts <session-folder> --run <game-folder>` and read `digest.txt` first. Never claim a weapon is equipped, a fight succeeded or a map was reached from the command exit code alone.
