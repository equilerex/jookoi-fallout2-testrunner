# Run the scripts yourself

No AI needed. Open a terminal **in this folder** and copy a command.

In every command, swap in your own paths:

- `<mod-dir>` = your mod
- `<output-dir>` = where results go (keep it outside your mod)

---

## Setup

**1. Install**

- [Node.js](https://nodejs.org/), for the graph
- [Python](https://www.python.org/) 3.10 or newer, for everything else

**2. Only if you compile or decompile**, also get:

- `compile.exe` from [sslc](https://github.com/sfall-team/sslc)
- `int2ssl.exe`

**3. Tell the scripts where those are.** In the runner, add the following object under `modder` in the workspace `f2.local.json`. Standalone users can pass this object in a file with `--config FILE`.

```json
{
  "compiler": "<tools-dir>/sslc/compile.exe",
  "decompiler": "<tools-dir>/int2ssl/int2ssl.exe",
  "headers": "<tools-dir>/sfall/scripting/headers"
}
```

Check what was found:

```bash
python f2_info.py
```

---

## I want to see my mod as a graph

```bash
node build-dependency-graph.js "<mod-dir>" --out "<output-dir>/graph.html"
```

Open `graph.html` in your browser.

> The file contains your game's dialogue. Don't publish it without permission.

**Text or quests missing?** Your mod uses files from the base game. Point to your game too:

```bash
node build-dependency-graph.js "<mod-dir>" --game-dir "<game-dir>" --out "<output-dir>/graph.html"
```

---

## I want to find errors in my mod

```bash
python validate_mod.py --mod-dir "<mod-dir>" --engine sfall --report-md "<output-dir>/report.md"
```

Open `report.md`. Use `--engine ce` for Community Edition, or `dual` for both.

For a release-aware sweep plus graph placement triage in one command:

```bash
python audit_mod.py --mod-dir "<mod-dir>" --release-dir "<game-dir>" --engine ce --out-dir "<output-dir>/audit"
```

In this skill variant, `ce` targets the sfall-aligned CE fork. This writes validator JSON/Markdown, graph JSON and a joined `audit-triage.md`. Each scan runs even if the other fails; successful outputs are retained and the triage report marks incomplete steps. Exit code 2 means at least one scan could not complete. The graph pass uses static placement information and does not prove runtime reachability.

---

## I want to compile

**See what needs compiling** (changes nothing):

```bash
python build_sources.py "<mod-dir>" --list
```

**Compile into your mod's own scripts folder:**

```bash
python build_sources.py "<mod-dir>" --in-place
```

This overwrites compiled files of scripts you changed. It deletes nothing.

**Compile somewhere else instead:**

```bash
python build_sources.py "<mod-dir>" --output "<output-dir>/build"
```

**Compile and check one script:**

```bash
python check_ssl.py "<mod-dir>/scripts_src/guard.ssl" --engine sfall -o "<output-dir>/guard.int"
```

---

## I want to check dialogue files

**Broken lines and duplicate IDs:**

```bash
python msg_lint.py "<mod-dir>/text" --report-md "<output-dir>/messages.md"
```

**Missing translations:**

```bash
python msg_compare.py "<mod-dir>/text" --locale french --report-md "<output-dir>/translations.md"
```

---

## I want to read a compiled script

```bash
python decompile.py "<mod-dir>/scripts" -o "<output-dir>/decompiled"
```

You get rebuilt code, not the author's original.

---

## Good to know

- **More options:** add `--help` to any `.py` script.
- **"not-checked"** means the script could not tell. It is not a pass.
- **Other files here** (`f2lib.py` and the rest of `f2*.py`, except `f2_info.py`) are shared code. You don't run them.
