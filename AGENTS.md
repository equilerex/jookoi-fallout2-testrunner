# jookoi-fallout2-testrunner

Standalone driver that runs a Fallout 2 mod unattended in a background window, records what broke, and reruns a case after a fix. Also drives the work of bringing Community Edition (CE) closer to sfall.

## Where things are

- Flaws seen in game: `FINDINGS.md`, written by the runner. Add one by hand when you find a flaw it cannot see.
- Starting and driving the game: read `USAGE.md`. Update it in the same change as `tools/f2.ts` or the engine agent.
- How to decide what test to write, long walkthroughs, gated places and forcing chance outcomes: `SPEC-GUIDE.md`. Read it before writing a spec.
- What a run leaves behind (folders, names, red flag severities) and how to read it: `TELEMETRY.md`. Read `digest.txt` of a session, not `session.jsonl`.
- Work memory: `_architecture/` (jookoi-paper-trail). The active plan in `_architecture/plans/` holds design, deliverables and pass checks.
- Fallout 2 knowledge (SSL, engine differences, tools, `scanner.js`): read `.agents/skills/jookoi-fallout2-modder/SKILL.md` before work that touches scripts, mods or engine behavior.
- Sibling folders in `../`:
  - `jookoi-fallout2-ce-forked`: engine fork. `test-agent` branch holds the agent, `sfall-alignment` holds behavior fixes, `main` equals upstream.
  - `forked-mutantsrising`: private. Mod fixes, recipes, routes, scenarios.
  - `fo2-mutantsrising/`: test install. Copy it to a run folder, never change it.

Plan paths are relative to `../`.

## Rules

- Do one deliverable at a time. Show its pass check result, then wait for the owner.
- Never edit `../fallout2-ce/`, `../sfall/`, `../mutantsrising/` (clean upstream clones).
- Never copy sfall code into CE (GPL-3.0 and CE's Sustainable Use License cannot be mixed). Read it for behavior, write new code.
- No game files or saves in this repo.
- `.agents/skills/jookoi-fallout2-modder/` is a copy. Change it in `../jookoi-fallout2-modder` and recopy.
