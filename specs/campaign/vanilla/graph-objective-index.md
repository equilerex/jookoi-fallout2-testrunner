# Vanilla graph objective index

Generated from the cached vanilla `goals.json`; indexed objectives are not a complete quest list or proof of a playable route.

- Profile: vanilla; engine: ce; graph schema: 2; builder: 2026-12-19.4; source inputs: 20
- Cache key: `f28265dd050b3a040a8a94c53eeb72b459ff414bd7f7220f8a7c78995f4caa4b`
- Indexed goals: 110. Known partial gaps: dynamic script IDs, duplicate script names and bounded route-call expansion; see [campaign map](main-quest-map.md).
- Detail lookup: `node tools/route.ts explain --work <work-dir> --goal <goal-id>`; use the matching cached work index.

| Rank | Goal ID | Kind | Indexed objective | Observable state/effect | Producers (proven / possible) |
|---:|---|---|---|---|---:|
| 1 | `goal:terminal:encfite:map_exit_p_proc:endgame_slideshow` | terminal-effect | Terminal endgame_slideshow via encfite.map_exit_p_proc | `terminal transition endgame_slideshow in script:encfite.map_exit_p_proc` | 1 / 0 |
| 2 | `goal:quest:1500-110-183` | tracked-milestone | Quest: Obtain flint to have Mynoc sharpen your spear. (GVAR_ARROYO_SPEAR >= 3) | `global:183 >= 3` | 1 / 2 |
| 3 | `goal:quest:1500-120-191` | tracked-milestone | Quest: Rescue Nagor's dog, Smoke, from the wilds. (GVAR_ARROYO_DOG >= 5) | `global:191 >= 5` | 2 / 2 |
| 4 | `goal:quest:1501-200-100` | tracked-milestone | Quest: Free Vic from his debt by getting his radio from his house in Klamath and paying Metzger. (GVAR_QUEST_VIC_DEVICE >= 2) | `global:100 >= 2` | 2 / 2 |
| 5 | `goal:quest:1501-201-101` | tracked-milestone | Quest: Sabotage Becky's still. (GVAR_QUEST_MAGGIE_STILL >= 3) | `global:101 >= 3` | 8 / 2 |
| 6 | `goal:quest:1501-202-550` | tracked-milestone | Quest: Get car part for Smitty. (GVAR_DEN_CAR_PART_PIP >= 2) | `global:550 >= 2` | 2 / 2 |
| 7 | `goal:quest:1501-204-371` | tracked-milestone | Quest: Collect money from Fred. (GVAR_DEN_BECKY_JOB >= 2) | `global:371 >= 2` | 3 / 1 |
| 8 | `goal:quest:1501-205-371` | tracked-milestone | Quest: Get book from Derek. (GVAR_DEN_BECKY_JOB >= 3) | `global:371 >= 3` | 1 / 1 |
| 9 | `goal:quest:1501-206-450` | tracked-milestone | Quest: Deliver a meal to Smitty for Mom. (GVAR_DEN_SMITTY_DELIVER >= 2) | `global:450 >= 2` | 4 / 2 |
| 10 | `goal:quest:1501-207-454` | tracked-milestone | Quest: Lara wants to know what is being guarded in the church. (GVAR_DEN_GANGWAR >= 2) | `global:454 >= 2` | 53 / 8 |
| 11 | `goal:quest:1501-208-454` | tracked-milestone | Quest: Get permission from Metzger for gang war. (GVAR_DEN_GANGWAR >= 3) | `global:454 >= 3` | 52 / 8 |
| 12 | `goal:quest:1501-209-454` | tracked-milestone | Quest: Find weakness in Tyler's gang guarding the church. (GVAR_DEN_GANGWAR >= 5) | `global:454 >= 5` | 50 / 8 |
| 13 | `goal:quest:1501-210-454` | tracked-milestone | Quest: Help Lara attack Tyler's gang. (GVAR_DEN_GANGWAR >= 7) | `global:454 >= 7` | 48 / 8 |
| 14 | `goal:quest:1502-300-198` | tracked-milestone | Quest: Refuel the still. (GVAR_STILL_STATUS >= 3) | `global:198 >= 3` | 5 / 3 |
| 15 | `goal:quest:1502-302-182` | tracked-milestone | Quest: Guard the brahmin. (GVAR_TORR_GUARD_STATUS >= 2) | `global:182 >= 2` | 2 / 3 |
| 16 | `goal:quest:1502-303-102` | tracked-milestone | Quest: Rustle the brahmin. (GVAR_QUEST_KILL_EVIL_PLANTS >= 2) | `global:102 >= 2` | 2 / 2 |
| 17 | `goal:quest:1502-304-390` | tracked-milestone | Quest: Kill the rat god. (GVAR_QUEST_RAT_GOD >= 2) | `global:390 >= 2` | 1 / 2 |
| 18 | `goal:quest:1502-305-391` | tracked-milestone | Quest: Rescue Torr. (GVAR_QUEST_RESCUE_TORR >= 2) | `global:391 >= 2` | 1 / 2 |
| 19 | `goal:quest:1503-400-631` | tracked-milestone | Quest: Something strange is happening at the farm northeast of Modoc. Investigate and report back to Jo. (GVAR_MODOC_GHOST_SEED_PIP >= 2) | `global:631 >= 2` | 61 / 8 |
| 20 | `goal:quest:1503-403-693` | tracked-milestone | Quest: Jonny is missing. Find him and bring him home to Balthas. (GVAR_MODOC_JONNY_PIP >= 2) | `global:693 >= 2` | 11 / 3 |
| 21 | `goal:quest:1503-404-693` | tracked-milestone | Quest: Jonny's in the Slag caves. Find a way to get Jonny back home to Balthas. (GVAR_MODOC_JONNY_PIP >= 4) | `global:693 >= 4` | 4 / 3 |
| 22 | `goal:quest:1503-406-631` | tracked-milestone | Quest: Deliver Slag message to Jo in Modoc. (GVAR_MODOC_GHOST_SEED_PIP >= 3) | `global:631 >= 3` | 59 / 8 |
| 23 | `goal:quest:1503-407-631` | tracked-milestone | Quest: Jo is suspecious of the Slags. Find out about the dead bodies at the Ghost Farm and find out what happened to Karl. (GVAR_MODOC_GHOST_SEED_PIP >= 5) | `global:631 >= 5` | 3 / 8 |
| 24 | `goal:quest:1504-500-80` | tracked-milestone | Quest: Get a plow for Mr. Smith. (GVAR_VAULT_PLOW_PROBLEM >= 6) | `global:80 >= 6` | 3 / 3 |
| 25 | `goal:quest:1504-502-85` | tracked-milestone | Quest: Deliver a sample of jet to Dr. Troy. (GVAR_JET_QUEST >= 3) | `global:85 >= 3` | 6 / 1 |
| 26 | `goal:quest:1504-503-82` | tracked-milestone | Quest: Solve the Gecko powerplant problem. (GVAR_VAULT_GECKO_PLANT >= 8) | `global:82 >= 8` | 9 / 12 |
| 27 | `goal:quest:1504-504-89` | tracked-milestone | Quest: Deliver Lynette's holodisk to Westin in NCR. (GVAR_VAULT_DELIVER_HOLODISK >= 3) | `global:89 >= 3` | 2 / 2 |
| 28 | `goal:quest:1504-505-459` | tracked-milestone | Quest: Rescue Amanda's husband, Joshua. (GVAR_QUEST_JOSHUA >= 2) | `global:459 >= 2` | 3 / 2 |
| 29 | `goal:quest:1504-506-497` | tracked-milestone | Quest: Deliver beer and booze (10 each) to Lydia. (GVAR_VAULT_BOOZE_SMUGGLING >= 2) | `global:497 >= 2` | 1 / 1 |
| 30 | `goal:quest:1504-507-493` | tracked-milestone | Quest: Deliver pliers (tools) and a wrench to Valerie. (GVAR_VAL_TOOLS >= 2) | `global:493 >= 2` | 1 / 1 |
| 31 | `goal:quest:1504-508-529` | tracked-milestone | Quest: Scout the eight sectors around Gecko and return to Stark. (GVAR_VAULT_STARK_RECON >= 2) | `global:529 >= 2` | 4 / 1 |
| 32 | `goal:quest:1504-509-529` | tracked-milestone | Quest: Enter NCR and return to Stark. (GVAR_VAULT_STARK_RECON >= 4) | `global:529 >= 4` | 1 / 1 |
| 33 | `goal:quest:1505-605-616` | tracked-milestone | Quest: Find Woody the ghoul for Percy. Try the Den. (GVAR_GECKO_FIND_WOODY >= 3) | `global:616 >= 3` | 2 / 5 |
| 34 | `goal:quest:1506-701-302` | tracked-milestone | Quest: Fix the mine's air purifier. (GVAR_BH_MINE >= 7) | `global:302 >= 7` | 4 / 7 |
| 35 | `goal:quest:1506-703-306` | tracked-milestone | Quest: Beat Francis at armwrestling. (GVAR_BH_MIGHTY_MAN >= 5) | `global:306 >= 5` | 2 / 4 |
| 36 | `goal:quest:1506-704-303` | tracked-milestone | Quest: Break Manson and Franc out of prison. (GVAR_BH_JAIL >= 4) | `global:303 >= 4` | 9 / 6 |
| 37 | `goal:quest:1506-705-304` | tracked-milestone | Quest: Blow up the mine's air purifier. (GVAR_BH_CONSPIRACY >= 5) | `global:304 >= 5` | 7 / 4 |
| 38 | `goal:quest:1506-706-542` | tracked-milestone | Quest: Divert more electrical power to Eric's home. (GVAR_BH_POWER >= 6) | `global:542 >= 6` | 3 / 3 |
| 39 | `goal:quest:1507-800-348` | tracked-milestone | Quest: Recover your stolen car. (GVAR_NEW_RENO_STOLEN_CAR >= 2) | `global:348 >= 2` | 6 / 5 |
| 40 | `goal:quest:1507-801-286` | tracked-milestone | Quest: Find out who was responsible for Richard Wright's overdose. (GVAR_NEW_RENO_WRIGHT_MYSTERY >= 2) | `global:286 >= 2` | 35 / 25 |
| 41 | `goal:quest:1507-806-343` | tracked-milestone | Quest: Find a way into the Sierra Army Base. (GVAR_NEW_RENO_SAD >= 2) | `global:343 >= 2` | 2 / 28 |
| 42 | `goal:quest:1507-807-312` | tracked-milestone | Quest: Track down Pretty Boy Lloyd, recover the stolen money, and make an… example of him. (GVAR_NEW_RENO_TRACK_LLOYD >= 4) | `global:312 >= 4` | 31 / 25 |
| 43 | `goal:quest:1507-808-316` | tracked-milestone | Quest: Go visit Renesco the Rocketman and collect Mr. Salvatore's tribute of $1000. (GVAR_NEW_RENO_TRIBUTE >= 3) | `global:316 >= 3` | 35 / 26 |
| 44 | `goal:quest:1507-811-346` | tracked-milestone | Quest: Bust up Wright's still beneath the train station. (GVAR_NEW_RENO_WRIGHT_STILL_MISSION >= 2) | `global:346 >= 2` | 2 / 1 |
| 45 | `goal:quest:1507-814-501` | tracked-milestone | Quest: Deliver ten Cat's Paw magazines to Miss Kitty. (GVAR_NEW_RENO_KITTY_MAGAZINES >= 2) | `global:501 >= 2` | 2 / 1 |
| 46 | `goal:quest:1507-815-549` | tracked-milestone | Quest: Deliver a laser pistol to Eldridge. (GVAR_NEW_RENO_ELDRIDGE_PISTOL_QUEST >= 2) | `global:549 >= 2` | 1 / 1 |
| 47 | `goal:quest:1507-816-354` | tracked-milestone | Quest: Deliver Big Jesus's package to Ramirez at the Stables. (GVAR_NEW_RENO_DELIVERY >= 2) | `global:354 >= 2` | 32 / 25 |
| 48 | `goal:quest:1509-3200-473` | tracked-milestone | Quest: Rescue Chrissy (GVAR_V15_CRISSY_QUEST >= 2) | `global:473 >= 2` | 1 / 1 |
| 49 | `goal:quest:1509-3201-474` | tracked-milestone | Quest: Kill Darion (GVAR_V15_KILL_DARION >= 2) | `global:474 >= 2` | 1 / 2 |
| 50 | `goal:quest:1509-3202-475` | tracked-milestone | Quest: Complete Deal with NCR. (GVAR_V15_NCR_DEAL >= 2) | `global:475 >= 2` | 1 / 2 |
| 51 | `goal:quest:1509-3203-476` | tracked-milestone | Quest: Give Spy Holodisk to authority in NCR. (GVAR_V15_NCR_SPY >= 2) | `global:476 >= 2` | 4 / 2 |
| 52 | `goal:quest:1510-1101-217` | tracked-milestone | Quest: "Take care of Officer Jack" for Mira. (GVAR_NCR_MIRA_STATE >= 2) | `global:217 >= 2` | 5 / 2 |
| 53 | `goal:quest:1510-1102-481` | tracked-milestone | Quest: Complete brahmin drive. (GVAR_NCR_BRAHMN_QST >= 2) | `global:481 >= 2` | 2 / 3 |
| 54 | `goal:quest:1510-1104-237` | tracked-milestone | Quest: Test mutagenic serum on a super-mutant. Try Broken Hills. (GVAR_NCR_HENRY_HYPO >= 2) | `global:237 >= 2` | 3 / 3 |
| 55 | `goal:quest:1510-1105-483` | tracked-milestone | Quest: Eliminate Mr. Bishop. (GVAR_NCR_ELMBISHOP_QST >= 2) | `global:483 >= 2` | 1 / 1 |
| 56 | `goal:quest:1510-1106-484` | tracked-milestone | Quest: Deliver Westin's holodisk to Lynette in Vault City. (GVAR_NCR_LYNETTE_HOLO_QST >= 2) | `global:484 >= 2` | 1 / 2 |
| 57 | `goal:quest:1510-1107-195` | tracked-milestone | Quest: Get the map from the NCR Rangers, for Vortis the slaver. (GVAR_NCR_VORTIS_QUEST_STATE >= 2) | `global:195 >= 2` | 1 / 7 |
| 58 | `goal:quest:1510-1108-502` | tracked-milestone | Quest: Free the slaves in the slave pen, for the Rangers. (GVAR_NCR_FREE_SLAVES_QST >= 2) | `global:502 >= 2` | 1 / 1 |
| 59 | `goal:quest:1510-1109-485` | tracked-milestone | Quest: Deliver Hubologist's field report to AHS-9 in San Francisco. (GVAR_NCR_ENLONE_LETTER_QST >= 2) | `global:485 >= 2` | 1 / 2 |
| 60 | `goal:quest:1510-1110-486` | tracked-milestone | Quest: Kill Hubologist in NCR for Merk. (GVAR_NCR_KILL_ELRON_QST >= 2) | `global:486 >= 2` | 1 / 2 |
| 61 | `goal:quest:1510-1111-500` | tracked-milestone | Quest: Stop brahmin raids (GVAR_NCR_BRAHMIN_QST >= 2) | `global:500 >= 2` | 1 / 1 |
| 62 | `goal:quest:1511-1200-487` | tracked-milestone | Quest: Fix the Vault 13 computer. (GVAR_V13_COMP_QST >= 2) | `global:487 >= 2` | 1 / 2 |
| 63 | `goal:quest:1513-1400-292` | tracked-milestone | Quest: Find out who cut the whore. (GVAR_REDDING_WHORE_CUT >= 2) | `global:292 >= 2` | 3 / 2 |
| 64 | `goal:quest:1513-1401-332` | tracked-milestone | Quest: Find the excavator chip (GVAR_REDDING_EXCAVATOR_CHIP >= 2) | `global:332 >= 2` | 2 / 2 |
| 65 | `goal:quest:1513-1402-380` | tracked-milestone | Quest: Break up the bar brawl. (GVAR_BAR_BRAWL >= 2) | `global:380 >= 2` | 8 / 3 |
| 66 | `goal:quest:1513-1403-385` | tracked-milestone | Quest: Kill Frog Morton. (GVAR_FROG_MORTON >= 3) | `global:385 >= 3` | 1 / 3 |
| 67 | `goal:quest:1514-1500-532` | tracked-milestone | Quest: The tanker needs fuel. (GVAR_SAN_FRAN_FUEL_TANK_QST >= 2) | `global:532 >= 2` | 11 / 9 |
| 68 | `goal:quest:1514-1503-559` | tracked-milestone | Quest: Kill the Shi Emperor. (GVAR_SAN_FRAN_KILL_EMP_QST >= 2) | `global:559 >= 2` | 2 / 2 |
| 69 | `goal:quest:1514-1504-561` | tracked-milestone | Quest: The Hubologists need plans for a vertibird from Navarro. (GVAR_SAN_FRAN_VERTI_ELE_QST >= 2) | `global:561 >= 2` | 1 / 1 |
| 70 | `goal:quest:1514-1506-535` | tracked-milestone | Quest: The Hubologists need fuel for their spaceship. (GVAR_SAN_FRAN_ELRON_GAS_QST >= 2) | `global:535 >= 2` | 5 / 5 |
| 71 | `goal:quest:1514-1507-366` | tracked-milestone | Quest: Kill Badger so the tanker vagrants will embrace the Hub. (GVAR_SAN_FRAN_ELRON >= 64) | `global:366 >= 64` | 1 / 3 |
| 72 | `goal:quest:1514-1508-555` | tracked-milestone | Quest: Kill the AHS-9. (GVAR_SAN_FRAN_KILL_OZ9_QST >= 2) | `global:555 >= 2` | 1 / 1 |
| 73 | `goal:quest:1514-1509-560` | tracked-milestone | Quest: The Shi need plans for a vertibird from Navarro. (GVAR_SAN_FRAN_VERTI_SHI_QST >= 2) | `global:560 >= 2` | 1 / 2 |
| 74 | `goal:quest:1514-1511-536` | tracked-milestone | Quest: Find Badger's girlfriend in the hold below the ship. (GVAR_SAN_FRAN_BADGER_GFRIEND_QST >= 2) | `global:536 >= 2` | 2 / 1 |
| 75 | `goal:quest:1514-1512-538` | tracked-milestone | Quest: The Dragon wants you to take out Lo Pan - hand to hand. (GVAR_SAN_FRAN_DRAGON_KLOPAN_QST >= 2) | `global:538 >= 2` | 2 / 1 |
| 76 | `goal:quest:1514-1513-537` | tracked-milestone | Quest: Lo Pan wants you to take out the Dragon - hand to hand, if possible. (GVAR_SAN_FRAN_LOPAN_KDRAGON_QST >= 2) | `global:537 >= 2` | 2 / 1 |
| 77 | `goal:quest:1514-1514-367` | tracked-milestone | Quest: Get Chip's spleen. (GVAR_SAN_FRAN_SPLEEN >= 7) | `global:367 >= 7` | 6 / 4 |
| 78 | `goal:quest:1514-1515-539` | tracked-milestone | Quest: Get some hardened power armor from Crockett. (GVAR_SAN_FRAN_ARMOR_QST >= 2) | `global:539 >= 2` | 3 / 1 |
| 79 | `goal:quest:1514-1516-565` | tracked-milestone | Quest: Get the vertibird plans for the Brotherhood of Steel. (GVAR_SAN_FRAN_BOS_QUEST >= 4) | `global:565 >= 4` | 2 / 1 |
| 80 | `goal:quest:1515-1600-554` | tracked-milestone | Quest: Deal with the deathclaw. (GVAR_NAVARRO_XARN >= 2) | `global:554 >= 2` | 3 / 2 |
| 81 | `goal:quest:1500-100-9` | tracked-milestone | Quest: Kill the evil plants that infest Hakunin's garden. (GVAR_KILL_EVIL_PLANTS >= 6) | `global:9 >= 6` | 1 / 2 |
| 82 | `goal:quest:1500-140-619` | tracked-milestone | Quest: Find Vic the Trader. (GVAR_FIND_VIC >= 2) | `global:619 >= 2` | 1 / 2 |
| 83 | `goal:quest:1501-203-551` | tracked-milestone | Quest: Return Anna's locket. (GVAR_DEN_ANNA_LOCKET_PIP >= 2) | `global:551 >= 2` | 1 / 1 |
| 84 | `goal:quest:1502-301-197` | tracked-milestone | Quest: Rescue Smiley the Trapper. (GVAR_SMILEY_STATUS >= 2) | `global:197 >= 2` | 3 / 3 |
| 85 | `goal:quest:1503-401-105` | tracked-milestone | Quest: Cornelius has lost his gold pocket watch. Find it and return it to him. (GVAR_DUDE_STOMACH >= 7) | `global:105 >= 7` | 4 / 2 |
| 86 | `goal:quest:1503-402-106` | tracked-milestone | Quest: Farrel wants you to find Cornelius's gold pocket watch. Find it and return it to Farrel. (GVAR_MODOC_FAMILY_FEUD_SEED_ONE >= 7) | `global:106 >= 7` | 4 / 2 |
| 87 | `goal:quest:1503-405-110` | tracked-milestone | Quest: Farrel has a rodent problem in his garden. Remove the infestation. (GVAR_MODOC_KARL_SEED >= 7) | `global:110 >= 7` | 2 / 1 |
| 88 | `goal:quest:1504-501-321` | tracked-milestone | Quest: Deliver Moore's briefcase to Mr. Bishop in New Reno. (GVAR_MOORE_ACCEPT_DELIVERY >= 2) | `global:321 >= 2` | 2 / 2 |
| 89 | `goal:quest:1505-603-393` | tracked-milestone | Quest: Get super repair kit for Skeeter. (GVAR_QUEST_SUPER_REPAIR_KIT >= 2) | `global:393 >= 2` | 1 / 1 |
| 90 | `goal:quest:1505-604-160` | tracked-milestone | Quest: Get 3-step plasma transformer for Skeeter. (GVAR_GECKO_SKEETER_PART >= 2) | `global:160 >= 2` | 1 / 83 |
| 91 | `goal:quest:1507-809-313` | tracked-milestone | Quest: Help guard a secret transaction taking place in the desert. (GVAR_NEW_RENO_GUARD_ASSIGNMENT >= 3) | `global:313 >= 3` | 67 / 27 |
| 92 | `goal:quest:1510-1100-169` | tracked-milestone | Quest: Retrive Parts/Gain Access to Vault 15. (GVAR_NCR_TANDI_JOB_ACCEPT >= 2) | `global:169 >= 2` | 2 / 2 |
| 93 | `goal:quest:1510-1103-482` | tracked-milestone | Quest: Retrive papers from Dr Henry. (GVAR_NCR_DRPAPR_QST >= 2) | `global:482 >= 2` | 1 / 1 |
| 94 | `goal:quest:1514-1501-533` | tracked-milestone | Quest: The navigation computer needs the NavComp part to work. (GVAR_SAN_FRAN_NAV_TANK_QST >= 2) | `global:533 >= 2` | 1 / 2 |
| 95 | `goal:quest:1514-1502-534` | tracked-milestone | Quest: You need to use a FOB to access the navigation computer. (GVAR_SAN_FRAN_FOB_TANK_QST >= 2) | `global:534 >= 2` | 1 / 2 |
| 96 | `goal:quest:1515-1601-513` | tracked-milestone | Quest: Fix K9. (GVAR_NAVARRO_K9 >= 3) | `global:513 >= 3` | 2 / 3 |
| 97 | `goal:quest:1515-1602-512` | tracked-milestone | Quest: Retrieve the FOB from the base Commander. (GVAR_NAVARRO_FOB >= 2) | `global:512 >= 2` | 2 / 4 |
| 98 | `goal:quest:1500-130-480` | tracked-milestone | Quest: Retrieve the GECK for Arroyo. (GVAR_ARROYO_RETURN_GECK >= 1) | `global:480 >= 1` | 1 / 1 |
| 99 | `goal:quest:1503-408-108` | tracked-milestone | Quest: Go to the Den and tell Karl it's alright to come back home. (GVAR_MODOC_BRAHMIN_SEED >= 7) | `global:108 >= 7` | 0 / 0 |
| 100 | `goal:quest:1505-601-396` | tracked-milestone | Quest: Repair the powerplant. (GVAR_QUEST_REPAIR_POWER_PLANT >= 2) | `global:396 >= 2` | 0 / 0 |
| 101 | `goal:quest:1505-602-397` | tracked-milestone | Quest: Optimize the powerplant. (GVAR_QUEST_OPTIMIZE_POWER_PLANT >= 2) | `global:397 >= 2` | 1 / 3 |
| 102 | `goal:quest:1506-702-305` | tracked-milestone | Quest: Find the missing people for Marcus. (GVAR_BH_MISSING >= 5) | `global:305 >= 5` | 4 / 2 |
| 103 | `goal:quest:1507-810-370` | tracked-milestone | Quest: Find some endorphin blockers to make a cure for Jet. (GVAR_NEW_RENO_JET_SOURCE >= 4) | `global:370 >= 4` | 0 / 1 |
| 104 | `goal:quest:1507-812-547` | tracked-milestone | Quest: Assassinate Westin in NCR without making it look like a murder. (GVAR_NEW_RENO_WESTIN_SNUFF_PIP >= 2) | `global:547 >= 2` | 32 / 25 |
| 105 | `goal:quest:1507-813-548` | tracked-milestone | Quest: Murder Carlson in NCR. (GVAR_NEW_RENO_CARLSON_SNUFF_PIP >= 2) | `global:548 >= 2` | 32 / 25 |
| 106 | `goal:quest:1507-817-355` | tracked-milestone | Quest: Collect tribute from the Corsican Brothers. (GVAR_NEW_RENO_EXTORTION_BROS >= 3) | `global:355 >= 3` | 31 / 26 |
| 107 | `goal:quest:1507-818-356` | tracked-milestone | Quest: Assassinate Boss Salvatore for Big Jesus Mordino. (GVAR_NEW_RENO_ASSASSINATION >= 2) | `global:356 >= 2` | 31 / 25 |
| 108 | `goal:quest:1511-1201-488` | tracked-milestone | Quest: Talk to Goris. (GVAR_V13_GORIS_QST >= 2) | `global:488 >= 2` | 1 / 2 |
| 109 | `goal:quest:1514-1505-557` | tracked-milestone | Quest: Steal the vertibird plans from the Shi. (GVAR_SAN_FRAN_VERTI_STEAL_SHI_QST >= 2) | `global:557 >= 2` | 1 / 1 |
| 110 | `goal:quest:1514-1510-558` | tracked-milestone | Quest: Steal the vertibird plans from the Hubologists. (GVAR_SAN_FRAN_VERTI_STEAL_ELE_QST >= 2) | `global:558 >= 2` | 1 / 2 |
