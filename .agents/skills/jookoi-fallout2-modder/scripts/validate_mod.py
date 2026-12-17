#!/usr/bin/env python3
"""Validate compiled Fallout 2 mod scripts and effective message resources.

Profile mode resolves resources against one CE/sfall runtime chain. Without a
release root, checks are scoped to the supplied mod folder and runtime-layer
coverage is reported as unresolved. Inputs are read-only.

Examples:
  python validate_mod.py --profile local-profile.json --engine ce --out report.json --report-md report.md
  python validate_mod.py --mod-dir path/to/mod --engine sfall --out scoped.json
"""
from __future__ import annotations

import argparse
import hashlib
import subprocess
import tempfile
import json
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import f2locate
import f2lib as L  # noqa: E402
import f2checks as C  # noqa: E402
import f2profile as P  # noqa: E402
import f2resources as R  # noqa: E402
import f2graph as G  # noqa: E402


def sha256_file(path):
    h = hashlib.sha256()
    with Path(path).open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def _is_inside(path, root):
    try:
        Path(path).resolve().relative_to(Path(root).resolve())
        return True
    except ValueError:
        return False


def _check_outputs(args, input_roots):
    for output in (args.out, args.report_md):
        if not output:
            continue
        for root in input_roots:
            if root and _is_inside(output, root):
                raise R.ResourceError("output %s is inside read-only input root %s" % (output, root))


def _script_dir(mod):
    for candidate in (mod / "scripts", mod / "Scripts"):
        if candidate.is_dir():
            return candidate
    return None


def _locate(parent, args):
    """The resource folder and compiled scripts to scan, found or built from whatever folder was given."""
    mod, scripts = parent, _script_dir(parent)
    if scripts is None:
        roots = f2locate.resource_roots(parent)
        if roots:
            mod, scripts = roots[0]["root"], roots[0]["scripts"]
            print("validate_mod: using %s" % mod, file=sys.stderr)
            for other in roots[1:]:
                print("validate_mod: not included: %s (pass it as --mod-dir to scan it)" % other["root"], file=sys.stderr)
    if args.scripts_dir:
        return mod, Path(args.scripts_dir).resolve()
    if scripts is not None and L.find_files(scripts, ".int"):
        stale = [v for v in f2locate.outdated(parent, scripts).values() if v[2] != f2locate.NEVER_BUILT]
        if stale:
            print("validate_mod: %d sources are missing from the compiled scripts or changed after the build. "
                  "These results do not cover those changes. Ask the user, then run build_sources.py %s --in-place"
                  % (len(stale), parent), file=sys.stderr)
        return mod, scripts
    if not f2locate.sources(parent)[0]:
        raise R.ResourceError("no compiled .int scripts and no .ssl sources under the mod folder")
    out = Path(tempfile.gettempdir()) / "f2-build" / hashlib.sha256(str(parent).encode()).hexdigest()[:12]
    print("validate_mod: no compiled scripts, building sources into %s" % out, file=sys.stderr)
    command = [sys.executable, str(Path(__file__).with_name("build_sources.py")), str(parent), "--output", str(out)]
    for name in ("config", "compiler", "headers"):
        if getattr(args, name, None):
            command += ["--" + name, str(getattr(args, name))]
    run = subprocess.run(command, capture_output=True, text=True)
    if run.returncode not in (0, 1):
        raise R.ResourceError(run.stderr.strip() or "source build failed")
    built = json.loads(run.stdout)
    for failure in built["failed"]:
        print("validate_mod: not built, so not checked: %(file)s: %(error)s" % failure, file=sys.stderr)
    if not built["built"]:
        raise R.ResourceError("no source compiled")
    return mod, out / "scripts"


def _profile_from_args(args):
    local_paths = L.paths_from_args(args)
    if args.profile:
        profile = P.load_profile(args.profile)
    else:
        profile = {"schema_version": 1, "targets": {}, "layer_overrides": {},
                   "languages": ["english"], "profile_path": None}
    profile["engine"] = args.engine or profile.get("engine")
    if profile["engine"] not in ("ce", "sfall", "dual"):
        raise R.ResourceError("choose --engine ce, sfall or dual, or set it in the profile")
    profile["mod_dir"] = str(Path(args.mod_dir).resolve()) if args.mod_dir else profile.get("mod_dir") or local_paths["mod_dir"]["path"]
    profile["game_dir"] = str(Path(args.game_dir).resolve()) if args.game_dir else profile.get("game_dir") or local_paths["game_dir"]["path"]
    # locate first: the runtime root below is derived from the located mod folder, not from the folder given
    if profile["mod_dir"] and Path(profile["mod_dir"]).is_dir():
        mod, scripts = _locate(Path(profile["mod_dir"]).resolve(), args)
        profile["mod_dir"], profile["scripts_dir"] = str(mod), str(scripts)
    if args.release_dir:
        profile["release_dir"] = str(Path(args.release_dir).resolve())
    if not profile.get("release_dir"):
        selected_engine = "ce" if profile["engine"] == "dual" else profile["engine"]
        profile["release_dir"] = str(P.derive_release_root(profile.get("mod_dir"), selected_engine) or "") or None
    profile["language"] = args.lang or (profile.get("languages") or ["english"])[0]
    return profile


def _layer_fingerprint(layer):
    path = Path(layer["path"])
    if layer["kind"] == "dat2" and path.is_file():
        try:
            return {"layer": layer["label"], "sha256": sha256_file(path), "bytes": path.stat().st_size}
        except OSError:
            return {"layer": layer["label"], "status": "unreadable"}
    return {"layer": layer["label"], "kind": layer["kind"]}


def _source_context(data, line):
    if line is None:
        return None
    lines = data.splitlines()
    if not 1 <= line <= len(lines):
        return None
    first, last = max(1, line - 1), min(len(lines), line + 1)
    return "\n".join(
        "%s %5d | %s" % (">" if num == line else " ", num, lines[num - 1].decode("latin-1", errors="replace"))
        for num in range(first, last + 1)
    ).replace(chr(96) * 3, "...")


def render_markdown(report):
    summary = report["summary"]
    lines = [
        "# Fallout 2 full-build validation", "",
        "- **Engine:** `%s`" % summary["engine"],
        "- **Language:** `%s`" % summary["language"],
        "- **Runtime profile:** `%s`" % (summary.get("release_root") or "mod-only scope"),
        "- **Compiled scripts scanned:** %d" % summary["scripts"],
        "- **Message files checked:** %d" % summary["message_files_checked"],
        "- **Findings:** %d errors, %d warnings, %d not checked" % (
            summary["errors"], summary["warnings"], summary["not_checked"]), "",
        "## Coverage", "",
    ]
    for item in summary["coverage"]:
        lines.append("- **%s:** %s" % (item["domain"], item["status"]))
        if item.get("detail"):
            lines.append("  %s" % item["detail"])
        if item.get("next_step"):
            lines.append("  **Next step:** %s" % item["next_step"])
    lines += ["", "## Resource layers", ""]
    if summary["layers"]:
        lines.append("Highest priority first:")
        lines.extend("%d. `%s` (%s%s)" % (i, layer["label"], layer["kind"], ", declared" if layer["declared"] else "")
                     for i, layer in enumerate(summary["layers"], 1))
    else:
        lines.append("No complete runtime layer chain was resolved.")
    lines += ["", "## Findings", ""]
    if not report["findings"]:
        lines.append("No findings from the checks that ran.")
    else:
        severity_rank = {"error": 0, "warning": 1, "not-checked": 2}
        by_check = Counter((item["severity"], item["check"]) for item in report["findings"])
        lines += ["| Severity | Check | Count |", "|---|---|---:|"]
        for (sev, chk), count in sorted(by_check.items(), key=lambda pair: (severity_rank.get(pair[0][0], 9), pair[0][1])):
            lines.append("| %s | `%s` | %d |" % (sev, chk, count))
        lines.append("")
        bulk_checks = {"msg-non-ascii", "msg-not-checked", "msg-id-not-literal"}
        detailed = [item for item in report["findings"] if item.get("check") not in bulk_checks]
        bulk = [item for item in report["findings"] if item.get("check") in bulk_checks]

        syntax_checks = {
            "msg-stray-brace", "msg-bad-id", "msg-field-too-long",
            "msg-unterminated-field", "msg-incomplete-entry",
            "msg-possible-missing-brace", "msg-recovery",
        }
        missing_file_checks = {"msg-file-missing", "msg-list-unresolved"}
        missing_id_checks = {"msg-id-missing"}

        def _category(item):
            chk = item.get("check", "")
            sev = item.get("severity", "")
            if chk in syntax_checks:
                return (0, "Syntax errors & malformed .msg records")
            if chk in missing_file_checks:
                return (1, "Missing .msg files")
            if chk in missing_id_checks:
                return (2, "Missing message IDs")
            if sev == "error":
                return (3, "Script list & engine errors")
            if chk == "msg-duplicate-id":
                layer = (item.get("winner") or {}).get("layer", "")
                if layer.startswith("release:") and layer.endswith(".dat"):
                    return (5, "Duplicate message IDs (inherited base archives)")
                return (4, "Duplicate message IDs (mod files)")
            if sev == "warning":
                return (6, "Engine compatibility & hook warnings")
            return (7, "Other unchecked items")

        grouped = {}
        for item in detailed:
            grouped.setdefault(_category(item), []).append(item)

        index = 0
        for (_rank, title), items in sorted(grouped.items(), key=lambda pair: pair[0][0]):
            lines += ["### %s (%d)" % (title, len(items)), ""]
            for item in sorted(items, key=lambda x: severity_rank.get(x.get("severity"), 9)):
                index += 1
                where = item.get("file", "(project)")
                if item.get("procedure"):
                    where += " / " + item["procedure"]
                if item.get("offset") is not None:
                    where += " @ 0x%x" % item["offset"]
                if item.get("line") is not None:
                    where += ":%s" % item["line"]
                lines += ["- **%d. %s — `%s`** at `%s`: %s" % (
                    index, item["severity"], item["check"], where, item["message"])]
                for key in ("op", "resource", "msg_file", "message_id", "message_list", "hook"):
                    if item.get(key) is not None:
                        lines.append("  - **%s:** `%s`" % (key.replace("_", " ").title(), item[key]))
                comparison = item.get("comparison")
                if comparison:
                    state = comparison.get("message_id_status") or comparison.get("status")
                    lines.append("  - **Original game comparison:** `%s` (`%s`); comparison evidence only, not a runtime fallback." % (
                        state, (comparison.get("winner") or {}).get("layer", "no archive match")))
                if item.get("winner"):
                    lines.append("  - **Winner:** `%s` (%s)" % (item["winner"].get("layer"), item["winner"].get("path")))
                if item.get("source_line"):
                    lines += ["  ```text", "  " + item["source_line"].replace("\n", "\n  "), "  ```"]
                if item.get("nearby_lines"):
                    lines += ["  Nearby `.msg` lines:", "  ```text",
                              *["  " + line for line in item["nearby_lines"]], "  ```"]
        if bulk:
            lines += ["## Bulk / informational findings (collapsed)", ""]
            bulk_counts = Counter((item["severity"], item["check"]) for item in bulk)
            for (sev, chk), count in sorted(bulk_counts.items(), key=lambda pair: (severity_rank.get(pair[0][0], 9), pair[0][1])):
                extra = ""
                if chk == "msg-non-ascii":
                    by_layer = Counter((item.get("winner") or {}).get("layer", "unknown") for item in bulk if item["check"] == chk)
                    extra = " (" + ", ".join("%s: %d" % (lay, n) for lay, n in sorted(by_layer.items())) + ")"
                lines.append("- **%s** `%s`: %d%s (full per-file list in `--out` JSON)" % (sev, chk, count, extra))
            lines.append("")
    lines += ["## Run again", "", "Rerun the same command after changing a script, list, message file, archive, or profile. A clean rerun is required before treating a fixed finding as closed.", "",
              "## Limits", "", "Static analysis does not prove dialogue reachability, quest state, or gameplay behavior. Unresolved inputs are listed under Coverage and are not treated as clean results.", ""]
    return "\n".join(lines)


def run_target(profile, engine, mod, script_dir, args, build_graph=False):
    findings, failures, coverage = [], [], []
    layers, layer_notes = P.discover_layers(profile, engine)
    comparison_layers, _comparison_notes = P.discover_comparison_layers(profile)
    comparison_consulted = False
    if not layers and engine not in profile.get("layer_overrides", {}):
        layers = [{"kind": "directory", "path": str(mod), "label": "mod:subject", "source": "explicit mod scope", "declared": True}]
        if not layer_notes:
            layer_notes.append("No runtime resource layers were resolved; only supplied mod files are in scope.")
    runtime_complete = bool(profile.get("release_dir") or engine in profile.get("layer_overrides", {})) and not layer_notes
    if not runtime_complete:
        next_step = (
            "To complete effective-resource checks, supply --release-dir with the actual installed build root, "
            "including its active loose folders, archives, and mods/mods_order.txt, or declare the exact ordered "
            "layers in a profile. If required base archives are absent from that build, copy them from a legitimate "
            "local Fallout 2 installation before rerunning. This partial report is still valid and should be retained. "
            "--game-dir is for comparison checks only; it does not fill runtime layers."
        )
        for note in layer_notes:
            findings.append(C.finding("resource-layer-unresolved", "not-checked", note, engine=engine))
        coverage.append({"domain": "runtime resource resolution", "status": "not checked",
                         "detail": "; ".join(layer_notes) or "layer list is empty",
                         "next_step": next_step})
    with R.ResourceResolver(layers) as resolver, R.ResourceResolver(comparison_layers) as comparison_resolver:
        broken_layers = [x for x in resolver.layers if x.problem]
        if broken_layers:
            runtime_complete = False
            for layer in broken_layers:
                detail = "%s: %s" % (layer.label, layer.problem)
                findings.append(C.finding("resource-layer-unresolved", "not-checked", detail, engine=engine))
            coverage.append({"domain": "runtime resource resolution", "status": "incomplete",
                             "detail": "; ".join(x.label for x in broken_layers),
                             "next_step": "Make the listed runtime resource layers readable, or remove/fix them in the release profile. The partial report is still useful and should be retained; rerun after restoring the required files."})

        lst_entries = None
        lst_resolution = resolver.resolve("scripts/scripts.lst")
        if lst_resolution.status == "found":
            lst_entries = C.parse_scripts_lst_bytes(lst_resolution.content)
        elif runtime_complete:
            check = "scripts-lst-unresolved" if lst_resolution.status == "unresolved" else "scripts-lst-missing"
            findings.append(C.finding(check, "not-checked", "effective scripts/scripts.lst is unavailable: %s" % lst_resolution.reason,
                                      engine=engine, resolution=lst_resolution.as_dict()))
        else:
            local_lst = next((p for p in (mod / "scripts" / "scripts.lst", mod / "Scripts" / "scripts.lst") if p.is_file()), None)
            if local_lst:
                lst_entries = C.parse_scripts_lst_bytes(local_lst.read_bytes())
                coverage.append({"domain": "scripts.lst", "status": "scoped to subject mod",
                                 "detail": "No complete runtime resource chain is available."})

        index = C.ApiIndex(L.ASSETS_DIR / "api-index.tsv")
        hook_scripts = {}
        int_files = sorted(L.find_files(script_dir, ".int"))
        graph = G.GraphBuilder(engine) if build_graph else None
        graph_comparison_cache = {}
        if graph:
            graph.list_entries(lst_entries, {path.stem.lower() for path in int_files})
        for path in int_files:
            script_name = path.relative_to(script_dir).as_posix()
            graph_script = graph.script(path.stem, compiled=True) if graph else None
            try:
                intf = L.load_int(path)
            except Exception as exc:
                failures.append((script_name, str(exc)))
                findings.append(C.finding("int-unparsable", "error", str(exc), file=script_name))
                continue
            scan = C.scan_int(intf, index, engine, file=script_name)
            if graph:
                op_locations = {}
                for offset, opcode, _operand in intf.instrs:
                    if opcode in scan.opcodes_used:
                        op_locations.setdefault(opcode, []).append({"file": script_name,
                                                                     "procedure": intf.proc_for_offset(offset),
                                                                     "offset": offset})
                for opcode in sorted(scan.opcodes_used):
                    for row in index.opcode_rows(opcode):
                        level, detail = C.engine_level(row, engine)
                        status = "error" if level == "error" else "warning" if level == "warn" else "ok"
                        for location in op_locations.get(opcode, [])[:20]:
                            graph.api(graph_script, row, location, status, detail)
                for name, arity in sorted(set(scan.metarules)):
                    rows, reason = index.metarule_rows(name, arity)
                    if not rows:
                        row = {"name": name, "kind": "metarule", "args": "", "returns": "unknown"}
                        graph.api(graph_script, row, {"file": script_name}, "error",
                                  "metarule %s could not be resolved (%s)" % (name, reason))
                    else:
                        for row in rows:
                            level, detail = C.engine_level(row, engine)
                            status = "error" if level == "error" else "warning" if level == "warn" or reason == "arity-not-listed" else "ok"
                            graph.api(graph_script, row, {"file": script_name, "metarule": name, "arity": arity},
                                      status, detail or reason)
                for hook, op_name in scan.hooks:
                    graph.hook(graph_script, hook, index.by_hook.get(hook),
                               {"file": script_name, "hook_op": op_name})
                for ref in scan.msg_refs:
                    compare_result = None
                    if comparison_layers and lst_entries and 1 <= ref["list"] <= len(lst_entries):
                        base = lst_entries[ref["list"] - 1]["base"].strip()
                        if base.lower() not in graph_comparison_cache:
                            graph_comparison_cache[base.lower()] = comparison_resolver.resolve(
                                "text/english/dialog/%s.msg" % base).as_dict()
                        compare_result = graph_comparison_cache[base.lower()]
                    graph.message(graph_script, ref, lst_entries, resolver, profile["language"],
                                  {"file": script_name, "procedure": ref.get("procedure"), "offset": ref.get("offset")},
                                  comparison=compare_result)
            for hook, op_name in scan.hooks:
                hook_scripts.setdefault(hook, {}).setdefault(script_name, set()).add(op_name)
            script_findings = list(scan.findings) + C.check_script_name_rules(path.stem, engine, scan.registers_hooks, file=script_name)
            if lst_entries is not None:
                lst_findings, _ = C.check_lst(lst_entries, path.stem, scan.local_var_max, scan.local_var_not_literal,
                                               file=script_name, engine=engine, registers_hooks=scan.registers_hooks)
                script_findings += lst_findings
            elif scan.local_var_max is not None and scan.local_var_max >= 0:
                script_findings.append(C.finding("lst-not-checked", "not-checked",
                                                  "scripts.lst checks were skipped because no effective or subject list was available",
                                                  file=script_name))
            if runtime_complete:
                msg_findings, _resource_notes = C.check_msg_refs_resolved(scan.msg_refs, path.stem, resolver,
                                                                           profile["language"], file=script_name,
                                                                           lst_entries=lst_entries,
                                                                           comparison_resolver=comparison_resolver if comparison_layers else None,
                                                                           emit_lint=False)
                comparison_consulted = comparison_consulted or bool(comparison_layers and scan.msg_refs)
                script_findings += msg_findings
            elif scan.msg_refs:
                script_findings.append(C.finding("msg-not-checked", "not-checked",
                                                  "%d literal message reference(s) were not checked against the runtime because resource-layer coverage is incomplete" % len(scan.msg_refs),
                                                  file=script_name))
            findings.extend(script_findings)

        for hook, by_script in sorted(hook_scripts.items()):
            if len(by_script) < 2:
                continue
            scripts = sorted(by_script)
            findings.append(C.finding("hook-order-engine-difference", "warning",
                                      "hook %s is registered by multiple scripts (%s); source order differs between CE and sfall, review whether arguments or return values make this consequential" % (hook, ", ".join(scripts)),
                                      file=", ".join(scripts), hook=hook, scripts=scripts))

        msg_scan_count = 0
        message_prefix = "text/%s/" % profile["language"]
        resolved_messages, enumeration_notes = resolver.iter_resources(message_prefix, ".msg")
        for issue in enumeration_notes:
            findings.append(C.finding("resource-layer-unresolved", "not-checked", issue["reason"], engine=engine,
                                      layer=issue["layer"], resource_scope=message_prefix))
        seen_winners = set()
        for resource in resolved_messages:
            if resource.status != "found":
                continue
            identity = (resource.resource.lower(), resource.winner["layer"])
            if identity in seen_winners:
                continue
            seen_winners.add(identity)
            msg_scan_count += 1
            lint, _ = C.lint_msg(resource.content, resource.resource)
            for item in lint:
                item["winner"] = resource.winner
                item["source_line"] = _source_context(resource.content, item.get("line"))
                findings.append(item)
        if runtime_complete:
            coverage.append({"domain": "resource resolution", "status": "complete",
                             "detail": "%d ordered layers; MSGs resolved from active CE/sfall inputs." % len(layers)})
        coverage += [
            {"domain": "compiled scripts", "status": "complete" if not failures else "partial",
             "detail": "%d subject-mod INT files; %d parse failures." % (len(int_files), len(failures))},
            {"domain": "message syntax", "status": "complete" if runtime_complete and not enumeration_notes else "partial",
             "detail": ("%d effective %s MSG files." if runtime_complete else
                        "%d candidate %s MSG files inspected; effective winners are not guaranteed because runtime layer coverage is incomplete.")
                       % (msg_scan_count, profile["language"])},
            {"domain": "original game comparison", "status": "available" if comparison_layers else "not configured",
             "detail": "Presence checks only; these files are not included in the selected runtime chain." if comparison_layers else "No separate original game resource set was configured."},
        ]

        if graph:
            graph.findings(findings)
            graph_data = graph.finish(coverage)
        else:
            graph_data = None

        target = profile.get("targets", {}).get(engine, {})
        exe = target.get("executable")
        if exe:
            exe = Path(exe)
        elif profile.get("release_dir"):
            exe = Path(profile["release_dir"]) / ("fallout2-ce.exe" if engine == "ce" else "fallout2.exe")
        target_fingerprint = None
        if exe and exe.is_file():
            target_fingerprint = {"file": exe.name, "sha256": sha256_file(exe), "bytes": exe.stat().st_size}
        metadata = {"layers": [{"label": x["label"], "kind": x["kind"], "source": x.get("source"),
                                "declared": bool(x.get("declared"))} for x in layers],
                    "layer_fingerprints": [_layer_fingerprint(x) for x in layers],
                    "target_binary": target_fingerprint,
                    "ruleset_id": target.get("ruleset_id"),
                    "release_root": Path(profile["release_dir"]).name if profile.get("release_dir") else None,
                    "comparison_install_configured": bool(profile.get("game_dir")),
                    "comparison_install_available": bool(comparison_layers),
                    "comparison_install_loaded": False,
                    "comparison_install_consulted": comparison_consulted}
    counts = Counter(item["severity"] for item in findings)
    summary = {"engine": engine, "language": profile["language"], "scripts": len(int_files),
               "unparsable": len(failures), "message_files_checked": msg_scan_count,
               "findings": len(findings), "errors": counts["error"], "warnings": counts["warning"],
               "not_checked": counts["not-checked"], "ok": counts["error"] == 0,
               "coverage": coverage, "layers": metadata["layers"], "release_root": metadata["release_root"],
               "comparison_install_configured": metadata["comparison_install_configured"],
               "comparison_install_available": metadata["comparison_install_available"],
               "comparison_install_loaded": False,
               "comparison_install_consulted": metadata["comparison_install_consulted"],
               "target_binary": metadata["target_binary"]}
    result = {"schema": 1, "tool": "validate_mod", "summary": summary, "metadata": metadata,
              "findings": findings}
    if graph_data is not None:
        result["graph"] = graph_data
    return result


def main(argv=None):
    parser = argparse.ArgumentParser(description="Validate compiled Fallout 2 mod scripts and effective resources.")
    parser.add_argument("--profile", help="versioned project profile JSON")
    parser.add_argument("--release-dir", help="runtime loading root; not the comparison installation")
    parser.add_argument("--engine", choices=["ce", "sfall", "dual"])
    parser.add_argument("--lang", help="target message language (default profile value or english)")
    parser.add_argument("--out", help="write detailed JSON report")
    parser.add_argument("--report-md", help="write readable Markdown report")
    parser.add_argument("--graph-out", help="write canonical dependency graph JSON")
    parser.add_argument("--scripts-dir", help="compiled scripts to scan instead of <mod>/scripts, such as a build_sources.py output")
    L.add_path_options(parser)
    args = parser.parse_args(argv)
    try:
        profile = _profile_from_args(args)
        if not profile.get("mod_dir"):
            raise R.ResourceError("mod folder not found: pass --mod-dir or set it in the local config/profile")
        mod = Path(profile["mod_dir"]).resolve()
        if not mod.is_dir():
            raise R.ResourceError("mod folder does not exist")
        scripts = Path(profile["scripts_dir"])
        engines = ("ce", "sfall") if profile["engine"] == "dual" else (profile["engine"],)
        # Output paths are user-selected artifacts and must not sit inside any
        # tree the validator treats as read-only input.
        _check_outputs(args, [mod, scripts, profile.get("release_dir"), profile.get("game_dir")])
        build_graph = bool(args.graph_out)
        reports = [run_target(profile, engine, mod, scripts, args, build_graph=build_graph) for engine in engines]
        if build_graph:
            graph_data = G.merge_graphs([result.pop("graph") for result in reports])
            if args.graph_out:
                graph_path = Path(args.graph_out)
                graph_path.parent.mkdir(parents=True, exist_ok=True)
                graph_path.write_text(json.dumps(graph_data, ensure_ascii=True, separators=(",", ":")), encoding="utf-8", newline="\n")
        report = reports[0] if len(reports) == 1 else {
            "schema": 1, "tool": "validate_mod", "targets": {x["summary"]["engine"]: x for x in reports}}
        if args.out:
            out_path = Path(args.out)
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_path.write_text(json.dumps(report, indent=2, ensure_ascii=True), encoding="utf-8", newline="\n")
        if args.report_md:
            md = "\n\n---\n\n".join(render_markdown(x) for x in reports)
            out_path = Path(args.report_md)
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_path.write_text(md, encoding="utf-8", newline="\n")
        for result in reports:
            print(json.dumps(result["summary"], indent=2, ensure_ascii=True))
            for item in result["summary"]["coverage"]:
                if item.get("next_step"):
                    print("validate_mod: partial coverage (%s). %s" %
                          (item["domain"], item["next_step"]), file=sys.stderr)
        return 1 if any(x["summary"]["errors"] for x in reports) else 0
    except (R.ResourceError, OSError, ValueError, json.JSONDecodeError) as exc:
        print("validate_mod: %s" % exc, file=sys.stderr)
        return 2
    except Exception as exc:
        print("validate_mod: scan stopped unexpectedly (%s): %s; no complete report was produced" %
              (type(exc).__name__, exc), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
