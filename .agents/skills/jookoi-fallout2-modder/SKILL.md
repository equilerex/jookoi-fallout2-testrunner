---
name: jookoi-fallout2-modder
description: Help users create, edit, troubleshoot, review, and statically validate Fallout 2 mods, including SSL scripts, dialogue, message files, engine configuration, and sfall/Community Edition compatibility. Use when a user describes a Fallout 2 modding goal or symptom, even if they do not know file names or scripting terms. Also use it when reading, scanning or editing the files of a Fallout 2 mod.
---

# Fallout 2 modding

Infer the modding goal from the user's words and inspect the relevant project files before asking for technical details.

`<skill dir>` is the absolute folder containing this file. Resolve skill paths from there and run bundled commands from the mod workspace with the absolute script path, for example `python "<skill dir>/scripts/msg_lint.py" path/to/file.msg`.

## Route by task

Open the row that answers the current question and add another only for a separate question. Long references have headings, search them (`rg -n "^#{2,3} " "<skill dir>/references/<file>"`) when you are unsure where an answer sits.

| User goal or affected area | Read |
|---|---|
| Script type, when a procedure runs, script linkage, global scripts, variables | [`script-model.md`](references/script-model.md) |
| Write SSL: types, operators, macros, arrays | [`ssl-language.md`](references/ssl-language.md) |
| Compiler message, SSLC flags, optimizer stripping | [`ssl-compiler.md`](references/ssl-compiler.md) |
| Dialogue, skill checks, barter, message lookup, `.msg` structure, translations | [`dialogue-and-msg.md`](references/dialogue-and-msg.md) |
| sfall feature, hook, global script, array or metarule; sfall against CE | [`sfall-on-ce.md`](references/sfall-on-ce.md) |
| Choose sfall, CE or both; detect the engine; portability | [`engine-choice.md`](references/engine-choice.md) |
| `.pro`, `.lst`, `.map`, `.gam`, config, load order, other game data | [`data-and-config.md`](references/data-and-config.md) |
| Steps for a common feature, such as wiring dialogue or attaching a script | [`recipes.md`](references/recipes.md), only the matching workflow |
| Review source, decompiled scripts or check findings; audit a mod or its dialogue | [`review-checklist.md`](references/review-checklist.md), plus the references for the files involved |
| Run, configure or choose a bundled tool; project layouts, source repositories, base game | [`setup-and-tools.md`](references/setup-and-tools.md) |
| Set up a legal game copy, separate test folders, a modding workspace | [`environment-setup.md`](references/environment-setup.md) |
| Mutants Rising names, script roles or engine requirements | [`project-mutants-rising.md`](references/project-mutants-rising.md) for layout and scripts, [`project-compat-audit.md`](references/project-compat-audit.md) for engine dependencies. Do not apply one mod's rules to another |
| What this skill can do | [`assets/capability-overview.md`](assets/capability-overview.md), adapted briefly to the installed tools |

Read the [user-language map](references/user-language-map.md) only when the wording is unclear, several causes are plausible, or you cannot map the request to a row. Then pick the row.

## Bundled tools

Commands, flags and setup are in [`setup-and-tools.md`](references/setup-and-tools.md). Every tool and file below is linked here so it can be opened from this page.

| Tool | Use |
|---|---|
| [`check_ssl.py`](scripts/check_ssl.py) | Check an SSL source file or compare it with compiled output |
| [`msg_lint.py`](scripts/msg_lint.py) | Check `.msg` syntax, IDs and field limits (text only) |
| [`msg_compare.py`](scripts/msg_compare.py) | Compare message files or ID coverage across languages |
| [`decompile.py`](scripts/decompile.py) | Decompile a compiled script for inspection. The output is reconstructed source |
| [`validate_mod.py`](scripts/validate_mod.py) | Whole-mod scan of compiled scripts and effective messages, with report and graph output |
| [`audit_mod.py`](scripts/audit_mod.py) | One-command release audit: independent validator and graph scans, with partial outputs retained and joined triage |
| [`build_sources.py`](scripts/build_sources.py) | Build `.ssl` sources into compiled scripts for a source repository |
| [`f2graph.py`](scripts/f2graph.py) and [`build-dependency-graph.js`](scripts/build-dependency-graph.js) | Dependency graph data and the graph viewer build |
| [`build-route-mapping.js`](scripts/build-route-mapping.js) | Build the viewer's quest-variable route mapping from graph JSON |
| [`dependency-graph-viewer.html`](assets/dependency-graph-viewer.html) | Open in a browser, pick a mod folder |
| [`validation-profile.example.json`](examples/validation-profile.example.json) | Template for a `--profile` file |
| [`scripts/README.md`](scripts/README.md) | Running the scripts without an agent |
| [`sfall-headers/README.md`](assets/sfall-headers/README.md) | Bundled sfall headers and their license |

## Work through the change

Usual good practice. Skip what you already know from this session or what the task does not touch.

1. Identify the outcome the user wants. Read the project's README and install notes (they can override general steps), the relevant mod files and the nearby conventions. A mod's folder is not the whole game: knowing the required engine, the archives it sits on and any build or preprocessing step avoids false "missing file" findings. Report what you could not check.
2. Take the behavior from the references, not from memory of the engine, which is often wrong for Fallout 2. "Verified on CE" there means seen in game on Community Edition, not on the original engine or sfall.
3. Determine the target engine from project evidence or the user. Ask only when the answer changes the result. For an unknown target, say the assumption and prefer portable behavior.
4. Make the smallest complete change across the affected files. Use a work copy and a separate build folder, show the diff before copying anything into the mod, and copy only after the user agrees. A project utility that rewrites game data is safer run on a copy.
5. Run the check that fits the change. [`review-checklist.md`](references/review-checklist.md) ("Choose checks by change") maps each change to its tool and command. Prefer the scripts in this skill folder, a project can carry an old copy of the skill.
6. Account for warnings and `not-checked` items even on success. Test in the target engine when the result depends on runtime behavior, and rerun the check after a fix.

## Safety and compatibility

- Work with Fallout 2 only. Do not apply Fallout 1 or FOnline guidance.
- Keep sfall and Community Edition as valid choices. Explain meaningful differences without forcing a choice when both can meet the goal.
- Do not infer CE support from an sfall document alone. Use the checked-in source-backed references and index, and qualify partial or unverified behavior.
- Treat decompiled SSL as a reconstruction. Do not replace or recompile a mod from it without comparing against the original bytecode and testing the result.
- Never overwrite the original game installation or silently replace mod source or binaries.
- Use the user's project paths and local tool configuration. Do not hardcode machine-specific paths into shared files or reports.
- Keep project-specific guidance within its project references and do not expose private repository locations in user-facing files.

## Look up a symbol

Read only the header and matching rows. For example, `rg -n "^(name|message_str)\t" "<skill dir>/assets/api-index.tsv"` returns the API header and records for one name.

| What you need | Exact match |
|---|---|
| Function or metarule | First column in `assets/api-index.tsv` |
| Macro and its defining header | First column in `assets/macro-index.tsv` |
| Hook number or name | First or second column in `assets/hooks.tsv` |
| Mutants Rising script ID or name | First or second column in `assets/project-mutants-rising-scripts.tsv` |

Use the target's support column. In this skill variant, **CE** means the sfall-aligned Fallout 2 Community Edition fork (`jookoi-fallout2-ce-forked`); `ce=no` / `ce=stub` in `assets/api-index.tsv` marks features still unsupported in the fork. If a symbol is absent, report it as "not in the index" and investigate before relying on it. A support status alone cannot establish runtime behavior.

## Communication

Lead with the result. Keep it brief and easy to scan. Include only assumptions, caveats, and evidence that affect what the user should do.
