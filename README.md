# jookoi-fallout2-testrunner

Runs a Fallout 2 mod unattended in a background window, records what worked, broke or got stuck, and reruns a case after a fix.

**Status:** early. You can start the game at a chosen map and drive it from the command line. Test specs and the automatic driver are not built yet.

Setup, commands and what works: [USAGE.md](USAGE.md).

## How it works

```
command line / Playwright
          |
driver library (TypeScript)
          |  JSON lines on localhost
test agent in a Community Edition fork
```

The agent is built into [jookoi-fallout2-ce-forked](https://github.com/equilerex/jookoi-fallout2-ce-forked). Nothing has to be added to the mod under test.

Plan and progress: [`_architecture/plans/`](_architecture/plans/).
