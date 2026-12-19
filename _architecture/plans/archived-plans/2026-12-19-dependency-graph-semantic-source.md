# Make the dependency graph the semantic source

Session: 19-12-2026. Status: done.

## Context

The approved semantic runner roadmap uses a procedure/effect graph as its model, but it does not explicitly establish this project's dependency graph builder as the upstream source for vanilla and mod profiles. Phase 2 says the route graph models procedure options and effects, while `tools/route/adapter.ts` independently walks a loose `--mod` folder for `scripts.lst` and `.msg` data. This leaves vanilla archive-backed resources unresolved and duplicates work the builder already performs.

Evidence gathered on 2026-12-19:

- The builder exports procedure calls, branches, dialogue options, effects, and `uses message file` edges with message IDs and resolved text. Its `scanner.js` can exclude base archive scripts unless `--include-base` is set.
- The first vanilla command was not a valid complete scan: it used the whole run folder as project input without `--include-base`, picked up old `f2-sessions/*/setup-*.int` artifacts, and excluded many base scripts. Astra's inspection found 93 of 538 script nodes came from prior sessions and 843 scripts were unscanned. Treat the 68 MB output as an invalid experiment, not a representative graph.
- The first Mutants Rising command scanned only `mods/mr` plus base archives, not the complete runtime's `mods_order.txt` layering. Its 88 MB result is also only a selected-overlay experiment, not full profile precedence.
- `scanner.js` already resolves literal message-list operands to message-file edges and stores message text in edge evidence, but option records omit the message-list operand and option opcode offset; script nodes only expose a `listed` boolean, not all 1-based script-list matches.
- Route adaptation currently re-scans loose files. In the first vanilla index it reported 250 missing dialogue files and no `scripts.lst`, even though archive resources are represented in builder output. Specific option data also shows distinct script relationships: vanilla `ccfak9/Node001` option 104 targets `Node002` and uses `cck9.msg`; Mutants Rising `cedi1b/node043` option 637 targets `node046` and uses `cedi1.msg`.
- Generated graph snapshots are large; keep them in temporary/profile cache storage, not tracked source or session folders.
- The dialogue reference confirms the full menu flow: `start_gdialog` -> `gsay_start` -> reply/options -> `gsay_end`; handlers may be empty (a declared empty `NodeEnd` is the normal way to end dialogue), and `giq_option` entries can be hidden by IQ conditions. A missing traced effect is not evidence of an exit.
- Repository research covers dialogue/message integration, skill checks, barter, quest display state, reputation tables, party control, and combat. Dialogue handlers can start, finish, or block quests; change global/town reputation; alter NPC reaction, hostility, death, or party state; award/remove items, caps, XP, stats or skills; enter combat; open barter or party-control modes; change maps/end the game; schedule delayed work; or have no tracked effect. One handler can mix effects. Preserve multiple guarded effects instead of forcing a single outcome.

This plan amends the roadmap's foundation, not its workflow goals. Live Phase 2 acceptance remains on vanilla Fallout 2; mod graph/index support is a library compatibility check.

## Architecture

Use the builder output as the canonical static model: it supplies script/procedure relationships, branch guards, dialogue option targets, effects, message-file relationships, and evidence. The route adapter converts that model to semantic goals and candidate routes; it must not manually reconstruct procedure or option connectivity from source files. Preserve every declared procedure name/index, including handlers with no tracked operations; classify a zero-option handler such as `NodeEnd` as a candidate exit and keep unresolved targets distinct from exits. Add exact call-site metadata to graph options/messages so they join by script, procedure, opcode offset, message-list ID, and message ID. Keep direct-string and dynamic message operands unresolved. A profile identifies the complete runtime root, engine, language, builder version, selection flags, graph hash, and effective content manifest. Store generated snapshots in a profile cache and reuse while builder identity and effective manifest match; refresh only on demand or source/builder change. Do not rebuild on every script/session launch. Exclude `f2-sessions/`, `f2-checkpoints/`, `f2-timeouts/`, and `savegame/`; follow `mods` junctions/symlinks with cycle protection so mod layers are included. Use the configured game folder directly and launch the fork engine executable from its own build bundle with the game folder as the working directory; do not overwrite the game's executable. Limit each game folder to one active session. Create a per-session game copy only after an explicit `--instance yes` request for parallel use. Keep the distributable fork build inside this runner repository when the bundle is established; external `engineExe` paths remain supported for development. Vanilla can be scanned from a clean empty project plus `--game-dir <vanilla> --include-base`; a mod runtime is scanned from the full root with `--include-base` and those excludes so `mods_order.txt` and loose mod text are respected. CE's live menu supplies fresh speaker/script, handler, and menu-generation identity; each choice is revalidated by CE. Live reads must prove an unsatisfied baseline and the effect after dialogue settles.

## Deliverables

- [ ] In the builder source under `../jookoi-fallout2-modder-ce-fork/.agents/skills/jookoi-fallout2-modder/`, add `--language`, early directory pruning for `--exclude`, symlink/junction traversal with cycle protection, and root-only archive enumeration for `--game-dir`. Exclude save folders. Emit procedure-table names and indices (including empty handlers), all script-list matches, and `messageListId` plus option `offset` on options and matching message-reference evidence. Mark literal/dynamic handler and message operands as resolved, candidate, or unresolved without guessing. Rebuild/check generated assets per that repo's `AGENTS.md`, then recopy changed skill files into this repository's `.agents/skills/jookoi-fallout2-modder/` copy.
- [ ] Finish graph schema and common input selection before generating reusable snapshots. Generate vanilla from a clean empty project plus `--game-dir <vanilla-gameDir> --include-base --language <lang>`; generate a mod graph from the full runtime root plus `--include-base --language <lang> --exclude f2-sessions/ --exclude f2-checkpoints/ --exclude f2-timeouts/ --exclude savegame/`. Preserve `mods_order.txt`, follow mod junctions, and report partial/ambiguous coverage. Use the same selector for generation and freshness checks; detect content changes even when size and modification time are preserved. Additions, deletions, layer order, and builder changes also invalidate snapshots. Write successful snapshots atomically.
- [ ] Update `tools/route/adapter.ts` to consume builder message-file edges and evidence, joining literal option text by source script/procedure/offset/list/message ID. Resolve script-list identity only for one match; preserve zero/multiple matches as absent/ambiguous. Remove the second loose-file walk as the source of graph facts.
- [ ] Bind route indexes, exports, and live execution to profile, engine, language, builder version, graph hash, source-root identity, and a fresh source manifest. For live use, compare the selected session instance/profile manifest with the graph's effective input manifest or regenerate; a graph's self-hash alone does not detect changed source files. Refuse stale exports and mismatched or unbound indexes.
- [ ] Reuse generated graph snapshots from a profile cache while builder identity and effective input manifest match. Refresh only by explicit request or source/builder change; record the reason and reuse the refreshed snapshot across game sessions.
- [ ] Add a deterministic non-AI graph walker over start/end script and procedure IDs. Return bounded candidate paths with call/option edges, guards, message identities, and all semantic effects. Support goal-directed search, shortest valid exit for flavor-only dialogue, and bounded option coverage. Respect known guards and forbidden effects; preserve unknown guards and unresolved destinations. Count distinct option call sites, allow bounded hub revisits, and report unvisited/unknown branches and truncation. Keep static coverage distinct from live options shown/chosen and support path/evidence lookup.
- [ ] Add negotiated CE dialogue identity: current reply-program script, active speaker, menu generation, option handler procedure name/index, message-list/message ID where present, and an option token. Procedure index zero is non-dispatchable. `perform_action` validates at queued-choice consumption and reports the handler invoked. Match current speaker/script and unique handler first; use message identity only to resolve duplicate handlers. Missing message IDs are valid when a handler is unique. Text and menu position never choose a semantic branch.
- [ ] Forward `answer.screen` internally through the named-session adapter so `TcpCeSession.screen` remains current without inserting heartbeat noise into focused events or durable logs. Poll fresh `list_actions` until the menu generation changes or dialogue exits, with a bounded timeout.
- [ ] Preserve the consequence and lifecycle inventory: quest starts/completions/blocks; ordinary and town/global reputation; NPC reaction, hostility, death and party state; item/caps/XP/stat/skill changes; skill/stat checks and failure branches; immediate combat; barter and party-control transitions; map/ending changes; timer/delayed effects; and flavor-only nodes. Keep mixed effects together, distinguish static candidates from observed live effects, and research any relevant event/state domain not represented by the builder's existing effect table.
- [ ] Require a live unsatisfied baseline for goal facts, confirmed handler invocation, and fresh settled post-transition reads. Remove positional/text/option-1 fallback from execution and replay export; export handler-based choices through the safe protocol. Missing, stale, ambiguous, already-satisfied, absent, or reverted effects produce non-success with evidence. Flavor-only shortest-exit success is a dialogue completion assertion; coverage success is bounded coverage reporting, not quest proof.
- [ ] Add focused fixtures for archive-backed vanilla input, full mod runtime layering, save exclusion, mods junction traversal, language and duplicate-script bindings, declared empty handlers, unresolved destinations, wording/order changes with stable handlers, duplicate handlers, missing message IDs, stale menu tokens at dispatch, actual handler-invocation evidence, heartbeat state, mixed consequences, flavor-only exit, bounded option coverage, already-satisfied goals, and absent/reverted effects.
- [ ] Use the vanilla graph-backed index for Phase 2's live guarded dialogue consequence and post-transition proof; use Mutants Rising as a clean build/index compatibility check, not a live acceptance requirement.
- [ ] Document repeatable vanilla and mod graph/index commands in runner usage; keep graph dumps out of default CLI output.

## Implementation sequence

1. Complete builder procedure-table and dialogue call-site schema, save/junction handling and cache input selection; validate with small fixtures and source-repo checks, rebuild required assets, and copy the maintained skill into the runner repo.
2. Generate clean vanilla and full mod-profile snapshots outside the repository; verify base/mod layering, language, save excludes, junctions and effective manifest. Keep and reuse these snapshots until their inputs or builder change.
3. Update route adaptation, index binding and a bounded start/end walker to consume exact graph evidence, preserve no-effect exits and unknown targets, model mixed effects, and distinguish candidate paths from proven outcomes.
4. Add CE live speaker/script/handler/menu identity and dispatch-time token validation. Match unique handlers; use message identity only for duplicates. Forward screen state internally and wait for fresh menu generations.
5. Add cache freshness rejection, route strategies (goal, shortest exit, option coverage), and handler-based replay/export; add fixtures for stale identity and effect proofs.
6. Require live unsatisfied baseline and settled post-transition proof; validate rewritten/reordered menus, flavor-only exit, bounded coverage, duplicate handlers and mixed effects.
7. Run Phase 2's guarded semantic dialogue acceptance on vanilla; write a concise profile-bound evidence summary. Commit stable points separately in builder, CE fork and runner repositories.

## Acceptance gate

- A clean vanilla archive graph and a full Mutants Rising profile graph include the correct base/mod layers, language, script-list matches, declared empty handlers, and dialogue evidence without ingesting runner artifacts or save data. Manifest checks detect add/delete/content/order changes and reused-instance source mismatches.
- The same handler/effect remains resolvable when displayed text and option order change; CE refreshes and validates the menu generation at dispatch for every choice and reports the handler it actually invoked. It refuses stale, missing, or ambiguous identity.
- Phase 2's vanilla dialogue attempt starts from a live unsatisfied state, confirms the chosen handler, and proves the intended effect after dialogue settles; reply text alone cannot pass.
- Flavor-only shortest-exit and bounded option-coverage reports do not claim quest success. Static branches without resolvable handlers stay unknown; only CE can confirm a live exit or actual handler invocation.
- Already-satisfied, absent, and reverted state controls fail. Heartbeat forwarding supports live screen tracking without surfacing noise.
- Profile/source identity and graph hash prevent cross-profile/stale reuse, and routine CLI output remains compact.

## Scope and constraints

- Vanilla is the live acceptance target so examples run on a standard Fallout 2 installation plus the CE test-agent fork. Mod support is required for library inputs, not for Phase 2's live acceptance.
- Change the builder's maintained source under `../jookoi-fallout2-modder-ce-fork/.agents/skills/jookoi-fallout2-modder/`, then recopy it into this repository as its `AGENTS.md` requires. This is the current CE-aligned source for this project; do not use the legacy `../jookoi-fallout2-modder/` copy. Do not edit clean upstream Fallout CE clones or game files.
- Keep CE edits in the designated test-agent fork because the current protocol does not expose live handler/menu identity. Commit the engine fork change separately from the graph-builder and runner changes. The existing roadmap and phase gates still apply.
- Do not add a generic build scheduler, scan whole user folders by default, or persist generated profile graphs in git.

## Review questions

- Can `dialogReplyProgram` plus each option's procedure index expose a stable procedure name and current script identity safely through the test-agent protocol?
- Is manifest-keyed snapshot reuse and refresh-on-change sufficient to avoid unnecessary rescans while detecting stale inputs?
- Can the existing builder tree export support the bounded path walker, or should the runner expose a focused `paths --from --to` command over the same graph snapshot?
- Is the full mod runtime root with `mods_order.txt` and runner-generated path excludes the narrowest reliable input for general profile precedence?
- Does the tracked effect/API surface cover the consequential dialogue domains needed for route acceptance, or must additional state/event readers be added before claiming complete proof?

## Fold-out

Update the route context and usage docs with the final graph/profile contract once the implementation is accepted.

## Implementation deviations

None so far.

## Implementation review (19-12-2026)

- Maintained source: `../jookoi-fallout2-modder-ce-fork/.agents/skills/jookoi-fallout2-modder/`; runner copy is byte-identical for the builder, scanner and generated viewer.
- Builder selects deterministic inputs, follows links/junctions with ancestor-cycle protection, prunes configured/save/session directories, reads root game archives only, supports language selection, and exports procedure/message/option-callsite metadata plus SHA-256 manifests. Cache refreshes on content or builder identity changes and can be forced on demand.
- Vanilla graph cache reused: 5,290 owners, 110 goals, 110,590 outcomes across 51 checksummed shards. Mutants Rising delivery: 209,067 outcomes in 105 shards; bounded traversal reports remaining branches as coverage gaps. No generated graph snapshots are tracked.
- Fixture tests validate root archive selection, save exclusion, and same-size/same-mtime content changes. Runner route suite passes 55/55, including cache invalidation and shard integrity/size bounds. Viewer HTML was rebuilt.
- Environment-only validation remains: `rebuild_demo_graphs.js` needs the ignored machine-local `skill-build/tools/demo_graphs.local.json`; `check_graph_page.js` needs a configured Chrome/Edge binary. Neither was available here. Do not treat demo graph/browser UI checks as passed.
- The Phase 2 live acceptance and scope boundary are recorded in [`phase 2`](phases/2026-12-19-phase-2-dialogue-outcome.md). This graph plan is complete; generated profile graphs remain cache artifacts outside git.
