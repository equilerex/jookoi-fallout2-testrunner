# jookoi-fallout2-testrunner

Standalone Fallout 2 test runner and CE behavior-probe workspace.

## Infrastructure plan work contract (temporary)

This process guidance is being proven for the current infrastructure plan. It will be extracted into reusable guidance, then this section reduced to runner-specific rules.

- Start from the active Paper Trail item/plan, then use `_architecture/ARCHITECTURE.md` to locate owners. Workflow details: `_architecture/plans/2026-12-19-agent-work-process-architecture-and-telemetry.md`. Keep the current objective, phase, next action, and stop condition visible in the plan.
- Read code by ownership and symbol search; inspect only relevant slices. Do not reread unchanged files without a reason.
- Run the game only for a named research or validation question with expected evidence, a decision it enables, setup provenance, and finite time/action/replan budgets. No manual exploration or route-spec authoring. After a failed result, change the tool or model before one targeted rerun; never repeat an unchanged frontier.
- Record concise checkpoints at stable deliveries and at least every 20 minutes during long work. Commit each coherent work-in-progress milestone before validation; a failing validation does not block that commit.
- Follow the active plan's phase gates. Do not begin a later phase until the current delivery is reviewed.

## Required preflight for agents

Before controlling the game, read `USAGE.md`, `docs/live-control.md`, and the applicable repository skill in `.agents/skills/`. These are required references for runner commands, movement, setup, and scenario limits. Use the programmatic runner first; do not guess at controls or use screenshots as a substitute for its APIs.

When a question depends on Fallout 2 behavior, start with `.agents/skills/jookoi-fallout2-modder/SKILL.md` and its matching reference or API/hook index. Use those references before investigating engine source; consult source only when the skill's references do not answer the specific question. The desktop telemetry viewer is for the human observer. Agents should use runner command output, `session.jsonl`, and `digest.txt` for feedback.

Available game controls include `node tools/f2.ts observe` (structured map, nearby actors, tiles, hostility, distance, and click points), `click`, `point`, `toward`, `center`, `goto`, `key`, `wait`, `setup`, `run` (including the scripted `fight` step), `status`, and `monitor`. Use `observe` to identify a target, then its reported screen point or tile tools to interact. Screenshots are optional visual debugging or evidence. If combat is active, keep advancing opponent turns and player turns until combat ends or a no-progress stall is confirmed. Do not stop because many turns elapsed or the opponent still has a turn. When the player has no useful action/AP, end the turn with `space` and preserve unused AP carryover. Report an actual stall or death clearly; do not imply the fight is over.

## First references

- Runner commands, profiles and setup: `USAGE.md`.
- Scenario and walkthrough design: `SPEC-GUIDE.md`.
- Session output and findings: `TELEMETRY.md`; read the session `digest.txt` first, not the full `session.jsonl`.
- UI controls, skilldex, inventory and hands: `docs/live-control.md`.
- Quick vanilla item, critter and map lookup: `node tools/f2-catalog.ts search <term>` or `node tools/f2-catalog.ts list <items|critters|maps>`.
- Skills in this repository:
  - `.agents/skills/jookoi-fallout2-reproduce-issues/SKILL.md` — live probes and reproductions.
  - `.agents/skills/jookoi-fallout2-e2e-test-planning/SKILL.md` — campaign route planning.
  - `.agents/skills/jookoi-fallout2-modder/SKILL.md` — SSL, prototypes, scripts, engine behavior and mod data.

## Development roadmap

- `_architecture/plans/2026-12-19-semantic-live-test-runner-implementation-plan.md` is the central, authoritative status item. Read it at task start and each checkpoint; follow its current focus and linked plan.
- Keep it continuously current: update immediately when work is added, paused, resumed, completed, or focus changes. Update before commits, phase transitions, and handoffs. Link cross-cutting detours and preserve the paused phase's status. Keep details in linked plans.

## Fast demo workflow

Prefer one session and batch related setup into one call. Use `vanilla` for standard Fallout 2; sessions use the configured game folder directly by default.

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
- Never edit clean upstream clones `../fallout2-ce/`, `../sfall/` or `../mutantsrising/`.
- Do not copy sfall code into CE; read behavior and write new code.
- Keep game files and saves out of this repository. The fork engine is bundled under `engine/` and runs with the configured game folder as its working directory. The runner uses that game folder directly; it never creates copies unless `--instance yes` is explicitly supplied for a parallel run.
- After a probe that used `--instance yes`, stop its session and remove that named `_runs/f2-instances/<profile>/<session>` folder unless the user asks to preserve it for follow-up.
- Use walkthroughs as background for unfamiliar mechanics. Derive routes from the selected profile graph and live observations. Keep published walkthrough sequences out of scenario specs.
- Unattended route runs must have finite time, probe, repair, and live-replan budgets. Stop on repeated observed state/menu combinations, save the run report and evidence, and resume from that checkpoint instead of retrying an unchanged frontier. A long run without a new verified fact is not progress.
- `.claude/skills` is a symlink to `.agents/skills`; edit skills under `.agents/` only. On Windows, clone with `git clone -c core.symlinks=true` (needs Developer Mode), otherwise the link checks out as a text file.
- `.agents/skills/jookoi-fallout2-modder/` is a copy; update its source in `../jookoi-fallout2-modder-ce-fork/.agents/skills/jookoi-fallout2-modder` and recopy. Do not use the legacy `../jookoi-fallout2-modder` workspace for this CE-fork project.

Sibling workspaces: `../jookoi-fallout2-ce-forked` (test-agent branch), `../forked-mutantsrising` (private mod work), and `../fo2-mutantsrising/` (test install; copy it before use).
