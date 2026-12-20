# Setup and tools

Use this reference to configure the bundled checks, compile or inspect SSL scripts, and understand what each result proves. The checks are static. A clean report does not prove that the game behaves correctly at runtime.

## What the skill needs

| Task | Required inputs | Optional inputs |
|---|---|---|
| Lint `.msg` files | Python 3.10+ and the skill scripts | Output path for a Markdown report |
| Compare translations | Python 3.10+ and a `text/` root with language folders | Reference language, selected locales, Markdown report path |
| Check SSL source or compiled INT | Python 3.10+, `compile.exe`, API index, and usually sfall scripting headers | Engine, `scripts.lst`, dialogue directory, game/mod root, original `.int` for comparison |
| Decompile INT files | Python 3.10+ and `int2ssl`; a compiler is needed for flag classification | Mod root for numeric name hints, game root, parallel jobs, timeout |
| Inspect tool discovery | Python 3.10+ and the API index | Compiler, decompiler, headers, game and mod roots; missing optional paths are reported |

`f2lib.py` uses only the Python standard library. The skill does not require installing a Python package. `msg_lint.py` and `msg_compare.py` do not need the game, compiler, decompiler, or headers.

## Configure tool paths

The scripts look for paths in this order:

1. A command-line option, such as `--compiler` or `--headers`.
2. The matching environment variable: `F2_COMPILER`, `F2_DECOMPILER`, `F2_HEADERS`, `F2_GAME_DIR`, or `F2_MOD_DIR`.
3. A local `f2_local.json`.
4. Supported auto-detection locations.

Choose a local config file with `--config FILE`, or set `F2_CONFIG`. Without either, the scripts search the runner workspace `f2.local.json` (the optional `modder` object overrides compiler, headers and gameDir defaults using the keys below), `f2_local.json` in the current directory, and `~/.config/jookoi-fallout2-modder/f2_local.json`. A relative path in the JSON file is resolved from the config file's directory.

Example `f2_local.json`:

```json
{
  "compiler": "<tools-dir>/sslc/compile.exe",
  "decompiler": "<tools-dir>/int2ssl/int2ssl.exe",
  "headers": "<tools-dir>/sfall/scripting/headers",
  "game_dir": "<game-dir>",
  "mod_dir": "<game-dir>/mods/example"
}
```

All keys are optional. Keep this file local and untracked. Do not copy someone else's absolute paths into a mod, commit, or shared report. Prefer a local config file for repeated runs; use command-line options for one-off checks. The game and mod folders are inspected as inputs by the diagnostics and validators. These tools do not install into or modify them.

Run the discovery check first:

```text
python "<skill dir>/scripts/f2_info.py"
```

It prints JSON to stdout and diagnostics to stderr. It reports discovered tool versions, engine files in configured game/mod folders, header files, API and macro index status, and whether `gcc` is available. `gcc` is only relevant when reproducing a project's own build that preprocesses through it. Exit status 0 means the compiler, headers, and API index are usable; 1 means a required item is missing; 2 means the command is invalid. The output may mention optional inputs that a particular task does not need.

If discovery fails, read the `findings` and `paths` fields. Supply the missing path with an option, environment variable, or local config. Do not treat an optional game or mod directory as required for message-only checks.

## Scan for missing CE APIs

If the user has a Community Edition test installation configured for the mod, CE has a built-in `--scan-unimplemented` diagnostic. Run it from a disposable CE test copy:

```text
fallout2-ce.exe --scan-unimplemented > scan.txt
```

Let the game reach its main menu, then close it so the scan output is complete. Review every reported script and API against the mod's active files. The scan can include files in archives that CE does not load, such as `sfall.dat`, so a match is not automatically an active incompatibility. It also does not identify APIs that are only partly implemented. Treat it as one signal, not a complete compatibility audit.

## Compile and check a script

Select the intended engine before checking code whose APIs differ. `check_ssl.py` supports `ce`, `sfall`, and `dual`:

```text
python "<skill dir>/scripts/check_ssl.py" path/to/script.ssl --engine ce
python "<skill dir>/scripts/check_ssl.py" path/to/script.ssl --engine sfall
python "<skill dir>/scripts/check_ssl.py" path/to/script.ssl --engine dual
```

For realistic results, also provide the mod's `scripts.lst` and dialogue directory when the script uses them:

```text
python "<skill dir>/scripts/check_ssl.py" path/to/script.ssl --engine dual --scripts-lst path/to/scripts/scripts.lst --msg-dir path/to/text/english/dialog
```

The checker invokes the compiler, scans resulting bytecode against the checked-in API index, checks entry-procedure spelling and procedure stripping, and looks for selected boolean-operator hazards. When given `--scripts-lst`, it checks script-name length and whether the script is listed. When given `--msg-dir`, it checks literal message references. Those checks cannot validate computed names or IDs.

A successful compile is not a full static proof. API names and opcodes are checked against generated indexes. Hook and metarule arguments are checked only when the relevant value is a literal. The checker does not verify general argument types, dynamic calls, or runtime behavior. Follow the `limits` array in its JSON output and resolve every `not-checked` item that matters to the requested change.

To compare decompiled source with its original bytecode:

```text
python "<skill dir>/scripts/check_ssl.py" recovered.ssl --original original.int --engine ce
```

Use `--fix-out FILE` only when the checker can verify its proposed restoration of `andAlso` and `orElse`. Review the output and rerun after editing. A different or equivalent verdict is not a claim that the source is the original source; INT does not retain comments, macros, or include structure.

The checker prints JSON on stdout and diagnostics on stderr. Exit 0 means no errors, but warnings and `not-checked` findings may remain. Exit 1 means at least one error finding. Exit 2 means an invalid call or unavailable tool. Inspect the findings rather than interpreting the process status alone.

## Decompile scripts for review

Use `decompile.py` on one `.int` file or a directory. Directory input is searched recursively:

```text
python "<skill dir>/scripts/decompile.py" path/to/script.int -o review/script
python "<skill dir>/scripts/decompile.py" path/to/scripts -o review/scripts --jobs 4
```

By default, the tool runs `int2ssl`, recompiles each result to classify boolean short-circuit flags, scans the original bytecode against the API index, and writes a `.names.json` sidecar with possible identifiers drawn from the mod's own files. Pass `--mod-dir` or configure it when you want these local name hints. Treat candidates as hints, not confirmed symbols.

`--no-recompile` skips flag classification and marks it `not-checked`. A timeout or decompiler error is reported as a failure, not silently skipped. Output is written only under the requested output directory; input files are read-only. Use a fresh output directory for each run so old decompiles cannot be mistaken for current results.

The decompiler can fail on valid scripts. In the Mutants Rising test set, six scripts failed in both the checked original and Jan Simek source builds. Some failures were around jump patterns, but the cause was not established. Treat a failed decompile as unavailable evidence. Do not repair or recompile a mod from a decompile without checking the result against the original `.int` and testing the affected behavior.

## Validate message files

Lint one `.msg` file or a whole directory tree:

```text
python "<skill dir>/scripts/msg_lint.py" path/to/text/english
python "<skill dir>/scripts/msg_lint.py" path/to/text/english --summary-only --report-md reports/messages.md
```

The scanner reads source bytes and does not modify message files. It checks duplicate IDs, malformed fields/braces, stray closing braces, non-decimal IDs, and fields at or above the engine's 1024-byte boundary. Non-ASCII bytes are informational. Directory input searches recursively for `.msg` files, case-insensitively. A Markdown report includes findings with nearby source lines.

The scanner attempts recovery after delimiter damage so later records can still be checked. Findings after a recovery point are provisional. Review them, fix the source, then rerun the full scan. A clean rerun is required before treating the file as validated.

## Scan a compiled mod

`validate_mod.py` scans every `.int` under the mod's `scripts/` folder against the selected engine, along with every effective `.msg` file in the selected language (including mod-only files). It checks indexed opcode, metarule and hook support, script naming and hook loading rules, `scripts.lst` local-variable limits, `.msg` syntax and duplicates, and literal message references (recording the message-list ID, call op, procedure, bytecode offset, and nearby numbered `.msg` lines for missing IDs). With a versioned profile or `--release-dir`, it resolves `scripts.lst` and messages across the selected release's loose folders, enabled mods, and archives. See [`examples/validation-profile.example.json`](../examples/validation-profile.example.json); paths are relative to that JSON file. It also flags hooks registered from multiple scripts because CE and sfall call those scripts in opposite registration order.

```console
python "<skill dir>/scripts/validate_mod.py" --profile path/to/validation-profile.json --engine dual --report-md reports/mod.md --out reports/mod.json
python "<skill dir>/scripts/validate_mod.py" --profile path/to/validation-profile.json --engine ce --out reports/mod-ce.json --report-md reports/mod-ce.md
python "<skill dir>/scripts/validate_mod.py" --profile path/to/validation-profile.json --engine sfall --out reports/mod-sfall.json --report-md reports/mod-sfall.md
python "<skill dir>/scripts/validate_mod.py" --profile path/to/validation-profile.json --engine ce --graph-out reports/dependencies-ce.json
```

The JSON summary goes to stdout; `--out` saves the full findings as JSON and `--report-md` writes one reviewable Markdown report with errors first and a summary table by check. Exit code 1 means findings need review; the report distinguishes errors from unresolved checks. For a browsable dependency graph, see [Dependency graph](#dependency-graph). This is a compiled-script and effective-message pass: it does not compile `.ssl`, parse `.map`/`.pro` attachments, scan runtime `set_script`/`create_object_sid` assignments, validate broad cross-file game-data links, or prove that code behaves correctly in game. Any runtime layer the profile cannot establish is reported as not checked. The original game installation may be used for a separate vanilla comparison, but it never fills a missing resource in the selected release's runtime chain.

### Audit sequence for player-facing findings

Run the end-to-end wrapper; it makes the two scans and joins script findings to graph placement data:

```console
python "<skill dir>/scripts/audit_mod.py" --mod-dir "<mod>" --release-dir "<installed release>" --engine ce --out-dir "<reports>"
```

In this skill variant, `ce` targets the sfall-aligned Fallout 2 CE fork described in [engine choice](engine-choice.md). The runner also accepts `sfall` or `dual` when those are actual target engines; for `dual`, the validator checks both engines and the graph pass uses CE attachment data. It writes `validate-mod.md` and `validate-mod.json`, a graph export in `graph.json`, and the joined `audit-triage.md`. Each scan runs even if the other fails. The triage report records which scans completed, preserves successful outputs, and is still written for a partial run; exit code 2 means at least one scan could not complete. The graph builder's `--game-dir` reads base archives only and does not resolve the release's loose folders or mod load order; the validator remains the authoritative pass for effective runtime resources. Findings without static placement stay unresolved pending checks for dynamic assignments and incomplete map coverage.

If the wrapper cannot run, use the individual commands below and apply the same triage rules. Do not append a `scripts.lst` entry just because a script has a finding or is absent from the placed-script list. Add a line only when the mod needs the engine to load that script; preserve existing line numbers and append new entries at the end.

When `game_dir` is set in the profile, missing runtime MSG files and IDs include a separate presence check against the original install's resource files. A vanilla match is shown as comparison evidence and remains a runtime error until the selected release itself supplies it.

For one script, `check_ssl.py` uses the same profile resolver while keeping the existing direct `--msg-dir` workflow available:

```console
python "<skill dir>/scripts/check_ssl.py" path/to/script.ssl --engine ce --profile path/to/validation-profile.json
```

## Compare translations

Point the comparer at the `text/` root. Create the report directory first. Select the affected locale for a focused check, or omit `--locale` when reviewing every translation.

```text
python "<skill dir>/scripts/msg_compare.py" path/to/text --reference english --locale german --report-md reports/translations.md > reports/translations.json
```

Every selected locale must have the reference language's `.msg` files and IDs. Extra locale files and IDs are allowed. Missing translations are warnings because CE may fall back to English, while the original engine does not. This checks IDs and files, not translation quality or whether dialogue logic selects the right line.

Both message tools print JSON on stdout and diagnostics on stderr. Exit 0 means no errors; warnings can remain. Exit 1 means an error finding or invalid message data. Exit 2 means invalid input or invocation. Read findings and report context, not only counts. After fixing reported problems, run the affected check again and save the new report.

## Tool sources and building

The compiler and decompiler binaries are configured separately; a source checkout alone does not mean a runnable binary is available. The runtime skill scripts accept paths to built executables and can also auto-detect common locations.

- SSLC source and release page: sfall-team/sslc and its releases. Its command is `compile.exe`. The README lists `-I` for include folders, `-s` for short-circuit `and`/`or`, and optimization levels. The skill checker chooses flags for its checks; do not copy a project build command without preserving the project's defines, headers, preprocessing and compiler flags.
- INT decompiler source: JanSimek/int2ssl. The upstream tool uses CMake. Check whether the source repository provides a compatible binary before building. Verify the source/build version used before comparing results; the decompiler does not reconstruct the original source exactly.

The current SSLC CMake configuration is platform-specific: its non-Emscripten build requests 32-bit compilation. Do not assume a generic 64-bit CMake build works on every platform. On Windows, use the project's supported build files or a suitable 32-bit compiler setup. If you only need to run the skill validators, an existing compatible `compile.exe` is sufficient; building from source is optional.

The checker's compiler invocation includes quiet/logo/preprocess flags and the configured headers. It does not automatically reproduce every mod's custom build pipeline. If a mod uses a C preprocessor, custom include path, compiler define, or legacy compiler mode, supply the relevant inputs and compare with its own known-good build procedure. Record the compiler version and flags in a report when they can affect the result.

## Current tools and limits

| Tool | Best for | Does not establish |
|---|---|---|
| `f2_info.py` | Find missing tool paths and inspect configured inputs | That a mod compiles or runs correctly |
| `check_ssl.py` | Compile source and check indexed APIs, selected syntax hazards, and supplied literal references | General argument-type safety, dynamic values, or runtime compatibility |
| `decompile.py` | Recover readable SSL-like text and identify likely names/flag classes | Original source fidelity or successful recovery of every INT |
| `msg_lint.py` | Find structural `.msg` risks across one file or a directory | Correct dialogue flow or runtime message lookup |
| `msg_compare.py` | Compare message IDs/files across language folders | Translation quality or missing runtime-generated text |
| `validate_mod.py` | Scan compiled scripts and effective `.msg` files across a mod, including API/engine support, literal message references (with list IDs and nearby `.msg` lines), `.msg` syntax, script list rules and multi-script hook-order risks | SSL compilation, `.map`/`.pro` attachments, runtime script assignments, broad game-data relationships or runtime behavior |
| `audit_mod.py` | Run the release-aware validator and graph placement pass, then join findings into one triage report | Proven runtime reachability; graph placement is static and may not include dynamic assignments or every map |

The project scan is one layer of a broader review. Cross-file prototype, map, GAM, AI, party, quest, and world-map consistency still require focused inspection and AI review; those relationships are not yet deterministic validator checks.

## After any fix

1. Fix the source file, not just the report.
2. Rerun every check affected by the change over the full relevant scope.
3. Review all new errors, warnings, and provisional recovery findings.
4. Save the current Markdown report when requested.
5. Test in each target engine when behavior, load order, or engine-specific support matters.

Keep the report's input paths, engine, compiler/decompiler versions, command options, and limits clear enough for someone else to sanity-check the result.

## Projects and layouts

Give the tools the folder the user named. They look for the parts themselves.

- **No compiled scripts (source repository):** `validate_mod.py` and `build-dependency-graph.js` build the `.ssl` files into a temp folder first. Needs Python and the compiler. To build by hand: `scripts/build_sources.py <folder> --output <outside folder>`, then pass `--scripts-dir <out>/scripts` or `--compiled <out>`. Report sources that did not build: they are not checked.
- **Compiled scripts missing or out of date:** `validate_mod.py` and the graph builder say so. Run `scripts/build_sources.py <folder> --list`, tell the user the results are better with a fresh build and ask whether you may compile. On yes, run it with `--in-place`: it writes into the project's own scripts folder, deletes nothing and builds only changed scripts and uncommitted new ones. Scripts reported as never compiled stay as they are unless the user wants them. Then rerun the check and name what failed to build. On no, say the results do not cover those scripts. `--all` rebuilds everything and can change files whose source did not change.
- **Several resource folders (translation, DLC):** `validate_mod.py` scans one and names the rest on stderr. Tell the user which were left out. For runtime-accurate layering use `--profile`.
- **Base game:** not needed for scripts. Add `--game-dir <install>` when the mod uses game files it does not ship (message files, prototypes, maps).
- **Graph extras:** `--add <folder>` (translation or other part), `--exclude <text>`. The page opened in a browser cannot compile: use the command line for source repositories.
- **Engine repositories** (sfall, Community Edition) are C++, not mods. These scripts do not scan them.

## Dependency graph

Plain HTML and JavaScript. No Python, server or network. Not the same scan as `validate_mod.py`.

- Open [`assets/dependency-graph-viewer.html`](../assets/dependency-graph-viewer.html) and pick a folder. The game folder gives quests, towns and all text. A mod or source folder alone also works.
- The page can be hosted as a static file. It holds no game data, each visitor picks their own folder.
- "Save as HTML" or `node "<skill dir>/scripts/build-dependency-graph.js" <project> --out graph.html [--engine sfall]` writes one shareable file. It contains the game's text unless "with dialog text" is unticked (place names stay).
- Results as files, from the Export menu or the command line: `<project> --export issues.md|issues.csv|graph.json`, or `--export tree.md --tree <node name> [--depth 3]` for one dependency tree. For review work, read `issues.md` or a tree, not the whole JSON. Example after the validate_mod release scan (graph scan uses the mod files and optional base archives separately): `node "<skill dir>/scripts/build-dependency-graph.js" "<mod>" --engine ce --game-dir "<release>" --export "<report>/issues.md"`. The graph builder's `--game-dir` reads base archives only; it does not resolve the release's loose folders or mod load order.
- `--install-hooks` (with `<repository> --out graph.html`) rebuilds after commit, merge, checkout and rebase. Add `--pre-commit` to stage the file into each commit instead.
- A compiled script has `props.procedures` in `graph.json`, by procedure name, for planning a playthrough. Every entry carries `when`, the conditions that must all hold (absent means always).
  - `replies` and `options`: message number, target procedure `to`, `reaction` good/neutral/bad, `iq` (negative means at most that intelligence).
  - `calls`: procedures it runs.
  - `effects`: what changes, as `do` and `args` (variables, locks, map marks, items, rewards, barter, attacks).

  To learn how a node is reached, follow `calls` and `options.to` back and collect the `when` lists. Not covered: early `return`, loops beyond their condition, arguments built at run time (shown as expressions), procedures run by timers or other scripts.
- Each script shows its attachment: map, prototype, run-time call, global, not in scripts.lst, or no use found. Unused global variables are listed too. Faults in the last two kinds of script are hidden by default, in the page and in issue exports (`--include-unused` keeps them).
- Errors are static findings. Whether the game reaches the code is not checked. A script marked "on no map" may be unused.
- Not scanned: world map encounters, map and local variables. `.ssl` without `.int` is matched by name only.
- Load the matching schema 2 route mapping after opening the graph. Everything retains variable evidence and group members. Story hides meters. Select a quest and switch to Quest for its tracked cell, readers, writers and direct links. Dialog Flow shows quest changes on each choice and summarizes shared writes. Hover for values and conditions or switch to List for every effect.
- Sources are in `assets/dependency-graph/`. After editing, rebuild the viewer (the command with no arguments) and run the repo's `skill-build/tools/check_graph_page.js`.
