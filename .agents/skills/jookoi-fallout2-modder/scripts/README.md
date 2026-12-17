# Run the scripts yourself

No AI needed. Open a terminal **in this folder** and copy a command.

In every command, swap in your own paths:

- `C:/mods/mymod` = your mod
- `C:/mods/out` = where results go (keep it outside your mod)

---

## Setup

**1. Install**

- [Node.js](https://nodejs.org/), for the graph
- [Python](https://www.python.org/) 3.10 or newer, for everything else

**2. Only if you compile or decompile**, also get:

- `compile.exe` from [sslc](https://github.com/sfall-team/sslc)
- `int2ssl.exe`

**3. Tell the scripts where those are.** Create `f2_local.json` in this folder:

```json
{
  "compiler": "C:/tools/sslc/compile.exe",
  "decompiler": "C:/tools/int2ssl/int2ssl.exe",
  "headers": "C:/tools/sfall/scripting/headers"
}
```

Check what was found:

```bash
python f2_info.py
```

---

## I want to see my mod as a graph

```bash
node build-dependency-graph.js "C:/mods/mymod" --out "C:/mods/out/graph.html"
```

Open `graph.html` in your browser.

> The file contains your game's dialogue. Don't publish it without permission.

**Text or quests missing?** Your mod uses files from the base game. Point to your game too:

```bash
node build-dependency-graph.js "C:/mods/mymod" --game-dir "C:/Program Files (x86)/Steam/steamapps/common/Fallout 2" --out "C:/mods/out/graph.html"
```

---

## I want to find errors in my mod

```bash
python validate_mod.py --mod-dir "C:/mods/mymod" --engine sfall --report-md "C:/mods/out/report.md"
```

Open `report.md`. Use `--engine ce` for Community Edition, or `dual` for both.

For a release-aware sweep plus graph placement triage in one command:

```bash
python audit_mod.py --mod-dir "C:/mods/mymod" --release-dir "C:/Games/Fallout2" --engine ce --out-dir "C:/mods/out/audit"
```

In this skill variant, `ce` targets the sfall-aligned CE fork. This writes validator JSON/Markdown, graph JSON and a joined `audit-triage.md`. Each scan runs even if the other fails; successful outputs are retained and the triage report marks incomplete steps. Exit code 2 means at least one scan could not complete. The graph pass uses static placement information and does not prove runtime reachability.

---

## I want to compile

**See what needs compiling** (changes nothing):

```bash
python build_sources.py "C:/mods/mymod" --list
```

**Compile into your mod's own scripts folder:**

```bash
python build_sources.py "C:/mods/mymod" --in-place
```

This overwrites compiled files of scripts you changed. It deletes nothing.

**Compile somewhere else instead:**

```bash
python build_sources.py "C:/mods/mymod" --output "C:/mods/out/build"
```

**Compile and check one script:**

```bash
python check_ssl.py "C:/mods/mymod/scripts_src/guard.ssl" --engine sfall -o "C:/mods/out/guard.int"
```

---

## I want to check dialogue files

**Broken lines and duplicate IDs:**

```bash
python msg_lint.py "C:/mods/mymod/text" --report-md "C:/mods/out/messages.md"
```

**Missing translations:**

```bash
python msg_compare.py "C:/mods/mymod/text" --locale french --report-md "C:/mods/out/translations.md"
```

---

## I want to read a compiled script

```bash
python decompile.py "C:/mods/mymod/scripts" -o "C:/mods/out/decompiled"
```

You get rebuilt code, not the author's original.

---

## Good to know

- **More options:** add `--help` to any `.py` script.
- **"not-checked"** means the script could not tell. It is not a pass.
- **Other files here** (`f2lib.py` and the rest of `f2*.py`, except `f2_info.py`) are shared code. You don't run them.
