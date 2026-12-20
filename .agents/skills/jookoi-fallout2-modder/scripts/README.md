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

Choose the folder that represents the source you want to inspect. When the mod is installed in the game folder, scanning that full folder is usually the best view of effective files and overrides. A mod folder alone can miss scripts, quests or variables supplied by the base game. The **Everything** view always retains the full selected-folder graph. The **Route** view focuses on quest variables, other variables read or written by quest-related scripts, dialogue files and quest links. It uses base-script attachment data to include referenced, placed and recognized global scripts. If base `scripts.lst`, map or prototype placement inputs are incomplete, Route conservatively keeps all base candidates. **Include all base archive scripts** asks Route to keep every base candidate. Computed runtime references can escape static detection. The skill bundles API and engine symbol indexes, not a local copy of Fallout 2's scripts; the selected game folder supplies those. The browser does not reuse an old graph after a new scan, and imported graphs/mappings stay in memory until the page closes. When opened from `file://`, it starts at the folder picker; selecting a demo opens a human file picker for that demo's JSON or gzip JSON. Use the explicit standalone HTML export when you want a durable copy.

To prepare a mapping for that graph, keep generated files in the runner's ignored `_runs` area (or another work folder outside the mod):

```bash
node build-dependency-graph.js "<mod-dir>" --engine ce --export "<output-dir>/graph.json"
node build-route-mapping.js "<output-dir>/graph.json" --out-dir "<output-dir>"
```

Then use **Open mapping folder…** in the viewer and choose that work folder. The mapping generator writes `route-mapping-<graphHash>-2.json`. The runner's `node tools/route.ts index --graph <graph.json> --mod <mod-dir> --work <work-dir>` also generates the same sidecar automatically.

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
