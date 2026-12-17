Fallout 2 operates as a two-layer point-and-click system where an agent navigates between local areas on a global map and interacts with objects via a context-sensitive cursor.
Think of the game loop as switching between a zoomed-out board game (travel) and a zoomed-in isometric grid (action and exploration).

1. The Two Map Layers

• World Map (Macro-Navigation): You view a large 2D map covered in fog of war, clicking a destination to move a small red triangle marker across squares while time passes.
• Random Encounters: Moving on the World Map triggers RNG checks that can force-load a temporary local map containing enemies, merchants, or special events.
• Local Maps (Micro-Navigation): Town and dungeon screens use an isometric perspective built on a hidden hexagonal grid where you control one character directly.
• Exit Grids: Stepping onto glowing red or green shaded floor tiles at the edges of a local map transitions the player to a connected local zone or back out to the World Map.

2. Cursor Modes & Interaction

The mouse is your primary controller, and right-clicking cycles the cursor between two main states:
• Movement Mode (Hexagon Cursor): Left-clicking an empty hex makes your character pathfind and walk there, while double-clicking makes them run.
• Command Mode (Arrow Cursor): Hovering over an NPC, door, or container highlights it; left-clicking performs the default action (talk, open, pick up), while holding left-click opens a drop-down menu of specific verbs (Look, Use, Use Skill, Use Item from Inventory).
• Active Hands (Bottom HUD): Clicking the two large item slots at the bottom center of the screen uses whatever weapon or tool is currently equipped in that hand.

3. The Core Gameplay Loop (Exploration to Combat)

• Real-Time Exploration: Out of combat, time flows continuously, allowing you to freely move, loot containers, and enter dialogue trees with NPCs to accept or complete quests.
• Turn-Based Combat Trigger: Getting spotted by a hostile enemy or manually initiating an attack freezes real-time flow and locks every entity onto the hexagonal grid.
• Action Points (AP): During your combat turn, every movement (1 AP per hex) and weapon attack (varies by weapon) drains a finite pool of Action Points until you click End Turn.
• Dialogue & Skill Checks: Interacting with NPCs opens a text window where your character's underlying math stats (Speech, Intelligence, Charisma) unlock or hide specific clickable response lines.
If you are building an AI agent or bot to play the game, I can break down:
How inventory management and item usage work mechanicallyThe exact keyboard hotkeys that bypass mouse-clickingHow combat targeting and V.A.T.S. (aimed shots) function


---

In Fallout 2 (https://www.google.com/search?kgmid=%2Fm%2F02rzm1&q=Fallout+2), combat is a strict resource-management loop where every physical action—walking, opening your backpack, reloading, and attacking—is paid for using a single currency called Action Points (AP). [1] (https://fallout.fandom.com/wiki/Action_Points)
Think of your character's turn as a budget (usually 5 to 10 AP, determined by your Agility stat). When your AP hits zero, your turn ends. [1] (https://www.youtube.com/watch?v=PJLBX0nbyNA), [2] (https://fallout.fandom.com/wiki/Action_Points)

1. The Inventory & Active Item Slots

To interact with weapons or healing items during a fight, an AI agent must manage two distinct storage layers:
• The Backpack (Deep Storage): Pressing I opens your full inventory. Opening this screen during combat costs 4 AP upfront (reduced to 2 AP with the Quick Pockets perk). Once open, you can freely rearrange items, equip armor, reload guns by dragging ammo onto them, and consume as many healing items (Stimpaks) as you want before closing the screen. [1] (https://www.youtube.com/watch?v=dRVSA4eNvK4&t=354), [2] (https://steamcommunity.com/app/38400/discussions/0/1519260397787461572/), [3] (https://fallouting.fandom.com/wiki/Combat_Tips_(Fallout_2))
• Item 1 & Item 2 (The "Hands"): On the inventory screen, there are two active equip boxes (Item 1 and Item 2). Anything placed here appears in the giant red-bordered box at the bottom center of your main HUD. [1] (https://www.nma-fallout.com/threads/switch-items-in-active-slots.163973/)
• Free Weapon Swapping: Clicking the small red button next to the active item box (or pressing B) swaps between Item 1 and Item 2 for 0 AP. A smart player or AI always keeps two weapons equipped (or a gun and a stack of Stimpaks) so they never have to pay the 4 AP backpack tax mid-fight. [1] (https://www.reddit.com/r/classicfallout/comments/3v6wt6/a_beginners_guide_to_the_mechanics_of_fallout_1/), [2] (https://www.nma-fallout.com/threads/switch-items-in-active-slots.163973/), [3] (https://steamcommunity.com/app/38400/discussions/0/1519260397787461572/)

2. Weapon Modes & Aimed Shots

Right-clicking the large active weapon box on the bottom HUD (or pressing N) cycles through the weapon's attack modes, changing its AP cost and behavior: [1] (https://fallout.fandom.com/wiki/Aimed_Shot), [2] (https://steamcommunity.com/app/38400/discussions/0/1519260397787461572/)
• Standard Attack: Left-clicking an enemy executes a basic center-mass strike or single gunshot. Hovering the crosshair over an enemy displays a percentage (up to 95%) representing your exact hit probability.
• Aimed Shots (Targeted Mode): Cycling the weapon mode until a small crosshair icon appears lets you click an enemy to open a body-part diagram (Head, Eyes, Torso, Arms, Legs, Groin). Aimed shots cost +1 extra AP and reduce your hit chance, but landing one drastically boosts your Critical Hit chance to blind, cripple, or knock enemies unconscious.
• Burst Fire: Automatic weapons (like SMGs and miniguns) have a spray-and-pray mode that fires multiple bullets at once for +1 extra AP. It cannot be aimed at body parts and fires in a cone, meaning it can accidentally shred friendly companions standing in the line of fire.
• Reloading: Guns hold a set number of bullets. When empty, clicking the weapon box or pressing R reloads it from your backpack for 2 AP (unless you do it for free while already inside the 4 AP inventory screen). [1] (https://fallout.fandom.com/wiki/Aimed_Shot), [2] (https://www.reddit.com/r/classicfallout/comments/3v6wt6/a_beginners_guide_to_the_mechanics_of_fallout_1/), [3] (https://fallout.fandom.com/wiki/Action_Points), [4] (https://fallout-archive.fandom.com/wiki/Fallout_and_Fallout_2_combat), [5] (https://fallouting.fandom.com/wiki/Combat_Tips_(Fallout_2)), [6] (https://gamefaqs.gamespot.com/pc/63576-fallout-2/faqs/18792), [7] (https://fallout.wiki/wiki/Fallout_and_Fallout_2_combat)

3. Melee vs. Ranged vs. Explosives

Different weapon classes follow completely different spatial rules on the hex grid:
• Melee & Unarmed (1–2 Hex Range): You must spend 1 AP per hex to walk right next to an enemy before attacking. Melee weapons never jam or run out of ammo, and unarmed attacks unlock special moves (like Haymaker or Power Kick) as your skill level rises. Spears are a hybrid exception—you can switch their mode to Throw them across the map, though you have to walk over and pick the spear up afterward. [1] (https://www.youtube.com/watch?v=1G1xW46n46o&t=20), [2] (https://www.reddit.com/r/classicfallout/comments/3v6wt6/a_beginners_guide_to_the_mechanics_of_fallout_1/), [3] (https://fallout.fandom.com/wiki/Fallout_combat), [4] (https://fallout-archive.fandom.com/wiki/Fallout_and_Fallout_2_combat), [5] (https://fallout.wiki/wiki/Fallout_and_Fallout_2_combat)
• Long-Range Guns (Line-of-Sight): Guns check for a clear path of hexes between you and the target; walls, pillars, and other characters block bullets. Your hit chance drops by 4% for every hex of distance beyond your Perception stat's effective range, making long-range shots useless until your weapon skill is high. [1] (https://rerunreactor.com/handbook/fallout-2-combat/), [2] (https://fallout.wiki/wiki/Fallout_and_Fallout_2_combat)
• Explosives (Thrown vs. Timed):
	• Grenades & Molotovs: Equipped in an active hand slot and thrown like a ranged weapon. Upon impact, they deal area-of-effect (AoE) damage across multiple hexes, hitting everyone in the blast radius.
	• Dynamite & Plastic Explosives: These are not thrown in combat. You select them in your inventory, click "Use" to set a countdown timer (e.g., 10 seconds to 3 minutes), and then drop them on the ground—or plant them into an NPC's pockets using the Steal skill—before running out of the blast zone. [1] (https://rerunreactor.com/handbook/fallout-2-combat/), [2] (https://gamefaqs.gamespot.com/pc/63576-fallout-2/faqs/18792)
If you are mapping out logic for an AI agent, I can also explain:
How companion AI and party control work during your turnThe exact math behind Armor Class (AC), Damage Threshold (DT), and Damage Resistance (DR)How stealth (Sneak) interacts with line-of-sight and initiating combat

----
Fallout 2 (https://www.google.com/search?kgmid=%2Fm%2F02rzm1&q=Fallout+2) uses a modal state machine for its mouse cursor, where right-clicking (or pressing M) cycles the pointer through distinct states depending on whether you are exploring, fighting, or inside a menu. [1] (https://steamcommunity.com/sharedfiles/filedetails/?id=1259797392), [2] (https://strategywiki.org/wiki/Fallout_2/Controls)
For an AI agent, understanding the cursor is critical because the same left-click produces completely different behaviors depending on which cursor state is currently active. [1] (https://strategywiki.org/wiki/Fallout_2/Controls)

1. The Four Primary Cursor Modes

• Movement Cursor (Red Hexagon): The default exploration cursor that snaps to the isometric floor grid. Hovering over a valid tile highlights the hex; left-clicking walks there, double-clicking runs, and hovering over an impassable wall or blocked tile displays a red X inside the hex. In combat, a number appears inside the hex showing the exact Action Point (AP) cost to reach that spot. [1] (https://www.youtube.com/watch?v=0HLpOJazZFo&t=5), [2] (https://steamcommunity.com/app/38410/discussions/0/490121928352906134/), [3] (https://www.reddit.com/r/classicfallout/comments/3v6wt6/a_beginners_guide_to_the_mechanics_of_fallout_1/), [4] (https://strategywiki.org/wiki/Fallout_2/Controls)
• Command Cursor (Gold/Yellow Arrow): The universal "interact with objects" cursor. When hovering over an interactive entity—like an NPC, door, container, computer terminal, or loose item—the object highlights and a small preview icon appears next to the arrow showing its default action. [1] (https://steamcommunity.com/app/38410/discussions/0/490121928352906134/), [2] (https://strategywiki.org/wiki/Fallout_2/Controls)
• Targeting Cursor (Red Crosshair): Only active during turn-based combat (or when manually initiating combat by clicking your weapon slot or pressing A). Hovering over any critter or destructible object displays your exact percentage chance to hit. [1] (http://cdn.akamai.steamstatic.com/steam/apps/38410/manuals/Fallout2_manual_EN.pdf), [2] (https://www.reddit.com/r/classicfallout/comments/3v6wt6/a_beginners_guide_to_the_mechanics_of_fallout_1/), [3] (https://strategywiki.org/wiki/Fallout_2/Controls), [4] (https://fallout.wiki/wiki/Fallout_Controls)
• Hand Cursor (Open/Grabbing Hand): Only active inside the Inventory, Loot, or Barter screens. It lets you drag-and-drop items between containers and equipment slots, or hold left-click on an item to open its sub-menu. [1] (https://www.youtube.com/watch?v=0HLpOJazZFo&t=5), [2] (https://strategywiki.org/wiki/Fallout_2/Controls)

2. How Switching Works (The Cycle Loop)

The cursor cycles through a strict loop every time you right-click (or press M): [1] (https://steamcommunity.com/sharedfiles/filedetails/?id=1259797392), [2] (https://strategywiki.org/wiki/Fallout_2/Controls)
• Out of Combat (2-Step Loop): Movement Hex ➔ Command Arrow ➔ back to Movement Hex.
• In Combat (3-Step Loop): Movement Hex ➔ Command Arrow ➔ Targeting Crosshair ➔ back to Movement Hex.
• Shortcut Override: Left-clicking your equipped weapon box on the bottom HUD immediately jumps straight into the Targeting Crosshair without having to right-click cycle through the other modes. [1] (http://cdn.akamai.steamstatic.com/steam/apps/38410/manuals/Fallout2_manual_EN.pdf), [2] (https://www.reddit.com/r/classicfallout/comments/18w1cwl/new_player_is_there_a_way_to_change_the_way_the/), [3] (https://strategywiki.org/wiki/Fallout_2/Controls)

3. The Command Context Menu (Hold Left-Click)

When in Command Cursor (Arrow) mode, a quick left-click triggers the object's primary default script (e.g., talking to an NPC or picking up an item). However, holding down left-click opens a vertical drop-down menu of specific verb icons: [1] (https://strategywiki.org/wiki/Fallout_2/Controls)
• Talk (Mouth Icon): Used on sentient NPCs and party members to trigger dialogue scripts, trade (barter), or adjust companion combat behavior. [1] (https://www.youtube.com/watch?v=0HLpOJazZFo&t=5), [2] (https://steamcommunity.com/app/38410/discussions/0/490121928352906134/)
• Use / Take (Hand Icon): Used on world geometry and items—opening/closing doors, climbing ladders, pulling levers, looting corpses/containers, or picking up loose items off the floor. [1] (https://steamcommunity.com/app/38410/discussions/0/490121928352906134/), [2] (https://strategywiki.org/wiki/Fallout_2/Controls)
• Examine (Binoculars Icon): Prints a text description in the bottom-left message box. Used on critters to check their health status (e.g., Unhurt, Wounded, Near Death) and equipped weapon, or on scenery/scripted objects to read clues and environmental lore. [1] (https://steamcommunity.com/sharedfiles/filedetails/?id=1259797392)
• Use Skilldex On (Pip-Boy / Skill Icon): Opens your skill list (or lets you press hotkeys 1–8 directly) to apply a specific skill to a target:
	• Lockpick (2) on locked doors, safes, and chests.
	• Steal (3) on NPCs to pickpocket items or reverse-pickpocket live explosives.
	• Traps (4) on suspicious floor tiles, doors, or safes to detect/disarm explosives.
	• First Aid (5) / Doctor (6) on yourself or wounded critters to heal HP and crippled limbs.
	• Science (7) on computer terminals, robots, and forcefields to hack or disable them.
	• Repair (8) on broken generators, elevators, and machinery to trigger quest scripts. [1] (https://steamcommunity.com/app/38410/discussions/0/490121928352906134/), [2] (https://steamcommunity.com/sharedfiles/filedetails/?id=1259797392), [3] (https://fallout.wiki/wiki/Fallout_Controls)
• Use Inventory On (Backpack Icon): Opens a mini-inventory list to apply a specific physical item onto a world object—such as using a keycard on a locked security door, rope on an elevator shaft, tool/wrench on a broken machine, or Super Stimpak on an NPC. [1] (https://steamcommunity.com/app/38410/discussions/0/490121928352906134/)
• Push (Arrow Pushing Person Icon): Used exclusively on friendly companions or neutral town NPCs who are standing in a doorway and blocking your pathfinding grid, forcing them to step one hex aside. [1] (https://www.youtube.com/watch?v=dRVSA4eNvK4), [2] (https://steamcommunity.com/app/38410/discussions/0/490121928352906134/), [3] (https://steamcommunity.com/sharedfiles/filedetails/?id=1259797392)
• Rotate (Looping Arrow Icon): Used only on your own character sprite to change which direction you are facing. [1] (https://steamcommunity.com/app/38410/discussions/0/490121928352906134/)
If you are designing decision logic for an AI agent, I can explain:
How scripting triggers and spatial proximity (stepping on invisible floor triggers vs. clicking objects) workHow the Pip-Boy automap and quest log track state and objectivesHow bartering and merchant inventories operate mechanically


---

In Fallout 2 (https://www.google.com/search?kgmid=%2Fm%2F02rzm1&q=Fallout+2), conversations function as a branching decision tree where a dedicated UI overlay freezes the game world and lets an agent query information, pass hidden stat checks, trigger quests, or initiate trade.
When you initiate dialogue, the game pauses real-time movement and swaps your cursor to a standard Gold Selection Arrow confined entirely to the dialogue interface.

1. How a Conversation Starts

• Player-Initiated: While in Command Cursor (Arrow) mode, hovering over an NPC turns the cursor into a speech/mouth icon; left-clicking makes your character walk over to them and opens the dialogue window.
• Script-Initiated (Forced Dialogue): Certain major NPCs, guards, or story triggers automatically hijack your controls the moment you step onto a specific floor hex or enter their line of sight, forcing the dialogue window open immediately.
• Floating "Barks" (Non-Interactive): Minor generic townsfolk do not open a dialogue window at all—clicking them simply displays a single line of green floating text directly above their head in the world map.

2. Talking Heads vs. Standard Dialogue Windows

The UI layout splits into two visual formats depending on how important the NPC is to the main plot:
• Talking Heads (13 Major Story Characters): Key leaders, villains, and select companions feature a large, 3D pre-rendered animated face at the top of the screen with full voice acting. While the head speaks, clicking anywhere on the screen skips the voice line immediately so you can read and reply faster.
• Standard Dialogue Window (All Other NPCs): Instead of a 3D face, the top window simply shows a zoomed-in live view of the isometric map centered on the NPC's sprite, with their text printed in green just below it.

3. Navigating the Conversation & Selecting Options

• Top Box (NPC Output): Displays what the character just said to you in green monospace text.
• Bottom Box (Player Inputs): Lists 1 to 6 numbered response options. You select a reply by left-clicking the text line directly with the gold arrow cursor, or by pressing the corresponding number key (1–6) on your keyboard.
• Hidden Stat Gates: Unlike modern RPGs, Fallout 2 does not label skill checks (there are no [Speech 50%] tags). If your character's Speech, Intelligence, Charisma, or Science stats meet a hidden threshold, better persuasive or analytical dialogue lines simply appear in the list; if your Intelligence is 3 or lower, your normal sentences are replaced with caveman grunts.
• Side UI Buttons:
	• Barter (Left/Right Button): Opens the split-screen trading interface to buy/sell items with that NPC without leaving the conversation.
	• Review (Left Button): Opens a scrollable transcript log of everything said so far in the current conversation.
	• Say (Custom Input): Only used in very rare, specific puzzle scripts where you have to type a literal password on your keyboard.

4. Why an Agent Picks Specific Options & How It Ends

• Information & Map Discovery: Asking about surrounding towns marks new green circles onto your World Map, unlocking travel destinations you couldn't otherwise click.
• Quest State Flags: Accepting jobs, turning in quest items, or threatening/persuading an NPC flips internal script variables that reward XP, Karma, or town reputation.
• How Conversations End:
	• Peaceful Exit: Selecting a farewell line (e.g., "Goodbye", "I have to go", or pressing 0 / Esc on exit lines) closes the UI and returns you to the isometric map.
	• Hostile Exit (Combat Trigger): Picking an insulting, threatening, or failed-persuasion line often causes the NPC to end the dialogue and immediately snap the game into Turn-Based Combat, giving the enemy the first attack.
If you are mapping out full state transitions for an AI agent, I can explain:
How the Barter (trading) screen works mechanically (caps, item values, and weight limits)How the Pip-Boy 2000 interface stores quest logs, automaps, and resting timersHow World Map travel, random encounters, and fuel/car mechanics function


---

In Fallout 2, interacting with "critters" (the engine's internal term for all living NPCs, companions, monsters, and robots) requires switching to the Command Cursor and using either a quick left-click or a held left-click verb menu.
Here is the exact step-by-step interface sequence an agent must execute to perform every possible action on a critter.

1. Prerequisites: Entering Command Mode

Before you can interact with any critter out of combat, you must ensure the mouse is not in Movement (Hexagon) mode:
1. Check the mouse pointer shape.
2. If it is a Red Hexagon, right-click once to switch it to the Gold Arrow (Command Cursor).
3. Move the Gold Arrow over the target critter until a red or yellow outline highlights their sprite.

2. Primary Action: Talking (Quick Left-Click)

Used on friendly or neutral humanoids/intelligent creatures to open dialogue, trade, or manage companions.
1. Hover the Gold Arrow over the critter (a small mouth icon appears next to the arrow).
2. Quick left-click once.
3. Your character automatically pathfinds to stand next to the critter and opens the Dialogue Window.

3. Secondary Actions: The Context Menu (Hold Left-Click)

For any action other than talking, you must open the critter's vertical verb menu:
1. Hover the Gold Arrow over the critter.
2. Press and hold the left mouse button for ~0.5 seconds until a vertical drop-down strip of icons appears.
3. While still holding left-click, drag the cursor down to highlight the desired icon, then release the left mouse button to execute it.

The 5 Critter Context Verbs:

• Examine (Binoculars Icon):
	• Step-by-step: Hold left-click on critter ➔ drag to Binoculars ➔ release.
	• Result: Prints text in the bottom-left log telling you the critter's name, exact health tier (Unhurt, Wounded, Severely Wounded, Near Death), and what weapon they are holding.
• Use Skill On (Skilldex / Pip-Boy Icon):
	• Step-by-step: Hold left-click on critter ➔ drag to Skilldex Icon ➔ release. A mini-menu of your 8 active skills pops up; left-click the skill you want to apply (or press 3 for Steal, 5 for First Aid, 6 for Doctor, 7 for Science).
	• What it does:
		• Steal (Pickpocketing): Opens a split-screen inventory where you can drag items from the NPC's pockets into yours, or drag a live armed explosive from your inventory into theirs.
		• First Aid / Doctor: Heals HP or repairs crippled limbs on a friendly companion or wounded NPC.
		• Science / Repair: Used exclusively on robot critters to disable, hack, or heal them.
• Use Item On (Backpack Icon):
	• Step-by-step: Hold left-click on critter ➔ drag to Backpack Icon ➔ release. A small scrollable box of your inventory items appears; left-click the item to use it on the critter.
	• What it does: Injecting a Stimpak or Super Stimpak directly into an NPC/companion to heal them (note: injecting multiple Super Stimpaks into an NPC is a famous exploit to assassinate them quietly when the delayed chem damage ticks).
• Push (Arrow Pushing Person Icon):
	• Step-by-step: Hold left-click on critter ➔ drag to Push Icon ➔ release.
	• What it does: Forces a friendly companion or neutral townsperson who is blocking a doorway to step one hex out of your way. (Hostile enemies cannot be pushed).
• Talk (Mouth Icon):
	• Step-by-step: Hold left-click on critter ➔ drag to Mouth Icon ➔ release. Performs the exact same action as a quick left-click.

4. Looting Dead Critters (Corpses)

Once a critter is killed, its sprite collapses onto the hex grid and becomes a container object rather than an active NPC:
1. Ensure you are in Gold Arrow (Command Cursor) mode.
2. Hover over the dead body (a Grabbing Hand icon appears).
3. Quick left-click once to open the Loot Window (two side-by-side inventory panels).
4. Drag individual items from the corpse's panel on the right to your panel on the left, or click the "Take All" button (downward arrow icon) to sweep everything into your backpack at once.
5. Click "Done" (or press Esc) to close the loot screen.

5. Attacking Critters (Initiating Combat)

If you want to attack a critter that isn't hostile yet:
1. Ensure a weapon (or bare fist) is equipped in your active Item Slot at the bottom center of the HUD.
2. Left-click the large red-bordered weapon box on the HUD (or press A) to force the game into Turn-Based Combat and change your cursor to the Red Targeting Crosshair.
3. Hover the crosshair over the critter to see your hit percentage (%), then left-click to attack.
If you are building an automation pipeline or agent specification, I can break down:
How companion management and party commands work inside the companion dialogue menuHow world objects (doors, containers, computers, traps, and ladders) are manipulated step-by-stepHow stealth (Sneak) and line-of-sight detection govern when critters turn hostile



---

In Fallout 2, movement on local maps uses an invisible hexagonal grid controlled by the Red Hexagon Cursor, where walking speed, exact hex positioning, and hidden floor triggers directly affect stealth, combat, and story events.
For an AI agent, walking is not just getting from point A to point B—it is how you manage noise, trigger map transitions, avoid physical traps, and survive scripted ambushes.

1. How the Walking Cursor Works

When your cursor is in Movement Mode (Red Hexagon), moving the mouse over the isometric map snaps a glowing red outline onto individual floor tiles:
• Walking (Single Left-Click): Left-clicking a valid empty hex makes your character calculate an A* path around walls and furniture and walk there at standard speed.
• Running (Double Left-Click): Double-clicking a hex makes your character jog/run to the destination (you can also enable "Always Run" in the game options so single-clicking always runs).
• Blocked Pathing (Red X): If you hover over a wall, water, furniture, or a hex occupied by an NPC, a red X appears inside the hexagon, meaning the engine will ignore left-clicks there.
• Combat Movement Cost: During turn-based combat, hovering over a valid hex displays a white number inside the hexagon showing the exact Action Point (AP) cost to walk there (1 AP per hex, unless your legs are crippled).

2. Why Location & Movement Mode Matter

Where you stand and how fast you move carry strict mechanical consequences:
• Running Breaks Stealth: If you activate the Sneak skill (1 on your keyboard) to turn your sprite semi-transparent, walking keeps you hidden, whereas running drastically penalizes your Sneak check and causes nearby enemies to spot you immediately.
• Line-of-Sight & Facing Direction: Critters have a vision cone based on the direction their sprite is facing. Walking behind an NPC's back keeps you undetected, while stepping directly in front of them triggers perception checks.
• Companion Blocking (Bottlenecks): Companions follow your exact path and will often stop inside 1-hex-wide doorways, trapping you in a room. To get past them, you must switch to the Command Cursor (Gold Arrow), hold left-click on the companion, and select the Push icon.
• Weapon Holstering in Towns: Walking around peaceful towns (like NCR or Vault City) with a weapon visibly equipped in your active hand slot makes guards warn you to holster it—if you keep walking around armed, the entire town turns hostile.

3. Special Floor Tiles & Spatial Triggers

The isometric floor contains invisible and visible scripted zones that fire automatically the moment your character steps onto them:
• Exit Grids (Red & Green Shaded Zones): Glowing red or green striped rectangles along the edges of a map are transition triggers.
	• Green Exit Grids: Stepping onto these moves you to an adjacent local sub-map (e.g., walking from a town's entrance district into its downtown district).
	• Red Exit Grids: Stepping onto these exits the local area completely and loads the zoomed-out World Map.
• Invisible Script Triggers (Spatial Traps & Cutscenes): Developers placed invisible trigger boxes on specific floor hexes. Stepping onto one can:
	• Force-open a Dialogue Window (e.g., a town guard halting you at a gate).
	• Trigger a hostile ambush or start a scripted cutscene.
	• Give you Exploration XP (e.g., entering a hidden vault floor for the first time).
• Physical Floor Traps & Hazards:
	• Mines & Bear Traps: Hidden on specific floor hexes; if your Perception and Traps skills are high enough, a red outline appears on the floor before you step on it so you can walk around it or disarm it.
	• Toxic Goo & Electrified Floors: Walking across green radioactive sludge or energized floor panels deals damage every few hexes unless you wear Rubber Boots or Power Armor.
If you want to keep mapping out the game's mechanics for your AI agent, I can explain:
How World Map travel, random encounters, and the Highwayman car workHow doors, containers, computers, and ladders are manipulated step-by-stepHow the Pip-Boy 2000 tracks quests, time, and resting
