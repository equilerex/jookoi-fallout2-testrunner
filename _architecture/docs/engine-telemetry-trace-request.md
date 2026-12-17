# Engine request: script error call-site telemetry

## Evidence

On 2026-12-17, the aligned fork ran the processed MegaMod in a visible test-agent session. The player reached Temple Entrance, remained responsive, and opened dialogue with Klint. No crash was observed. The session repeatedly logged:

- `gl_pa_2.int`: `op_obj_pid: obj is NULL`
- `gl_test1_loot.int` and `gl_test2_loot.int`: `op_has_trait: obj is NULL`
- `GL_Replace_Weapons.int`: `op_obj_is_carrying_obj_pid: obj is NULL`

The runner's live telemetry panel and session record show the timestamp, script filename, opcode name, hook events, and script events. They do not identify the active procedure or instruction address at the time of each diagnostic. Duplicate errors are counted in the digest, but the live panel displays every occurrence. The record therefore cannot distinguish an intentional null probe from an accidental null operand or identify the exact call site.

## Requested engine instrumentation

For test-agent builds, attach call-site context to script diagnostics:

- owning script and active procedure;
- instruction/bytecode offset for the failing opcode;
- parent/child script-call context where available;
- operand type and null/non-null summary for the failing opcode.

Expose these fields in the existing test-agent telemetry event so the JSONL record and live panel can display them. Aggregate identical errors in the live panel, preserving first/last timestamps, count, and representative call context. Keep verbose tracing limited to test-agent builds or behind an opt-in setting.

## Acceptance checks

1. Reproduce one known null-object diagnostic and identify its procedure and bytecode offset from telemetry.
2. Trigger the same error repeatedly and verify the live view shows a count rather than flooding the page.
3. Confirm normal gameplay and existing hook/script telemetry still work with tracing disabled.

## Submission status

An attempt to create a GitHub issue in the fork was rejected because Issues are disabled for that repository. This file is the local request handoff; it has not been submitted externally.
