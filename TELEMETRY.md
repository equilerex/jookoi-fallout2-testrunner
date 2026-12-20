# Telemetry conventions

What a run leaves behind, where, under which names. Read the digest, not the raw record.

## Folders (under the ignored _runs/games/<id>/ directory)

- `f2-sessions/<UTC timestamp>/` one folder per game session, name `2026-12-17T03-02-08-076Z`.
  - `session.jsonl` durable record. By default it keeps meaningful game responses, state/effect events, action intents, warnings, failures, checkpoints, and sparse heartbeat samples. Music/hook noise, ambient floats, routine observations, and polling replies are omitted. Start with `--verbose yes` to persist every entry. The active viewer reads the full in-memory stream before this filter, so it remains complete during the run.
  - `digest.json` and `digest.txt` summary of the record, written when a spec run ends and when the game exits. `node tools/digest.ts [latest|FOLDER]` rebuilds it.
  - On command or screen timeout, the runner requests `timeout-<time>.png` before terminating the CE process; the timeout record and digest link to it. If the agent cannot answer the screenshot request, that is recorded as unavailable.
  - `<spec file name>.report.json` step results of a spec run.
  - `fail-step-N.png` screenshot of a failed step.
  - `setup-N.ssl/.int` generated setup scripts.
- `f2-checkpoints/<name>/` slot copy, `<name>.json` manifest. Milestones are checkpoints with `"milestone": true`. Names: letters, digits, dot, dash. Milestones: `<town>-<what-is-done>`, for example `elko-after-corben`. Automatic per-step checkpoints: `<spec file name>-step-<N>`.
- `FINDINGS.md` (this repository for the mod under work, or the run folder for another) lasting list of distinct flaws, `F001...`, with status. Written automatically from errors seen.

## Live agent feed

`node tools/f2.ts listen [--session ID] [--types LIST] [--fields LIST] [--from now|start] [--seconds N] [--poll-ms N]` writes projected NDJSON to stdout. It defaults to new events and a bounded 30-second listen (1–600 seconds; poll 100–5000 ms). `--from start` replays the current in-memory session buffer.

Default types are dialog, meaningful events, issues/errors/crashes, action results, intent, warnings, timeout/exit and heartbeat. `event:meaningful` excludes ambient/music noise; `event` selects all events; `event:NAME` selects one event. Metadata types include `observe`, `sent`, `sent:COMMAND`, `heartbeat`, and `intent`. `--fields` is an allowlist of message keys or dotted paths; `actors[].name` projects selected array fields. `time` and `type` are always included. Pages contain at most 500 records, backlog pages are drained without polling delay, and the listener exits when the session ends. Example: `--types dialog,event:door-opened,observe --fields reply,options,map,player.tile,objects[].name`.

The endpoint projects from the live in-memory record before returning data. It does not write another durable file. The viewer continues to receive the full stream; `session.jsonl` remains meaningful-by-default and `--verbose yes` still saves every record.

## Script-error call sites

The CE test agent emits `event` records named `script_error` at occurrence 1, 2, 4, 8, and so on. Each carries `script`, `proc`, absolute `offset`, `procOffset`, `opcode`, optional `parent`, `message`, cumulative `count`, and engine-relative `first`/`last` milliseconds. On exit it emits `script_error_summary` for repeated errors with the final count. These are sparse updates, not one record per occurrence.

The driver adds one `FINDINGS.md` entry per distinct script, offset, and message, including the procedure and bytecode location in the title. The live panel updates one row per call site and the final summary replaces its sampled count. Its status line shows the current screen, heartbeat age and progress age; `errors only` and `engine log` filters keep the event list focused. `node tools/f2.ts status` reads a point-in-time status; `node tools/f2.ts monitor --seconds N` reports screen, action, meaningful engine events, and heartbeat health as they change. `digest.json` keeps the structured call-site fields and final count under `flags`; `digest.txt` includes the location, finding ID, and recorded heartbeat count. The raw record remains available for a specific trace question.

Intentional negative-test errors are declared in the session record and shown as `EXPECTED ERROR`; they do not create findings or digest red flags. A `matchUnattributed: true` rule is required when the engine's paired log line omits script/procedure fields. Probe scripts are temporary: the fork suite closes and removes them by default; `--keep` deliberately leaves the session and generated scripts for inspection.

## Severity of a red flag

Set by `classify` in `tools/digest.ts`, first matching rule wins.

- `crash`: the game exited with a code, a crash event, or no heartbeat for 60 s.
- `error`: engine or script error: `Error during execution`, `Undefined opcode`, `attempt to`, `Error:`, fatal, exception, assert.
- `warn`: `can't find`, `cannot`, `could not`, `unable`, `invalid`, `missing`, `not found`, and runner warnings (stale milestone, no manifest).

Same text with the numbers removed counts as one flag with a count. Each flag carries what the runner was doing just before (`during`).

## What an AI reads

1. `digest.txt` (about 15 lines): verdict, failure and its screenshot, red flags with counts, script-error call sites, maps, dialogs, engine events, milestones. It reflects the durable record mode selected at start.
2. `digest.json` for all flags.
3. The report for one failed step.
4. The raw record only to answer one specific question, with a search, never whole.

## Adding a source of flags

Add a rule to `rules` in `tools/digest.ts`, or record a new key in `session.jsonl` and handle it in `digest()`. Keep keys lowercase, one per line.
