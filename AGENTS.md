# jookoi-fallout2-testrunner

Standalone Fallout 2 test runner and CE behavior-probe workspace.

## Choose the test

1. **“Verify this fix” or “show me quickly”** defaults to [direct control](.agents/skills/jookoi-fallout2-reproduce-issues/SKILL.md). After preflight, find the map, reuse or start the right game, teleport, set only the inputs, fire the positive case and observe. Reply with the patched result. Skip specs, extra reports, negative cases and campaign research unless requested.
2. **“Make a tiny test” or “mock this up”** uses the [same skill's tiny spec](.agents/skills/jookoi-fallout2-reproduce-issues/SKILL.md#tiny-spec). Write and run one isolated JSON case with a meaningful assertion.
3. **“Play through the quest” or “prove reachability”** uses [campaign planning](.agents/skills/jookoi-fallout2-e2e-test-planning/SKILL.md) and earned actions. A quest mentioned in a bug report alone does not require this path.

**Mutants Rising uses `--profile mutants-rising`.** Check `node tools/f2.ts sessions` for the intended live ID, profile and game folder before driving. Keep unrelated sessions untouched. Use that ID on every command. See [startup](USAGE.md#start-a-session). Runtime shortcuts do not authorize game file edits.

## Infrastructure plan work

For multi-deliverable infrastructure plans, follow `.agents/skills/jookoi-infrastructure-plan-work/SKILL.md`. The active workflow plan is `_architecture/plans/2026-12-19-agent-work-process-architecture-and-telemetry.md`; runner and game-specific controls remain in this file.

Portable work-card, targeted-reading, live-tool, evidence and handoff rules: [`docs/agent-workflow.md`](docs/agent-workflow.md). Skills should link to this shared guide instead of copying generic rules.

Short architecture lifecycle for review: [`docs/system-lifecycle.md`](docs/system-lifecycle.md).

For route-planning frictions, useful evidence and future route-family candidates, update [`docs/campaign-planning-notes.md`](docs/campaign-planning-notes.md). Keep this concise; route facts belong in the campaign map.

## Required preflight for agents

Before controlling the game, read `USAGE.md`, `docs/live-control.md`, and the applicable repository skill in `.agents/skills/`. These are required references for runner commands, movement, setup, and scenario limits. Use the programmatic runner first; do not guess at controls or use screenshots as a substitute for its APIs.

When a question depends on Fallout 2 behavior, start with `.agents/skills/jookoi-fallout2-modder/SKILL.md` and its matching reference or API/hook index. Use those references before investigating engine source; consult source only when the skill's references do not answer the specific question. The desktop telemetry viewer is for the human observer. Agents should use runner command output, `session.jsonl`, and `digest.txt` for feedback.

Available game controls include `node tools/f2.ts observe` (structured map, nearby actors, tiles, hostility, distance, and click points), `click`, `point`, `toward`, `center`, `goto`, `key`, `wait`, `setup`, `run` (including the scripted `fight` step), `status`, and `monitor`. Use `observe` to identify a target, then its reported screen point or tile tools to interact. Screenshots are optional visual debugging or evidence. If combat is active, keep advancing opponent turns and player turns until combat ends or a no-progress stall is confirmed. Do not stop because many turns elapsed or the opponent still has a turn. When the player has no useful action/AP, end the turn with `space` and preserve unused AP carryover. Report an actual stall or death clearly; do not imply the fight is over.

For gameplay combat, do not use unlimited AP. Prefer real healing: replenish Stimpaks as needed and use one below 50% health. Declare and report this survival aid in the spec/run provenance; such a run is assisted, not unmodified. Keep AP cheats for isolated action/mechanic probes.

## First references

- Runner commands, profiles and setup: `USAGE.md`.
- Scenario and walkthrough design: `SPEC-GUIDE.md`.
- Session output and findings: `TELEMETRY.md`; read the session `digest.txt` first, not the full `session.jsonl`.
- UI controls, skilldex, inventory and hands: `docs/live-control.md`.
- Quick vanilla item, critter and map lookup: `node tools/f2-catalog.ts search <term>` or `node tools/f2-catalog.ts list <items|critters|maps>`.
- Skills in this repository:
  - `.agents/skills/jookoi-fallout2-reproduce-issues/SKILL.md` — live probes and reproductions.
  - `.agents/skills/jookoi-fallout2-e2e-test-planning/SKILL.md` — campaign route planning.
- `.agents/skills/jookoi-game-route-reference/SKILL.md` — durable route knowledge packs from graphs, design notes and targeted investigation.
  - `.agents/skills/jookoi-fallout2-modder/SKILL.md` — SSL, prototypes, scripts, engine behavior and mod data.

## Development roadmap

- `_architecture/plans/2026-12-19-semantic-live-test-runner-implementation-plan.md` is the central, authoritative status item. Read it at task start and each checkpoint; follow its current focus and linked plan.
- Keep it continuously current: update immediately when work is added, paused, resumed, completed, or focus changes. Update before commits, phase transitions, and handoffs. Link cross-cutting detours and preserve the paused phase's status. Keep details in linked plans.

## Fast demo workflow

The example below is for standard Fallout 2 only. For Mutants Rising follow [direct control](.agents/skills/jookoi-fallout2-reproduce-issues/SKILL.md). Batch related setup into one call. Leave a live probe and its viewer open. Only use the final stop for a disposable demo you intend to close.

```powershell
node tools/f2.ts start --profile vanilla --session quick-demo --speed 1000 --map desert1.map
node tools/f2.ts observe --session quick-demo
node tools/f2.ts setup --json '<setup JSON>' --session quick-demo
node tools/f2.ts observe --session quick-demo
node tools/f2.ts stop --session quick-demo
```

`goto`, `setup`, spawned actors and direct state changes are patched test setup. They prove behavior from that prepared state, not that normal play earns or reaches it. Equip on the field before combat. For a short combat demo, omit dialogue crawling and spawn only the targets needed.

## Project rules

- This is the author's public repository: use `_architecture/items.yaml` and its plans for shared project work by default. Keep `_jookoi-architecture/` only for private user or machine notes; do not put ordinary project decisions there.
- Paper-trail rehydrate is a machine-level session-start hook. Check whether it is already wired before changing hook configuration; do not add a repo hook that duplicates a global one.
- Flaws the runner cannot detect go in `FINDINGS.md`.
- Keep `USAGE.md` current with changes to `tools/f2.ts` or the engine agent.
- Never edit clean upstream clones of fallout2-ce, sfall or mutantsrising.
- Do not copy sfall code into CE; read behavior and write new code.
- Keep game files and saves out of this repository. The fork engine is bundled under `engine/` and runs with the configured game folder as its working directory. The runner uses that game folder directly; it never creates copies unless `--instance yes` is explicitly supplied for a parallel run.
- After a probe that used `--instance yes`, stop its session and remove that named `_runs/f2-instances/<profile>/<session>` folder unless the user asks to preserve it for follow-up.
- CE probes may install temporary global scripts into the selected game folder. `test:fork` closes and removes them by default; `--keep` intentionally leaves them. After an interrupted probe, remove only confirmed probe-built `.int` files before treating the folder as clean vanilla.
- Use walkthroughs as background for unfamiliar mechanics. Derive routes from the selected profile graph and live observations. Keep published walkthrough sequences out of scenario specs.
- Unattended route runs must have finite time, probe, repair, and live-replan budgets. Stop on repeated observed state/menu combinations, save the run report and evidence, and resume from that checkpoint instead of retrying an unchanged frontier. A long run without a new verified fact is not progress.
- `.claude/skills` is a symlink to `.agents/skills`; edit skills under `.agents/` only. On Windows, clone with `git clone -c core.symlinks=true` (needs Developer Mode), otherwise the link checks out as a text file.
- `.agents/skills/jookoi-fallout2-modder/` is a copy. For maintenance, use the CE-fork modder skill source configured locally and recopy changed files. The runner uses the included copy.
