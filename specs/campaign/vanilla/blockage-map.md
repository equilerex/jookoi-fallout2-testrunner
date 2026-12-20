# Fallout 2 vanilla blockage map

See [first-visit Arroyo](arroyo-opening.md) for the Temple gates, optional village outcomes and bridge exit.

Status: candidate map based on user-supplied research notes (2026-12-19). These edges are hypotheses until graph/source evidence is attached. No route should infer a hard gate solely from narrative order or this document.

## Main-story and cross-town candidates

| Candidate relation | Claimed dependency/effect | Verify |
|---|---|---|
| Temple → Arroyo opening | Temple challenge completion gates normal exit/progression. | Temple completion state, actual exit and earned arrival; no forced exit. |
| Arroyo → Vic lead → Den → Vault City | Elder/Vic information leads to Vault 13; Vic's radio from Klamath or payment/other Metzger outcome frees Vic. | Separate narrative lead from the actual world-map/quest gate; identify alternate Vic outcomes. |
| Vault City ↔ Gecko | Regulator/plant outcomes or Vault City citizenship/test/pass may open access to the vault; destroying the reactor may lock out Gecko outcomes. | Exact access predicates, both resolution paths and irreversible consequences. |
| Vault City → Jet antidote → Redding | Jet sample/data and Dr. Troy produce an antidote used by Dr. Johnson. | Required access and item/state handoffs; whether prerequisites can be bypassed. |
| Vault City raider investigation → NCR/New Reno | Raiders evidence identifies Bishop; holodisk can be delivered or used as leverage. | Item/quest flags, recipients and whether outcomes exclude each other. |
| NCR/Vault 15/Vault 13 → GECK → Arroyo return | Vault 15/Vault 13 leads to the GECK; returning it triggers an Arroyo raid/next arc. | Coordinates and access alternatives, Voice Module necessity, GECK acquisition/return and trigger. |
| San Francisco/Navarro → tanker departure | Candidate graph milestones: fuel `goal:quest:1514-1500-532`, NavComp `goal:quest:1514-1501-533`, use FOB `goal:quest:1514-1502-534`, acquire FOB `goal:quest:1515-1602-512`. | These quest producers do not yet prove the actual departure condition. Link their guards/effects to tanker access; identify strict requirements, substitutes and faction effects. |
| Enclave access → ending transition | `goal:terminal:encfite:map_exit_p_proc:endgame_slideshow` is the indexed terminal objective; its projection works from the gate state. | Map the normal route to `GVAR_ENCLAVE_FRANK_DEAD == 1`; do not treat terminal producer evidence as proof of route access. |

## Candidate irreversible or mutually exclusive outcomes

| Choice in supplied notes | Claimed blocked content | Verify before route use |
|---|---|---|
| Join Metzger's slavers | NCR Rangers, freeing slaves and some companions/karma paths | Reputation thresholds, companion reactions and timing; do not assume permanent lock without source evidence. |
| Become a New Reno family's Made Man | Other families' final questlines and rival hostility | Exact promotion thresholds and whether early quests remain available. |
| Destroy Broken Hills purifier | Peaceful missing-person path, mutants and Marcus | NPC survival/hostility and alternative purifier methods. |
| Kill Westin or Carlson for Bishop | NCR/Vault City diplomacy and related ranch quests | Distinguish each target's consequences and delivery options. |
| Provoke Modoc–Slag conflict | Jonny and peaceful trade | Trigger order and repairability. |
| Kill Shi or Hubologist leader | Opposing faction's quests/base | Which tanker/fuel objectives remain available. |
| Kill Metzger before Lara's chain | Metzger permission/remaining gang-war steps | Whether the chain becomes unavailable or has an alternate method. |

## Hard-gate candidates

- Vault 13 computer: Voice Module location/access, alternate acquisition and effect on intelligent deathclaws.
- Sierra Army Depot: entry methods (skill/password/item) and turret readiness.
- PMV Valdez: FOB, NavComp and fuel dependencies; verify all alternatives. The three quest goals are candidates until path evidence establishes necessity.
- Any contested skill/item gate: record skill value, retry/random failure behavior, consumed resources and legal bypasses.

## Evidence rule

For each verified edge, record its source as a graph producer/guard/effect ID, local script/data reference, or live observation with profile and start state. Keep unsupported edges tagged `research` or `hypothesis`; update this map as source and route slices are examined. See [campaign-planning skill](../../../.agents/skills/jookoi-game-route-reference/SKILL.md).
