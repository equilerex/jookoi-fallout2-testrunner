# Common Fallout 2 modding tasks

Use these workflows to connect the relevant files. Read the routed domain reference when you need exact syntax, data layout, or engine behavior. Keep the skill as the primary coding and review partner. Use a bundled check when it covers a concrete part of the task; recommend an extra utility only when that task needs it.

## Add or repair a dialogue exchange

1. Identify the speaker script and target engine. Inspect the project's existing dialogue flow and message file before editing.
2. Resolve the script's one-based line in `scripts.lst`. Use that value for `DIALOGUE_LIST`; the matching file is `text/<language>/dialog/<script-base>.msg`.
3. Add or edit the event flow in `talk_p_proc` and the referenced message IDs in the matching `.msg`. Keep `start_gdialog`, `gsay_start`, node calls, `gsay_end`, and `end_dialogue` in the required order. Preserve existing message IDs and project conventions.
4. Check every ID against the actual list and file. Check translated folders if the mod ships them.
5. Run `msg_lint.py` on the dialogue tree and `msg_compare.py` on the `text/` root when translations are present. Compile/check the script with the actual `scripts.lst` and dialogue directory supplied.
6. Review every warning and unchecked item. Test the conversation in the target engine, including the branch or option that changed.

If the window opens and closes without a conversation, check for missing `gsay_start` or `gsay_end` before changing the message IDs. A successful compile alone does not prove that the correct text is selected.

## Attach a script to an object

1. Identify the object type and desired event. Confirm the type supports the intended event procedure. A door or container uses the scenery/item script model, not the critter model.
2. Find the object's prototype or placed-map record and the project's script conventions. Determine whether the script is assigned in a `.pro`, `.map`, or another project-specific data file.
3. Add the source under the project's script source folder. Implement the matching event procedure. Keep declarations, script type, local-variable count, and any required project headers consistent with nearby scripts.
4. Add the compiled script's name to `scripts.lst` if it is an object script. Confirm the index and any `local_vars` allocation use the project's expected numbering. Global scripts follow different loading rules and are not listed there.
5. Compile and check with project headers, defines, engine target, and `scripts.lst` where applicable. Trace the script name from the object data through the list to the compiled file.
6. Test the actual object in the target engine. Confirm that the event fires on that object and that existing default behavior still works where intended.

When a procedure never runs, verify the object's assigned script and `scripts.lst` entry before rewriting its body. A correctly named procedure in an unlinked script is never called.

## Add a quest to the Pip-Boy

1. Find an unused, project-approved GVAR index. Check `vault13.gam`, the project's GVAR definitions, and existing scripts before choosing it. Do not reuse an index because a name looks similar.
2. Add the quest's display/state mapping to `quests.txt` and its player-facing text to `quests.msg`, following nearby entries. Preserve positional fields and existing indexes.
3. Update the quest script to write the selected GVAR value when the player starts, advances, or completes the quest. Confirm each value matches the states used by the `quests.txt` mapping.
4. Trace the full chain: script write → GVAR row → quest-state mapping → `quests.msg` text. Check that the chosen index exists and that every displayed message ID is present.
5. Review the data diff and test each state transition in the target engine. Static reference checks cannot prove the game updates the journal at the intended point.

If the quest name appears but its status does not change, compare the script's GVAR write with the exact GAM row and state values in `quests.txt` before editing the label.

## Spawn a quick test fight

Useful when testing combat hooks, AI weapon selection, or damage formulas in a throwaway save:

1. Assign teams with `critter_add_trait(critter, 1, 6, team)` (object trait `1`, `OBJECT_TEAM_NUM = 6`).
2. Trigger combat on the next tick with `attack_setup(attacker, target)`.

Handy vanilla PIDs for test scripts:

- Critters: Tough Thug `16777246`, Raider `16777454`, Deathclaw `16777224`, Giant Ant `16777598`
- Items: Combat Knife `236`, Sharpened Spear `280`, .223 Pistol `241`

## Scope and evidence

For either task, report the files changed, checks run, unresolved warnings, and any behavior that still needs a game test. Include file and message/script IDs where useful. After fixing a reported issue, rerun the affected check across the full relevant scope and refresh the report.
