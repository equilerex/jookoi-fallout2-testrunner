# Desktop helper

`tools/f2-viewer.py` is a small Python/Tkinter desktop companion for inspecting runner telemetry and manually controlling a live session. It uses only Python's standard library.

## Start

From this repository:

```text
python tools/f2-viewer.py
```

On some systems, use `python3` instead of `python`. Select the runner workspace at the top and choose a discovered session. The helper reads `.f2-session*.json` to find its `session.jsonl` and live control endpoint. Use **Open JSONL…** to inspect a record without connecting to a running session.

The runner opens this helper automatically after `node tools/f2.ts start` succeeds. If the helper is already open, the start command brings that same window forward and switches it to the new session. The session dropdown refreshes every two seconds, keeps ended sessions available for browsing, and the helper stays open until you close it. Use `--viewer no` to skip the launch notification. The window stays above other windows by default; drag its title bar to reposition it, turn off **Always on top** when you need to, and the next launch restores its last position and topmost preference. Set `F2_VIEWER_PYTHON` if your Python command has a different name.

The telemetry feed renders readable event summaries. Repeated engine hook IDs and script procedures are grouped across the session with call counts and time spans; expand a group to inspect calls, paged by 100 for large groups. Hook numbers map to CE names, known vanilla PIDs resolve through the bundled catalog, and other critters are labeled with their prototype number instead of a guessed name. The **Types** menu is multi-select, starts with every discovered type checked, and offers **All on** and **All off**. Search matches raw telemetry. New records append without rebuilding the list; scrolling away from the bottom pauses follow mode, and scrolling fully back down resumes it. **Pause tail** stops file updates. Select an event to see a readable summary and raw record. Text can be selected in the details panel; use **Copy selected text**, **Copy event record**, or right-click for copy options. Its dark plate, olive labels, amber controls, and blue event accents follow the dependency graph viewer's Wasteland bunker palette. Buttons and inputs use larger hit areas, clear contrast, and restrained keyboard focus outlines.

## Manual control

The control area uses buttons and selections for **Observe**, **Status**, common keys and actions, wait durations, and on-screen targets reported by Observe. Select a target, then press **Use / move to target**; the current in-game cursor mode determines how the click behaves.

Actions go to the selected session's authenticated localhost control endpoint. This keeps input serialized through the runner. Live control is available when the helper runs on the same host as the active session; offline JSONL browsing works on all supported desktop platforms.

## Requirements and limits

- Python 3 with Tkinter. Tkinter is included in many Python distributions; some Linux package managers provide it separately.
- The viewer and telemetry browsing support Linux, macOS, and Windows.
- Fallout 2 execution and its platform requirements are unchanged. The existing runner currently depends on its configured CE test-agent build and game copy.
- The runner binds its control endpoint to `127.0.0.1`; this first version does not control sessions over a network.
