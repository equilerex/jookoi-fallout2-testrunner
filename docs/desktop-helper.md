# Desktop helper

`tools/f2-viewer.py` is a small Python/Tkinter desktop companion for inspecting runner telemetry and manually controlling a live session. It uses only Python's standard library.

## Start

From this repository:

```text
python tools/f2-viewer.py
```

On some systems, use `python3` instead of `python`. Select the runner workspace at the top and choose a discovered session. The helper reads `.f2-session*.json` to find its `session.jsonl` and live control endpoint. Use **Open JSONL…** to inspect a record without connecting to a running session.

The runner opens this helper automatically after `node tools/f2.ts start` succeeds. If the helper is already open, the start command brings that same window forward and switches it to the new session. The session dropdown refreshes every two seconds, keeps ended sessions available for browsing, and the helper stays open until you close it. Use `--viewer no` to skip the launch notification. The window stays above other windows by default; drag its title bar to reposition it, turn off **Always on top** when you need to, and the next launch restores its last position and topmost preference. Set `F2_VIEWER_PYTHON` if your Python command has a different name.

**OBSERVE / MANUAL** is the mode switch. In **MANUAL** the real mouse and keyboard work in the game window, speed drops to 100, and commands from tests or agents are refused, which interrupts any running `run`, `crawl` or probe. It needs an engine built with the `control` command. **Test** runs a spec from `specs/`, the fork probe suite or one of its stages (`combat` is the all-weapons test), in either mode. The list is grouped by mod (the spec's `profile`), and the test starts that mod's game, not the last run's. A test that is still running is interrupted and its game closed first, so each run starts fresh. Games of other sessions are left alone. **Spawn** adds items, or up to 6 enemies next to the player. **Set up folders** picks a target's game folder, engine, SSL compiler and script headers and saves them to `f2.local.json`; it opens by itself when that file is missing. **Start game** offers the last run or any profile in `f2.local.json` (each has its game folder and engine), and remembers the choice. **Stop game** ends the selected session.

Rows of type **RUNNER** are the test tools' own events (game starting, start failed and why, test verdict, manual mode, interrupt, stop), from `.f2-runner.jsonl`.

**Manual control** works without a running game. The first control you use, or **Start game**, starts session `manual`: **Last run** reuses the newest run's game folder and last jumped-to map, **Vanilla** uses the `vanilla` profile. Character, setup and checkpoint of the old run are not repeated. If a game is already running, the viewer uses it.

Any manual command puts that session on hold: the runner no longer kills it on a timeout or hang, and `run` or `crawl` no longer stop it when they end. Timeouts still show as warnings and errors. Release with `node tools/f2.ts hold off --session <id>`.

The telemetry feed is a table with the columns **Time**, **Type**, **Source**, **Target**, **Tile**, **Result**, **Description** and **Count**. A cell stays blank when the record has no such field. Engine hook arguments that name an actor or a tile fill those columns, the rest go to **Description**. Repeated engine hook IDs and script procedures are grouped across the session with call counts and time spans; expand a group to inspect calls, paged by 100 for large groups. Hook numbers map to CE names, known vanilla PIDs resolve through the bundled catalog, and other critters are labeled with their prototype number instead of a guessed name. Hook 23 (`WITHINPERCEPTION`) is hidden by default because it can produce a high volume of repeated checks; turn on **Show perception hooks** to include it. Wrapped log records are recovered when possible, and music playback messages are labeled and summarized. Nested objects and arrays appear as readable fields in the details panel; **Copy event record** still copies the original telemetry. The **Types** list is multi-select and starts with every type checked. It stays open while you toggle, and new types are added to it in place. A search box at the top narrows the list. **All** and **None** set every box, including types that arrive later, or only the matches while searching. Close it with Escape or a click outside. Search matches raw telemetry. New records append without rebuilding the list; your own scrolling away from the bottom pauses follow mode, and scrolling fully back down resumes it. Selection and expanded groups survive filter changes. The session dropdown follows the selected record file, so a status change or an opened JSONL file is not replaced by the auto-refresh. **Pause tail** stops file updates. Select an event to see its summary and fields. Text can be selected in the details panel; use **Copy selected text**, **Copy event record**, or right-click for copy options. Its dark plate, olive labels, amber controls, and blue event accents follow the dependency graph viewer's Wasteland bunker palette. Drag the divider to resize the feed against the event details. **Manual control** collapses to give the feed more room. On Windows the window is DPI-aware.

## Manual control

The control area uses buttons and selections for **Observe**, **Status**, common keys and actions, wait durations, and on-screen targets reported by Observe. Select a target, then press **Use / move to target**; the current in-game cursor mode determines how the click behaves.

Actions go to the selected session's authenticated localhost control endpoint. This keeps input serialized through the runner. Live control is available when the helper runs on the same host as the active session; offline JSONL browsing works on all supported desktop platforms.

## Requirements and limits

- Python 3 with Tkinter. Tkinter is included in many Python distributions; some Linux package managers provide it separately.
- The viewer and telemetry browsing support Linux, macOS, and Windows.
- Fallout 2 execution and its platform requirements are unchanged. The existing runner currently depends on its configured CE test-agent build and game copy.
- The runner binds its control endpoint to `127.0.0.1`; this first version does not control sessions over a network.
