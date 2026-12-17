#!/usr/bin/env python3
"""decompile.py: decompile compiled Fallout 2 scripts and report what you need to review them.

  decompile.py X.int -o OUTDIR
  decompile.py FOLDER -o OUTDIR [--jobs 8]

For every .int:
  1. runs int2ssl with a timeout. A failure or a timeout is a failure, never skipped silently.
  2. recompiles the result with -O0 and reports the flag class (needed to recompile it later):
       plain         no -s needed (AND/OR opcode count equals the source)
       all-sce       the original was compiled with -s: recompile with -O0 -s
       mixed         some and/or short-circuit, some do not: use check_ssl.py --original to find the spots
       no-and-or     no and/or at all, either way works
       odd           more AND/OR opcodes in the original than in the source: check by hand
     The decompiler prints andAlso/orElse and everything compiled with -s as plain and/or.
     Recompiling without looking at this class silently removes null guards.
  3. scans the original .int against the API index (index status for ce and for sfall).
  4. writes OUTDIR/<name>.names.json: numbers in the decompiled source that look like global
     variable numbers, map variable numbers, prototype ids (PIDs) or script numbers, with
     candidate names from files the mod itself ships (gvar.msg, mvar.msg, scrname.msg,
     scripts.lst, .gam files, proto/*/*.pro with pro_*.msg) and from assets/macro-index.tsv.
     If two names are possible, both are listed. Nothing is guessed.
Writes only below OUTDIR. The input files and the mod are read only.

Output: JSON on stdout (schema 1), diagnostics on stderr.
Exit code: 0 all scripts decompiled, 1 at least one failure or timeout, 2 bad call.
Use --mod-dir (or the local config) so numbers can be named. Without it the side file says so.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import struct
import sys
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import f2lib as L  # noqa: E402
import f2checks as C  # noqa: E402

# ---------------------------------------------------------------------------
# known names from the mod's own files
# ---------------------------------------------------------------------------

PROTO_DIRS = {"items": (0, "pro_item.msg"), "critters": (1, "pro_crit.msg"), "scenery": (2, "pro_scen.msg"), "walls": (3, "pro_wall.msg"), "tiles": (4, "pro_tile.msg"), "misc": (5, "pro_misc.msg")}


def _ci_find(folder: Path, name: str):
    if not folder.is_dir():
        return None
    low = name.lower()
    for f in folder.iterdir():
        if f.name.lower() == low:
            return f
    return None


def _msg_map(path):
    if not path or not Path(path).is_file():
        return {}
    entries, _ = C.parse_msg(Path(path).read_bytes())
    return {e.id: e.text.decode("latin-1").strip() for e in entries}


def _gam_names(text: str, section: str) -> list[str]:
    """Variable names in the order the engine counts them: every line after the section that is not empty or a // comment."""
    names, inside = [], False
    for line in text.splitlines():
        if not inside:
            inside = line.startswith(section)
            continue
        if not line or line.startswith("//"):
            continue
        names.append(line.split(":=")[0].strip() if ":=" in line else "")
    return names


class KnownNames:
    """value -> list of {name, source} per kind. Built once, shared by all workers."""

    def __init__(self, mod_dir, macros):
        self.available = bool(mod_dir and Path(mod_dir).is_dir())
        self.gvar, self.mvar, self.pid, self.script, self.lvar, self.macro_by_kind = {}, {}, {}, {}, {}, {}
        self.scripts_lst = []
        self.sources = []
        mod = Path(mod_dir) if self.available else None
        if mod:
            self._load_mod(mod)
        for row in macros:
            val = L.macro_int_value(row["value"])
            if val is None:
                continue
            name = row["name"]
            for prefix, kind in (("GVAR_", "gvar"), ("MVAR_", "mvar"), ("PID_", "pid"), ("SCRIPT_", "script"), ("LVAR_", "lvar")):
                if name.startswith(prefix):
                    self.macro_by_kind.setdefault(kind, {}).setdefault(val, []).append({"name": name, "source": "macro-index " + row["file"].split("/")[-1]})

    def _add(self, table, key, name, source):
        lst = table.setdefault(key, [])
        if not any(x["name"] == name and x["source"] == source for x in lst):
            lst.append({"name": name, "source": source})

    def _load_mod(self, mod: Path):
        game_dirs = [p for p in mod.glob("text/*/game")]
        for gd in game_dirs:
            gv = _ci_find(gd, "gvar.msg")
            for num, name in _msg_map(gv).items():
                if name:
                    self._add(self.gvar, num, name, "gvar.msg")
            for num, name in _msg_map(_ci_find(gd, "mvar.msg")).items():
                if name:
                    self._add(self.mvar, num, name, "mvar.msg (id = map*1000 + number)")
                    if num >= 1000:
                        self._add(self.mvar, num % 1000, name, "mvar.msg map %d" % (num // 1000))
            for num, name in _msg_map(_ci_find(gd, "scrname.msg")).items():
                if name and num > 100:
                    # the id is the scripts.lst line number plus 100
                    self._add(self.script, num - 100, name, "scrname.msg")
            pro_msgs = {k: _msg_map(_ci_find(gd, v[1])) for k, v in PROTO_DIRS.items()}
            break
        else:
            pro_msgs = {}
        # scripts.lst
        lst = None
        for cand in [mod / "scripts" / "scripts.lst", mod / "Scripts" / "scripts.lst"]:
            if cand.is_file():
                lst = cand
                break
        if lst:
            self.scripts_lst = L.parse_scripts_lst(lst)
        # .gam files: the engine numbers the variables by position. The "(N)" comments are only for people
        # and are wrong in places, also in the base game's file.
        for gam in sorted({p.resolve() for p in mod.glob("data/*") if p.suffix.lower() == ".gam"}):
            names = _gam_names(gam.read_bytes().decode("latin-1"), "GAME_GLOBAL_VARS:")
            if names:
                # position beats gvar.msg, which only repeats the names for people and tools
                self.gvar = {}
                for number, name in enumerate(names):
                    if name:
                        self._add(self.gvar, number, name, gam.name)
        # protos: header holds the PID and the message base
        for dname, (_t, _m) in PROTO_DIRS.items():
            d = mod / "proto" / dname
            if not d.is_dir():
                continue
            msgs = pro_msgs.get(dname, {})
            for f in d.iterdir():
                if f.suffix.lower() != ".pro":
                    continue
                try:
                    with open(f, "rb") as fh:
                        head = fh.read(8)
                    pid, msgnum = struct.unpack(">II", head)
                except (OSError, struct.error):
                    continue
                label = msgs.get(msgnum) or ("(no name in %s for message %d)" % (_m, msgnum))
                self._add(self.pid, pid, label, "proto/%s/%s" % (dname, f.name))

    # candidate lookups ------------------------------------------------
    def candidates(self, kind: str, value: int):
        out = []
        if kind == "gvar":
            out += self.gvar.get(value, [])
        elif kind == "mvar":
            out += [c for c in self.mvar.get(value, [])]
        elif kind == "pid":
            out += self.pid.get(value, [])
        elif kind == "script":
            for idx, tag in ((value, "scripts.lst line %d (0-based)"), (value - 1, "scripts.lst line %d (value minus 1)")):
                if 0 <= idx < len(self.scripts_lst):
                    out.append({"name": self.scripts_lst[idx]["base"].strip(), "source": tag % idx})
            out += self.script.get(value, [])
        elif kind == "msglist":
            idx = value - 1
            if 0 <= idx < len(self.scripts_lst):
                out.append({"name": self.scripts_lst[idx]["base"].strip(), "source": "scripts.lst line %d (message list = line + 1)" % idx})
        out += self.macro_by_kind.get(kind, {}).get(value, [])
        # drop exact duplicates of name
        seen, res = set(), []
        for c in out:
            key = (c["name"], c["source"])
            if key not in seen:
                seen.add(key)
                res.append(c)
        return res


# function name -> {argument position: kind}
CONTEXTS = {
    "global_var": {0: "gvar"},
    "set_global_var": {0: "gvar"},
    "map_var": {0: "mvar"},
    "set_map_var": {0: "mvar"},
    "create_object": {0: "pid"},
    "create_object_sid": {0: "pid", 3: "script"},
    "obj_is_carrying_obj_pid": {1: "pid"},
    "obj_carrying_pid_obj": {1: "pid"},
    "proto_data": {0: "pid"},
    "set_proto_data": {0: "pid"},
    "set_script": {1: "script"},
    "message_str": {0: "msglist"},
    "gsay_reply": {0: "msglist"},
    "gsay_message": {0: "msglist"},
    "gsay_option": {0: "msglist"},
    "giq_option": {1: "msglist"},
}
_NUM = re.compile(r"^\(*\s*(-?(?:0x[0-9a-fA-F]+|\d+))\s*\)*$")


def _split_args(s: str):
    args, depth, cur = [], 0, []
    for ch in s:
        if ch in "([":
            depth += 1
        elif ch in ")]":
            depth -= 1
        if ch == "," and depth == 0:
            args.append("".join(cur).strip())
            cur = []
        else:
            cur.append(ch)
    args.append("".join(cur).strip())
    return args


def build_names(ssl_text: str, known: KnownNames, script: str):
    code = C.blank_comments_and_strings(ssl_text)
    entries = []
    names = "|".join(sorted(CONTEXTS, key=len, reverse=True))
    for m in re.finditer(r"\b(%s)\s*\(" % names, code):
        start = m.end()
        depth, i = 1, start
        while i < len(code) and depth:
            if code[i] == "(":
                depth += 1
            elif code[i] == ")":
                depth -= 1
            i += 1
        args = _split_args(code[start : i - 1])
        for pos, kind in CONTEXTS[m.group(1)].items():
            if pos < len(args):
                nm = _NUM.match(args[pos])
                if nm:
                    val = int(nm.group(1), 0)
                    cands = known.candidates(kind, val)
                    entries.append(
                        {
                            "line": code.count("\n", 0, m.start()) + 1,
                            "call": m.group(1),
                            "argument": pos,
                            "value": val,
                            "kind": kind,
                            "candidates": cands,
                            "ambiguous": len({c["name"] for c in cands}) > 1,
                        }
                    )
    # obj_pid(x) == N comparisons
    for m in re.finditer(r"\bobj_pid\s*\([^()]*\)\s*(?:==|!=)\s*(-?(?:0x[0-9a-fA-F]+|\d+))", code):
        val = int(m.group(1), 0)
        entries.append({"line": code.count("\n", 0, m.start()) + 1, "call": "obj_pid ==", "argument": None, "value": val, "kind": "pid", "candidates": known.candidates("pid", val), "ambiguous": False})
        entries[-1]["ambiguous"] = len({c["name"] for c in entries[-1]["candidates"]}) > 1
    return {
        "schema": C.SCHEMA_VERSION,
        "script": script,
        "mod_data_found": known.available,
        "note": "Candidates come from the mod's own files and the header macros. When more than one name is listed the tool does not choose.",
        "names": entries,
    }


# ---------------------------------------------------------------------------
# per script work
# ---------------------------------------------------------------------------

def process(int_path: Path, rel: Path, out_dir: Path, ctx) -> dict:
    res = {"script": str(rel), "decompile": None, "flag_class": None, "recompile": None, "index": None, "names": None, "seconds": 0.0}
    t0 = time.time()
    ssl_path = out_dir / rel.with_suffix(".ssl")
    d = L.run_decompiler(ctx["decompiler"], int_path, ssl_path, timeout=ctx["timeout"])
    res["decompile"] = {"ok": d.ok, "seconds": d.seconds, "problem": d.problem, "timed_out": d.timed_out}
    # index status works on the original even when decompile fails
    try:
        orig = L.load_int(int_path)
    except (C.IntFormatError, L.UsageError) as exc:
        res["index"] = {"problem": str(exc)}
        orig = None
    if orig is not None:
        res["index"] = {}
        for eng in ("ce", "sfall"):
            scan = C.scan_int(orig, ctx["index"], eng, file=str(rel))
            errs = [f for f in scan.findings if f["severity"] == "error"]
            warns = [f for f in scan.findings if f["severity"] == "warning"]
            nc = [f for f in scan.findings if f["severity"] == "not-checked"]
            res["index"][eng] = {
                "status": "error" if errs else "warning" if warns else "ok",
                "errors": len(errs),
                "warnings": len(warns),
                "not_checked": len(nc),
                "checks": dict(Counter(f["check"] for f in errs + warns)),
                "first": [f["message"][:140] for f in (errs + warns)[:2]],
            }
    if d.ok:
        text = Path(d.ssl_path).read_bytes().decode("latin-1")
        names = build_names(text, ctx["known"], rel.stem)
        np = out_dir / rel.with_suffix(".names.json")
        np.write_text(json.dumps(names, indent=1, ensure_ascii=True), encoding="utf-8")
        res["names"] = {"file": str(np), "entries": len(names["names"]), "ambiguous": sum(1 for n in names["names"] if n["ambiguous"]), "unnamed": sum(1 for n in names["names"] if not n["candidates"])}
        if ctx["recompile"] and orig is not None:
            c = L.run_compiler(ctx["compiler"], ctx["headers"], Path(d.ssl_path), flags=["-O0"], timeout=ctx["timeout"], debug=False)
            if c.ok:
                new = L.load_int(c.int_path)
                res["flag_class"] = C.and_or_class(orig, new)
                res["recompile"] = {"ok": True, "same_instruction_count": len(new.instrs) == len(orig.instrs)}
            else:
                res["recompile"] = {"ok": False, "problem": c.problem}
        elif not ctx["recompile"]:
            res["flag_class"] = "not-checked"
    res["seconds"] = round(time.time() - t0, 2)
    return res


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0], epilog=__doc__ + "\n" + L.CONFIG_HELP, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("target", help="a .int file or a folder of .int files (searched recursively)")
    ap.add_argument("-o", "--out", required=True, metavar="OUTDIR", help="folder for .ssl and .names.json files (created)")
    ap.add_argument("--jobs", type=int, default=min(8, os.cpu_count() or 2), help="parallel workers in folder mode (default: up to 8)")
    ap.add_argument("--timeout", type=int, default=30, help="seconds per decompile or compile (default 30)")
    ap.add_argument("--no-recompile", action="store_true", help="skip the recompile, so no flag class (reported as not-checked)")
    ap.add_argument("--index", metavar="FILE", help="API index TSV (default: ../assets/api-index.tsv)")
    ap.add_argument("--macros", metavar="FILE", help="macro index TSV (default: ../assets/macro-index.tsv)")
    ap.add_argument("--per-script", action="store_true", help="list every script in the JSON (default: only failures and a summary)")
    L.add_path_options(ap)
    args = ap.parse_args(argv)
    try:
        target = Path(args.target)
        if not target.exists():
            raise L.UsageError("%s does not exist. Pass an .int file or a folder of .int files." % target)
        files = L.find_files(target, ".int")
        if not files:
            raise L.UsageError("no .int files under %s." % target)
        paths = L.paths_from_args(args)
        decompiler = L.need_tool(paths, "decompiler", "the decompiler (int2ssl.exe)")
        compiler = None if args.no_recompile else L.need_tool(paths, "compiler", "the compiler (compile.exe), needed for the flag class (or pass --no-recompile)")
        out_dir = Path(args.out)
        try:
            out_dir.resolve().relative_to(target.resolve() if target.is_dir() else target.resolve().parent)
            if out_dir.resolve() == (target.resolve() if target.is_dir() else target.resolve().parent):
                raise L.UsageError("-o must not be the folder that holds the input files. Use a separate output folder.")
        except ValueError:
            pass
        index = C.ApiIndex(args.index or L.ASSETS_DIR / "api-index.tsv")
        macros = C.load_macro_index(args.macros or L.ASSETS_DIR / "macro-index.tsv")
        mod_dir = paths["mod_dir"]["path"] if paths["mod_dir"]["exists"] else None
    except (L.UsageError, C.IntFormatError) as exc:
        L.eprint("decompile: " + str(exc))
        return 2
    out_dir.mkdir(parents=True, exist_ok=True)
    known = KnownNames(mod_dir, macros)
    ctx = {"decompiler": decompiler, "compiler": compiler, "headers": paths["headers"]["path"], "timeout": args.timeout, "index": index, "known": known, "recompile": not args.no_recompile}
    root = target if target.is_dir() else target.parent
    jobs = [(f, f.relative_to(root)) for f in files]
    t0 = time.time()
    if len(jobs) == 1:
        results = [process(jobs[0][0], jobs[0][1], out_dir, ctx)]
    else:
        with ThreadPoolExecutor(max_workers=max(1, args.jobs)) as ex:
            results = list(ex.map(lambda j: process(j[0], j[1], out_dir, ctx), jobs))
    elapsed = round(time.time() - t0, 1)
    findings = []
    for r in results:
        dc = r["decompile"]
        if not dc["ok"]:
            findings.append(C.finding("decompile-timeout" if dc["timed_out"] else "decompile-failed", "error", "%s: %s" % (r["script"], dc["problem"]), file=r["script"]))
        elif r["recompile"] and not r["recompile"]["ok"]:
            findings.append(C.finding("recompile-failed", "error", "%s: %s" % (r["script"], r["recompile"]["problem"]), file=r["script"]))
    if not known.available:
        findings.append(C.finding("names-not-checked", "not-checked", "no mod folder given (--mod-dir): numbers were matched against the header macros only"))
    ok_count = sum(1 for r in results if r["decompile"]["ok"])
    summary = {
        "scripts": len(results),
        "decompiled": ok_count,
        "failed": sum(1 for r in results if not r["decompile"]["ok"] and not r["decompile"]["timed_out"]),
        "timed_out": sum(1 for r in results if r["decompile"]["timed_out"]),
        "recompile_failed": sum(1 for r in results if r["recompile"] and not r["recompile"]["ok"]),
        "flag_class": dict(Counter(r["flag_class"] for r in results if r["flag_class"])),
        "index_status": {eng: dict(Counter(r["index"][eng]["status"] for r in results if r["index"] and eng in r["index"])) for eng in ("ce", "sfall")},
        "names_entries": sum(r["names"]["entries"] for r in results if r["names"]),
        "names_ambiguous": sum(r["names"]["ambiguous"] for r in results if r["names"]),
        "seconds_total": elapsed,
        "slowest": sorted(({"script": r["script"], "seconds": r["decompile"]["seconds"]} for r in results), key=lambda x: -x["seconds"])[:3],
    }
    report = C.make_report("decompile", L.VERSION, str(target), findings, summary=summary, output_dir=str(out_dir), failures=[{"script": r["script"], "problem": r["decompile"]["problem"]} for r in results if not r["decompile"]["ok"]])
    if args.per_script or len(results) == 1:
        report["scripts"] = results
    L.emit_json(report)
    for f in findings:
        if f["severity"] == "error":
            L.eprint("error [%s] %s" % (f["check"], f["message"]))
    return 0 if not any(not r["decompile"]["ok"] for r in results) else 1


if __name__ == "__main__":
    sys.exit(main())
