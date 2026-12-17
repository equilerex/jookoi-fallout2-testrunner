# Review Fallout 2 mod changes

Use this checklist when reviewing a proposed or existing mod change. Follow the user's symptom through the relevant source, data, text, and configuration files. Report evidence and uncertainty separately. This page guides review; it does not prove runtime behavior or replace the detailed domain guidance and available checks.

## Establish what is being reviewed

- Read the project's README and install notes before choosing what to scan. A mod folder usually sits on top of an installed game, so an ID or file the mod does not ship can still exist in the game's archives.
- Record the requested behavior, the mod folder, the changed files, and the intended engine or engines.
- For a commit, inspect the commit diff and its parent. For uncommitted work, inspect staged and unstaged changes separately. Include new, renamed, and deleted files; do not infer scope from the summary alone.
- Inspect nearby source and project conventions before judging a pattern. Check build scripts and headers for defines, include paths, preprocessing, and compiler flags that affect the result.
- Keep original files unchanged. Compare the proposed diff with the source, then review generated output in a separate build or test copy.
- When the engine target is unclear and changes the answer, ask. Otherwise state a safe assumption and assess portability.

## Choose checks by change

Run the narrow validator for changed files first. For an audit intended to identify player-facing findings, use `scripts/audit_mod.py` with `--release-dir`; it runs both scans independently, marks any incomplete step, and retains successful outputs. Triage findings against the placed-script list and MAP/PRO attachments. In this skill variant, `ce` means the sfall-aligned CE fork. Use `scripts/validate_mod.py` for a compiled-project sweep when a build is available or the change can affect engine compatibility across scripts. These checks inspect files and write reports; they do not edit the mod.

| Change under review | Run | Read alongside |
|---|---|---|
| New or changed `.ssl` | `scripts/check_ssl.py <file.ssl> --engine <ce\|sfall\|dual>` with the project's headers, `scripts.lst`, and dialogue folder when needed | `ssl-language.md`, `ssl-compiler.md`, `script-model.md`; `sfall-on-ce.md` for engine APIs |
| Decompiled or recovered script | `scripts/check_ssl.py <file.ssl> --original <file.int> --engine <target>` | `ssl-compiler.md`, `review-checklist.md`; treat decompiled source as reconstructed |
| `.msg` edit | `scripts/msg_lint.py <file-or-folder>` | `dialogue-and-msg.md` |
| Translation or locale change | `scripts/msg_compare.py <text-root> --reference english` | `dialogue-and-msg.md`; review each target language |
| Compiled mod or broad script/engine change | `scripts/validate_mod.py --mod-dir <mod> --engine <target> --out <report.json> --report-md <report.md>` | `setup-and-tools.md`, `sfall-on-ce.md`, and project compatibility notes |
| Quest or connected game-data change | Run script/message checks for changed files, then trace the data chain manually | `recipes.md` (Pip-Boy quest), `data-and-config.md`, project-specific references |

Use the full scan and individual checks together when both scopes matter. With `--release-dir`, `validate_mod.py` resolves its effective runtime resources, including archives. It still does not compile changed `.ssl`, compare all locales, or check every prototype/map/GAM/quest relationship. A graph issue export is a separate pass and must not be used as evidence that archive-backed resources are absent. A finding's existence does not establish that a player can reach it; check the graph's placed-script list and inspect attachments, while accounting for dynamic script assignments and incomplete map coverage.

## Review evidence in this order

1. Run the relevant installed check on the correct input and engine. Read findings and `not-checked` items, not just the exit code.
2. Compare the finding with the actual source and project data. Confirm the exact file, line, identifier, and nearby context.
3. For an engine or compiler claim, prefer current implementation source. Use the checked-in API and hook tables for supported names and documented behavior, then use reference documents as navigation. Treat tutorials and old guides as leads to verify. Do not rely on an old script-editor function list for argument counts or return types. Its signatures contain known errors. Use the checked-in API index and confirm missing or consequential type details against current source.
4. If a function, signature, return type, hook meaning, or engine behavior cannot be confirmed, say “not in the index” or “unknown from checked sources.” Do not infer a fact from a similar name.
5. Separate source-confirmed facts from behavior that still needs a game run.

The API index has an `args` column, but that is not a guarantee of complete argument types or value constraints. Verify argument and return types from checked source or a reliable current signature when available. Mark missing type information as unknown. Do not invent type rules to make a review sound complete.

## SSL source and compiled scripts

- Check whether the project expects a C preprocessor, custom headers, defines, or specific compiler flags. A successful compile with different inputs does not reproduce the project's build.
- `and` and `or` have the same precedence in SSL and are evaluated left to right. Require explicit parentheses where a mixed expression could be misread.
- Use `andAlso` or `orElse` when the right side depends on the left side being true or false. Plain `and` or `or` may evaluate both sides.
- SSLC optimization removes procedures and globals that are not referenced in a way the compiler recognizes. A procedure called only through a string such as `call "name"` can be removed. Do not assume a string mention keeps it. Preserve the target project's actual compile settings and compare output where needed.
- Do not use the `-n` option to hide warnings. New code should not rely on an assumed project-wide short-circuit flag.
- Check procedure calls for spelling, expected parameters, return use, side effects, and whether a conditional guard actually protects the operation. Dynamic calls and computed values may be outside the tools' checks.
- For `.int` without source, treat decompiled SSL as an approximation. It does not restore original comments, macros, or include structure. The decompiler can fail on valid scripts and can misrepresent boolean operators in some cases.
- One reproduced int2ssl bug changes `a and (b or 5) and d` to `a or (b and 5) and d` for code compiled with SSLC's `-s` option. If that pattern appears in recovered code, check it against original source or bytecode before editing.
- Before changing reconstructed code, compare it against the original `.int` with the available comparison workflow. Record any mismatch and do not claim source fidelity from a successful decompile or compile.

## Engine-specific APIs, hooks, and configuration

- Match each relevant API name in `assets/api-index.tsv`. Check the status for the actual target engine. Distinguish unsupported, partial, stubbed, and supported behavior.
- If a CE test installation is available, `fallout2-ce.exe --scan-unimplemented > scan.txt` can flag missing APIs. It can include archive contents that CE does not load and misses partial implementations. Verify each result against active mod files and source.
- Match a literal hook number in `assets/hooks.tsv`. For each registered hook, check when it runs, argument meanings, return handling, and behavior on every target engine. Same-number hooks can still differ by engine.
- Consider the order of multiple scripts on one hook. sfall and CE run the last registered first, upstream CE the first registered.
- `init_hook` is 1 only during the first run of an `hs_*.int` file, as in sfall. It stops the script on upstream CE, which does not load those files.
- Do not infer the engine from an sfall version number alone. Engine-specific behavior needs an explicit compatibility check.
- Check which file owns each setting. A key may belong to a different configuration file on CE and sfall. Do not copy settings between engines without checking current support.

## Connected files and user-visible behavior

Follow identifiers across the files they connect. Check only the relevant chain, but do not stop at the first file named in the request.

- For dialogue, trace the script's message references to the correct `.msg` file and IDs, then consider each target language and the selected engine's lookup behavior.
- For scripts attached to objects, follow script names through `scripts.lst` and the relevant `.pro`, `.map`, or `.gam` records. Check script type, index, and local-variable declarations against the project's own data.
- For quest state, follow script variable writes through the matching game-data mapping and displayed quest text.
- For configuration, confirm the setting is read by the target engine and lives in the right file. Check load order and duplicate resource names when an edit appears to have no effect.
- Do not claim that a referential check proves that the game loads the file or reaches the intended code path.

The compiled-mod scan does not check every relationship across prototypes, maps, GAM, AI, party, quest, or world-map data. For those areas, inspect the connected project files and sources manually, then state any part not reviewed. The AI review connects those references; the bundled scripts provide bounded checks, not a complete game-data validator.

## Dialogue audit report

For `.msg`-only syntax checks without compiled scripts, run `scripts/msg_lint.py <text-root> --report-md <report.md>` (and `scripts/msg_compare.py` when checking multiple languages).

For a full dialogue and text audit across compiled `.int` scripts and effective `.msg` files, run `scripts/validate_mod.py` from the mod workspace. Replace every placeholder with an absolute path and save outputs outside all scanned input folders:

```text
python "<skill dir>/scripts/validate_mod.py" --mod-dir "<mod>" --engine "<ce|sfall|dual>" --lang "<language>" --report-md "<external output>/dialogue-audit.md"
```

Add `--profile "<profile.json>"` or `--release-dir "<release>"` when available so resource layers reflect the selected runtime, and `--out "<external output>/dialogue-audit.json"` when machine-readable JSON is also needed. A mod-only scan does not establish effective archive contents. Read coverage for each selected engine before interpreting findings. A completed scan can exit 1 when it reports findings, so when stdout is blank check the exit code, stderr, and written report file.

`validate_mod.py` checks compiled `.int` literal message calls (message-list ID, call op, procedure, bytecode offset, nearby numbered `.msg` lines) together with all effective `.msg` files in the selected language, including mod-only files, and writes errors first.

Deliver **one single Markdown report** covering all dialogue and text issues with actionable findings first (errors before warnings and not-checked items). For each reported call include:

- The culprit script and exact source line, or a clearly labeled bytecode reconstruction with procedure and offset.
- The message-list number, target `.msg` file, winning layer, missing ID or actual malformed text, and the next check.
- Nearby numbered `.msg` lines so the gap or bad record can be verified (`validate_mod.py` attaches nearby lines to `msg-id-missing` and the source line to `.msg` syntax findings).

Group repeated calls by script and list without dropping any affected ID. `validate_mod.py` does not parse `.map`/`.pro` records or scan runtime `set_script`/`create_object_sid` assignments yet, so label attachment evidence **attachment unresolved** unless MAP/PRO or runtime-assignment evidence was explicitly inspected. When MAP/PRO or runtime-assignment evidence is inspected, record the map header, spatial entry, object ID, or prototype PID, state the files, layers, and assignment types checked, and use these labels precisely: **attached**, **runtime assignment candidate**, **global**, **missing list entry**, **no attachment found in scanned data**, or **attachment unresolved**.

Always mark reachability unchecked. Label missing files archive-unchecked when active archive coverage is absent, dynamic IDs not checked, and post-recovery findings provisional. Treat the historical Mutants Rising 57/124 split only as a cross-check, never as the current result. For bytecode-only findings, say that source is unavailable. For archive or attachment evidence that could not be inspected, say so explicitly.

Worked example (all paths, IDs, and lines below are synthetic fixture evidence):

| Culprit and call | Message evidence | Attachment evidence | Next check |
|---|---|---|---|
| `scripts/guard.int` · reconstructed `talk_p_proc` @ `0x128` · script ID `42` (source unavailable, bytecode reconstruction only): `message_str(42, 105)` | List `42`, target `text/english/dialog/guard.msg`, winning layer `mod:example`. Nearby lines `104: {104}{}{Stay back.}` and `106: {106}{}{Move along.}` show ID 105 missing between them. | **attachment unresolved** (MAP/PRO and runtime script assignments not scanned by `validate_mod.py`). Reachability unchecked. | Confirm whether `guard.int` is placed in MAP/PRO or assigned at runtime, then add ID 105 or fix the call and verify in game. |

## Triage a large scan

- Start from the summary and group before opening records: by file, message list and distinct missing ID. A count of records is not a count of bugs, one broken file can produce hundreds.
- A file that no `scripts.lst` line leads to is a leftover until something is found that loads it.
- Keep the first report unchanged. Mark each group confirmed, fixed in the work copy, dismissed with the reason, or unresolved.
- Odd characters or wording can be on purpose. Check the bytes and the font, and ask the author, before changing text.
- After fixing one of the tools, rerun and compare in both directions: findings gone and findings new.

## Before sharing a build

Worth mentioning when the user packages a mod for testers or players, not a rule. Development tools kept inside the mod folder are not needed to run it. One known case: Windows Defender removed `ProtoManager.exe` (Fallout2 ProtoManager, a prototype editor) on a modder's machine, so shipping it can alarm testers. That does not show the file is malware.

## Report each finding clearly

For each finding, include:

- **Severity:** error, risk, or information.
- **Evidence class:** source-confirmed defect, compatibility risk, heuristic or uncertain finding, not checked, or needs an in-game test.
- **Location:** file path and line, record, script, or ID. Include the relevant source line or a short excerpt when it helps the reader verify the claim.
- **Reason and impact:** what is wrong or uncertain, and what the player or modder may observe.
- **Next step:** a fix, a source to inspect, an input needed, or the specific runtime check that would settle it.

Keep independent findings separate. Do not promote a heuristic to a definite bug without confirming it. If damage in one malformed file may affect later parser results, mark later findings provisional and explain why.

After a fix, rerun the affected check over the full relevant scope and refresh the Markdown report. A report from before the fix does not validate the updated files. Test the behavior in every target engine when load order, timing, data loading, or engine-specific support could change the result.
