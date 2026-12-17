#!/usr/bin/env python3
"""scan_fork_behaviour.py: what in a game or mod folder is affected by the CE fork. Read only.

  scan_fork_behaviour.py [--out report.md] NAME=FOLDER [NAME=FOLDER ...]

Reads compiled scripts from .dat archives and loose folders, scripts.lst and ddraw.ini. A folder
with no compiled scripts is read as .ssl source (fewer checks). Nothing in the folder is changed.
Static scan: a finding says the script uses something, not that the player will see it.
"""
import argparse
import re
import sys
from collections import defaultdict
from pathlib import Path

import f2checks as C
from f2resources import DatArchive

INDEX = C.ApiIndex(Path(__file__).resolve().parent.parent / "assets" / "api-index.tsv")
BLOCKING_HOOKS = {12: "HOOK_HEXMOVEBLOCKING", 13: "HOOK_HEXAIBLOCKING", 14: "HOOK_HEXSHOOTBLOCKING", 15: "HOOK_HEXSIGHTBLOCKING"}
PARTIAL_HOOKS = {9: "HOOK_REMOVEINVENOBJ (some reason values differ)"}
CHANGED_HOOKS = {10: "HOOK_BARTERPRICE (arg7 is 0 for party trades)", 19: "HOOK_KEYPRESS (returning 0 no longer blocks the key)"}

SECTIONS = [
    ("missing", "Needs something the fork does not have", "Do not rely on this mod on the fork until it is built."),
    ("partial", "Uses something that only partly works", "Check the case in `assets/api-index.tsv` or `hooks.tsv`."),
    ("changed", "Behaves differently from upstream CE (same as sfall)", "Nothing to change for a mod written for sfall."),
    ("lvar", "Reads a local variable without having any (always -1)", "Same as the original game. To fix a mod bug, set `local_vars` in `scripts.lst`."),
    ("neighbour", "Local variable index at or above own count", "Mod bug on every engine: it reads or overwrites another script's variable. Raise `local_vars`."),
    ("unread", "Could not be read", ""),
]


def hook_numbers():
    """Hook names to numbers, for .ssl source."""
    return {r["name"]: int(r["opcode"]) for r in INDEX.rows if r["kind"] == "hook" and r["opcode"].isdigit()}


def collect(root):
    """Files by resource name. Later layers win: archives in load order, then loose files."""
    scripts, sources, lst = {}, {}, {}
    dats = sorted(
        (p for p in root.rglob("*") if p.is_file() and p.suffix.lower() == ".dat"),
        key=lambda p: (0 if p.name.lower() == "critter.dat" else 1 if p.name.lower() == "master.dat" else 2, str(p).lower()),
    )
    for dat in dats:
        if dat.name.lower() == "sfall.dat":  # CE does not load it
            continue
        try:
            with DatArchive(dat) as archive:
                for name in archive.names():
                    low = name.lower()
                    base = low.rsplit("/", 1)[-1]
                    if low.startswith("scripts/") and low.endswith(".int"):
                        scripts[base[:-4]] = archive.read(name)
                    elif low == "scripts/scripts.lst":
                        lst = entries(archive.read(name))
        except Exception:
            continue  # other .dat formats, such as worldmap.dat
    for path in root.rglob("*"):
        if not path.is_file():
            continue
        low = path.name.lower()
        if low.endswith(".int") and "scripts" in str(path.parent).lower():
            scripts[low[:-4]] = path.read_bytes()
        elif low.endswith(".ssl"):
            sources[low[:-4]] = path.read_text(encoding="latin-1", errors="replace")
        elif low == "scripts.lst":
            lst.update(entries(path.read_bytes()))
    ini = {}
    for path in root.rglob("*"):
        if path.name.lower() == "ddraw.ini":
            for line in path.read_text(encoding="latin-1").splitlines():
                m = re.match(r"\s*(DisableArroyoEvents|DisableSpecialAreas)\s*=\s*([1-9]\d*)", line, re.I)
                if m:
                    ini[m.group(1)] = path.relative_to(root).as_posix()
    return scripts, sources, lst, ini


def entries(data):
    return {e["base"].strip().lower(): e["local_vars"] for e in C.parse_scripts_lst_bytes(data) if e["has_int"]}


def scan_compiled(name, data, local_vars, found, hooks):
    # Some shipped files end in padding: a stray byte, or CR LF pairs.
    trimmed = re.sub(rb"(\r\n)+$", b"", data)
    for candidate in (data, trimmed, data[:-1]):
        try:
            intf = C.parse_int(candidate)
            break
        except C.IntFormatError as exc:
            error = str(exc).split(" at ")[0]
    else:
        found["unread"][error].add(name)
        return
    walker = C.Walker(intf, INDEX)

    def argument(position, argc, which=0):
        groups = walker.groups(position, argc)
        return walker.literal(groups[which]) if groups else None

    for position, (_offset, op, _value) in enumerate(intf.instrs):
        if op <= C.CORE_LAST or op in C.OPERAND_OPS:
            continue
        rows = INDEX.opcode_rows(op)
        if not rows:
            continue
        row = rows[0]
        function = row["name"]
        if row["ce"] in ("no", "stub"):
            found["missing"]["function `%s`" % function].add(name)
        elif row["ce"] == "partial":
            found["partial"]["function `%s`" % function].add(name)

        if function.startswith("sfall_func"):
            argc = int(function[-1]) + 1
            target = argument(position, argc)
            if target and target[0] == "str":
                matches, _ = INDEX.metarule_rows(target[1], argc - 1)
                level = matches[0]["ce"] if matches else "no"
                if level in ("no", "stub"):
                    found["missing"]["metarule `%s`" % target[1]].add(name)
                elif level == "partial":
                    found["partial"]["metarule `%s`" % target[1]].add(name)
        elif function in ("register_hook", "register_hook_proc", "register_hook_proc_spec"):
            hook = argument(position, 1 if function == "register_hook" else 2)
            if hook and hook[0] == "int":
                hooks[hook[1]].add(name)
            if function == "register_hook_proc_spec":
                found["changed"]["`register_hook_proc_spec` runs after normal hooks"].add(name)
        elif function == "set_global_script_repeat":
            frames = argument(position, 1)
            if frames == ("int", -1):
                found["changed"]["`set_global_script_repeat(-1)` flips the script type"].add(name)
        elif function == "game_loaded" and not name.startswith("gl"):
            found["changed"]["`game_loaded` in a non-global script is 1 only once"].add(name)

        if op in (0x80C1, 0x80C2) and local_vars is not None and not name.startswith("gl"):
            variable = argument(position, 1 if op == 0x80C1 else 2)
            if local_vars == 0 and op == 0x80C1:
                found["lvar"]["no `local_vars`"].add(name)
            elif local_vars and variable and variable[0] == "int" and variable[1] >= local_vars:
                found["neighbour"]["index %d, count %d" % (variable[1], local_vars)].add(name)


def scan_source(name, text, found, hooks, numbers):
    text = re.sub(r"/\*.*?\*/|//[^\n]*", "", text, flags=re.S)
    levels = {r["name"]: r["ce"] for r in INDEX.rows if r["kind"] in ("sfall opcode", "metarule")}
    for function in set(re.findall(r"\b([a-z_][a-z0-9_]*)\s*\(", text)) | set(re.findall(r'sfall_func\d\s*\(\s*"([a-z0-9_]+)"', text)):
        level = levels.get(function)
        if level in ("no", "stub"):
            found["missing"]["`%s`" % function].add(name)
        elif level == "partial":
            found["partial"]["`%s`" % function].add(name)
    for hook in re.findall(r"register_hook(?:_proc(?:_spec)?)?\s*\(\s*(HOOK_[A-Z_]+|\d+)", text):
        number = int(hook) if hook.isdigit() else numbers.get(hook)
        if number is not None:
            hooks[number].add(name)


def scan(root):
    scripts, sources, lst, ini = collect(root)
    found = {key: defaultdict(set) for key, _title, _advice in SECTIONS}
    hooks = defaultdict(set)
    if scripts:
        for name, data in sorted(scripts.items()):
            scan_compiled(name, data, lst.get(name), found, hooks)
    else:
        numbers = hook_numbers()
        for name, text in sorted(sources.items()):
            scan_source(name, text, found, hooks, numbers)
    for name in scripts or sources:
        if name.startswith("gl") and len(name) > 8 and name in lst:
            found["changed"]["listed in `scripts.lst` but loaded as global"].add(name)
    for number, names in hooks.items():
        for table, key in ((BLOCKING_HOOKS, "missing"), (PARTIAL_HOOKS, "partial"), (CHANGED_HOOKS, "changed")):
            if number in table:
                found[key][table[number]] |= names
        if len(names) > 1:
            found["changed"]["hook %d has several scripts: last registered now runs first" % number] |= names
    for key, where in ini.items():
        found["changed"]["`%s` in `%s` is now applied" % (key, where)]
    kind = "%d compiled scripts" % len(scripts) if scripts else "%d source files (no local variable checks)" % len(sources)
    return kind, found


def render(targets):
    out = ["# CE fork: mod scan", "", "Static scan by `scan_fork_behaviour.py`. Nothing was played. Reasons: `docs/BEHAVIOUR_DECISIONS.md` in the fork.", ""]
    out += ["| Target | Read | " + " | ".join(key for key, _t, _a in SECTIONS) + " |", "|---|---|" + "---:|" * len(SECTIONS)]
    for name, (kind, found) in targets.items():
        counts = [str(len(set().union(*found[key].values())) if found[key] else 0) for key, _t, _a in SECTIONS]
        out.append("| %s | %s | %s |" % (name, kind, " | ".join(counts)))
    out += ["", "Counts are scripts. `changed` also lists `ddraw.ini` keys that name no script.", ""]
    for name, (_kind, found) in targets.items():
        out += ["## %s" % name, ""]
        for key, title, advice in SECTIONS:
            if not found[key]:
                continue
            out += ["### %s" % title, "", advice, "", "| What | Scripts |", "|---|---|"]
            for what, names in sorted(found[key].items()):
                listed = sorted(names)
                more = " and %d more" % (len(listed) - 12) if len(listed) > 12 else ""
                out.append("| %s | %s%s |" % (what, ", ".join(listed[:12]), more))
            out.append("")
    return "\n".join(out)


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--out", help="write the Markdown report here instead of printing it")
    parser.add_argument("targets", nargs="+", metavar="NAME=FOLDER")
    args = parser.parse_args()
    targets = {}
    for spec in args.targets:
        name, _, folder = spec.partition("=")
        root = Path(folder)
        if not root.is_dir():
            sys.exit("not a folder: %s" % folder)
        if args.out and root.resolve() in Path(args.out).resolve().parents:
            sys.exit("--out must be outside the scanned folders")
        targets[name] = scan(root)
    report = render(targets)
    if args.out:
        Path(args.out).write_text(report, encoding="utf-8")
    else:
        print(report)


if __name__ == "__main__":
    main()
