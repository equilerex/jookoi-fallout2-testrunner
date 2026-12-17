#!/usr/bin/env python3
"""Compare message IDs across language folders without changing files.

  msg_compare.py TEXT_ROOT [--reference english] [--locale french]...

TEXT_ROOT contains one folder per language, such as text/english and text/french.
The reference language's .msg files and IDs are required in each selected locale.
Extra locale files and IDs are allowed. Missing translations are warnings because
CE may fill missing entries from English, while the original engine does not.

The files are parsed with the engine-shaped parser shared by msg_lint.py. Output is
JSON (schema 1); exit 0 means no errors (warnings may report translation gaps),
1 means invalid message data, and 2 means bad input.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import f2lib as L  # noqa: E402
import f2checks as C  # noqa: E402


def locale_dir(root: Path, name: str) -> Path | None:
    return next((p for p in root.iterdir() if p.is_dir() and p.name.casefold() == name.casefold()), None)


def message_files(folder: Path) -> dict[str, Path]:
    return {p.relative_to(folder).as_posix().casefold(): p for p in L.find_files(folder, ".msg")}


def read_entries(path: Path):
    entries, problems = C.parse_msg(path.read_bytes())
    # Engine loading replaces earlier duplicate IDs, so the final occurrence wins.
    return {entry.id: entry for entry in entries}, problems


def source_context(path: Path, number: int | None) -> str | None:
    if number is None:
        return None
    lines = path.read_bytes().splitlines()
    if number < 1 or number > len(lines):
        return None
    first = max(1, number - 1)
    last = min(len(lines), number + 1)
    return "\n".join(
        "%s %5d | %s" % (">" if line_no == number else " ", line_no, lines[line_no - 1].decode("latin-1"))
        for line_no in range(first, last + 1)
    )


def render_markdown(report: dict) -> str:
    lines = [
        "# Message translation comparison",
        "",
        "- **Root:** `%s`" % report["subject"],
        "- **Reference language:** `%s`" % report["reference"],
        "- **Locales:** %s" % (", ".join("`%s`" % x for x in report["locales"]) or "none found"),
        "- **Files:** %d reference, %d locale files compared" % (report["reference_files"], report["locale_files_compared"]),
        "- **Findings:** %d errors, %d warnings" % (report["counts"]["error"], report["counts"]["warning"]),
        "",
    ]
    if report.get("comparison_skipped_reason"):
        lines += ["No translation comparison was possible: %s." % report["comparison_skipped_reason"], ""]
    findings = report["findings"]
    if not findings:
        lines += ["No missing files or message IDs found.", ""]
        return "\n".join(lines)
    lines += ["## Findings", ""]
    for index, finding in enumerate(findings, 1):
        locale = finding.get("locale", "")
        message_id = finding.get("message_id")
        if message_id is not None:
            title = "Missing ID %s" % message_id
        elif finding["check"] == "msg-translation-file-missing":
            title = "Missing message file"
        else:
            title = "Message file parse issue"
        lines += [
            "### %d. %s%s" % (index, title, " in `%s`" % locale if locale else ""),
            "",
            "- **Severity:** %s" % finding["severity"],
            "- **Finding:** %s" % finding["message"],
        ]
        if finding.get("file"):
            lines.append("- **File:** `%s`" % finding["file"])
        if finding.get("reference_file"):
            lines.append("- **Reference:** `%s`" % finding["reference_file"])
        if finding.get("reference_line") is not None:
            lines.append("- **Reference line:** %s" % finding["reference_line"])
        if finding.get("reference_text") is not None:
            lines += ["", "Reference text:", "", "```text", finding["reference_text"], "```"]
        if finding.get("source_context") is not None:
            lines += ["", "Source context (`>` marks the reported line):", "", "```text", finding["source_context"], "```"]
        if finding.get("reference_audio"):
            lines.append("- **Audio field:** `%s`" % finding["reference_audio"])
        if finding.get("provisional"):
            lines.append("- **Confidence:** Provisional; malformed data affected one side of this comparison. Rerun after fixing it.")
        samples = finding.get("sample_entries", [])
        if samples:
            lines += ["", "Reference entries in this missing file:", ""]
            for entry in samples:
                lines += [
                    "- ID `%s`, line %s: %s" % (entry["id"], entry["line"], entry["text"] or "(empty text)"),
                ]
        lines.append("")
    return "\n".join(lines)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0], epilog=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("text_root", help="folder containing language subfolders, for example mod/text")
    ap.add_argument("--reference", default="english", help="complete language used as the ID baseline (default: english)")
    ap.add_argument("--locale", action="append", help="locale folder name to check; repeat to select several (default: every other language folder)")
    ap.add_argument("--report-md", metavar="FILE", help="write a reviewer-friendly Markdown report to FILE; JSON still goes to stdout")
    args = ap.parse_args(argv)

    root = Path(args.text_root)
    if not root.is_dir():
        L.eprint("msg_compare: text root does not exist or is not a folder: %s" % root)
        return 2
    reference = locale_dir(root, args.reference)
    if reference is None:
        L.eprint("msg_compare: reference language folder not found: %s" % args.reference)
        return 2
    reference_files = message_files(reference)
    if not reference_files:
        L.eprint("msg_compare: no .msg files under reference folder: %s" % reference)
        return 2

    if args.locale:
        locales = []
        for name in args.locale:
            folder = locale_dir(root, name)
            if folder is None:
                L.eprint("msg_compare: locale folder not found: %s" % name)
                return 2
            if folder.resolve() == reference.resolve():
                L.eprint("msg_compare: reference locale cannot be compared to itself: %s" % name)
                return 2
            locales.append(folder)
    else:
        locales = [p for p in sorted(root.iterdir()) if p.is_dir() and p.resolve() != reference.resolve()]
    findings = []
    checked_files = 0
    checked_ids = 0
    parse_errors = []
    entries_by_path = {}
    reference_provisional = {}
    for rel, path in reference_files.items():
        entries, parse_findings = read_entries(path)
        parse_errors.extend((path, problem) for problem in parse_findings)
        # Preserve whatever the recovery pass could parse. Comparisons involving
        # malformed input are marked provisional instead of silently discarded.
        entries_by_path[rel] = entries
        reference_provisional[rel] = any(
            problem.get("severity") == "error" or problem.get("type") == "recovery"
            for problem in parse_findings
        )

    for path, problem in parse_errors:
        findings.append(C.finding(
            "msg-parse-problem", problem.get("severity", "error"),
            "reference file: %s" % problem.get("message", problem.get("type", "parse error")),
            file=str(path), line=problem.get("line"), source_context=source_context(path, problem.get("line")),
        ))

    files_by_locale = {folder: message_files(folder) for folder in locales}
    for folder in locales:
        locale_label = folder.name
        files = files_by_locale[folder]
        for rel, base_path in reference_files.items():
            if rel not in entries_by_path:
                continue
            localized_path = files.get(rel)
            if localized_path is None:
                reference_entries = entries_by_path[rel]
                samples = [
                    {"id": entry.id, "line": entry.line, "text": entry.text.decode("latin-1")}
                    for _id, entry in sorted(reference_entries.items())[:5]
                ]
                findings.append(C.finding(
                    "msg-translation-file-missing", "warning",
                    "reference file %s is missing from locale %s" % (rel, locale_label),
                    file=str(base_path), locale=locale_label,
                    reference_file=str(base_path), sample_entries=samples,
                    provisional=reference_provisional.get(rel, False),
                ))
                continue
            checked_files += 1
            entries, parse_findings = read_entries(localized_path)
            for problem in parse_findings:
                findings.append(C.finding(
                    "msg-parse-problem", problem.get("severity", "error"),
                    "localized file: %s" % problem.get("message", problem.get("type", "parse error")),
                    file=str(localized_path), line=problem.get("line"), locale=locale_label,
                    source_context=source_context(localized_path, problem.get("line")),
                ))
            localized_provisional = any(
                problem.get("severity") == "error" or problem.get("type") == "recovery"
                for problem in parse_findings
            )
            missing = sorted(entries_by_path[rel].keys() - entries.keys())
            checked_ids += len(entries_by_path[rel])
            for message_id in missing:
                reference_entry = entries_by_path[rel][message_id]
                findings.append(C.finding(
                    "msg-translation-id-missing", "warning",
                    "message id %d exists in the reference file but not in locale %s" % (message_id, locale_label),
                    file=str(localized_path), reference_file=str(base_path), message_id=message_id, locale=locale_label,
                    reference_line=reference_entry.line,
                    reference_text=reference_entry.text.decode("latin-1"),
                    reference_audio=reference_entry.audio.decode("latin-1"),
                    provisional=reference_provisional.get(rel, False) or localized_provisional,
                ))

    report = C.make_report(
        "msg_compare", L.VERSION, str(root), findings,
        reference=reference.name,
        locales=[p.name for p in locales],
        reference_files=len(reference_files),
        locale_files_compared=checked_files,
        reference_ids_compared=checked_ids,
        comparison_skipped_reason="no other language folders found" if not locales else None,
        extra_localized_files_and_ids_allowed=True,
    )
    if args.report_md:
        try:
            Path(args.report_md).write_text(render_markdown(report), encoding="utf-8", newline="\n")
        except OSError as exc:
            L.eprint("msg_compare: cannot write Markdown report: %s" % exc)
            return 2
    L.emit_json(report)
    return 1 if not report["ok"] else 0


if __name__ == "__main__":
    sys.exit(main())
