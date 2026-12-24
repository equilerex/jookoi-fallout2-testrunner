# Dialogue and message files

Use the shared `dialog/<script-base>.msg` binding for dialogue IDs. CE and the original engine share the core flow, with several message lookup differences that matter for portability.

## Dialogue flow

These are native opcodes in CE and the original engine. Match the opcode name in the first column of `assets/api-index.tsv` for its signature and support.

| Opcode | Role |
| --- | --- |
| `start_gdialog(msgFileNum, who, mood, headNum, backgroundIdx)` | Starts dialogue for a speaker and selects message list, head, mood, and background. |
| `gsay_start` | Clears the reply history and the options. Call it once, after `start_gdialog`. |
| `gsay_end` | Shows the reply and options and runs the conversation until it is over. |
| `end_dialogue` | Closes the dialogue window. |
| `gsay_reply(msg_list, msg_num)` | Sets the NPC reply line. |
| `gsay_option(msg_list, msg_num, target, reaction)` | Adds a player response and target procedure. |
| `giq_option(iq_test, msg_list, msg_num, target, reaction)` | Adds the response only when its IQ condition passes. |

`gsay_reply` and the option opcodes also accept a string where the message number is expected. Both engines route that through a direct-text path. Integer IDs use the message list lookup. See CE `interpreter_extra.cc:3875-3904, 3958-4018` and original `intextra.c:4988-5045, 5141-5215`.

CE also has a `start_gdialog_fix` content setting that changes which object supplies the initial reaction when dialogue starts outside `talk_p_proc`. The original engine reads the current dialogue target (`fallout2-ce/src/interpreter_extra.cc:1947-1972`; original `fallout2-re/src/int/support/intextra.c:2497-2515`).

The order in `talk_p_proc` is fixed: `start_gdialog`, `gsay_start`, call the first node, `gsay_end`, `end_dialogue`.

**Nothing is shown before `gsay_end`.** `gsay_reply` and the option functions only store what to show. `gsay_end` opens the conversation loop on both engines (CE `interpreter_extra.cc:3866`, `game_dialog.cc:1329`, original `intextra.c:4980`). A script without it compiles, and the player sees no conversation.

A node sets one reply and adds its options. Choosing an option runs its target procedure, which sets the next reply and options. The conversation ends when the target procedure adds no option, so an empty `NodeEnd` is the normal way out.

Declare target procedures before they are called. SSLC otherwise reports an undefined procedure when the compiler sees a forward call. Use identifiers for option targets. A procedure name stored only as a string can be removed by the compiler.

```ssl
#define DIALOGUE_LIST 1

procedure Node001;
procedure NodeEnd;

procedure talk_p_proc begin
    start_gdialog(DIALOGUE_LIST, self_obj, 0, -1, -1);
    gsay_start;
    call Node001;
    gsay_end;
    end_dialogue;
end

procedure Node001 begin
    gsay_reply(DIALOGUE_LIST, 100);
    giq_option(4, DIALOGUE_LIST, 101, NodeEnd, 50);
    giq_option(-3, DIALOGUE_LIST, 102, NodeEnd, 50);
end

procedure NodeEnd begin
end
```

`DIALOGUE_LIST` must equal the script's one-based line number in `scripts.lst` for this pattern. The message file must be `text/<language>/dialog/<script-base>.msg` and contain IDs `100`, `101`, and `102`. A matching file without a matching list number is not enough.

## Message IDs and files

`message_str(list, msg_num)` takes a one-based script message-list ID and a message ID. The engine converts the list ID to a zero-based `scripts.lst` index, removes the script extension, then loads `text/<language>/dialog/<script-base>.msg` (`fallout2-re/src/game/scripts.c:2574-2608`; `fallout2-ce/src/scripts.cc:3142-3178`).

Use the script's list number and its matching dialogue file together. Keep the pair explicit in source so static tooling can resolve it.

| Case | Original engine | CE |
| --- | --- | --- |
| `message_str` message ID below 1 | Returns `Error`. | Opcode accepts ID 0, but not negative IDs. |
| Missing ordinary ID | Lookup returns the `Error` string. | Lookup returns the `Error` string. |
| `(list, message) = (0, 0)` or `(-1, -1)` | Empty string sentinel. | Empty string sentinel. |
| Duplicate ID in one file | Later entry replaces earlier entry. | Later entry replaces earlier entry. |

Sources: original `intextra.c:3941-3974`, `scripts.c:2621-2633`, `message.c:335-375`; CE `interpreter_extra.cc:3061-3087`, `scripts.cc:3191-3205`, `message.cc:422-480`.

> [!WARNING]
> Do not use message ID `0` in shared dialogue. CE's opcode boundary accepts it, but the original engine returns `Error`. The `(0, 0)` sentinel is a separate special case.

CE falls back to English if the configured localized file is absent. If the localized file exists, CE also merges English entries for IDs missing from the localized file (verified on CE). Original source loads only the configured language path (`fallout2-ce/src/message.cc:219-273`; original `fallout2-re/src/game/message.c:161-235`). Do not assume original-engine fallback behavior matches CE.

## IQ and skill checks

`giq_option` adjusts player Intelligence by Smooth Talker rank before testing the threshold:

- Nonnegative threshold: option appears when adjusted Intelligence is at least the threshold.
- Negative threshold: option appears when adjusted Intelligence is at most the absolute threshold.

Both engines implement this condition in `giq_option` (`fallout2-ce/src/interpreter_extra.cc:3958-4018`; original `fallout2-re/src/int/support/intextra.c:5141-5215`).

The API matrix marks `using_skill`, `roll_vs_skill`, `do_check`, and `is_success` as available in both engines. Note that `roll_vs_skill` rolls in global scripts since CE b9d180c2, in the fork too (source, not tried in game). Older builds returned `0` without rolling when called from a global/setup script (no script ID). `skill_contest` and `roll_dice` are registered names but unimplemented stubs in CE and the original engine; both report `SCRIPT_ERROR_NOT_IMPLEMENTED` and push `0`. The validator now reports those calls as unsupported. `skill_contest` given critters, as its signature asks, stops the script with `integer expected` (verified on CE).

## Barter modifiers

`gdialog_mod_barter(mod)` opens the barter UI with a percentage modifier. `gdialog_set_barter_mod(mod)` stores the modifier used for the current dialogue's barter UI. Both are available in CE and the original engine (`fallout2-ce/src/interpreter_extra.cc:4128-4135, 4827-4833`; original `intextra.c:5413-5430, 6496-6518`).

The original pricing code applies the modifier as `(mod + 100 - Master Trader bonus) / 100` to the skill-adjusted value (`fallout2-re/src/game/inventry.c:3934-3960`). A zero modifier is neutral; positive values increase prices and negative values reduce them. Source comment describes the modifier as a percentage (`fallout2-ce/src/game_dialog.cc:324`). Test the actual trade in each target engine when balance depends on exact rounding or perks.

## Portable `.msg` rules

Each entry has three brace-delimited fields: numeric ID, audio name, and text. Both engines load those fields in that order (`fallout2-ce/src/message.cc:294-317`; original `fallout2-re/src/game/message.c:195-221`).

- Keep each field below **1024 bytes**. The shared safe limit is 1023 payload bytes.
- Newline bytes are excluded by the current linter's length check; carriage returns count.
- Do not repeat IDs. Later entries replace earlier entries in both engines.
- Keep message IDs positive for shared `message_str` and dialogue calls.
- For translated mods, include complete localized files when targeting the original engine. CE supplies English fallback entries; original source does not.

The original parser allocates 1024-byte field buffers but checks the length after writing the byte or NUL terminator. At a 1024-byte payload, it writes past the buffer (`fallout2-re/src/game/message.c:169-171, 433-470`). CE rejects a field once it reaches 1024 bytes (`fallout2-ce/src/message.h:12`, `message.cc:511-562`). On CE a 1024-byte field makes the whole file fail (verified).

Run the linter on the mod's `text/` root. It recursively discovers every `.msg` under that tree, including each language and its `dialog/` and `game/` subfolders; pass the root once instead of maintaining a list of dialogue paths. To find untranslated file/ID gaps across languages, run the comparison utility on the same root:

```bash
python "<skill dir>/scripts/msg_lint.py" path/to/mod/text --summary-only --report-md reports/message-lint.md
python "<skill dir>/scripts/msg_compare.py" path/to/mod/text --report-md reports/translations.md > reports/translations.json
```

## Write and check a dialogue pair

1. Find the script's line in `scripts.lst`. Convert the one-based line number directly into its message-list constant.
2. Name the dialogue file after the script basename, without `.int`, under `text/<language>/dialog/`.
3. Keep IDs unique and stable. Existing SSL calls point to the number, not to the line's position in the file.
4. Add one `.msg` entry for every literal dialogue ID used by `gsay_reply`, `gsay_option`, `giq_option`, or `message_str`.
5. Lint the mod's `text/` root and save a Markdown report. Compare translations with `msg_compare.py` when the mod has multiple language folders. Then compile the script and pass both the message folder and the mod's `scripts.lst` to `check_ssl.py`.

A build-time sample follows this shape and compiles for `dual`; `msg_lint.py` reports no findings. It uses a minimal one-line `scripts.lst`; replace its list number and message text for the target mod. Compilation verifies the API and literal ID binding. It does not prove that the game enters the talk procedure or displays the selected option.

```bash
python "<skill dir>/scripts/check_ssl.py" path/to/dialogue.ssl --engine dual --msg-dir path/to/text/english/dialog --scripts-lst path/to/scripts/scripts.lst

python "<skill dir>/scripts/msg_lint.py" path/to/text/english/dialog
```

If the mod supports multiple languages, run the message linter on each language directory. A successful English scan says nothing about missing translated lines. The validator can check literal IDs against one supplied message directory; it cannot prove that every installed language has the same IDs unless you scan each one. The skill workflow should then have the AI inspect report findings with their source lines, explain likely false positives, and group related issues. The AI should pass the mod's text root as the checker target; recursive discovery handles nested message files without hardcoded dialogue paths. If a malformed delimiter forced best-effort recovery, treat later findings as provisional, fix the syntax issue, and rerun the checker; the clean rerun is the final result.

## Parser behavior

The parser scans for the next opening brace, reads to the next closing brace, and repeats this three times per entry. It does not parse one entry per physical line.

| Source behavior | Authoring consequence |
| --- | --- |
| Bytes outside fields are skipped until the next `{`. | Blank lines and comments are safe only when they contain no stray `}`. |
| A `}` encountered before the next `{` is a delimiter error. | Do not put an unmatched closing brace in a comment. |
| There is no escape handling inside a field. | A literal `}` cannot be represented in a field. An opening `{` inside a field is ordinary text. |
| `\n` bytes inside a field are discarded. | A wrapped line joins without a space unless the text includes one before the newline. |
| The number field accepts optional `+` or `-` followed by decimal digits. | Do not use hex, symbolic constants, or whitespace in the number field. |
| Entries are inserted into an ID-sorted table. | Runtime lookup is by ID, not file order. |
| A repeated ID replaces its previous value. | Do not use duplicate IDs to express alternatives. |

These behaviors are implemented in CE `message.cc:281-317, 384-480, 484-570` and original `message.c:195-221, 297-375, 396-470`. The parser can store negative IDs, but `message_str` in the original engine returns `Error` for every ID below 1. Keep ordinary script dialogue IDs positive.

## Verified on CE

English, base game fonts, `.msg` files read by `message_str`.

| Case | Result |
| --- | --- |
| File saved as UTF-16LE with BOM | Whole file fails: `Error parsing number.`, every read returns `Error`. The same text saved as CP1252 reads fine. |
| Bad number field, or a stray `}` between records | The load fails and the first `message_str` returns `Error`. Records before the bad one stay in memory, so later reads of them return their text. Records from the bad one on are lost. |
| CP1252 curly quotes, dashes, ellipsis | Render correctly. |
| CP1251 Cyrillic bytes with the base fonts | Render as accented Latin letters (`0xF5`, Cyrillic ha, shows as `õ`). A Latin-looking Cyrillic letter in English text is visible to the player. |
| Message ID 0 | `message_str` returns its text. |
| The same ID twice | The later entry wins. |
| A field of 1023 bytes, then 1024 | 1023 loads. 1024 fails the whole file: `text exceeds limit`. |

The partial load follows from `scriptsGetMessageList` (`scripts.cc`): it loads only while the list is empty, and a failed parse keeps what it had added. So the same line can show `Error` once and the right text afterwards: do not judge a `.msg` file by its second read, check the log for `Error loading message file`.

## Common failures

| Symptom | Cause | Fix |
| --- | --- | --- |
| Correct line number, wrong text | Script-list index and message-list ID are off by one. | Use the one-based `scripts.lst` line. The engine subtracts one internally. |
| `Error` appears as dialogue | ID is absent, list number is wrong, or the target `.msg` could not load. | Check the script list line, resolved filename, language directory, and exact numeric ID. |
| Script compiles, option text is wrong | Compilation does not prove the text binding. A different list may contain the same ID. | Run `check_ssl.py` with the actual `scripts.lst` and matching dialogue folder. |
| Window opens and closes, no conversation | `gsay_start` or `gsay_end` is missing. The compiler does not notice. | Put both around the first node call. |
| Option never appears | `giq_option` threshold did not pass after Smooth Talker adjustment. | Check adjusted Intelligence and whether the threshold is positive or negative. |
| Option target is missing at runtime | The procedure was not declared or was removed because only a string names it. | Declare it before use and pass the procedure identifier. |
| CE shows English text but original shows `Error` | CE fills missing localized IDs from English; the original engine does not. | Add the missing ID to each language file used by the original engine. |
| Duplicate line behaves like one line | Both engines replace the earlier entry with the same ID. | Give each distinct line its own ID. |
| Message file fails near a long line | A field reaches the 1024-byte boundary or has malformed braces. | Keep fields under the shared limit and run `msg_lint.py`. |


## Validator implications

- Resolve literal message-list IDs through `scripts.lst`, then map each list entry to `dialog/<script-base>.msg`.
- Track `(message-list ID, message ID)` pairs. Report computed or dynamic IDs as unchecked, not missing.
- Check localized files and English fallback separately. A translation gap and a missing ID are different findings.
- Run `scripts/msg_compare.py <mod>/text` to compare each language folder against English. Missing files and IDs are warnings. Extra localized files and IDs are allowed. A warning matters for the original engine, which does not supply English fallback text. If a file has malformed data, the comparer still uses entries it could parse after recovery and marks related translation gaps provisional. Use `--report-md` to save a review report: missing IDs include the reference text and audio field; parse issues include the reported line plus adjacent source lines, so findings can be checked without resolving raw IDs alone.
- Flag duplicate IDs and fields at or above 1024 bytes. `msg_lint.py` keeps scanning after bad IDs, and makes a best-effort resync after delimiter damage at a likely complete entry. Findings after a `msg-recovery` notice are provisional. Save `--report-md` output for AI review; after fixing parse errors, rerun the checker and use that clean pass as the final result.
- Treat `skill_contest` and `roll_dice` as unsupported on both targets, even though their names compile.
- Distinguish source-confirmed facts from runtime-tested behavior. Apart from what is marked verified on CE, this reference comes from reading code.
