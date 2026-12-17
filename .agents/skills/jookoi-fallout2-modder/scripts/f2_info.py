#!/usr/bin/env python3
"""f2_info.py: first call. Finds the tools and folders the other scripts need and says what is missing.

  f2_info.py [--config FILE] [--compiler PATH] [--decompiler PATH] [--headers DIR] [--game-dir DIR] [--mod-dir DIR]

Looks for: compile.exe (script compiler), int2ssl.exe (decompiler), the headers folder,
the Fallout 2 game folder and the mod folder. For every item the order is:
command line, environment variable, local config file, auto-detect.
It prints the version line of both tools, the engine files it sees in the game and mod
folders, the API index row counts, and whether gcc is available (needed only to reproduce a
project's own build when it preprocesses with gcc). Nothing is written. The game and mod
folders are only listed.

Output: JSON on stdout (schema 1), diagnostics on stderr.
Exit code: 0 compiler, headers and API index are usable; 1 something needed is missing
(see "findings" for what to do); 2 bad call.
"""
from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import f2lib as L  # noqa: E402
import f2checks as C  # noqa: E402


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0], epilog=__doc__ + "\n" + L.CONFIG_HELP, formatter_class=argparse.RawDescriptionHelpFormatter)
    L.add_path_options(ap)
    args = ap.parse_args(argv)
    try:
        paths = L.paths_from_args(args)
    except L.UsageError as exc:
        L.eprint("f2_info: " + str(exc))
        return 2
    findings = []
    how = {
        "compiler": "Pass --compiler PATH_TO_compile.exe, set F2_COMPILER, or add \"compiler\" to the local config (format in --help). The sslc compiler is built from the sslc source; see references/setup-and-tools.md.",
        "decompiler": "Pass --decompiler PATH_TO_int2ssl.exe, set F2_DECOMPILER, or add \"decompiler\" to the local config. Only decompile.py and check_ssl.py --original need it.",
        "headers": "Pass --headers DIR (the folder that holds sfall.h and define_lite.h), set F2_HEADERS, or add \"headers\" to the local config. Without headers scripts that #include them do not compile.",
        "game_dir": "Pass --game-dir DIR or set F2_GAME_DIR. Optional: only used to look for the engine files and master.dat.",
        "mod_dir": "Pass --mod-dir DIR or set F2_MOD_DIR. Needed to name numbers in decompiled scripts, the scripts.lst and .msg checks.",
    }
    needed = {"compiler": "error", "headers": "error", "decompiler": "warning", "game_dir": "warning", "mod_dir": "warning"}
    for key, sev in needed.items():
        p = paths[key]
        if not p["path"]:
            findings.append(C.finding("tool-not-found", "error" if sev == "error" else "not-checked", "%s not found. %s" % (key, how[key])))
        elif not p["exists"]:
            findings.append(C.finding("tool-not-found", "error" if sev == "error" else "not-checked", "%s points to %s (%s) but that does not exist. %s" % (key, p["path"], p["source"], how[key])))
    for prob in paths["_config_problems"]:
        findings.append(C.finding("tool-not-found", "warning", prob))
    info = {"paths": {k: v for k, v in paths.items() if not k.startswith("_")}, "config_file": paths["_config_file"]}
    versions = {}
    if paths["compiler"]["exists"]:
        versions["compiler"] = L.tool_version_line(paths["compiler"]["path"])
    if paths["decompiler"]["exists"]:
        versions["decompiler"] = L.tool_version_line(paths["decompiler"]["path"])
    info["versions"] = versions
    hdr = paths["headers"]["path"]
    if hdr and Path(hdr).is_dir():
        names = sorted(f.name for f in Path(hdr).iterdir() if f.suffix.lower() == ".h")
        info["header_files"] = names
        if "sfall.h" not in [n.lower() for n in names]:
            findings.append(C.finding("tool-not-found", "warning", "headers folder %s has no sfall.h; check that it is the folder with the sfall headers" % hdr))
    for key in ("game_dir", "mod_dir"):
        d = paths[key]["path"]
        if d and Path(d).is_dir():
            found = [n for n in ("master.dat", "critter.dat", "patch000.dat", "ddraw.dll", "ddraw.ini", "sfall.dat", "fallout2.exe", "fallout2-ce.exe", "fallout2.cfg", "ce.dat") if (Path(d) / n).exists()]
            sub = [n for n in ("scripts", "text", "proto", "data", "mods") if (Path(d) / n).is_dir()]
            info[key + "_contents"] = {"files": found, "folders": sub}
    try:
        idx = C.ApiIndex(L.ASSETS_DIR / "api-index.tsv")
        info["api_index"] = {"path": str(idx.path), "rows": len(idx.rows)}
    except L.UsageError as exc:
        findings.append(C.finding("tool-not-found", "error", str(exc)))
    macros = L.ASSETS_DIR / "macro-index.tsv"
    info["macro_index"] = {"path": str(macros), "exists": macros.is_file()}
    info["gcc"] = shutil.which("gcc")
    info["python"] = sys.version.split()[0]
    info["note"] = "The game and mod folders are read only for every script in this skill."
    rep = C.make_report("f2_info", L.VERSION, "environment", findings, **info)
    L.emit_json(rep)
    for f in findings:
        if f["severity"] != "not-checked":
            L.eprint("%s: %s" % (f["severity"], f["message"]))
    return 0 if rep["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
