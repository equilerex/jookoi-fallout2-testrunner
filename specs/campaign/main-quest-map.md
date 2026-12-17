# Mutants Rising main campaign route map

Status: **campaign outline in progress; no full start-to-ending route is verified yet.**

This map records what the plot notes and current CE dependency graph support. It separates confirmed facts from candidate order so later sections do not turn assumptions into route truth. The intended result is one long earned campaign, split into locally planned town/transition specs that pass real checkpoints forward.

## Campaign goal and shape

The mod README describes the protagonist as an orphan raised by Cassidy. The campaign asks the player to replace Cassidy's failing heart, find the missing Chosen One, stop the hostile mutant army, and investigate the protagonist's parents. The graph exposes those as parallel quest strands. The route should follow the main story through their prerequisites and convergence, with limited support detours to keep the character capable of surviving.

The graph was generated from the CE run copy's Mutants Rising scripts. It contains 3,474 nodes, 54,982 edges, 1,227 parsed scripts, 156 quest entries, 34 towns, and 90 map entries. It reports 114 script-only maps; map object placement and map/local variables were not scanned, messages are partial because `master.dat` was absent from the scanned folder, and computed script assignments remain incomplete. Therefore quest names and literal script-variable edges below are static clues, not a proven travel order. No complete ending condition has been identified yet.

## Known opening section

**Section 1: Elko opening — verified in CE**

1. Start in the basement, use the staircase to reach Main Street.
2. Speak with Cassidy and take the job from Councilor Corben.
3. Speak with Daniel Feng about Jonas and the Arroyan sickness.
4. Save at the earned quest boundary before proceeding with the rest of Elko.

Evidence already recorded: `specs/story/01-elko-cassidy-corben.json` passed 14/14; the planned Corben-to-Feng route ran twice at 13/13 and changed GVAR 696 through the expected values. This establishes the opening and runner/watch behavior. It does not complete the Elko chapter or prove the rest of the campaign.

**Elko section work still needed:** trace the Jonas/Arroyan sickness chain and the Vault suit/PipBoy goal, identify which are required to open the campaign, and choose only local rewards or activities that materially improve cash, equipment, healing, XP, or a required skill check. The graph names the Elko quests “Find out what made Jonas sick” (GVAR 696), “Solve the mystery of the Arroyan sickness” (GVAR 698), “Retrieve the Vault suit and the PipBoy” (GVAR 701), and “Help with the Jonas case” (GVAR 706). Exact completion sequence and reward effects remain to be checked against the scripts and live state.

**Potential point of no return:** a historical Mutants Rising forum post says Elko is replaced on the world map by “Destroyed Elko” after the mutant attack. Treat this as a lead to verify against the current build. Before advancing any attack trigger, finish the required Elko route and take a checkpoint; confirm whether other quests or supplies become unavailable afterward. [Historical Mutants Rising discussion](https://nma-fallout.com/threads/mutants-rising.220268/)

## Main quest strands

| Strand | Static graph evidence | Candidate location(s) | What must be resolved |
|---|---|---|---|
| Cassidy's heart | Shelter quest “Find a heart and a skilled surgeon for Cassidy,” tracked by GVAR 711 (`GVAR_OLD_TIMER_MAIN_QUEST`). Las Vegas quest “Free Dr Rankin from his debt … and hire him to replace Cassidy's heart.” | Elko → Shelter → Las Vegas is a candidate, not yet a proven order. | Required heart item, surgeon recruitment prerequisites, time pressure if any, and the stage at which surgery is completed. |
| Mutant threat | Shelter quest “Find out why mutants attacked Elko and stop them,” tracked by GVAR 959 (`GVAR_MUTANTS_RISING_MAIN_QUEST`). Related quests include learning about mutants, uniting Wendover, mutant patrol information in NCR 15, investigating Red Sands from Cedar City, and clearing Red Sands Base. | Shelter, Wendover, NCR 15, Cedar City, Red Sands, Red Sands Base are candidate hubs. | Required information chain, faction decisions, battle preparation, actual final assault location, and the terminal state that counts as stopping the army. |
| Find the Chosen One | Shelter quest “Find the Chosen One,” tracked by GVAR 960 (`GVAR_CHOSEN_ONE_MAIN_QUEST`). The graph shows script `VLTc2` setting GVAR 960 and `ziradio` setting it as well. | Shelter, Vault 22, Radio Station are candidate hubs based on quest/script references. | Whether the Vault and radio events are required and in what order; identify the Chosen One's final location and proof of resolution. |
| Protagonist's origins | Shelter quest “Find out what became of your father,” with stages “try Booker in Vegas,” “find new leads,” and “find the Chosen One,” tracked by GVAR 962 (`GVAR_RED_HERRING_MAIN_QUEST`). | Shelter, Las Vegas, then a later lead/Chosen One connection. | Which choices advance the intended path, whether this strand joins the Chosen One arc, and its final outcome. |

The graph provides more useful static structure than the quest names alone:

- `VLTc2` (“Doc Feng in the Shelter”) writes stage 1 to all four campaign variables (711, 959, 960, 962) in its dialogue nodes. This makes Shelter a confirmed main-arc hub after the Elko opening, although the exact world-map transition and conditions still need to be proven in a walkthrough.
- `LVC22` (“Rankin”) advances Cassidy's heart quest (711) to stage 4. `VLTc1` (“Dying Cassidy”) contains a later stage 5 path, conditional on whether the Chosen One is Cassidy's child. Treat the Cassidy arc as cross-linked with the identity/Chosen One storyline and check any timing or point-of-no-return behavior before delaying it.
- The origins variable (962) has stage 2 writers in both `NCRI12` (“Vault 15 RobCo Terminal”) and `WENDI14` (Wendover decryption module). These may be alternate leads or a sequence; resolve conditions and dialogue before choosing both.
- `WENDI14`'s later dialog branch awards 500 XP in the graph and also advances origins to stage 2. It is a candidate main-story/leveling activity, subject to in-game confirmation.

These are static parsed script effects. The route planner must verify prerequisites, selected option conditions, actual transition order, timing, and state readbacks before treating them as established route edges. Quest completion labels alone do not prove the story ending.

Other graph signals widen the campaign skeleton:

- Elko uses GVAR 701 (`GVAR_ELKO_BIG_TROUBLE`) and GVAR 712 (`GVAR_ELKO_MAIN_QUESTS`) in `elkoc1`, `elkoc3`, `elkoc5`, and `elkoc11`. This is consistent with a major Elko state/event transition. Inspect the trigger and establish a pre-transition checkpoint before advancing it.
- Wendover has a local mutant-invasion state, GVAR 1017 (`GVAR_WEND_MUTANT_INVASION`), written by `WENDC46`, `WENDC7`, and the `WENDM1`–`WENDM4` map scripts. Plan Wendover as a distinct campaign event section if the quest path requires it, not just another town stop.
- Red Sands has a “kill all mutants” state, GVAR 1236 (`GVAR_RS_KILLED_ALL_MUTANTS`), written by several `sandsc*` scripts and `sandsm1`. This is a concrete candidate combat objective in the mutant-threat strand, but its relationship to the actual campaign ending is still unproven.
- The origins trail (GVAR 962) is written in NCR/Vault 15, Shelter/Vault 22, Wendover, and radio scripts. These are cross-location leads; they make a sectioned route with checkpoints especially useful, since a long single dialogue sequence would obscure which lead advanced the state.

## Candidate campaign hubs

These locations appear in relevant quest or script references and are candidates for the full route, not a confirmed sequence:

- **Elko:** opening, Jonas/Arroyan sickness, Vault suit/PipBoy.
- **Shelter:** the hub that exposes the four central arcs.
- **Las Vegas:** Cassidy's surgeon and a lead in the origins/Chosen One threads.
- **Wendover:** a quest to unite local leaders against mutants.
- **NCR 15:** mutant patrol information and other possible faction/false-flag decisions; inspect moral and hostility consequences before selecting a route.
- **Vault 22 / Radio Station:** candidate Chosen One and main-story state transitions.
- **Cedar City / Red Sands / Red Sands Base:** mutant investigation, battle preparation, and a supermutant-clearing objective.
- **Ending location:** not identified. Find the terminal quest state and its map from script/dialogue dependencies before writing the last section.

Do not assume the order above is playable. Derive and verify edges from the relevant script conditions, dialogue choices, item gates, map exits, and live quest state.

## Survival route policy

Use one normal-intelligence character profile for the first campaign route; the mod README warns that Intelligence 3 or lower can have different or incomplete quest/dialogue paths. Record the full SPECIAL, tagged skills, starting equipment, and difficulty in the campaign manifest before the first full route.

For each upcoming combat or skill gate, set a target readiness checklist: weapon and ammunition appropriate to the encounter, armor, healing items, expected level/perk or skill thresholds, and currency needed for required purchases. Plan purposeful activities that supply those needs. Prefer quest rewards, safe trading, and explicitly authorized scavenging. Do not sweep containers or enter protected homes to maximize loot. For locked doors/safes, use the intended lockpick path first; explosives are an escalation that may make an area hostile. If optional looting or a failed lock interaction causes combat, preserve the screenshot/state and action, reload the section checkpoint, record the result, and stop that section.

## Section and checkpoint design

Each section is planned in two passes: first the campaign-level objective and required transition, then the local map route and interactions. End a section after a meaningful quest stage or town boundary and save the actual earned state. The next section starts from that checkpoint and checks its expected map, quest variables, inventory, currency, level, and loadout. Keep a campaign manifest that orders all section specs so the independent reruns still compose into a start-to-ending route.

Proposed boundaries (names are placeholders until their quest stages are confirmed):

1. `campaign-elko-opening` — Cassidy/Corben/Feng opening; passed evidence already exists.
2. `campaign-elko-jonas` — finish the required Elko sickness and initial equipment goals.
3. `campaign-shelter-main-arcs` — expose and map core objectives; save after the next clear main-story junction.
4. One or more middle-campaign sections — group locations according to actual quest dependencies, not convenient sweep order; checkpoint after each earned junction.
5. `campaign-ending-approach` — arrive at the discovered final mission with verified readiness and main-quest state.
6. `campaign-ending` — complete the terminal objective and verify its world/quest state.

Every section must be runnable from its prior earned checkpoint. Do not use `goto`, setup scripts, or patched quest variables in this campaign. Isolated setup is allowed only for a separate, clearly labeled test.

## Next research and route-planning work

1. Inspect the graph neighborhood and source/message evidence for GVARs 696, 698, 701, 706, 711, 712, 959, 960, 962, 1017, and 1236, plus the corresponding quest stage writers and readers.
2. Resolve the Elko big-trouble trigger, what it changes on the map, and how Elko opens Shelter; finish prerequisites and save before any point of no return.
3. Trace campaign-relevant dialogue and map transitions through the Shelter, Vegas, Wendover, NCR/Vault 15, Vault 22/radio, Cedar City, and Red Sands branches until they converge; locate the true ending state.
4. Select a coherent low-noise path through those dependencies, identifying survival detours only at real readiness gates.
5. Write the campaign manifest and local section specs in sequence. Run one section at a time; each pass should leave a checkpoint and concise digest for the next.

Do not launch another blind town sweep as a substitute for these steps. Chaos crawling remains a later stress-test mode.
