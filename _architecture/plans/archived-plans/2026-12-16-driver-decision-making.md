# Driver decision-making: play toward goals like a player

Status: done.

Status: ready

Session 16-12-2026. Planning spike for `2026-12-16-in-game-test-runner.md` (Play like a player, Unexpected events). Source read: engine fork `test-agent` working tree (agent uncommitted), skill copies of `scanner.js` and `story.js`. Nothing built or run. Line numbers are from those files today. Owner answered the open questions on 2026-12-16. Companion to the main plan, which holds the deliverables.

## Conclusions

- The engine already enforces "like a player" for actions. Every `actions.h` action walks with the pathfinder, then runs a gate before the effect. Use, use item on, pick up, loot and skill need distance 1 or less (`_is_next_to`, actions.cc:1035). Talk needs distance under 9 and a clear line of fire (`_can_talk_to`, actions.cc:1933). With no path the walk fails (animation.cc:2530, 2265), the sequence ends, only the forced gate runs and shows "You cannot get there" (animation.cc:1725-1727). The effect never runs.
- So the agent needs no legality check of its own. It must only accept targets the player could know, and report the outcome, because actions return when queued, not when done.
- Walking has no tile-based function: `_dude_move` and `_dude_run` read the mouse (animation.cc:3173). A `walk` command must register the same move by tile.
- The graph knows which scripts read and set which globals and which maps place which scripts. It does not know where on a map, which procedure leads to which, or what a dialog option needs. Planning needs a map object index and a per-script procedure graph.
- One command protocol, three kinds of driver on top: rule driver from the graph, guided route from a developer or AI, and an AI driving directly. The rule driver has no LLM inside.

## Drive modes

All modes send the same agent commands and write the same run record, so any run replays as a script.
- **Auto:** the rule driver below plans from the graph. Deterministic.
- **Guided:** a developer or AI gives graph nodes in order (the main plan's route). The rule driver plays each step.
- **Direct:** an AI reads telemetry, `observe` and screenshots and sends commands itself, step by step. Interruption handlers can stay on or be off. A stuck auto run can hand over to direct mode instead of stopping.
- **Sweep:** try every seen object with every fitting verb. The engine refuses what is out of reach, the record shows what worked. This is the plain crawl of deliverable 4.

Two input levels, both legal because the gates sit in `actions.cc`:
- Semantic: `walk`, `act`. Calls the function a click ends in. Fast, stable.
- Interface: `mouse {x, y, button}` and `key`. Drives the real cursor modes (`GAME_MOUSE_MODE_*`, game_mouse.h:11-23: move, arrow, skill crosshairs), the action menu and the inventory. Needed for UI tests and for an AI driving by sight. "Use item on" by interface is several steps: open inventory, pick item, use, click target. Background mode already fakes the mouse position, so `mouse` sets that fake position.
- Highlights: CE has only the hover highlight of one item (`gGameMouseItemHighlightEnabled`, game_mouse.cc:301). No "show all" key found (unverified against sfall's). Instead `observe` gives each object's screen position (`tileToScreenXY`, tile.h:47), and a screenshot can be taken with outlines on (`objectEnableOutline`, used at animation.cc:1570).

## 1. World state the agent reports

New native `observe` command. Not eval: compiling a script per query is too slow for every step.
- Player: map (`mapGetCurrentMap`), elevation, tile, HP, AP, in combat (`isInCombat`), busy (`animationIsBusy(gDude)`, animation.cc:644), inventory, cursor mode.
- Objects on the player's elevation (`objectFindFirstAtElevation`, object.h:71): id, pid, type, name (`objectGetName`), tile, screen position, script name (`scriptGetScript`, `scriptsGetFileName`, scripts.h:341, 345), hidden, seen, dead, party member, team, locked (`objectIsLocked`, proto_instance.cc:2064), door open, container contents, distance, reachable.
- Seen = `OBJECT_SEEN`, set on objects near tiles the player has been close to (object.cc:3163-3208). `_can_see` (actions.cc:1588) only checks facing, do not use it.
- Exit grids: misc objects with `isExitGridProtoId` (proto.h:142) and their destination. Stepping on one sets the map transition (object.cc:1474-1501). Negative maps open the town or world map (map.cc:1398-1420).
- Spatial scripts: tile and radius (`Script.sp`, scripts.h:194-197).
- Dialog: speaker (`gGameDialogSpeaker`, game_dialog.cc:437), reply, options with message ids and `proc` (game_dialog.cc:141-150), the procedure the option runs (game_dialog.cc:2291). Send the procedure name too. Index to name: unverified, needs a small helper.
- World map: position (`wmGetPartyWorldPos`, worldmap.cc:6735), current area, walking, known areas (`wmAreaIsKnown`, worldmap.cc:6583).
- `act` accepts only targets on the player's map and elevation, not hidden, and seen or on screen.

## 2. Movement and interaction

- `_make_path` (animation.cc:1794) returns 0 with no path. Path buffer 800 steps (animation.h:12), search cap 10000 nodes (animation.cc:368). Long walks need waypoints.
- For the player, closed doors block a path unless `auto_open_doors` is on and the door is unlocked with no script (`canUseDoor` animation.cc:1752, `_obj_portal_is_walk_thru` object.cc:2139-2163). Locked doors always block. Using one fails with a message (proto_instance.cc:1823).
- Talk reaches 8 hexes through anything shots pass (`_combat_is_shot_blocked`, combat.cc:6169), maybe windows or fences. Same as a player's click.

Agent commands to add:
- `walk {tile, run}`: what `_dude_run` does (animation.cc:3240) without the mouse. In combat, cap by AP with `dudeMoveGetLandingTile` (animation.cc:3123).
- `act {verb, target, item, skill}` with answer `act-done {ok|refused, reason}` once the player is idle.
- Monitor events: forward every `displayMonitorAddMessage` (display_monitor.h:9). "You cannot get there" (misc msg 2000), lock and skill results arrive as the player reads them.
- `reach`: flood fill from the player with `_obj_blocking_at` (object.cc:2481). Closed unlocked doors pass and are listed, locked doors and walls stop, critters ignored. Per object and exit grid: reachable, doors on the way, or the locked door in the way. Also gives waypoints.
- `mouse {x, y, button}` as above.
- Map to map: walk onto an exit grid. Ladders and stairs: `act use` (actions.cc:1053). Elevators and car: unverified.
- World map, modal, keys work: town list buttons travel to a known town (worldmap.cc:3819-3833, 5057), `T` opens the town map (worldmap.cc:3774), keys 1 to n pick a known entrance (worldmap.cc:6820). Unknown places: add `worldmap-walk {x, y}` calling the static `wmPartyInitWalking` (worldmap.cc:4912). Random encounters (worldmap.cc:3906) interrupt.

## 3. The dependency graph

Today: nodes script, api, hook, header, message list/file/id, variable (globals only), quest, town, map. Edges: calls api, registers hook, includes, uses message, reads or sets a variable with value, procedure and offset (scanner.js:304-309, story.js:127), quest tracked by variable and in town, map has script (story.js:168), map in town (story.js:235). Script prop `attachment` (story.js:217-225).

Missing, in order of need:
- Map objects: pid, tile, elevation, script, type. `parseMapScripts` reads only script slots (story.js:54-87). Needs a full object reader (CE `map.cc` layout).
- Map links: exit grids with destination, ladders, stairs, town entrances.
- Procedure graph: the scanner skips core opcodes (scanner.js:275), so procedure calls are lost. Need per procedure: calls, entry point (`talk_p_proc`, `use_p_proc`, `use_obj_on_p_proc`, `use_skill_on_p_proc`, `pickup_p_proc`, `spatial_p_proc`, `map_enter_p_proc`, timed, damage), variables set, ends dialog, starts combat.
- Dialog options: message id, target procedure, IQ, guarding condition.
- Doors and containers (locks, contents), item and skill checks, local and map variables.

Result: an action index. Goal "global 100 >= 1" → setting procedures → entry point → verb, script, map. The driver finds the object by looking.

## 4. Rule driver

Loop: observe, classify (our result or interruption), push a handler goal if interrupted, pick the next action for the top goal, act, wait for `act-done`, screen change or timeout, record.

Goal stack, each goal with a budget: `reach-map`, `reach-object`, `talk-to`, `use`, `set-variable`, `have-item`, `open-door`, `survive-combat`, `leave-screen`. Expansion rules:
- `set-variable` → setters from the graph, current map first, fewest unknown conditions → `reach-map` + `reach-object` + verb.
- `reach-map` → exit toward it, else world map and entrance. No known link: exits not yet taken.
- `reach-object` → `reach`: reachable → act. Behind a locked door → `open-door` (key, lockpick, graph-known unlock). Not here → maps that place the script.
- Dialog: options scored by target procedure. Leads to the goal setter, then untried, then way out, last combat or lower reaction. Save before a goal dialog, a dead end loads and tries the next option.

Interruptions: combat → turn policy of the main plan. Uninvited dialog → dialog policy, else way out. Unplanned map change or encounter → re-plan from here. Refused action → mark target blocked for this goal, re-plan. Barter, loot, unknown screen → Escape. Death → load last save, count a retry.

Stuck: state key = map, elevation, tile area, goal, inventory hash, dialog procedure. Same key 5 times with nothing new = loop. Budget spent or no candidates: give up with a reason, e.g. "locked door 1234 on CEDbase, no key, lockpick failed 3 times". Then stop the route, `jump`, or hand over to direct mode.

Recorded per decision: goal stack, candidates with scores, choice, outcome, events, monitor messages. Screenshot on each interruption and give-up.

## 5. Changes to the main plan

- 1b gains `observe` (with screen positions), `reach`, `walk`, `act` with `act-done`, `mouse`, monitor events, dialog option procedures, world map state, `worldmap-walk`.
- New 1c, proof before driver work, by hand script on one map: `reach` says an NPC behind a locked door is unreachable, `act talk` on it is refused, a reachable NPC talks, the same NPC by `mouse` clicks, an exit grid changes map, world map reaches a known town.
- New 2c in `jookoi-fallout2-modder`: map objects, map links, procedure graph, dialog option targets.
- New 2d: AI control surface. Driver commands as a command line for direct mode, same run record.
- 4 splits: 4a walking goals (`map:`, `script:`) with interruptions and sweep. 4b `variable:` and `quest:` with dialog policy.
- Extra pass checks: a target in a locked room ends stuck with the door named. A route survives an attack and an uninvited dialog. A `map:` step uses exits only. An AI in direct mode finishes one route step.
- Order: 1, 1b, 1c, 2, 2b, 2c, 2d, 4a, 4b, 5, 8, then 3, 6, 7.

Risks: static guards are incomplete (scanner.js:335), so unknown means "try and look". Big maps hit path caps. Scripts that pull the player back can loop. Elevators, car, party members and timers not looked at.

## Owner calls (16-12-2026)

- Anything the game lets the player do is valid, including talking through windows. An action that should have been blocked is a finding: record it.
- Locked door: try anything, explosives and force included, without killing the character. Do not repeat the same attempt expecting a new result. Move to the next available action. Retry limit for skill rolls: 3.
- Save and reload are allowed, also to try other paths. Save before risky steps. Restore after death or an unrecoverable state (a whole town hostile may be played out to death first). Detect such states from scripts where possible.
- Stealing and fights are allowed, but not sought unless the goal or run asks. A run may ask, e.g. steal everything in a town to test the stealing scripts.
- Sweep must also work as "hammer one city or area": try every action on everything reachable, by walking there or by screen click. A character that does not move means no access.
- Give up a goal on the default budget (150 actions, 2 game hours, 5 real minutes, 5 re-plans). Do not overcomplicate intended repetition.
- AI control surface is a command line, not MCP. The AI works from telemetry and available actions, or else from a screenshot and click coordinates. The rule driver stays a plain script without AI.
- Later, not MVP: configuration to avoid some action types or to do things a certain way.
