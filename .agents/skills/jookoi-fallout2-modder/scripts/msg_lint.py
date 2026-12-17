#!/usr/bin/env python3
"""msg_lint.py: lint Fallout 2 .msg files without changing them.

  msg_lint.py FILE_OR_FOLDER [--summary-only] [--report-md FILE]

Checks (ids in f2checks.CHECKS): duplicate ids (the last one wins), stray '}' outside a field,
missing or unterminated fields and braces, fields of 1024 bytes or more (the engine limit),
ids that are not plain decimal numbers, and non-ASCII bytes (information only).

Scanning continues after a complete record with a bad ID. After delimiter damage,
the scanner may recover at a likely entry and marks that point; findings after it
are provisional. Run again after fixing syntax.

The files are read as bytes and never written, so encoding and line endings cannot change.
The tool prints the SHA-256 of every file before and after the run so you can see that.
Folders are searched recursively for *.msg (case-insensitive).

Output: JSON on stdout (schema 1), diagnostics on stderr. Optional --report-md writes
Markdown with source lines and AI-review/rerun guidance. Folder targets are searched
recursively for *.msg.
Exit code: 0 no errors, 1 at least one error finding, 2 bad call.
"""
from __future__ import annotations

import argparse
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import f2lib as L  # noqa: E402
import f2checks as C  # noqa: E402


def render_markdown(report: dict, findings: list[dict], file_bytes: dict[Path, bytes]) -> str:
    """Render findings with source context for human review and AI-assisted triage."""
    lines = [
        "# Message validation report", "",
        "- **Target:** `%s`" % report["subject"],
        "- **Files checked:** %d" % report["files_checked"],
        "- **Findings:** %d errors, %d warnings, %d not checked" % (
            report["counts"]["error"], report["counts"]["warning"], report["counts"]["not-checked"]
        ),
        "- **Files modified:** %s" % (", ".join("`%s`" % p for p in report["files_changed_by_tool"]) or "none"), "",
    ]
    if not findings:
        lines += ["No findings.", ""]
        return "\n".join(lines)
    lines += ["## Findings", ""]
    for index, item in enumerate(findings, 1):
        line_no = item.get("line")
        lines += [
            "### %d. %s%s" % (index, item["check"], " at line %s" % line_no if line_no is not None else ""), "",
            "- **Severity:** %s" % item["severity"],
            "- **File:** `%s`" % item.get("file", "(unknown)"),
            "- **Finding:** %s" % item["message"],
        ]
        if line_no is not None:
            path = Path(item["file"])
            raw_lines = file_bytes.get(path, b"").splitlines()
            if 1 <= line_no <= len(raw_lines):
                first, last = max(1, line_no - 1), min(len(raw_lines), line_no + 1)
                context = "\n".join(
                    "%s %5d | %s" % (">" if number == line_no else " ", number, raw_lines[number - 1].decode("latin-1"))
                    for number in range(first, last + 1)
                ).replace(chr(96) * 3, "...")
                lines += ["", "Source context (`>` marks the reported line):", "", "```text", context, "```"]
        if item["check"] == "msg-recovery":
            lines += ["", "The parser resumed at a likely entry. Findings after this point are provisional; inspect the surrounding source before acting on them."]
        lines.append("")
    lines += ["## Follow-up", "", "Have the AI review these findings against the displayed source lines, explain likely false positives, and group related issues. Run the checker again after fixing parse errors; treat the clean rerun as the final result because recovery findings are best-effort.", ""]
    return "\n".join(lines)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0], epilog=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("target", help="a .msg file or a folder")
    ap.add_argument("--summary-only", action="store_true", help="leave the individual findings out of the JSON (counts per check stay)")
    ap.add_argument("--report-md", metavar="FILE", help="write findings and surrounding source lines to a Markdown report")
    args = ap.parse_args(argv)
    t = Path(args.target)
    if not t.exists():
        L.eprint("msg_lint: %s does not exist. Pass a .msg file or a folder." % t)
        return 2
    files = L.find_files(t, ".msg")
    if not files:
        L.eprint("msg_lint: no .msg files under %s. Pass a .msg file or a folder that holds them." % t)
        return 2
    findings, per_file = [], []
    before = {}
    file_bytes = {}
    for f in files:
        data = f.read_bytes()
        file_bytes[f] = data
        before[f] = L.sha256_file(f)
        fnd, summary = C.lint_msg(data, str(f))
        findings += fnd
        per_file.append(dict(summary, file=str(f), findings=len(fnd)))
    changed = [str(f) for f in files if L.sha256_file(f) != before[f]]
    counts = Counter(f["check"] for f in findings)
    files_by_check = {}
    for f in findings:
        files_by_check.setdefault(f["check"], set()).add(f["file"])
    report = C.make_report(
        "msg_lint",
        L.VERSION,
        str(t),
        [] if args.summary_only else findings,
        files_checked=len(files),
        findings_by_check={k: {"findings": v, "files": len(files_by_check[k])} for k, v in sorted(counts.items())},
        line_endings=dict(Counter(p["line_endings"] for p in per_file)),
        files_changed_by_tool=changed,
        sha256_before_equals_after=not changed,
        files=per_file if len(files) <= 50 else [p for p in per_file if p["findings"]][:200],
    )
    if args.summary_only:
        # counts must still reflect the findings
        report["counts"] = {s: sum(1 for f in findings if f["severity"] == s) for s in C.SEVERITIES}
        report["ok"] = report["counts"]["error"] == 0
    if args.report_md:
        try:
            Path(args.report_md).write_text(render_markdown(report, findings, file_bytes), encoding="utf-8", newline="\n")
        except OSError as exc:
            L.eprint("msg_lint: cannot write Markdown report: %s" % exc)
            return 2
    L.emit_json(report)
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
