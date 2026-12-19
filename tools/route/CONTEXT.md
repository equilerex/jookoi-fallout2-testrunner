# CONTEXT — route tooling
updated: 19-12-2026 01:25

## What this is

Route discovery, proof, and named-session operator tools for Fallout 2.

## Why it's built this way

The named-session adapter sends CE protocol requests through the selected `f2.ts` HTTP endpoint. The runner descriptor owns the process, profile, port, token, game folder, and record path. Detaching closes only the local adapter.

## Gotchas

`auto --live --session` skips the route loop's clean replay because that replay can reset or reload the attached game. Keep protocol response mappings in `session-adapter.ts` aligned with CE response types.
