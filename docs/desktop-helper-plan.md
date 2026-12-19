# Desktop helper plan

## Goal

Provide a small cross-platform desktop companion for browsing raw Fallout 2 runner telemetry and sending manual actions to a live runner session.

## Design

- Use Python 3 and Tkinter from the standard library, avoiding third-party runtime dependencies.
- Discover live sessions from the runner's `.f2-session*.json` files and let the user open any `session.jsonl` directly.
- Tail JSONL incrementally, preserve the original line for inspection, and provide text filtering, event-type filtering, pause, and follow-latest controls.
- Send manual actions through the runner's existing authenticated local HTTP control endpoint. Do not send game input directly.
- Present session actions as human-oriented buttons, presets, and observed-target selections rather than a free-form command field.
- Launch the helper automatically after every successful `f2.ts start`; do not expose a per-run viewer opt-out.
- Keep one viewer process open. Later session starts notify and focus that viewer; it selects the new session while retaining the other sessions in its refreshed dropdown. The viewer stays open after session end until manually closed.
- Keep the window movable and optionally topmost; persist its geometry and topmost preference between launches.
- Style the desktop interface to match the dependency graph viewer's dark plate, olive and amber controls, blue hover/event accents, and compact bunker aesthetic.
- Render readable telemetry rows; group repeated engine hooks and script procedures with expandable, paged occurrence details. Resolve hook IDs, argument labels, common enums and known prototype PIDs. Use a multi-select type filter and preserve the reader's scroll position when new records arrive.
- Size interactive controls for comfortable pointer use, with high contrast and clear but restrained focus indicators.

## Platform boundary

The viewer and offline telemetry browsing work on Linux, macOS, and Windows. Live controls require the app to run on the same host as the active runner session, because the runner binds its control endpoint to localhost. Fallout 2 execution remains governed by the runner's own engine and game-install requirements.

## Initial scope

Implement session discovery, file opening, live tailing, filters, readable event summaries, common action shortcuts, and observed-target controls. Defer map rendering, replay, and remote networking.
