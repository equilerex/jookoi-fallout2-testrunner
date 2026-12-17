#!/usr/bin/env python3
"""check_ssl.py: compile a Fallout 2 script and check it against the API index.

Two modes.

1. New or edited script (source you wrote):
     check_ssl.py script.ssl --engine ce|sfall|dual [--msg-dir DIR] [--scripts-lst FILE] [-o out.int]
   With a versioned runtime profile, use --profile PROFILE.json --engine ce|sfall to resolve the
   effective scripts.lst and message files from the selected release's configured layers.
   Compiles with: compile.exe -q -l -p -I<headers> script.ssl  (no -s, default optimization),
   then scans the compiled .int: every opcode, every sfall_funcN metarule name and every literal
   hook number against assets/api-index.tsv for the chosen engine. Also checks entry procedure
   spelling, stripped procedures, computed procedure names, plain and/or that need andAlso/orElse,
   message ids (--msg-dir) and the scripts.lst entry (--scripts-lst).

2. Decompiled script, compared with its original .int:
     check_ssl.py decompiled.ssl --original X.int [--engine ce|sfall|dual] [--fix-out fixed.ssl]
   Finds the compiler flags that rebuild X.int, recompiles, compares opcode by opcode (constants,
   strings and jump targets included) and gives a verdict: identical, equivalent-explained,
   different. For scripts that mix short-circuit and plain and/or it lists the spots that need
   andAlso/orElse, by procedure, and with --fix-out writes a corrected source that was verified.

Output: JSON on stdout (schema 1, same shape in every tool), diagnostics on stderr.
Exit code: 0 no errors (warnings and not-checked items may exist), 1 errors found,
2 bad call or tool not found. A "not-checked" finding means the tool could not check that item.

Tool locations: see the options below and f2_info.py. The local config format is at the end of --help.
"""
from __future__ import annotations

import argparse
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import f2lib as L  # noqa: E402
import f2checks as C  # noqa: E402
import f2profile as P  # noqa: E402
import f2resources as R  # noqa: E402

LIMITS = [
    "Compiling proves syntax and names only. Argument types and run-time behaviour are not checked.",
    "Opcodes and metarules are checked against the API index, which comes from the CE and sfall sources, not from running the game.",
    "A metarule or hook argument is checked only when it is a literal in the bytecode; computed values are reported as not-checked.",
    "Engine-specific calls are recognised as guarded only when the metarule_exist / opcode_exists call is inside the if condition. A probe stored in a variable is not followed.",
    "Message ids are checked only when list and id are literals. Strings built at run time are not checked.",
    "and/or: only the pattern 'variable tested on the left, call or index with that variable on the right' is flagged.",
    "Entry procedure names are compared with the CE procedure list; custom engine hooks outside it are not known.",
]

CANDIDATE_FLAGS = [["-O0"], ["-O0", "-s"], [], ["-s"], ["-O2"], ["-O2", "-s"]]


def build_parser():
    p = argparse.ArgumentParser(
        description=__doc__.split("\n\n")[0],
        epilog=__doc__ + "\n" + L.CONFIG_HELP,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    p.add_argument("source", help="the .ssl file to check (a compiled .int is scanned without compiling)")
    p.add_argument("--engine", choices=["ce", "sfall", "dual"], help="engine the script must run on (required unless --original is used)")
    p.add_argument("--original", metavar="X.int", help="compare a decompiled .ssl with its original compiled script")
    p.add_argument("--fix-out", metavar="FILE", help="with --original: write the source with andAlso/orElse restored when the fix is verified")
    p.add_argument("--msg-dir", metavar="DIR", help="folder with the dialogue .msg files (text/<lang>/dialog)")
    p.add_argument("--scripts-lst", metavar="FILE", help="the mod's scripts/scripts.lst")
    p.add_argument("--profile", metavar="JSON", help="use the selected release's archive-aware message resolver")
    p.add_argument("--release-dir", metavar="DIR", help="runtime root override for --profile")
    p.add_argument("--lang", default="english", help="message language for profile resolution (default english)")
    p.add_argument("-o", "--output", metavar="OUT.int", help="keep the compiled .int here when the compile succeeds")
    p.add_argument("--index", metavar="FILE", help="API index TSV (default: ../assets/api-index.tsv)")
    p.add_argument("--timeout", type=int, default=120, help="compiler timeout in seconds (default 120)")
    p.add_argument("-I", dest="includes", action="append", default=[], metavar="DIR", help="extra include folder (repeatable)")
    L.add_path_options(p)
    return p


def message_checks(scan, script_base, args, file):
    """Use legacy direct-folder checks or the shared runtime resource resolver."""
    if not args.profile:
        return C.check_msg_refs(scan.msg_refs, script_base, args.msg_dir,
                                L.parse_scripts_lst(args.scripts_lst) if args.scripts_lst else None,
                                file=file)
    profile = P.load_profile(args.profile)
    engine = args.engine or profile.get("engine")
    if engine not in ("ce", "sfall"):
        raise L.UsageError("--profile message checks require one target engine: ce or sfall")
    if args.msg_dir or args.scripts_lst:
        raise L.UsageError("--profile resolves effective message files and scripts.lst; omit --msg-dir and --scripts-lst")
    profile["engine"] = engine
    profile["language"] = args.lang or (profile.get("languages") or ["english"])[0]
    if args.release_dir:
        profile["release_dir"] = str(Path(args.release_dir).resolve())
    layers, notes = P.discover_layers(profile, engine)
    comparison_layers, _comparison_notes = P.discover_comparison_layers(profile)
    if not layers:
        notes.append("no runtime resource layers were resolved")
    with R.ResourceResolver(layers) as resolver, R.ResourceResolver(comparison_layers) as comparison_resolver:
        broken = [layer for layer in resolver.layers if layer.problem]
        if broken:
            notes.extend("%s: %s" % (layer.label, layer.problem) for layer in broken)
        if notes:
            findings = [C.finding("resource-layer-unresolved", "not-checked", note,
                                  engine=engine, file=file) for note in notes]
            if scan.msg_refs:
                findings.append(C.finding(
                    "msg-not-checked", "not-checked",
                    "%d literal message reference(s) were not checked because runtime resource coverage is incomplete" % len(scan.msg_refs),
                    engine=engine, file=file))
            if scan.local_var_max >= 0:
                findings.append(C.finding("lst-not-checked", "not-checked",
                                          "effective scripts.lst checks were skipped because runtime resource coverage is incomplete",
                                          engine=engine, file=file))
            return findings, [{"runtime_layers": [layer.label for layer in resolver.layers], "status": "incomplete"}]
        lst = resolver.resolve("scripts/scripts.lst")
        if lst.status != "found":
            check = "scripts-lst-unresolved" if lst.status == "unresolved" else "scripts-lst-missing"
            findings = [C.finding(check, "not-checked", "effective scripts/scripts.lst could not be resolved",
                                  engine=engine, file=file, resolution=lst.as_dict())]
            if scan.msg_refs:
                findings.append(C.finding("msg-not-checked", "not-checked",
                                          "%d literal message reference(s) were not checked because scripts.lst was unavailable" % len(scan.msg_refs),
                                          engine=engine, file=file))
            return findings, []
        entries = C.parse_scripts_lst_bytes(lst.content)
        findings, _entry = C.check_lst(entries, script_base, scan.local_var_max,
                                        scan.local_var_not_literal, file=file, engine=engine,
                                        registers_hooks=scan.registers_hooks)
        msg_findings, notes_out = C.check_msg_refs_resolved(scan.msg_refs, script_base, resolver,
                                                            profile["language"], file=file, lst_entries=entries,
                                                            comparison_resolver=comparison_resolver if comparison_layers else None)
        return findings + msg_findings, notes_out


def source_checks(text: str, path: str, include_dirs=()):
    procs = C.source_procedures(text)
    defined = [n for n, d in procs.items() if d["defined"]]
    out = []
    out += C.check_entry_names(defined, file=path, lines={n: d["line"] for n, d in procs.items()},
                               referenced=C.referenced_names(text, defined))
    out += C.check_computed_calls(text, procs, file=path, extra_text=C.included_text(text, Path(path).parent, include_dirs))
    out += C.check_unguarded_andor(text, file=path)
    return out


def mode_int_only(args, index):
    """Scan an already compiled .int (for example a script from a mod): no compile, no source checks."""
    src = Path(args.source)
    intf = L.load_int(src)
    scan = C.scan_int(intf, index, args.engine, file=str(src))
    findings = list(scan.findings)
    findings += C.check_script_name_rules(src.stem, args.engine, scan.registers_hooks, file=str(src))
    lst_entries = None
    if args.scripts_lst and not args.profile:
        lst_entries = L.parse_scripts_lst(args.scripts_lst)
        lf, _e = C.check_lst(lst_entries, src.stem, scan.local_var_max, scan.local_var_not_literal, file=str(src), engine=args.engine, registers_hooks=scan.registers_hooks)
        findings += lf
    mf, assumptions = message_checks(scan, src.stem, args, str(src))
    findings += mf
    findings.append(C.finding("source-not-checked", "not-checked", "input is a compiled .int: source checks (entry names, stripped and computed procedures, and/or) were not done", file=str(src)))
    return C.make_report("check_ssl", L.VERSION, str(src), findings, engine=args.engine, assumptions=assumptions, limits=LIMITS, stats=dict(scan.stats, hooks=len(scan.hooks), metarule_calls=len(scan.metarules), probes=scan.probe_count))


def mode_new(args, paths, index):
    src = Path(args.source)
    text = src.read_bytes().decode("latin-1")
    compiler = L.need_tool(paths, "compiler", "the compiler (compile.exe)")
    headers = paths["headers"]["path"]
    findings = []
    res = L.run_compiler(compiler, headers, src, flags=[], extra_includes=args.includes, timeout=args.timeout, out_path=args.output)
    own = {n for n, d in C.source_procedures(text).items() if d["defined"]}
    # the compiler also removes unused procedures that come from headers; only the script's own are reported
    eliminated = [e for e in res.eliminated if e["name"] in own]
    skipped_header_procs = len(res.eliminated) - len(eliminated)
    findings += C.compile_findings(res.errors, res.warnings, eliminated, file=str(src), problem=res.problem)
    findings += C.check_stripped_call_targets(text, res.eliminated, file=str(src))
    findings += source_checks(text, str(src), [h for h in [headers] + list(args.includes) if h])
    extra = {"engine": args.engine, "removed_header_procedures_not_listed": skipped_header_procs, "compile": {"command": res.cmd, "exit_code": res.exit_code, "ok": res.ok, "output_int": res.int_path if args.output else None}}
    assumptions = []
    if res.ok:
        intf = L.load_int(res.int_path)
        scan = C.scan_int(intf, index, args.engine, file=str(src))
        findings += scan.findings
        base = src.stem
        findings += C.check_script_name_rules(base, args.engine, scan.registers_hooks, file=str(src))
        lst_entries = None
        if args.scripts_lst and not args.profile:
            lst_entries = L.parse_scripts_lst(args.scripts_lst)
            lf, _entry = C.check_lst(lst_entries, base, scan.local_var_max, scan.local_var_not_literal, file=str(src), engine=args.engine, registers_hooks=scan.registers_hooks)
            findings += lf
        elif not args.profile:
            findings.append(C.finding("lst-not-checked", "not-checked", "scripts.lst entry, name length and local_vars were not checked: no --scripts-lst given", file=str(src)))
        mf, assumptions = message_checks(scan, base, args, str(src))
        findings += mf
        extra["stats"] = dict(scan.stats, hooks=len(scan.hooks), metarule_calls=len(scan.metarules), message_refs=len(scan.msg_refs), probes=scan.probe_count, local_var_max=scan.local_var_max)
    else:
        findings.append(C.finding("compile-failed", "not-checked", "the compiled .int checks (opcodes, metarules, hooks, message ids, scripts.lst) were skipped because the compile failed", file=str(src)))
    extra["assumptions"] = assumptions
    extra["limits"] = LIMITS
    return C.make_report("check_ssl", L.VERSION, str(src), findings, **extra)


def recompile_with(compiler, headers, src_path, flags, includes, timeout, work_dir=None):
    return L.run_compiler(compiler, headers, src_path, flags=flags, extra_includes=includes, timeout=timeout, debug=False, work_dir=work_dir)


def mode_original(args, paths, index):
    src = Path(args.source).resolve()
    orig_path = Path(args.original)
    compiler = L.need_tool(paths, "compiler", "the compiler (compile.exe)")
    headers = paths["headers"]["path"]
    orig = L.load_int(orig_path)
    findings = []
    extra = {"original": str(orig_path), "limits": LIMITS}
    results = []
    for flags in CANDIDATE_FLAGS:
        res = recompile_with(compiler, headers, src, flags, args.includes, args.timeout)
        if not res.ok:
            results.append({"flags": flags, "compile_ok": False, "problem": res.problem, "errors": res.errors[:3]})
            if flags == CANDIDATE_FLAGS[0]:
                # a source that does not compile at -O0 will not compile at the other levels either
                break
            continue
        new = L.load_int(res.int_path)
        cmp_ = C.compare_ints(orig, new, index)
        results.append({"flags": flags, "compile_ok": True, "cmp": cmp_, "int": res.int_path, "new": new})
        if cmp_["identical"]:
            break
    if not any(r["compile_ok"] and r["cmp"]["identical"] for r in results):
        # second look: ignore differences that do not change behaviour (negative literals, unreachable jump, address integers)
        for r in results:
            if r["compile_ok"]:
                r["strict_diff_tokens"] = r["cmp"]["diff_tokens"]
                r["cmp"] = C.compare_ints(orig, r["new"], index, lenient=True)
                r["lenient"] = r["cmp"]
    ok_results = [r for r in results if r["compile_ok"]]
    if not ok_results:
        findings.append(C.finding("compile-failed", "error", "the decompiled source does not compile: %s" % (results[0].get("problem") if results else "no result"), file=str(src), line=(results[0]["errors"][0]["line"] if results and results[0].get("errors") else None)))
        extra["verdict"] = "different"
        return C.make_report("check_ssl", L.VERSION, str(src), findings, **extra)
    plain = next((r for r in ok_results if r["flags"] == ["-O0"]), None)
    if plain:
        extra["and_or_class"] = C.and_or_class(orig, plain["new"])
    best = next((r for r in ok_results if r["cmp"]["identical"]), None)
    verdict, used_flags, fix_info = None, None, None
    lenient_ok = next((r for r in ok_results if r.get("lenient", {}).get("identical")), None) if not best else None
    if best:
        verdict, used_flags = "identical", best["flags"]
    elif lenient_ok:
        verdict, used_flags = "equivalent-explained", lenient_ok["flags"]
        extra["explained_by"] = lenient_ok["lenient"]["normalized"]
    else:
        # mixed short-circuit: try to explain the differences and prove the explanation with a fixed source
        cands = sorted([r for r in ok_results if "-s" not in r["flags"]], key=lambda r: r["cmp"]["diff_tokens"])
        for r in cands:
            c = r["cmp"]
            if c["unexplained_count"] == 0 and c["sce_spots"]:
                text = src.read_bytes().decode("latin-1")
                fixed, applied, unmatched = C.apply_sce_fixes(text, c["sce_spots"])
                fix_info = {"flags": r["flags"], "spots": c["sce_spots"], "applied": applied, "unmatched": unmatched}
                if applied and not unmatched:
                    with tempfile.TemporaryDirectory(prefix="f2fix_") as td:
                        fp = Path(td) / src.name
                        fp.write_bytes(fixed.encode("latin-1"))
                        res2 = L.run_compiler(compiler, headers, fp, flags=r["flags"], extra_includes=list(args.includes) + [str(src.parent)], timeout=args.timeout, debug=False)
                        if res2.ok:
                            c2 = C.compare_ints(orig, L.load_int(res2.int_path), index)
                            fix_info["verified_identical"] = c2["identical"]
                            if c2["identical"]:
                                verdict, used_flags = "equivalent-explained", r["flags"]
                                if args.fix_out:
                                    Path(args.fix_out).write_bytes(fixed.encode("latin-1"))
                                    fix_info["written"] = args.fix_out
                                break
                        else:
                            fix_info["verified_identical"] = False
                            fix_info["problem"] = res2.problem
                break
        if verdict is None:
            best = min(ok_results, key=lambda r: r["cmp"]["diff_tokens"])
            verdict, used_flags = "different", best["flags"]
    chosen = next(r for r in ok_results if r["flags"] == used_flags)
    c = chosen["cmp"]
    extra["verdict"] = verdict
    extra["flags"] = used_flags
    extra["tried"] = [{"flags": r["flags"], "compile_ok": r["compile_ok"], "diff_tokens": r["cmp"]["diff_tokens"] if r["compile_ok"] else None} for r in results]
    extra["compare"] = {k: v for k, v in c.items() if k not in ("differences",)}
    extra["fix"] = fix_info
    if verdict == "identical":
        extra["note"] = "recompile with flags %s gives the same opcodes, constants, strings and jump targets" % (" ".join(used_flags) or "(default)")
    for d in c["differences"]:
        explained = d.get("explained")
        if verdict == "equivalent-explained" and explained:
            findings.append(C.finding("compare-explained", "warning", "short-circuit: original uses jumps where plain and/or compiles; restore andAlso/orElse in %s" % d["procedure"], procedure=d["procedure"]))
        elif verdict == "different":
            findings.append(
                C.finding(
                    "compare-different",
                    "error",
                    "%s: %s. original %s | recompiled %s" % (d["type"], d["message"], " ".join(d.get("original", [])[:6]), " ".join(d.get("recompiled", [])[:6])),
                    procedure=d["procedure"],
                    at=d.get("at"),
                )
            )
    if c["differences_truncated"]:
        findings.append(C.finding("compare-not-checked", "not-checked", "%d more difference(s) not listed (limit)" % c["differences_truncated"]))
    if verdict == "different" and c["sce_spots"] and not fix_info:
        findings.append(C.finding("compare-not-checked", "not-checked", "short-circuit spots exist but other differences remain; fix them first"))
    if args.engine:
        scan = C.scan_int(orig, index, args.engine, file=str(orig_path))
        findings += scan.findings
    return C.make_report("check_ssl", L.VERSION, str(src), findings, **extra)


def main(argv=None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        if not Path(args.source).is_file():
            raise L.UsageError("source file %s not found. Pass the path of an .ssl file." % args.source)
        if args.original and not Path(args.original).is_file():
            raise L.UsageError("--original %s not found. Pass the original compiled .int file." % args.original)
        if args.profile:
            prof = P.load_profile(args.profile)
            if not args.engine:
                args.engine = prof.get("engine")
            if args.engine not in ("ce", "sfall"):
                raise L.UsageError("--profile requires --engine ce or --engine sfall for message checks")
            if args.original:
                raise L.UsageError("--profile cannot be combined with --original decompile comparison mode")
        if not args.original and not args.engine:
            raise L.UsageError("--engine is required (ce, sfall or dual). Use dual when the script must run on both engines.")
        if args.profile and args.msg_dir:
            raise L.UsageError("--profile and --msg-dir are separate message lookup modes")
        if args.msg_dir and not Path(args.msg_dir).is_dir():
            raise L.UsageError("--msg-dir %s is not a folder." % args.msg_dir)
        if args.scripts_lst and not Path(args.scripts_lst).is_file():
            raise L.UsageError("--scripts-lst %s not found." % args.scripts_lst)
        paths = L.paths_from_args(args)
        index = C.ApiIndex(args.index or L.ASSETS_DIR / "api-index.tsv")
        if args.original:
            report = mode_original(args, paths, index)
        elif args.source.lower().endswith(".int"):
            report = mode_int_only(args, index)
        else:
            report = mode_new(args, paths, index)
    except (L.UsageError, C.IntFormatError) as exc:
        L.eprint("check_ssl: " + str(exc))
        return 2
    L.emit_json(report)
    for f in report["findings"]:
        if f["severity"] == "error":
            L.eprint("error [%s] %s%s" % (f["check"], ("%s: " % f["procedure"]) if f.get("procedure") else "", f["message"]))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
