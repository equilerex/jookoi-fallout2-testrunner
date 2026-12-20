# New Game through Arroyo

**[Generated scenario](arroyo-opening.json), vanilla CE, 2026-12-20.** One continuous earned run. Stop after leaving the intact bridge. No live pass or compatible save yet. Use [campaign context](main-quest-map.md) and [goal producers](graph-survey/goal-producers.csv).

The scenario uses Chitsa (premade 2). For a custom build choose a fresh character with tagged Speech, INT >= 4 and PER >= 6 for the dialogue and spear branches. Prioritize Lockpick and a close combat skill for the other tags. Verify the build at start. The [foyer diagnostic](../../vanilla/foyer-door.json) uses character 2 and proves no build compatibility. Declare assisted healing (Stimpak PID 40, replenish to five, use below half HP). Keep normal AP, inventory costs and rolls. No setup, forced exits or teleports.

## One Temple run

Map numbers and elevations below are separate. Tiles are candidate exit cells or initial object positions. Resolve moving actors by script and recheck exits in the field. After each encounter advance both sides through combat end, then observe again after movement. Record HP, hostility and pending damage. A door opening followed by death fails the section.

| Leg | Earned action | Evidence before continuing |
| --- | --- | --- |
| Entrance 126 | Take the interior grid near 15686. Ignore the separate link toward the village. | Map 3 elevation 0 near 28707. |
| Foyer | Clear threats, use door PID 33555366 at 24308 and cross to 24508. Continue toward the second door at 11108. Use Lockpick if locked. | Cross the doorway and take 10704 to map 3 elevation 1 near 29097. Same map ID alone cannot prove progress. |
| Passage | Check traps on the path, avoid or disarm as needed. Search container PID 244 at 19515 for plastic explosives PID 85. | Confirm possession before approaching AIBkDor at 14322. Stop if missing. |
| Barrier | Place the timed charge beside the barrier and retreat before detonation. AIBkDor handles explosive damage type 6. | Verify replacement scenery and traversability after the blast. Take 13918 to map 3 elevation 2 near 23914. |
| Final trial | Pass the door near 19928. Talk to ACTemVil (Cameron) near 13728. Ask why fighting is required (117), argue for peace (165, 168), confirm reply 169 and accept 171. | ACTemVil Node015a sets global 10 to 2. On reply 170 or missing option, record the branch and use the agreed duel if viable. |
| Exit | Check gear, reclaim stored items after a duel, pass the final door at 13528 and take 13326. | Observe village map 4 elevation 0 near 20517, alive and out of combat. Save the earned village entry with trial method and inventory. |

ACTemVil gates option 165 on tagged Speech and checks tag OR successful Speech roll in Node015. Duel option 120 begins the unarmed alternative. Watch for concession at half Cameron HP and global 10 = 1. Do not kill him. A stolen key is an unverified alternative. ARVillag can change 10 from 0 to 3 on arrival, so a nonzero value alone cannot prove a particular method. Record pre-exit and post-entry values.

## First visit

Take the Elder briefing first. For story-only coverage go directly to departure afterward. For extended coverage follow all rows in order. Report a missed branch separately even when departure succeeds.

| Stop | Action and cost | Success or blocking result |
| --- | --- | --- |
| Elder, village 18915 | Talk to AHElder about Vault 13 and the GECK. Follow the flask to Vic and ask for directions to Klamath. | Capture the lead (131 or 159/163, directions 140/146 where offered), flask PID 267 and caps delta. Global 619 starts at 1. It cannot prove the conversation. |
| Well, 22524 | Use Repair on ASWell once. | Expect 100 XP and working description 101 or village map variable 4 = 1. No repeated XP required. |
| Hakunin, 14109 | Accept garden work (AHHakun 123/128). Fight the two ACSporPl near 11497 and 12095 **in the village**. Return to Hakunin. | Second destruction sets global 9 to 7. Check reward reply 180 and healing powder delta separately. If already cleared, look for 110/116. Reserve powders for Morlis. |
| Nagor, 15487 | Accept the search (ACNagor 104, 108, 109). Take 8908 to wilderness 35 near 21068. Approach ACDog near 14905 within five hexes and protect Smoke. | Look for global 191 changing from 1 to 2. Return via 18845 to village near 12104 and talk to Nagor. Require Node009, reply 125 and **191 = 5**. Death sets 4 and reporting it sets 6, which also satisfies the survey threshold. |
| Mynoc, bridge 19704 | Take village 30896 to bridge 5 near 16886. Ask about the blade (ACMynoc 314, 300-302) before leaving. | PER > 5 and global 183 = 0 gate the initial topic. If absent record build, dialogue and prior state. |
| Morlis, village 26129 | Return via bridge 12486 to village near 28905. Ask ACMorlis for flint. Try persuasion (Node018 Speech roll) or exchange three healing powders if offered. | Require flint PID 278. If refused and short of powders, record the gap. Stimpaks cannot pay this cost. |
| Mynoc again | Return to bridge with flint and preferably a spear. Offer flint and hand over spear (305, 308). If missing, inspect 309/311 for the alternate offer. | Node026 consumes flint, gives sharpened spear PID 280 and advances 30 minutes. Verify inventory and global 183 = 3. |

Optional training before the garden or hunt: check ACJordan near 22486 and ACFist near 24502 if combat readiness is poor. Record actual skill and time deltas. ACFist offers day-long training and may refuse. Skip without penalty to extended coverage.

## Departure and resume

From intact bridge 5 take the outbound grid near 26734 (destination -2). Require world-map UI, living player and visible Klamath marker before travel. CITY.TXT area 02 starts on and ARBridge can mark it known. The Elder supplies the reason to go there. Neither the marker nor global 480 proves a first-visit quest completion. The survey's 480 writer is in encfite, far outside this section.

Keep a pre-departure bridge save and record the actual world-map transition. If world-map saving is unavailable, resume from that save and repeat the exit check. Match profile, engine/data identity, build, aid, elapsed time, HP, inventory, globals 7/9/10/183/191/619, Elder evidence and branch outcomes. Reject hostile Arroyo or destroyed bridge 127. The next section owns travel and local entry.

## Evidence limits

Static inspection of configured vanilla master.dat and patch000.dat (patch precedence), MAPS.TXT, CITY.TXT, VAULT13.GAM, PRO_ITEM.MSG, named English dialogue, map object and exit records in ARTEMPLE, ARCAVES, ARVILLAG, ARGARDEN and ARBRIDGE, and int2ssl reconstructions of the named scripts. Reconstructed conditions and initial placements need live confirmation. In particular check lock state, charge handling, trial inventory recovery and Smoke's return. Message numbers identify dialogue content, never menu positions. Stop on repeated unchanged state after two retries, death or confirmed combat stall. Preserve the digest and last earned checkpoint.
