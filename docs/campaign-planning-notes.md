# Campaign planning field notes

Living notes from route-planning iterations. Record reusable friction, evidence and tool gaps here; keep game-specific route facts in the campaign map. Do not turn this first pass into a universal solver.

## First vanilla pass — 2026-12-19

### Useful

- Cached dependency graph provides semantic goals, state effects and procedure links without live traversal.
- Developer story/progression notes efficiently communicate intent and pacing. Treat exact order, XP, thresholds, rewards and item claims as hypotheses pending graph/source evidence.
- Assume future games provide design documents, not curated quest/gate lists. Route-reference generation must extract the first inventory and dependency hypotheses from prose; the structured Fallout 2 notes here are an unusually helpful supplement, not the expected input format.
- A graph candidate, an earned route and a live-verified outcome are different evidence levels.
- Reusable route sections need explicit incoming/outgoing state; focused quest regression may start at a compatible checkpoint and should not require canonical campaign order.

### Friction and missing pieces

- First terminal search failed at the terminal fact: no producer in its slice. This is a coverage/linkage gap; unchanged full-route retries add no evidence.
- Existing Arroyo searches: dog objective yields speculative `needs-observation` candidates with unresolved actor/character/time facts; the dog-success variant hits 8 seconds; flint search reaches the 40,000-node frontier with missing character/item/local facts. Search limits and start-state modeling need work before broader objectives.
- The graph builder already drops sound, music, fades and float messages. They are not route facts. `reg_anim_func` is the one presentation call that is still recorded.
- Do not backward-close every guard. On this vanilla snapshot the closure is one knot: 11 quest goals each pulled 1,547 actions and died at expansion 1. The knot is a handful of shared meters, found by degree, not by name.
- The objective set is completionist: every quest goal stays, including one-town jobs. `blockage-map.md` lists gate kinds (access, item handoff, irreversible faction choice, skill or item entry), not a finished quest list. Another game can add gate kinds. The search cost is the hubs below, not the number of goals.
- Current dossier is partial: dynamic script IDs, duplicate script names and callsite expansion are reported as gaps; route indexing capped repeated call contexts. Do not equate missing edges with an impossible game path.
- Graph/cache artifacts are local under sibling `_runs/`; record cache key, report path and provenance in the plan so later sessions can reuse them. Do not refresh unless inputs or builder identity change, or on explicit request.
- Goal IDs do not by themselves distinguish required main gates, optional XP/readiness tasks, alternate methods, order constraints, or side effects. Map those relationships before creating executable specs.
- Character-build feasibility, skill/action risk, combat readiness, travel cost and quest lockouts must be modeled only when they affect the selected route. Unknown values stay unknown.
- Validation runs use the configured vanilla profile and original local game folder with the repo's bundled CE engine when selected; ordinary runs do not copy game files.

### Which variables to follow

This cut is in the backward slice from [`system-lifecycle.md`](system-lifecycle.md). Follow the edges of the goal being queried. A guard on a grouped meter stays on that edge. It is not a path into every other quest that writes the meter. Another quest is adjacent only when this goal's producer reads or writes that quest's own variable. The survey reports direct quest links in `neighbor-quests.csv`. The builder still records every edge. The index still lists every goal. The pack, the spec, and the live run decide what a route means. Do not copy a Fallout name list into another game.

Join every read and write of a stored variable through its identity first. On this snapshot the same reputation cell is written as `GVAR_PLAYER_REPUTATION` and read as `global_var(0)`. Counting those apart hides the hub.

| Class | How to recognize it in any game | Survey |
|---|---|---|
| Quest variable | A quest node links it with `tracked by`. | Follow its writers. |
| Shared meter | Read by a large fraction of scripts, and not quest-linked. Reputation and karma are this class. | Keep every read and write on the quest step. The route carries the running value from its start state and its own steps. Do not search the other scripts that also write the meter. |
| Side-effect bundle | The same set is assigned together, and every member is only `0` or `1`. | Slice-stop annotation only. Each member keeps its own value. The mapping plan has the no-merge test. |
| Local timer or dead flag | Few writer scripts and few reader scripts. | Follow when a quest or the current section uses it. |
| Unread scratch | Written widely, read by nobody, including script-local slots. | Drop. |

A procedure name that appears on a large fraction of scripts is shared machinery for that game. Do not enter a search through it unless that procedure writes the goal variable. On this snapshot that is `start` (1,436), `checkPartyMembersNearDoor` (1,261), `map_enter_p_proc` (1,066), `look_at_p_proc` (977), `description_p_proc` (972). `map_enter_p_proc` still counts when it writes the goal.

Vanilla cache `f28265dd`, 1,452 scripts, 101 quest-linked variables. Median quest variable has 2 writer scripts. The busiest has 42. Cutoff used below: on the order of hundreds of scripts.

| Variable | Writer scripts | Reader scripts | Class |
|---|---|---|---|
| Nine karma titles | 617 | about 320 | One boolean group. Each write is `0` or `1` (2,515 of each). 292 procedures write exactly these nine. 879 of 1,200 karma procedures also write player reputation, and that write is computed. The titles are the flag face of that counter. |
| `GVAR_PLAYER_REPUTATION` (`global_var(0)`) | 614 | 620 | Relevant. 167 procedures that write a quest variable also guard on it. |
| Champion, berserker, childkiller, good monster, bad monster | 153 to 576 | 571 to 576 | Relevant as guards on quest steps. Not a separate search. |
| Town reputation (`GVAR_TOWN_REP_*`) | 43 to 72 | 1 to 7 | Keep. Too small to be the search cost. |
| Quest variables such as `GVAR_DEN_GANGWAR` | 8 | 8 | Follow. |
| `GVAR_MODOC_GHOST_SEED_PIP` | 8 | 8 | Follow. Seven procedures that read it also kill. That kill belongs to the quest. |
| Meltdown, contamination, Frank-dead and the other `*_TIMER` / `*_DEAD` names | small | small | Not the noise. Follow when that quest is the goal. |
| `script_variable[25]` | 145 | 0 | Unread scratch. |

### What a story survey follows

Counted on vanilla cache `f28265dd`, graph schema 2. 1,452 scripts, 34,181 procedures, 60,534 `set_global_var` calls.

| Layer | Count | Use for story progression |
|---|---|---|
| `quest` | 110 | Yes. Each quest has `shown_when` and `completed_when`. These are the goals. |
| `variable` | 580 | Follow quest-linked variables. Classify the rest with the degree rules above. |
| `script` | 1,452 | Only `talk_p_proc`, `use_p_proc`, `spatial_p_proc`, `map_enter_p_proc`, `map_exit_p_proc`, and the dialogue nodes those reach when the node writes the quest global. |
| `map`, `town` | 152, 45 | Location of a gate. Not a search node. |
| `message-file`, `message-id` | 801, 1,970 | Line evidence. Not state. |
| `api`, `hook` | 425, 17 | Engine catalog. Not a route step. |

| Procedure | Count | Story survey |
|---|---|---|
| `talk_p_proc`, dialogue `Node###` | 753 talk procs | Follow when the node writes the quest global. |
| `use_p_proc`, `spatial_p_proc`, `map_enter_p_proc`, `map_exit_p_proc` | `use` 351, `map_enter` 1,066 | Follow. These are entry, exit and object gates. |
| `destroy_p_proc`, `use_skill_on_p_proc`, `timed_event_p_proc` | 771, 931, 689 | Follow only when the section is about that death, skill gate or delay. |
| `map_update_p_proc`, `combat_p_proc` | 513, not a story entry | Skip. Background tick and fight bookkeeping. |
| `look_at_p_proc`, `description_p_proc`, `critter_p_proc`, `damage_p_proc`, `pickup_p_proc`, `start` | 977 to 1,436 | Skip. Already not route triggers. |
| `checkPartyMembersNearDoor` | 1,261 | Skip. Shared door helper, not a quest stage. |

| Effect | Count | Story survey |
|---|---|---|
| `set_global_var` on the quest's own global | part of 60,534 | Follow that write and the quest globals in its guard, one hop. |
| `set_local_var`, `set_map_var` | 16,339, 1,586 | Same script or same map only. An LVAR with no `local_vars` is always -1. |
| `load_map`, `mark_area_known`, `set_exit_grids`, `party_add`, `party_remove`, `endgame_slideshow` | 82, 130, 104, 46, 92, 1 | Record as the transition. Do not search the whole map graph to "produce" it. |
| `obj_lock`, `obj_unlock`, `obj_open`, `obj_close` | 553, 683, 90, 235 | Record when the section is about that door or container. |
| Karma titles and generic reputation on this snapshot | 45,270 karma writes | Shared meters. See the class table. Another game finds its own meters by degree. |
| `give_exp_points`, item and caps changes, `critter_mod_skill`, `set_critter_stat` | 1,671 and nearby | Requirement or reward on the row. Not a producer search. |
| `script_variable`, procedure `local[N]` | 56,076 script writes, 6,987 frame writes | Drop. Not saved. `local[0]` is an unnamed slot, not a quest variable. |
| `reg_anim_func`, `set_obj_visibility`, `game_ui_disable`, `start_gdialog`, `create_object_sid`, `destroy_object` | 1,334, 885, 85, 1,222, 5,102, 4,222 | Drop for the story survey. Animation, show/hide, UI lock, "begin talking", ambient spawn. |
| `play_sfx`, music, fades, float messages | absent | The builder never records them. |

Character SPECIAL, skills, perks and traits come from the route request. Nothing in this graph produces Intelligence. An unset stat is an unspecified build, not a missing world event.

### Future route families (not current scope)

- Build profiles: low/high Intelligence, strength melee, firearms, explosives, and other skill-dependent paths.
- Objectives: main story, optional completionist, speedrun/resource-minimal, deliberate break/chaos, and isolated quest regression.
- Preserve composable sections and state contracts so tests can reuse quests in different orders when prerequisites permit. Do not assume one linear order fits every objective/build.

### Vanilla mapping measurements

On f28265dd schema 1, all three Den slices fell from 1,547 to 126 actions. Den flags 446 and 445 alone have 37 and 26 producers. Blocking every ungrouped global would reduce Vic to five actions but discard ordinary dependencies. Treat action counts as comparative evidence, not a threshold; audit retained guard and quest-variable edges. The graph-only survey retains 110 goals, including two without producers (1503-408-108 and 1505-601-396).

The graph retains 1,178 writer-procedure identities for each of cells 37–45, all with binary values. Some script-variable edges have `count` greater than their capped evidence list, so this snapshot cannot certify a complete writer set. The current matcher correctly emits no karma group without that proof. A compact complete write summary in the graph is a follow-up; each title and computed player reputation remain separate facts meanwhile.

### Follow-up candidates

- Inspect existing vanilla Arroyo dog/flint route searches before any new graph query; use prior outputs when their cache key matches.
- Improve route summaries to show missing producers, producer links, guards, state effects, and section transitions compactly.
- Keep profile/cache provenance next to route reports; make cache reuse and stale-input decisions easy to audit.
