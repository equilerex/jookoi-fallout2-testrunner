# dependency graph mapping cleanup

Session: 19-12-2026 22:28. Status: ready.

## Context

The builder records a mapping for later tools. It is not the route. The cycle is in [`docs/system-lifecycle.md`](../../docs/system-lifecycle.md): cache, route index, reference pack, request, backward slice, bounded search, spec, live run.

The failure is in the walk, not in missing quests. The objective set stays completionist. [`specs/campaign/vanilla/blockage-map.md`](../../specs/campaign/vanilla/blockage-map.md) lists gate kinds, not the quests to keep. The baseline is the section below. Do not refresh the graph to reproduce it.

## Baseline

Artifact: [`specs/campaign/vanilla/graph-survey/goal-survey.json`](../../specs/campaign/vanilla/graph-survey/goal-survey.json). It does not store the argv. It does store the limits that ran: `expansions` 2500, `maxRunSeconds` 300, `top` 1, request `seconds` 10. Work index: `../_runs/vanilla-main-quest-work/`. Snapshot: `../_runs/f2-graph-cache/vanilla-110a4550b9fa088b4f7b/snapshot-f28265dd050b3a040a8a94c5-64ce9bbe.json`. Cache key `f28265dd050b3a040a8a94c53eeb72b459ff414bd7f7220f8a7c78995f4caa4b`, builder `2026-12-19.4`, graph schema 2. 110 goals were searched. 81 have `sliceActions` 0–9, 16 have 10–39, 10 have 40–99, 3 have 1547.

| Goal | sliceActions | expansions | stopReason |
|---|---:|---:|---|
| `goal:quest:1501-200-100` | 1547 | 1 | `top-k-found` |
| `goal:quest:1501-201-101` | 1547 | 1 | `frontier-budget` |
| `goal:quest:1501-202-550` | 1547 | 1 | `top-k-found` |

Those three are the failure set. The 10 goals in the 40–99 band are not part of this check.

## Decision

Keep every builder edge and every goal. Do not rewrite the snapshot. Identity and groups live in a separate derived file. The slice reads that file and follows only the edges defined below.

Status stays `draft` until these rules are accepted. No implementation before that.

## Derived file

Path: `../_runs/f2-graph-cache/<cache-dir>/route-mapping-<graphHash>-<mappingSchema>.json`.

`mappingSchema` is an integer owned by the route code, starting at 1. The loader accepts a file only when both `graphHash` and `mappingSchema` match. A classifier change bumps `mappingSchema`. The same graph hash must not reuse the old file.

The snapshot stays byte-inspectable. Edges keep the text they have now (`global_var(0)`, `GVAR_PLAYER_REPUTATION`, and any computed write). The derived file only adds cell ids and group records.

## Identity

A variable node already has `props.number` and `label` (`story.js` `variable(number)`).

A token is that cell when it is any of:

- the label
- the decimal `props.number`
- `global:` plus that number
- the inside of `global_var(...)` when that inside is the number or the label

`cellId` is `global:<number>`. Each alias record stores the cell id, the variable node id, the label, the number, and the surface forms actually seen. `global_var(0)` and `GVAR_PLAYER_REPUTATION` are one cell because variable 0 is labeled `GVAR_PLAYER_REPUTATION`. Neither string is deleted from the snapshot.

Count writers and readers only after this join. A token that matches no variable node stays its own unclassified fact.

## What a group preserves

A boolean group does not collapse members into one bit. Each member keeps its own value and its own unknown state. A read or write of member A is not a read or write of member B. Co-writing does not mean the members are interchangeable.

```text
members: [{ cellId, zeroWrites, oneWrites, computedWrites, otherLiteralWrites, unknownWrites }]
```

The group record is only a slice-stop annotation on those cells. The step still stores which member it read or wrote.

No-merge: if any member has `computedWrites > 0`, `otherLiteralWrites > 0`, or `unknownWrites > 0`, do not create the group. If the evidence minimum below fails, do not create the group. Those cells stay ungrouped.

## Classification

Let `scriptCount` be the number of `script` nodes. `cutoff = floor(0.10 * scriptCount)`. On this snapshot that is 145.

A procedure write set is the set of cells assigned by `set_global_var` in that procedure. `exactCount(S)` is the number of procedures whose write set equals S.

| Class | Signal | If the signal fails |
|---|---|---|
| Quest variable | A `tracked by` edge from a `quest` node ends at this variable node. | Not a quest variable. |
| Boolean group | Filter each procedure's write set to cells whose writes are all literal `0` or `1`. A bundle has at least 2 cells, appears in at least 20 procedures, contains no quest variable, and every procedure that writes any member writes the full bundle. Non-boolean side effects do not split the bundle. Keep each member's value, identity and evidence. | No group. |
| Shared meter | Not a quest variable, not a boolean-group member, and `writerScripts >= cutoff` or `readerScripts >= cutoff`. | Not a shared meter. |
| High-fanout unclassified | `writerScripts >= cutoff` or `readerScripts >= cutoff`, and the cell is not a quest variable and not in a boolean group. | Normal ungrouped fact. |
| Scratch | Route fact key starts with `script:` or `frame:`. | Not scratch. |

There is no counter-group class. Town reputation cells sit under the cutoff (43–72 writer scripts, 1–7 reader scripts), so they stay ungrouped. A name pattern is not a signal. Unknown stays ungrouped.

Quest variable wins over fan-out. If a quest variable also has `writerScripts >= cutoff`, follow it, and record `quest-variable-wide`. Do not hide it inside a group.

## Slice

Seed the queue with the goal's quest cell, or the terminal fact when the goal is a terminal effect.

An action enters the slice when one of its outcomes writes the cell being expanded.

For each guard cell F on those outcomes:

| F | Slice |
|---|---|
| Scratch, boolean-group member, shared meter, or high-fanout unclassified | Keep F on this action. Do not enqueue F. |
| Quest variable of another quest | Enqueue F. That quest id is a neighbor. |
| Anything else ungrouped, with writer scripts under the cutoff | Enqueue F. |

A neighbor quest is only a quest id reached by that second row. Two goals that both mention a shared meter are not neighbors. `matchingGoalIds` goes away.

## Survey report, separate from search

The producer report is unchanged: one row per producer of every goal, from the compact index, with no outcome shards.

A blocker row is one triple `(goal, producer, guard cell)` from that goal's own producers. It names the guard cell and whether the slice stopped on it. It does not list other goals.

A neighbor row exists only for a quest id added by the slice rule above. The check that real links survive: every neighbor quest id must be one whose tracked cell is a guard cell or a write cell of this goal's producers. A fixture where one producer writes another quest's tracked cell must emit that neighbor. The Sierra lockout, Sierra password, Skeeter part, and brain bot must remain four cells and must not form a group.

Forward search, state copies, and the per-goal clock stay out of this change. They wait until the slice check passes.

## Viewer

The page people open is generated. Edit the sources in `.agents/skills/jookoi-fallout2-modder/assets/dependency-graph/` (`app.js`, `app.css`, `app.html`). Do not hand-edit `assets/dependency-graph-viewer.html`. Rebuild it with `node .agents/skills/jookoi-fallout2-modder/scripts/build-dependency-graph.js`. This repo's skill is a copy. Edit the source in `../jookoi-fallout2-modder-ce-fork/.agents/skills/jookoi-fallout2-modder`, then copy it here, then rebuild.

Everything keeps every node and every edge, including karma titles, player reputation, and their up and down writes. That is the view where a meter shows everything it touches. Story is the filter that leaves those nodes off the canvas. Dialog and Code stay their own modes. Quest is a new button beside them in `app.html`. It is not the default. Switching views does not delete anything from the snapshot.

Quest view draws only:

- the selected quest, or every quest when none is selected
- the variable on its `tracked by` edge
- scripts with a `sets` or `reads` edge on that variable
- a neighboring quest only when the slice rule names it

It does not draw shared meters, boolean-group members, scratch, high-fanout unclassified cells, or the scripts that only touch those. Story makes the same omission for those cells, and it still draws the other scripts, quest variables, towns, and maps. Everything is where those meter nodes and their edges are visible. The variable panel, opened from Everything, still lists every Changed by and Checked by row.

`walk`, `around`, Chain 3, and Connect use the same fan-out as the route slice. `STORY` follows every `reads` and `sets` edge. From a quest variable that is not a hub, the next step is every script that touches it, and the step after that is every other variable those scripts touch. `isHub` only stops a variable with more than 20 such links, and a script with more than 60. A quest variable with 21 writers is dropped. A meter with 19 links is followed. `around` adds every `reads` and `sets` target of the town's scripts, then deletes hubs after they have already been pulled in. Those cutoffs are not the mapping rule.

When a mapping file is loaded, Story, Quest view, `walk`, Chain 3, and Connect use the slice stop table. They do not follow a scratch cell, a boolean-group member, a shared meter, or a high-fanout unclassified cell, and Story does not draw those nodes. They still walk a quest variable, including `quest-variable-wide`. `around` stops before adding those cells. With no mapping file, Story and Quest view still hide a variable `isHub` would skip, and Quest view limits itself to quests, their `tracked by` variables, and the scripts on those variables. Everything does not use that stop. It draws and walks the full graph.

What the variable panel shows, without hiding any edge:

- `cellId`, the variable node id, and every surface form (`global_var(0)` and `GVAR_PLAYER_REPUTATION` stay listed).
- The class: quest variable, boolean-group member, shared meter, high-fanout unclassified, or ungrouped.
- For a boolean-group member, the other members as their own rows, each with its own `0` and `1` counts. The panel says a read of one member is not a read of another.
- The existing Changed by and Checked by lists stay complete.

An up or down write stays the value on a `sets` edge, not a second node. Member values stay separate. This is presentation. The snapshot and the mapping file do not drop the edges.

Dialog mode today is a graph of scripts, message files, and one node per message line (`VIEWS.text`). The conversation itself is the Flow list in the side panel, and that list prints every effect before the options, including each karma `set_global_var`. That is the same noise as the map, inside one script.

Dialog keeps the Flow and List switch. Flow becomes the clean read:

- One row for what the NPC says, then one row per option: the line, the IQ or reaction tag, the condition, and the procedure it opens.
- A quest-variable write stays on the option that does it.
- Shared-meter and boolean-group writes on that option collapse to one line, such as "reputation changes", and the existing Changed by detail still lists each member.
- Scratch writes stay off Flow unless List is selected.

List stays the full procedure dump. The canvas for Dialog stops drawing `message-id` nodes. Those lines stay in the Flow text and in Everything. Message files stay on the canvas so the script is still tied to its file.

The check is visual, on the rebuilt page, against cache `f28265dd`. Everything shows reputation with both surface forms and its edges, and one karma title lists the other titles as separate members. Story does not draw those nodes. Quest view of `goal:quest:1501-200-100` shows that quest, its tracked variable, and the scripts that set or read it, and it does not draw the reputation writers. The Sierra lockout is not grouped with the Skeeter part. Dialog Flow for one `talk_p_proc` shows the spoken lines and options, with reputation as one line rather than nine `set_global_var` rows, and List still shows every effect. Code stays its own mode.

## Checks

No live game. No graph refresh.

Repeat only the failure set, slice measured, forward search not the thing under test. The 40-action figure was a heuristic benchmark, not a correctness boundary; compare with the baseline and inspect retained/stopped dependencies:

`node tools/route.ts survey --work ../_runs/vanilla-main-quest-work --out <a new directory> --goals goal:quest:1501-200-100,goal:quest:1501-201-101,goal:quest:1501-202-550 --expansions 1 --max-seconds 30 --top 1`

Pass if each goal is present, the shared-meter fan-out is substantially reduced from 1,547 actions, direct quest dependencies are retained, and the neighbor/Sierra checks pass. Record the measured counts and reduction percentage. There is no absolute action-count cap; candidate/search status is not the slice acceptance metric.

Also pass: all 110 goals still present in a graph-only producer report. `global_var(0)` and `GVAR_PLAYER_REPUTATION` share one `cellId`, and both strings still occur in the snapshot.
The nine karma titles form one boolean bundle when all procedures that write any member write all nine, including procedures with additional computed reputation effects. Keep every title as its own cell. Sierra lockout/password and Skeeter/brain-bot facts remain independent.

## Out of scope

Rewriting the builder effect list. Music and fades are already absent. Dropping side quests. Live play. A new solver. Frontier heap work before the slice check passes.

## Deliverables

- [x] Derived mapping file, schema 2, no snapshot rewrite
- [x] Classifier with the no-merge rules above
- [x] Slice stops on group members, shared meters, scratch, and high-fanout unclassified facts
- [x] Producer report still covers every goal. Blocker rows are per-goal triples. Neighbor rows are quest-variable edges only
- [ ] Failure-set check: compare three goals to baseline; verify hub fan-out reduction and retained quest edges
- [ ] Viewer sources updated, HTML rebuilt, Everything unchanged, Quest view added and checked on `goal:quest:1501-200-100`
- [ ] Search copies and the per-goal clock, only after that check passes

## Fold-out

- Slice and group rules stay in [`docs/system-lifecycle.md`](../../docs/system-lifecycle.md). Measurements stay in [`docs/campaign-planning-notes.md`](../../docs/campaign-planning-notes.md). The viewer walk stays described in the modder skill's `references/setup-and-tools.md`.

## Implementation deviations

- Pinned-cache rerun: all three Den goals slice to 126 actions (91.9% fewer than 1,547). Graph-only report retains 110 goals, 1,499 producer rows, 1,264 blocker rows and 2,472 neighbor rows. Mapping schema 2 still emits no karma group because capped graph evidence does not prove complete writer sets. Do not claim grouping until graph evidence can support it.
- Builder source changed from 2026-12-19.4 to .5: added `--lang` alias, corrected option validation, normalized embedded API TSV newlines and updated builder identity. Route graph cache already keys on builder identity; adapter needs no schema-specific change. Keep the .4 snapshot pinned for this comparison and use a separate work index when checking .5.

- The 40-action cap was removed at the user's direction. Acceptance compares to the pinned 1,547-action baseline and audits edge relevance; no absolute slice-size threshold remains.
- Pinned checks in _runs/cleanup-check-a and _runs/cleanup-all-a. All 2,472 neighbor rows checked against producer guards or snapshot procedure writes. 1,264 unique blocker triples. Sierra and Skeeter checks passed. node --test tools/route/mapping.test.ts passed.
- Rebuilt both viewers. Offline Chrome on f28265dd showed 5,553 nodes in Everything, 2,323 in Story, four in Vic Quest. bcjones Flow/List retained 52 options with 9/122 effect rows. Karma member display remains unverified because no group qualifies. CE fork and runner HTML match after line ending normalization. Comparison against local origin/main found no committed style or app.js divergence.

- Tracked CE fork copy retained for standalone clones. Builder 2026-12-19.5 carries upstream language alias and unscanned count, with deterministic embedded TSV. Offline comparison of bcjones exposed an Everything selection flood through reputation. Restored upstream highlight limits independently of explicit path traversal. No graph refresh.

- Stock main and ce-fork share graph sources and builder, with separate API tables, hooks and validators. Each regenerated the four public examples under docs/examples, builder 2026-12-19.5. Offline Fallout 2 save/reopen retained 5,262 nodes on both. Restoration has nine source-only scripts. Check git worktree list before and after generation because switching branch during a build can mix artifacts.
