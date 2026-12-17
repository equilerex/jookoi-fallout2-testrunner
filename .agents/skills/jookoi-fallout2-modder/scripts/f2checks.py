"""Check logic for Fallout 2 scripts. Importable, no skill-specific parts.

No config lookup, no argument parsing, no printing. Everything comes in as parameters:
paths, the engine name and the location of the API index.
Python standard library only (3.10+).

Findings
  Every finding is a dict made by finding(): schema, check (id from CHECKS), severity
  (error | warning | not-checked), message and, when known, file, procedure, line, offset.
  Reports use the same JSON shape in every tool: see make_report().
"""
from __future__ import annotations

import csv
import difflib
import re
import struct
from pathlib import Path

SCHEMA_VERSION = 1


class UsageError(Exception):
    """A bad call. The message says how to fix the call."""


# Every check id, in one place. severity is the usual one; some checks use another per case.
CHECKS = {
    "tool-not-found": "a tool, folder or index the validators need was not found or is not usable",
    "compile-failed": "the compiler reported an error or produced no usable .int",
    "compiler-warning": "the compiler printed a warning",
    "int-unparsable": "the .int file could not be parsed",
    "opcode-unknown": "opcode is not in the API index for any engine",
    "opcode-missing-on-engine": "opcode does not exist on the chosen engine",
    "opcode-stub-on-engine": "opcode is registered on the engine but only a stub",
    "opcode-partial-on-engine": "opcode works only partly on the engine",
    "metarule-unknown": "sfall_funcN metarule name is not in the API index",
    "metarule-missing-on-engine": "metarule does not exist on the chosen engine",
    "metarule-stub-on-engine": "metarule is a stub or fatal on the engine",
    "metarule-partial-on-engine": "metarule works only partly on the engine",
    "metarule-arity-not-listed": "metarule is called with an argument count the index does not list",
    "metarule-name-not-literal": "metarule name is not a literal, cannot be checked",
    "engine-call-in-probe": "engine-specific call inside a metarule_exist / opcode_exists guard, needs a manual look",
    "hook-unknown": "hook number is not in the API index",
    "hook-missing-on-engine": "hook is not called by the chosen engine",
    "hook-not-literal": "hook number is not a literal, cannot be checked",
    "hook-script-not-global": "hooks are registered from a script that is not named gl*",
    "hs-script-on-ce": "hs_*.int hook scripts are not loaded by CE",
    "entry-procedure-misspelled": "procedure name looks like a misspelled engine entry procedure",
    "procedure-stripped": "the compiler removed an unreferenced procedure",
    "call-target-stripped": "call \"name\" targets a procedure the compiler removed, so it always fails in game",
    "procedure-computed-name": "procedure reached through a string or variable, the compiler cannot see it",
    "and-or-unguarded": "plain and/or whose right side looks unsafe without the left side",
    "msg-id-missing": "message id used by the script is not in the .msg file",
    "msg-file-missing": "the script's .msg file was not found",
    "msg-file-unresolved": "the effective .msg file could not be established across runtime layers",
    "msg-id-unresolved": "a message id could not be checked because fallback or layer coverage is unresolved",
    "msg-id-not-literal": "message id or list is not a literal, cannot be checked",
    "msg-not-checked": "message ids were not checked because no .msg folder was given",
    "source-not-checked": "compiled .int input does not contain source needed for source-level checks",
    "msg-list-unresolved": "message list number could not be mapped to a file",
    "msg-parse-problem": "the .msg file itself has a format problem",
    "lst-entry-missing": "scripts.lst has no entry for this script",
    "lst-name-too-long": "script base name is longer than 13 characters",
    "lst-local-vars-too-low": "local_vars in scripts.lst is lower than the highest local variable used",
    "lst-not-checked": "scripts.lst was not given",
    "scripts-lst-unresolved": "the effective scripts.lst could not be established across runtime layers",
    "scripts-lst-missing": "scripts.lst was absent from all selected runtime layers",
    "resource-layer-unresolved": "a configured runtime resource layer could not be enumerated or resolved",
    "global-script-in-scripts-lst": "a gl*.int script that registers hooks is listed in scripts.lst, so CE does not load it as a global script",
    "hook-order-engine-difference": "multiple mod scripts register the same hook, whose execution order differs between CE and sfall",
    "local-var-not-literal": "local variable index is not a literal, cannot be checked",
    "stack-walk-gave-up": "an argument could not be traced in the bytecode, the call was not checked",
    "compare-different": "recompiled code differs from the original",
    "compare-explained": "difference explained by short-circuit evaluation",
    "compare-not-checked": "comparison could not be done",
    "msg-duplicate-id": "message id appears more than once (the last one wins)",
    "msg-stray-brace": "stray } outside a field",
    "msg-missing-field": "entry has fewer than 3 fields",
    "msg-unterminated-field": "field has no closing }",
    "msg-field-too-long": "field is 1024 bytes or longer",
    "msg-bad-id": "message id is not a plain decimal number",
    "msg-possible-missing-brace": "text field looks like it swallowed the next entry",
    "msg-recovery": "scanner resumed at a likely entry after malformed data; later findings are best-effort",
    "msg-non-ascii": "file has non-ASCII bytes (information only)",
    "msg-translation-file-missing": "reference message file is missing from a locale",
    "msg-translation-id-missing": "reference message id is missing from a locale",
    "decompile-failed": "the decompiler failed or wrote nothing",
    "decompile-timeout": "the decompiler did not finish in time",
    "recompile-failed": "the decompiled source does not compile",
    "names-not-checked": "numbers in the decompiled source could not be named (no mod data found)",
}
SEVERITIES = ("error", "warning", "not-checked")


def finding(check: str, severity: str, message: str, **where) -> dict:
    if check not in CHECKS:
        raise ValueError("unknown check id %r" % check)
    if severity not in SEVERITIES:
        raise ValueError("bad severity %r" % severity)
    f = {"schema": SCHEMA_VERSION, "check": check, "severity": severity, "message": message}
    for k in ("file", "procedure", "line", "offset"):
        if where.get(k) is not None:
            f[k] = where[k]
    for k, v in where.items():
        if k not in f and v is not None and k not in ("file", "procedure", "line", "offset"):
            f[k] = v
    return f


def make_report(tool: str, version: str, subject: str, findings: list, **extra) -> dict:
    """Common JSON shape of every tool."""
    counts = {s: sum(1 for f in findings if f["severity"] == s) for s in SEVERITIES}
    rep = {
        "schema": SCHEMA_VERSION,
        "tool": tool,
        "version": version,
        "subject": str(subject),
        "ok": counts["error"] == 0,
        "counts": counts,
        "findings": findings,
    }
    rep.update(extra)
    return rep


# ---------------------------------------------------------------------------
# .int parser
# ---------------------------------------------------------------------------

OP_CONST_INT = 0xC001
OP_CONST_FLOAT = 0xA001
OP_CONST_STRING = 0x9001
OP_CONST_DYNSTRING = 0x9801
OPERAND_OPS = (OP_CONST_INT, OP_CONST_FLOAT, OP_CONST_STRING, OP_CONST_DYNSTRING)

# core opcodes (sslc opcodes.h order)
O_JMP, O_CALL, O_CALL_AT, O_CALL_CONDITION = 0x8004, 0x8005, 0x8006, 0x8007
O_A_TO_D, O_D_TO_A = 0x800C, 0x800D
O_POP, O_DUP = 0x801A, 0x801B
O_FETCH_PROC_ADDRESS, O_IF, O_WHILE, O_STORE, O_FETCH = 0x802D, 0x802F, 0x8030, 0x8031, 0x8032
O_AND, O_OR = 0x803E, 0x803F
CORE_LAST = 0x804B

PROC_FLAGS = ((1, "timed"), (2, "conditional"), (4, "import"), (8, "export"), (0x10, "critical"))


class IntFormatError(Exception):
    pass


class IntFile:
    """Parsed .int file. instrs is a list of (offset, opcode, operand); operand is None for plain opcodes."""

    def __init__(self):
        self.size = 0
        self.procs = []  # dicts: index, name, flags, time, expr, body, argc
        self.names = {}  # offset key -> text
        self.strings = {}
        self.code_start = 0
        self.instrs = []
        self.offset_to_index = {}

    def proc_for_offset(self, off: int) -> str:
        best = None
        for p in self.procs:
            if p["body"] <= off and (best is None or p["body"] >= best["body"]):
                if not _is_pseudo_name(p["name"]):
                    best = p
        return best["name"] if best else "(startup code)"

    def string_at(self, key):
        return self.strings.get(key)


def _is_pseudo_name(name: str) -> bool:
    return bool(name) and set(name) == {"."}


def _read_table(d: bytes, o: int):
    """Return (entries dict, new offset). Offsets are position + 6, the way the decompiler keys them."""
    if o + 4 > len(d):
        raise IntFormatError("file ends before a table header at 0x%x" % o)
    size = struct.unpack_from(">I", d, o)[0]
    o += 4
    if size == 0xFFFFFFFF:
        return {}, o
    if o + size + 4 > len(d):
        raise IntFormatError("table at 0x%x runs past the end of the file" % (o - 4))
    entries = {}
    pos = 0
    while pos < size:
        if pos + 2 > size:
            raise IntFormatError("bad table entry at 0x%x" % (o + pos))
        ln = struct.unpack_from(">H", d, o + pos)[0]
        raw = d[o + pos + 2 : o + pos + 2 + ln]
        entries[pos + 6] = raw.split(b"\0")[0].decode("latin-1")
        pos += 2 + ln
    o += size
    if struct.unpack_from(">I", d, o)[0] != 0xFFFFFFFF:
        raise IntFormatError("table terminator missing at 0x%x" % o)
    return entries, o + 4


def parse_int(data: bytes) -> IntFile:
    f = IntFile()
    f.size = len(data)
    if len(data) < 0x2E + 8:
        raise IntFormatError("file too small to be a compiled script (%d bytes)" % len(data))
    u32 = lambda off: struct.unpack_from(">I", data, off)[0]
    count = u32(0x2A)
    if count > 5000 or 0x2E + 24 * count > len(data):
        raise IntFormatError("procedure count %d is not plausible" % count)
    raw_procs = []
    for i in range(count):
        base = 0x2E + 24 * i
        raw_procs.append([u32(base + 4 * k) for k in range(6)])
    o = 0x2E + 24 * count
    f.names, o = _read_table(data, o)
    f.strings, o = _read_table(data, o)
    f.code_start = o
    for i, p in enumerate(raw_procs):
        f.procs.append(
            {
                "index": i,
                "name": f.names.get(p[0], "?name@0x%x" % p[0]),
                "flags": p[1],
                "time": p[2],
                "expr": p[3],
                "body": p[4],
                "argc": p[5],
            }
        )
    pc = o
    n = len(data)
    instrs = f.instrs
    off_idx = f.offset_to_index
    while pc < n:
        if pc + 2 > n:
            raise IntFormatError("truncated opcode at 0x%x" % pc)
        w = (data[pc] << 8) | data[pc + 1]
        off_idx[pc] = len(instrs)
        if w in OPERAND_OPS:
            if pc + 6 > n:
                raise IntFormatError("truncated operand at 0x%x" % pc)
            if w == OP_CONST_INT:
                v = struct.unpack_from(">i", data, pc + 2)[0]
            elif w == OP_CONST_FLOAT:
                v = struct.unpack_from(">f", data, pc + 2)[0]
            else:
                v = struct.unpack_from(">I", data, pc + 2)[0]
            instrs.append((pc, w, v))
            pc += 6
        else:
            if not 0x8000 <= w < 0x8400:
                raise IntFormatError("bad opcode 0x%04x at 0x%x (of 0x%x bytes)" % (w, pc, n))
            instrs.append((pc, w, None))
            pc += 2
    off_idx[n] = len(instrs)
    return f


def load_int(path) -> IntFile:
    try:
        data = Path(path).read_bytes()
    except OSError as exc:
        raise UsageError("cannot read %s: %s" % (path, exc))
    try:
        return parse_int(data)
    except IntFormatError as exc:
        raise IntFormatError("%s: %s" % (path, exc))


def string_operand_text(intf: IntFile, op: int, v):
    if op == OP_CONST_STRING:
        return intf.strings.get(v, "?string@0x%x" % v)
    return None


# ---------------------------------------------------------------------------
# API index
# ---------------------------------------------------------------------------

_ARG_COUNT_RE = re.compile(r"^\((\d+) args\)")


def _split_params(sig: str):
    inner = sig[1 : sig.index(")")] if sig.startswith("(") and ")" in sig else None
    if inner is None:
        return None
    inner = inner.strip()
    if not inner:
        return 0
    return len([p for p in inner.split(",") if p.strip()])


def parse_signature(sig: str):
    """Return (argc|None, returns|None). returns: 0 or 1, None when the index does not say."""
    sig = (sig or "").strip()
    if not sig:
        return None, None
    m = _ARG_COUNT_RE.match(sig)
    if m:
        return int(m.group(1)), None
    argc = _split_params(sig)
    if "->" in sig:
        ret = sig.split("->", 1)[1].strip()
        return argc, 0 if ret == "void" else 1
    return argc, None


class ApiIndex:
    def __init__(self, path):
        self.path = Path(path)
        if not self.path.is_file():
            raise UsageError("api index %s not found. Pass --index FILE (assets/api-index.tsv of the skill)." % self.path)
        self.rows = []
        self.by_opcode = {}
        self.by_metarule = {}
        self.by_hook = {}
        self.by_name = {}
        with open(self.path, encoding="utf-8", newline="") as fh:
            for row in csv.DictReader(fh, delimiter="\t"):
                self.rows.append(row)
                self.by_name.setdefault(row["name"], []).append(row)
                kind, opc = row["kind"], row["opcode"]
                if kind in ("vanilla", "sfall opcode") and opc:
                    self.by_opcode.setdefault(int(opc, 16), []).append(row)
                elif kind == "metarule" and "/" in opc:
                    base, _, ar = opc.partition("/")
                    if "-" in ar:
                        lo, hi = ar.split("-", 1)
                        lo, hi = int(lo), int(hi)
                        exact = False
                    else:
                        lo = hi = int(ar)
                        exact = True
                    self.by_metarule.setdefault(base, []).append((lo, hi, exact, row))
                elif kind == "hook" and opc.isdigit():
                    self.by_hook[int(opc)] = row

    def opcode_rows(self, op: int):
        return self.by_opcode.get(op, [])

    def op_name(self, op: int) -> str:
        rows = self.by_opcode.get(op)
        return rows[0]["name"] if rows else "opcode 0x%04x" % op

    def metarule_rows(self, name: str, arity: int | None):
        """Rows for a metarule. Prefers exact arity rows, then ranges that include the arity."""
        entries = self.by_metarule.get(name)
        if not entries:
            return None, "unknown"
        if arity is None:
            return [e[3] for e in entries], "any"
        exact = [e[3] for e in entries if e[2] and e[0] == arity]
        if exact:
            return exact, "exact"
        ranged = [e[3] for e in entries if not e[2] and e[0] <= arity <= e[1]]
        if ranged:
            return ranged, "range"
        return [e[3] for e in entries], "arity-not-listed"

    def op_effect(self, op: int):
        """(pops, pushes) of an opcode for the stack walker, or None when unknown."""
        rows = self.by_opcode.get(op)
        if not rows:
            return None
        argc, ret = parse_signature(rows[0]["args"])
        if argc is None:
            return None
        # the index does not always say whether a function returns a value. Inside an argument
        # expression it must return one (a void call cannot be an argument), so assume 1.
        return argc, 1 if ret is None else ret


SEVERITY_ORDER = {"ok": 0, "warn": 1, "error": 2}


def engine_level(row: dict, engine: str):
    """Return (level, text) for one index row under engine ce|sfall|dual."""
    note = row.get("note", "")

    def one(col, label):
        v = row.get(col, "")
        if v == "yes":
            return "ok", ""
        if v == "partial":
            return "warn", "partly works on %s: %s" % (label, note or "see index")
        if v == "stub":
            return "error", "is a stub on %s (registered but does nothing or aborts): %s" % (label, note or "see index")
        if v == "no":
            return "error", "is not available on %s: %s" % (label, note or "see index")
        return "warn", "index has no %s status" % label

    parts = []
    if engine in ("ce", "dual"):
        parts.append(one("ce", "CE"))
    if engine in ("sfall", "dual"):
        parts.append(one("sfall", "sfall"))
    level, texts = "ok", []
    for lv, tx in parts:
        if SEVERITY_ORDER[lv] > SEVERITY_ORDER[level]:
            level = lv
        if tx:
            texts.append(tx)
    alt = row.get("alternative", "")
    text = "; ".join(texts)
    if alt and text:
        text += ". Alternative: " + alt
    return level, text



# ---------------------------------------------------------------------------
# .msg parser (bytes, mirrors the engine's field reader)
# ---------------------------------------------------------------------------

MSG_FIELD_LIMIT = 1024  # the engine fails when a field reaches this many bytes (newline bytes do not count)


class MsgEntry:
    __slots__ = ("id", "audio", "text", "line", "raw_id")

    def __init__(self, id_, audio, text, line, raw_id):
        self.id, self.audio, self.text, self.line, self.raw_id = id_, audio, text, line, raw_id


def parse_msg(data: bytes):
    """Parse engine-shaped .msg entries and best-effort resync after malformed data.

    Recovery recognizes a likely entry only at the start of a physical line, with
    a decimal ID and all three brace-delimited fields. Once recovered, later
    findings are useful leads but may be affected by the malformed delimiter.
    """
    findings = []
    entries = []
    n = len(data)
    pos = 0
    line = 1
    candidate_re = re.compile(rb"(?m)^[ \t]*\{[+-]?\d+\}[ \t]*\{[^}]*\}[ \t]*\{[^}]*\}")
    candidate_start_re = re.compile(rb"(?m)^[ \t]*\{[+-]?\d+\}")

    def line_at(offset):
        return data.count(b"\n", 0, offset) + 1

    def recovery_candidate(offset):
        match = candidate_re.search(data, offset)
        if match is None:
            return None
        # Start parsing at the opening brace, not at optional indentation.
        brace = data.find(b"{", match.start(), match.end())
        return brace, line_at(brace)

    def recover(offset, reason):
        found = recovery_candidate(offset)
        if found is None:
            return None
        new_pos, new_line = found
        findings.append({
            "type": "recovery",
            "severity": "warning",
            "line": new_line,
            "message": "resumed best-effort scan at a likely entry on line %d after %s; later results may be affected by the malformed delimiter" % (new_line, reason),
        })
        return new_pos, new_line

    def read_field(pos, line):
        """Return (status, bytes, pos, line, start_line, length_bytes)."""
        while pos < n:
            c = data[pos]
            if c == 0x7D:  # }
                return "stray", b"", pos + 1, line, line, 0
            pos += 1
            if c == 0x0A:
                line += 1
            if c == 0x7B:  # {
                break
        else:
            return "eof", b"", pos, line, line, 0
        start_line = line
        buf = bytearray()
        count = 0
        field_start = pos
        while pos < n:
            c = data[pos]
            pos += 1
            if c == 0x7D:
                read_field.last_raw = data[field_start : pos - 1]
                read_field.last_start = field_start
                return "ok", bytes(buf), pos, line, start_line, count
            if c == 0x0A:
                line += 1
                continue
            buf.append(c)
            count += 1
        read_field.last_raw = data[field_start:pos]
        read_field.last_start = field_start
        return "unterminated", bytes(buf), pos, line, start_line, count

    while True:
        fields = []
        entry_line = None
        resync = None
        stop = False
        for idx in range(3):
            st, buf, pos, line, start_line, count = read_field(pos, line)
            if st == "eof":
                if idx != 0:
                    findings.append({
                        "type": "missing_field",
                        "severity": "error",
                        "line": entry_line,
                        "message": "entry starting at line %s has %d of 3 fields before the end of the file (the engine refuses to load the file)" % (entry_line, idx),
                    })
                stop = True
                break
            if st == "stray":
                findings.append({
                    "type": "stray_brace",
                    "severity": "error",
                    "line": line,
                    "message": "stray '}' at line %d outside a field (the engine fails with 'mismatched delimiters'). The format has no escape: remove it or move it into a comment-free place" % line,
                })
                resync = recover(pos, "a stray closing brace")
                stop = resync is None
                break
            if st == "unterminated":
                findings.append({
                    "type": "unterminated_field",
                    "severity": "error",
                    "line": start_line,
                    "message": "field opened at line %d has no closing '}' before the end of the file" % start_line,
                })
                resync = recover(read_field.last_start, "an unterminated field")
                stop = resync is None
                break
            if entry_line is None:
                entry_line = start_line
            if count >= MSG_FIELD_LIMIT:
                findings.append({
                    "type": "field_too_long",
                    "severity": "error",
                    "line": start_line,
                    "message": "field %d of the entry at line %d is %d bytes; the engine fails at %d or more" % (idx + 1, start_line, count, MSG_FIELD_LIMIT),
                    "bytes": count,
                })
            if idx > 0 and re.fullmatch(rb"[+-]?\d+", fields[0][0]):
                field_slice = data[read_field.last_start:pos]
                embedded_start = candidate_start_re.search(field_slice)
                embedded_entry = None
                if embedded_start:
                    embedded_offset = read_field.last_start + embedded_start.start()
                    embedded_entry = candidate_re.match(data, embedded_offset)
                if embedded_entry:
                    embedded_line = line_at(embedded_offset)
                    findings.append({
                        "type": "possible_missing_brace",
                        "severity": "warning",
                        "line": embedded_line,
                        "message": "field %d opened at line %d contains a complete entry-shaped sequence at line %d; a closing '}' may be missing before it" % (idx + 1, start_line, embedded_line),
                    })
                    resync = recover(embedded_offset, "an entry-shaped sequence inside field %d" % (idx + 1))
                    break
                if re.search(rb"\n\s*\{\s*-?\d+\s*(\}\s*\{.*)?$", read_field.last_raw, re.S):
                    findings.append({
                        "type": "possible_missing_brace",
                        "severity": "warning",
                        "line": start_line,
                        "message": "the text field at line %d contains something that looks like the start of another entry; a '}' may be missing" % start_line,
                    })
            fields.append((buf, start_line))
        if resync is not None:
            pos, line = resync
            continue
        if stop:
            break
        raw_id = fields[0][0]
        if not re.fullmatch(rb"[+-]?\d+", raw_id):
            findings.append({
                "type": "bad_id",
                "severity": "error",
                "line": fields[0][1],
                "message": "message id %r at line %d is not a plain decimal number (spaces, hex and names make the engine refuse the file)" % (raw_id.decode("latin-1")[:30], fields[0][1]),
            })
            # All three fields were consumed, so the stream is still aligned.
            # Keep scanning directly; recovery heuristics are only for lost delimiters.
            continue
        entries.append(MsgEntry(int(raw_id), fields[1][0], fields[2][0], fields[0][1], raw_id))
    return entries, findings


def msg_ids_from_file(path) -> tuple[set[int], list[dict]]:
    data = Path(path).read_bytes()
    entries, findings = parse_msg(data)
    return {e.id for e in entries}, findings


# ---------------------------------------------------------------------------
# scripts.lst
# ---------------------------------------------------------------------------

_LVAR_RE = re.compile(r"local_vars\s*=\s*(\d+)", re.I)


def parse_scripts_lst(path) -> list[dict]:
    """One dict per physical line: index, base, local_vars, raw. Reads bytes as latin-1 so nothing is lost."""
    return parse_scripts_lst_bytes(Path(path).read_bytes())


def parse_scripts_lst_bytes(data: bytes) -> list[dict]:
    """Parse the bytes returned by a virtual resource resolver."""
    text = data.decode("latin-1")
    out = []
    lines = text.split("\n")
    for i, raw in enumerate(lines):
        if i == len(lines) - 1 and raw == "":
            break
        line = raw.rstrip("\r")
        low = line.lower()
        j = low.find(".int")
        base = line[:j] if j >= 0 else line.strip()
        lv = 0
        if "#" in line:
            m = _LVAR_RE.search(line[line.index("#") :])
            if m:
                lv = int(m.group(1))
        out.append({"index": i, "base": base, "local_vars": lv, "raw": line, "has_int": j >= 0})
    return out


def _comparison_msg_evidence(comparison_resolver, script_base, message_id=None):
    if comparison_resolver is None:
        return None
    path = "text/english/dialog/%s.msg" % script_base
    result = comparison_resolver.resolve(path)
    evidence = {"scope": "original-install comparison only; never satisfies runtime lookup",
                **result.as_dict()}
    if message_id is not None:
        if result.status == "found":
            ids = {entry.id for entry in parse_msg(result.content)[0]}
            evidence["message_id_status"] = "present" if message_id in ids else "absent"
        elif result.status == "absent":
            evidence["message_id_status"] = "file-absent"
        else:
            evidence["message_id_status"] = "unresolved"
    return evidence


def _entry_line_number(raw_lines: list[str], start_line: int, entry_id: int) -> int:
    """Find the actual line containing {entry_id}, skipping leading comments or blank lines."""
    token = "{%d}" % entry_id
    begin = max(0, start_line - 1)
    limit = min(len(raw_lines), begin + 12)
    for idx in range(begin, limit):
        if token in raw_lines[idx]:
            return idx + 1
    for idx in range(begin, limit):
        if "{" in raw_lines[idx]:
            return idx + 1
    return start_line


def _nearby_msg_lines(sorted_ids: list[int], line_by_id: dict[int, tuple[int, str]], missing_id: int) -> list[str]:
    """Return formatted surrounding numbered lines for a missing message ID."""
    if not sorted_ids:
        return []
    prev_id = max((x for x in sorted_ids if x < missing_id), default=None)
    next_id = min((x for x in sorted_ids if x > missing_id), default=None)
    out = []
    for candidate in (prev_id, next_id):
        if candidate is not None:
            line_no, raw = line_by_id[candidate]
            out.append("%d: %s" % (line_no, raw))
    return out


def check_msg_refs_resolved(refs, script_base: str, resolver, language: str, file=None,
                            lst_entries=None, comparison_resolver=None, emit_lint: bool = True):
    """Resolve effective list and localized/English MSG records across runtime layers."""
    findings, notes = [], []
    if not refs:
        return findings, notes
    if lst_entries is None:
        lst = resolver.resolve("scripts/scripts.lst")
        if lst.status == "found":
            lst_entries = parse_scripts_lst_bytes(lst.content)
            notes.append({"check": "resource-winner", "resource": "scripts/scripts.lst", **lst.as_dict()})
        elif lst.status == "unresolved":
            findings.append(finding("scripts-lst-unresolved", "not-checked",
                                     "effective scripts/scripts.lst could not be resolved: %s" % lst.reason,
                                     file=file, resource="scripts/scripts.lst", resolution=lst.as_dict()))
            return findings, notes
        else:
            findings.append(finding("scripts-lst-missing", "not-checked",
                                     "no active scripts/scripts.lst was found in the selected runtime layers",
                                     file=file, resource="scripts/scripts.lst", resolution=lst.as_dict()))
            return findings, notes

    lists = sorted({r["list"] for r in refs if r["list"] >= 1})
    resolved = {}
    for list_id in lists:
        if list_id > len(lst_entries):
            findings.append(finding("msg-list-unresolved", "error",
                                     "message list %d is beyond the end of effective scripts.lst (%d lines)" % (list_id, len(lst_entries)),
                                     file=file, message_list=list_id, scripts_list_lines=len(lst_entries)))
        else:
            resolved[list_id] = lst_entries[list_id - 1]["base"].strip()

    cache = {}
    for list_id, base in resolved.items():
        msg_path = "text/%s/dialog/%s.msg" % (language, base)
        localized = resolver.resolve(msg_path)
        if localized.status == "absent" and language.lower() != "english":
            selected = resolver.resolve("text/english/dialog/%s.msg" % base)
            used_language = "english"
        else:
            selected = localized
            used_language = language
        if selected.status == "absent":
            findings.append(finding("msg-file-missing", "error",
                                     "effective message file %s was absent from all selected runtime layers" % selected.resource,
                                     file=file, msg_file=base + ".msg", message_list=list_id,
                                     resolution=selected.as_dict(),
                                     comparison=_comparison_msg_evidence(comparison_resolver, base)))
            continue
        if selected.status == "unresolved":
            findings.append(finding("msg-file-unresolved", "not-checked",
                                     "message file %s could not be resolved: %s" % (selected.resource, selected.reason),
                                     file=file, msg_file=base + ".msg", message_list=list_id,
                                     resolution=selected.as_dict()))
            continue
        key = (selected.resource.lower(), selected.winner["layer"])
        if key not in cache:
            entries, parse_findings = parse_msg(selected.content)
            ids = {e.id for e in entries}
            raw_lines = selected.content.decode("latin-1", errors="replace").splitlines()
            line_by_id = {}
            for entry in entries:
                actual_line = _entry_line_number(raw_lines, entry.line, entry.id)
                raw = raw_lines[actual_line - 1] if 1 <= actual_line <= len(raw_lines) else ""
                line_by_id[entry.id] = (actual_line, raw)
            sorted_ids = sorted(line_by_id)
            lint = []
            if emit_lint:
                lint, _summary = lint_msg(selected.content, selected.resource)
                for item in lint:
                    # Structural and duplicate warnings are about the winning file,
                    # not the absent copy in the mod directory.
                    findings.append(item)
            cache[key] = (ids, entries, lint, sorted_ids, line_by_id)
            notes.append({"check": "resource-winner", **selected.as_dict()})
        ids, _entries, _lint, sorted_ids, line_by_id = cache[key]

        fallback_ids = set()
        fallback_resolution = None
        if used_language.lower() != "english":
            fallback_resolution = resolver.resolve("text/english/dialog/%s.msg" % base)
            if fallback_resolution.status == "found":
                fallback_ids = {e.id for e in parse_msg(fallback_resolution.content)[0]}
                notes.append({"check": "resource-winner", **fallback_resolution.as_dict()})
        seen = set()
        for ref in refs:
            if ref["list"] != list_id or ref["id"] in ids or ref["id"] in fallback_ids or ref["id"] in seen:
                continue
            seen.add(ref["id"])
            if fallback_resolution is not None and fallback_resolution.status == "unresolved":
                findings.append(finding("msg-id-unresolved", "not-checked",
                                         "message id %d is missing from the localized file; English fallback could not be checked" % ref["id"],
                                         file=file, procedure=ref.get("procedure"), offset=ref.get("offset"),
                                         op=ref.get("op"), msg_file=base + ".msg", message_list=list_id,
                                         message_id=ref["id"], resolution=fallback_resolution.as_dict()))
            else:
                nearby = _nearby_msg_lines(sorted_ids, line_by_id, ref["id"])
                findings.append(finding("msg-id-missing", "error",
                                         "message id %d (%s) is absent from effective %s" % (ref["id"], ref["op"], base + ".msg"),
                                         file=file, procedure=ref.get("procedure"), offset=ref.get("offset"),
                                         op=ref.get("op"), msg_file=base + ".msg", message_list=list_id,
                                         message_id=ref["id"], language=used_language,
                                         winner=selected.winner, nearby_lines=nearby,
                                         comparison=_comparison_msg_evidence(comparison_resolver, base, ref["id"])))
    return findings, notes



# ---------------------------------------------------------------------------
# macro index
# ---------------------------------------------------------------------------


def load_macro_index(path) -> list[dict]:
    p = Path(path)
    if not p.is_file():
        return []
    with open(p, encoding="utf-8", newline="") as fh:
        return list(csv.DictReader(fh, delimiter="\t"))


_INT_LITERAL_RE = re.compile(r"^\(*\s*(-?(?:0x[0-9a-fA-F]+|\d+))\s*\)*$")


def macro_int_value(value: str):
    m = _INT_LITERAL_RE.match((value or "").strip())
    if not m:
        return None
    try:
        return int(m.group(1), 0)
    except ValueError:
        return None




# ---------------------------------------------------------------------------
# .msg lint (findings in the common shape)
# ---------------------------------------------------------------------------

_MSG_TYPE_TO_CHECK = {
    "missing_field": "msg-missing-field",
    "stray_brace": "msg-stray-brace",
    "unterminated_field": "msg-unterminated-field",
    "field_too_long": "msg-field-too-long",
    "bad_id": "msg-bad-id",
    "possible_missing_brace": "msg-possible-missing-brace",
    "recovery": "msg-recovery",
}


def lint_msg(data: bytes, file: str | None = None):
    """Check .msg bytes. Returns (findings, summary). Never changes the data."""
    entries, raw = parse_msg(data)
    out = []
    for f in raw:
        out.append(finding(_MSG_TYPE_TO_CHECK[f["type"]], f["severity"], f["message"], file=file, line=f.get("line")))
    seen = {}
    for e in entries:
        seen.setdefault(e.id, []).append(e)
    for mid, lst in seen.items():
        if len(lst) > 1:
            out.append(
                finding(
                    "msg-duplicate-id",
                    "warning",
                    "id %d appears %d times (lines %s); the last one wins" % (mid, len(lst), ", ".join(str(x.line) for x in lst)),
                    file=file,
                    line=lst[0].line,
                    id=mid,
                )
            )
    bad = sum(1 for b in data if b >= 0x80)
    if bad:
        first = next(i for i, b in enumerate(data) if b >= 0x80)
        line = data.count(b"\n", 0, first) + 1
        try:
            data.decode("utf-8")
            valid_utf8 = True
        except UnicodeDecodeError:
            valid_utf8 = False
        out.append(
            finding(
                "msg-non-ascii",
                "warning",
                "%d non-ASCII bytes, first at line %d (%s). Information only: the tool never re-encodes"
                % (bad, line, "valid UTF-8" if valid_utf8 else "not valid UTF-8, probably a legacy code page"),
                file=file,
                line=line,
                info=True,
                utf8=valid_utf8,
            )
        )
    crlf = data.count(b"\r\n")
    lf = data.count(b"\n") - crlf
    summary = {
        "entries": len(entries),
        "unique_ids": len(seen),
        "bytes": len(data),
        "non_ascii_bytes": bad,
        "line_endings": "crlf" if crlf and not lf else "lf" if lf and not crlf else "mixed" if crlf and lf else "none",
    }
    return out, summary


# ---------------------------------------------------------------------------
# scripts.lst checks
# ---------------------------------------------------------------------------

def lst_find(entries: list[dict], base: str):
    low = base.lower()
    for e in entries:
        if e["base"].strip().lower() == low:
            return e
    return None


def check_lst(entries: list[dict], base: str, local_var_max, local_vars_not_literal: bool, file=None, engine="dual", registers_hooks=False):
    """scripts.lst checks. A gl*.int that is NOT listed is a global script (CE and sfall load it by name);
    one that is listed counts as a normal game script and is not loaded as a global script."""
    out = []
    if base.lower().startswith("gl"):
        e = lst_find(entries, base)
        if e is not None and registers_hooks:
            out.append(
                finding(
                    "global-script-in-scripts-lst",
                    "warning" if engine == "sfall" else "error",
                    "'%s' is listed in scripts.lst (line %d). CE skips listed gl*.int files when it looks for global scripts, so its hooks would never be registered. Remove the line or rename the script" % (base, e["index"] + 1),
                    file=file,
                    line=e["index"] + 1,
                )
            )
        return out, e
    if len(base) > 13:
        out.append(finding("lst-name-too-long", "error", "script name %r is %d characters; scripts.lst names must be 13 or fewer before .int" % (base, len(base)), file=file))
    e = lst_find(entries, base)
    if e is None:
        out.append(
            finding(
                "lst-entry-missing",
                "error",
                "scripts.lst has no entry for %r. Append one line at the END (indexes are positions, never insert or sort): '%s.int ; <comment> # local_vars=%d'"
                % (base, base, (local_var_max + 1) if local_var_max is not None else 0),
                file=file,
            )
        )
        return out, None
    if local_var_max is not None and e["local_vars"] < local_var_max + 1:
        out.append(
            finding(
                "lst-local-vars-too-low",
                "error",
                "script uses local variable %d but scripts.lst line %d says local_vars=%d; %s"
                % (
                    local_var_max,
                    e["index"] + 1,
                    e["local_vars"],
                    "the number is far above the count, so it is probably a typo or a global variable number. Check the script first"
                    if local_var_max > e["local_vars"] + 50
                    else "set at least local_vars=%d" % (local_var_max + 1),
                ),
                file=file,
                line=e["index"] + 1,
            )
        )
    if local_vars_not_literal:
        out.append(finding("local-var-not-literal", "not-checked", "a local variable index is not a literal; local_vars was checked only against the literal ones", file=file))
    return out, e


# ---------------------------------------------------------------------------
# bytecode walker
# ---------------------------------------------------------------------------

_BIN = set(range(0x8033, 0x8043))  # EQUAL .. BWXOR
_UN = {0x8043, 0x8044, 0x8045, 0x8046}  # BWNOT FLOOR NOT NEGATE
SFALL_FUNC_ARGS = {0x8276 + i: i for i in range(7)}
SFALL_FUNC_ARGS.update({0x8280: 7, 0x8281: 8})
HOOK_OPS = {"register_hook": 1, "register_hook_proc": 2, "register_hook_proc_spec": 2}
MESSAGE_OPS = {  # name: (argc, list position, id position)
    "message_str": (2, 0, 1),
    "gsay_reply": (2, 0, 1),
    "gsay_option": (4, 0, 1),
    "gsay_message": (3, 0, 1),
    "giq_option": (5, 1, 2),
}
ENGINE_RANK = {"partial": 1, "stub": 2, "missing": 3}


class Walker:
    """Finds the instructions that make up each argument of a call, going backwards over the stack effects."""

    def __init__(self, intf: IntFile, index: ApiIndex):
        self.f, self.index = intf, index

    def effect(self, op: int):
        if op in OPERAND_OPS:
            return 0, 1
        if op in _BIN:
            return 2, 1
        if op in _UN or op in (O_FETCH, 0x8012):
            return 1, 1
        if op == O_DUP:
            return 1, 2
        if op <= CORE_LAST:
            return None
        return self.index.op_effect(op)

    def groups(self, k: int, argc: int):
        res = []
        j = k - 1
        for _ in range(argc):
            end, need = j, 1
            while need > 0:
                if j < 0:
                    return None
                e = self.effect(self.f.instrs[j][1])
                if e is None or e[1] == 0:
                    return None
                need += e[0] - e[1]
                j -= 1
            res.append((j + 1, end))
        return res[::-1]

    def literal(self, grp):
        """(kind, value) when the group is one constant push, else None."""
        s, e = grp
        if s != e:
            return None
        _off, op, v = self.f.instrs[s]
        if op == OP_CONST_INT:
            return "int", v
        if op == OP_CONST_STRING:
            return "str", self.f.strings.get(v, "")
        return None


def row_cause(row: dict, engine: str):
    """('missing'|'stub'|'partial'|None, text) for one index row under the engine."""
    note = row.get("note", "")
    worst, text = None, ""
    cols = []
    if engine in ("ce", "dual"):
        cols.append(("ce", "CE"))
    if engine in ("sfall", "dual"):
        cols.append(("sfall", "sfall"))
    for col, label in cols:
        v = row.get(col, "")
        cause = {"no": "missing", "stub": "stub", "partial": "partial"}.get(v)
        if cause and (worst is None or ENGINE_RANK[cause] > ENGINE_RANK[worst]):
            worst = cause
            text = {"missing": "does not exist on %s", "stub": "is only a stub on %s", "partial": "works only partly on %s"}[cause] % label
            if note:
                text += " (" + note + ")"
            alt = row.get("alternative", "")
            if alt:
                text += ". Use instead: " + alt
    return worst, text


def _worst_row(rows, engine):
    best = (None, "", None)
    for r in rows:
        c, t = row_cause(r, engine)
        if c and (best[0] is None or ENGINE_RANK[c] > ENGINE_RANK[best[0]]):
            best = (c, t, r)
    return best


class ScanResult:
    def __init__(self):
        self.findings = []
        self.msg_refs = []  # dicts: list, id, op, procedure, offset
        self.local_var_max = None
        self.local_var_not_literal = False
        self.hooks = []  # (number, op name)
        self.registers_hooks = False
        self.probe_count = 0
        self.metarules = []  # (name, arity)
        self.opcodes_used = set()
        self.not_literal_msgs = 0
        self.walk_failures = 0
        self.stats = {}


def scan_int(intf: IntFile, index: ApiIndex, engine: str, file: str | None = None) -> ScanResult:
    """Check every opcode, metarule name and literal hook number of a compiled script against the index."""
    import bisect

    if engine not in ("ce", "sfall", "dual"):
        raise UsageError("engine must be ce, sfall or dual, got %r" % engine)
    res = ScanResult()
    w = Walker(intf, index)
    instrs = intf.instrs
    bodies = sorted((p["body"], p["name"]) for p in intf.procs if not _is_pseudo_name(p["name"]))
    body_offs = [b[0] for b in bodies]

    def proc_of(off):
        i = bisect.bisect_right(body_offs, off) - 1
        return bodies[i][1] if i >= 0 else "(startup code)"

    name_to_op = {}
    for nm in list(MESSAGE_OPS) + list(HOOK_OPS) + ["local_var", "set_local_var"]:
        for r in index.by_name.get(nm, []):
            if r["kind"] in ("vanilla", "sfall opcode") and r["opcode"]:
                name_to_op[int(r["opcode"], 16)] = nm

    # pass 1: probes (metarule_exist / opcode_exists calls)
    probes = set()
    sf_names = {}
    for k, (off, op, v) in enumerate(instrs):
        if op in SFALL_FUNC_ARGS:
            n = SFALL_FUNC_ARGS[op]
            gr = w.groups(k, n + 1)
            lit = w.literal(gr[0]) if gr else None
            sf_names[k] = (n, gr, lit)
            if lit and lit[0] == "str" and lit[1] in ("metarule_exist", "opcode_exists"):
                probes.add(k)
    res.probe_count = len(probes)
    guards = []  # (first idx, last idx, description)
    if probes:
        for k, (off, op, v) in enumerate(instrs):
            if op != O_IF:
                continue
            gr = w.groups(k, 2)
            cond = None
            target = None
            if gr:
                cond = gr[1]  # the jump address is pushed first, the condition second
                lit = w.literal(gr[0])
                if lit and lit[0] == "int":
                    target = intf.offset_to_index.get(lit[1])
            else:
                j = k - 1
                lo = max(0, k - 60)
                while j > lo and instrs[j][1] not in (O_POP, O_STORE):
                    j -= 1
                cond = (j, k - 1)
                lo2 = max(0, k - 60)
                for j2 in range(k - 1, lo2, -1):
                    if instrs[j2][1] == OP_CONST_INT and instrs[j2][2] in intf.offset_to_index and instrs[j2][2] > off:
                        target = intf.offset_to_index[instrs[j2][2]]
                        break
            if target is None or cond is None:
                continue
            ps = [p for p in probes if cond[0] <= p <= cond[1]]
            if ps:
                desc = []
                for p in ps:
                    g = sf_names[p][1]
                    arg = w.literal(g[1]) if g and len(g) > 1 else None
                    desc.append("%s(%s)" % (sf_names[p][2][1], arg[1] if arg else "?"))
                guards.append((k + 1, target, ", ".join(desc)))

    def guarded(k):
        for lo, hi, d in guards:
            if lo <= k < hi:
                return d
        return None

    def engine_issue(rows, what, k, off, id_missing, id_stub, id_partial):
        cause, text, _row = _worst_row(rows, engine)
        if not cause:
            return
        proc = proc_of(off)
        msg = "%s %s" % (what, text)
        if cause in ("missing", "stub"):
            g = guarded(k)
            if g:
                res.findings.append(
                    finding(
                        "engine-call-in-probe",
                        "warning",
                        "%s, inside a guard that tests %s. Check by hand that the guard covers the right engine" % (msg, g),
                        file=file,
                        procedure=proc,
                        offset=off,
                    )
                )
                return
            res.findings.append(finding(id_missing if cause == "missing" else id_stub, "error", msg, file=file, procedure=proc, offset=off))
        else:
            res.findings.append(finding(id_partial, "warning", msg, file=file, procedure=proc, offset=off))

    for k, (off, op, v) in enumerate(instrs):
        if op in OPERAND_OPS or op <= CORE_LAST:
            continue
        res.opcodes_used.add(op)
        rows = index.opcode_rows(op)
        if not rows:
            res.findings.append(
                finding(
                    "opcode-unknown",
                    "error",
                    "opcode 0x%04x is not in the API index for any engine; the script will not run. Check how the function was written" % op,
                    file=file,
                    procedure=proc_of(off),
                    offset=off,
                )
            )
            continue
        engine_issue(rows, "'%s' (opcode 0x%04x)" % (rows[0]["name"], op), k, off, "opcode-missing-on-engine", "opcode-stub-on-engine", "opcode-partial-on-engine")

        if op in SFALL_FUNC_ARGS:
            n, gr, lit = sf_names[k]
            if gr is None:
                res.walk_failures += 1
                continue
            if not lit or lit[0] != "str":
                res.findings.append(
                    finding("metarule-name-not-literal", "not-checked", "sfall_func%d call with a non-literal function name; not checked" % n, file=file, procedure=proc_of(off), offset=off)
                )
                continue
            name = lit[1]
            mrows, how = index.metarule_rows(name, n)
            res.metarules.append((name, n))
            if mrows is None:
                res.findings.append(
                    finding("metarule-unknown", "error", "sfall_func%d(\"%s\") is not a known metarule in the API index" % (n, name), file=file, procedure=proc_of(off), offset=off)
                )
                continue
            if how == "arity-not-listed":
                res.findings.append(
                    finding("metarule-arity-not-listed", "warning", "metarule '%s' is called with %d argument(s), the index lists other counts" % (name, n), file=file, procedure=proc_of(off), offset=off)
                )
            engine_issue(mrows, "metarule '%s' (%d arg)" % (name, n), k, off, "metarule-missing-on-engine", "metarule-stub-on-engine", "metarule-partial-on-engine")
        nm = name_to_op.get(op)
        if nm in HOOK_OPS:
            res.registers_hooks = True
            gr = w.groups(k, HOOK_OPS[nm])
            if gr is None:
                res.walk_failures += 1
                res.findings.append(finding("hook-not-literal", "not-checked", "%s: hook number could not be traced; not checked" % nm, file=file, procedure=proc_of(off), offset=off))
                continue
            lit = w.literal(gr[0])
            if not lit or lit[0] != "int":
                res.findings.append(finding("hook-not-literal", "not-checked", "%s with a non-literal hook number; not checked" % nm, file=file, procedure=proc_of(off), offset=off))
                continue
            hrow = index.by_hook.get(lit[1])
            res.hooks.append((lit[1], nm))
            if hrow is None:
                res.findings.append(finding("hook-unknown", "error", "hook number %d is not in the API index" % lit[1], file=file, procedure=proc_of(off), offset=off))
            else:
                cause, text = row_cause(hrow, engine)
                if cause:
                    res.findings.append(
                        finding(
                            "hook-missing-on-engine",
                            "error" if cause == "missing" else "warning",
                            "%s(%d) = %s %s" % (nm, lit[1], hrow["name"], text),
                            file=file,
                            procedure=proc_of(off),
                            offset=off,
                        )
                    )
        elif nm in ("local_var", "set_local_var"):
            gr = w.groups(k, 1 if nm == "local_var" else 2)
            lit = w.literal(gr[0]) if gr else None
            if lit and lit[0] == "int":
                res.local_var_max = lit[1] if res.local_var_max is None else max(res.local_var_max, lit[1])
            else:
                res.local_var_not_literal = True
        elif nm in MESSAGE_OPS:
            argc, lp, ip = MESSAGE_OPS[nm]
            gr = w.groups(k, argc)
            if gr is None:
                res.walk_failures += 1
                res.not_literal_msgs += 1
                continue
            a, b = w.literal(gr[lp]), w.literal(gr[ip])
            if a and b and a[0] == "int" and b[0] == "int":
                res.msg_refs.append({"list": a[1], "id": b[1], "op": nm, "procedure": proc_of(off), "offset": off})
            elif b and b[0] == "str":
                pass  # text given directly, no message id
            else:
                res.not_literal_msgs += 1
    if res.not_literal_msgs:
        res.findings.append(
            finding(
                "msg-id-not-literal",
                "not-checked",
                "%d message call(s) use an id or list that is not a literal (or could not be traced); those ids were not checked" % res.not_literal_msgs,
                file=file,
            )
        )
    if res.walk_failures:
        res.findings.append(
            finding(
                "stack-walk-gave-up",
                "not-checked",
                "%d call(s) could not be traced in the bytecode (arguments depend on code the walker does not model); their literals were not checked" % res.walk_failures,
                file=file,
            )
        )
    res.stats = {"instructions": len(instrs), "procedures": len(intf.procs), "distinct_opcodes": len(res.opcodes_used)}
    return res


# ---------------------------------------------------------------------------
# .msg id check
# ---------------------------------------------------------------------------

def _listdir_ci(folder: Path, name: str):
    low = name.lower()
    try:
        for f in folder.iterdir():
            if f.name.lower() == low:
                return f
    except OSError:
        return None
    return None


def check_msg_refs(refs, script_base: str, msg_dir, lst_entries, file=None):
    """Check literal (list, id) pairs. Message list L is scripts.lst line L-1; the file is <msg_dir>/<base>.msg."""
    out, assumptions = [], []
    if not refs:
        return out, assumptions
    if msg_dir is None:
        out.append(finding("msg-not-checked", "not-checked", "script uses message ids; they were not checked because no --msg-dir was given", file=file))
        return out, assumptions
    msg_dir = Path(msg_dir)
    lists = sorted({r["list"] for r in refs if r["list"] >= 1})
    resolved = {}
    for L in lists:
        if lst_entries is not None:
            if 1 <= L <= len(lst_entries):
                resolved[L] = lst_entries[L - 1]["base"].strip()
            else:
                out.append(
                    finding("msg-list-unresolved", "error", "message list %d is beyond the end of scripts.lst (%d lines); message_str will not find a file" % (L, len(lst_entries)), file=file)
                )
        elif len(lists) == 1:
            resolved[L] = script_base
            assumptions.append("message list %d assumed to be this script's own list (%s.msg); pass --scripts-lst to verify" % (L, script_base))
        else:
            out.append(finding("msg-list-unresolved", "not-checked", "message list %d cannot be mapped to a file without --scripts-lst" % L, file=file))
    cache = {}
    for L, base in resolved.items():
        f = _listdir_ci(msg_dir, base + ".msg")
        if f is None:
            own = base.lower() == script_base.lower()
            out.append(
                finding(
                    "msg-file-missing",
                    "error" if own else "not-checked",
                    ("message list %d is this script's own '%s.msg' but %s has no such file. Fine only if the game's master.dat has it, which was not checked" % (L, base, msg_dir))
                    if own
                    else "message list %d belongs to '%s.msg', which is not in %s. It may come from the game's own data (master.dat); not checked" % (L, base, msg_dir),
                    file=file,
                )
            )
            continue
        if f not in cache:
            ids, probs = msg_ids_from_file(f)
            cache[f] = ids
            for p in probs:
                sev = "error" if p["severity"] == "error" else "warning"
                out.append(finding("msg-parse-problem", sev, "%s: %s" % (f.name, p["message"]), file=str(f), line=p.get("line")))
        ids = cache[f]
        seen = set()
        for r in refs:
            if r["list"] != L or r["id"] in ids or (L, r["id"]) in seen:
                continue
            seen.add((L, r["id"]))
            out.append(
                finding(
                    "msg-id-missing",
                    "error",
                    "message id %d (%s) is not in %s" % (r["id"], r["op"], f.name),
                    file=file,
                    procedure=r["procedure"],
                    offset=r["offset"],
                    msg_file=f.name,
                )
            )
    return out, assumptions


# ---------------------------------------------------------------------------
# source checks (raw .ssl text)
# ---------------------------------------------------------------------------

ENTRY_PROCEDURES = [
    "no_p_proc", "start", "spatial_p_proc", "description_p_proc", "pickup_p_proc", "drop_p_proc", "use_p_proc",
    "use_obj_on_p_proc", "use_skill_on_p_proc", "talk_p_proc", "critter_p_proc", "combat_p_proc", "damage_p_proc",
    "map_enter_p_proc", "map_exit_p_proc", "create_p_proc", "destroy_p_proc", "look_at_p_proc", "timed_event_p_proc",
    "map_update_p_proc", "push_p_proc", "is_dropping_p_proc", "combat_is_starting_p_proc", "combat_is_over_p_proc",
]


def blank_comments_and_strings(text: str, keep_strings: bool = False) -> str:
    """Replace comments (and string contents) with spaces. Same length, newlines kept."""
    out = []
    i, n = 0, len(text)
    while i < n:
        c = text[i]
        if c == "/" and i + 1 < n and text[i + 1] == "/":
            while i < n and text[i] != "\n":
                out.append(" ")
                i += 1
        elif c == "/" and i + 1 < n and text[i + 1] == "*":
            end = text.find("*/", i + 2)
            end = n if end < 0 else end + 2
            out.append("".join(ch if ch == "\n" else " " for ch in text[i:end]))
            i = end
        elif c == '"':
            j = i + 1
            while j < n and text[j] not in '"\n':
                j += 1
            seg = text[i : j + 1]
            if keep_strings or len(seg) < 2:
                out.append(seg)
            else:
                out.append('"' + " " * (len(seg) - 2) + '"')
            i = j + 1
        else:
            out.append(c)
            i += 1
    return "".join(out)


_PROC_RE = re.compile(r"\bprocedure\s+(\w+)\s*(?:\([^)]*\))?\s*(begin\b|;)", re.I)


def source_procedures(text: str):
    """{name: {'defined': bool, 'line': int}} from raw source (comments ignored)."""
    code = blank_comments_and_strings(text)
    procs = {}
    for m in _PROC_RE.finditer(code):
        name = m.group(1)
        line = code.count("\n", 0, m.start()) + 1
        cur = procs.setdefault(name, {"defined": False, "line": line})
        if m.group(2).lower().startswith("begin"):
            cur["defined"] = True
            cur["line"] = line
    return procs


def referenced_names(text: str, names):
    """Names that code mentions outside their own 'procedure X' lines, so they are called as helpers."""
    code = blank_comments_and_strings(text)
    code = re.sub(r"\bprocedure\s+\w+", " ", code, flags=re.I)
    words = {w.lower() for w in re.findall(r"\w+", code)}
    return {n for n in names if n.lower() in words}


def check_entry_names(defined_names, file=None, lines=None, referenced=()):
    out = []
    known = set(ENTRY_PROCEDURES)
    names = set(defined_names)
    has_start = any(n.lower() == "start" for n in names)
    pproc = [k for k in ENTRY_PROCEDURES if k.endswith("_p_proc")]
    for name in sorted(names):
        low = name.lower()
        if low in known or name in referenced:
            continue
        line = lines.get(name) if lines else None
        hit = None
        if "p_proc" in low:
            cand = difflib.get_close_matches(low, pproc, n=1, cutoff=0.6)
            hit = "%s is not an engine procedure name%s" % (name, ("; did you mean %s?" % cand[0]) if cand else "")
        else:
            cand = difflib.get_close_matches(low, pproc, n=1, cutoff=0.88)
            if cand:
                hit = "%s looks like a misspelling of the engine procedure %s" % (name, cand[0])
            elif not has_start and len(low) == 5 and sorted(low) == sorted("start"):
                hit = "%s looks like a misspelling of 'start' and the script has no 'start'" % name
        if hit:
            out.append(
                finding(
                    "entry-procedure-misspelled",
                    "error",
                    hit + ". The engine calls entry procedures by exact name, so it would never run (and the compiler removes it as unused)",
                    file=file,
                    procedure=name,
                    line=line,
                )
            )
    return out


_CALL_RE = re.compile(r'\bcall\s+("[^"\n]*"|\w+)', re.I)
_DEFINE_RE = re.compile(r"^\s*#\s*define\s+(\w+)", re.M)


_INCLUDE_RE = re.compile(r'^\s*#\s*include\s*["<]([^">]+)[">]', re.M)


def included_text(text: str, base_dir, include_dirs=(), _seen=None, _depth=0) -> str:
    """Text of every file the source includes (recursively), so declarations in headers are known."""
    _seen = set() if _seen is None else _seen
    out = []
    if _depth > 8:
        return ""
    for rel in _INCLUDE_RE.findall(blank_comments_and_strings(text, keep_strings=True)):
        for d in [base_dir, *include_dirs]:
            p = (Path(d) / rel) if d else None
            if p is not None and p.is_file():
                key = str(p.resolve())
                if key in _seen:
                    break
                _seen.add(key)
                sub = p.read_bytes().decode("latin-1")
                out.append(sub)
                out.append(included_text(sub, p.parent, include_dirs, _seen, _depth + 1))
                break
    return "\n".join(out)


def check_computed_calls(text: str, procs: dict, file=None, extra_text: str = ""):
    out = []
    code = blank_comments_and_strings(text, keep_strings=True)
    blank = blank_comments_and_strings(text)  # same offsets, string contents blanked: 'call' inside a string is not a call
    defines = set(_DEFINE_RE.findall(code)) | set(_DEFINE_RE.findall(blank_comments_and_strings(extra_text, keep_strings=True)))
    if extra_text:
        procs = dict(procs)
        procs.update(source_procedures(extra_text))
    lowprocs = {p.lower() for p in procs}
    for m in _CALL_RE.finditer(blank):
        tok = code[m.start(1) : m.end(1)]
        line = code.count("\n", 0, m.start()) + 1
        if tok.startswith('"'):
            out.append(
                finding(
                    "procedure-computed-name",
                    "warning",
                    "call %s uses a string. The compiler does not count it as a reference, so the procedure is removed unless it is also named somewhere in code. Use: call %s;" % (tok, tok.strip('"')),
                    file=file,
                    line=line,
                )
            )
        elif tok.lower() not in lowprocs and tok not in defines:
            out.append(
                finding(
                    "procedure-computed-name",
                    "warning",
                    "call %s: %s is not a declared procedure (a variable or computed name?). The compiler cannot see the target and may remove it" % (tok, tok),
                    file=file,
                    line=line,
                )
            )
    return out


_KW = {"if", "while", "then", "do", "begin", "end", "else", "return", "not", "and", "or", "andalso", "orelse", "variable", "call", "procedure", "true", "false", "in"}
_IDENT = re.compile(r"[A-Za-z_]\w*")
_BOUND = re.compile(r"(?i)(and|or|andalso|orelse|if|while|then|do|begin|return)\b")


def _left_operand(code: str, pos: int):
    depth = 0
    i = pos - 1
    while i >= 0:
        c = code[i]
        if c == ")":
            depth += 1
        elif c == "(":
            if depth == 0:
                return i + 1
            depth -= 1
        elif depth == 0:
            if c == ";" or code[max(0, i - 1) : i + 1] == ":=":
                return i + 1
            if c.isalpha() and (i == 0 or not (code[i - 1].isalnum() or code[i - 1] == "_")):
                m = _BOUND.match(code, i)
                if m and m.end() <= pos:
                    return m.end()
        i -= 1
    return 0


def _right_operand(code: str, pos: int):
    depth = 0
    n = len(code)
    i = pos
    while i < n:
        c = code[i]
        if c == "(":
            depth += 1
        elif c == ")":
            if depth == 0:
                return i
            depth -= 1
        elif depth == 0:
            if c == ";":
                return i
            if c.isalpha() and (i == 0 or not (code[i - 1].isalnum() or code[i - 1] == "_")):
                m = re.compile(r"(?i)(and|or|andalso|orelse|then|do|begin)\b").match(code, i)
                if m:
                    return i
        i += 1
    return n


def check_unguarded_andor(text: str, file=None):
    """Warn on plain and/or where the right side calls something with a variable the left side tests."""
    out = []
    code = blank_comments_and_strings(text)
    for m in re.finditer(r"\b(and|or)\b", code, re.I):
        left = code[_left_operand(code, m.start()) : m.start()].strip()
        right = code[m.end() : _right_operand(code, m.end())].strip()
        if not left or not right:
            continue
        cands = []
        for idm in _IDENT.finditer(left):
            v = idm.group(0)
            after = left[idm.end() :].lstrip()[:1]
            if v.lower() in _KW or after == "(" or v.isupper() or v in cands:
                continue
            vv = re.escape(v)
            test = (
                re.fullmatch(r"\(*\s*(?:not\s+)?%s\s*\)*" % vv, left, re.I)
                or re.fullmatch(r"\(*\s*%s\s*(?:!=|==|>=|<=|>|<)\s*(?:-?\d+|null|NULL)\s*\)*" % vv, left)
                or re.fullmatch(r"\(*\s*(?:-?\d+|NULL|null)\s*(?:!=|==)\s*%s\s*\)*" % vv, left)
            )
            if test:
                cands.append(v)
        for v in cands:
            vv = re.escape(v)
            call = re.search(r"(\w+)\s*\([^()]*\b%s\b" % vv, right)
            idx = re.search(r"\b%s\s*\[" % vv, right)
            if call or idx:
                what = ("%s(...%s...)" % (call.group(1), v)) if call else "%s[...]" % v
                line = code.count("\n", 0, m.start()) + 1
                kw = "andAlso" if m.group(1).lower() == "and" else "orElse"
                out.append(
                    finding(
                        "and-or-unguarded",
                        "warning",
                        "line %d: plain '%s' evaluates both sides, so %s runs even when '%s' is tested on the left. Use %s" % (line, m.group(1), what, left[:40], kw),
                        file=file,
                        line=line,
                    )
                )
                break
    return out


def compile_findings(errors, warnings, eliminated, file=None, problem=None):
    """Turn compiler output (plain lists of dicts) into findings."""
    out = []
    for e in errors:
        out.append(finding("compile-failed", "error", e["message"], file=e.get("file") or file, line=e.get("line")))
    if problem and not errors:
        out.append(finding("compile-failed", "error", problem, file=file))
    for wng in warnings:
        out.append(finding("compiler-warning", "warning", wng["message"], file=wng.get("file") or file, line=wng.get("line")))
    for el in eliminated:
        out.append(
            finding(
                "procedure-stripped",
                "warning",
                "the compiler removed procedure '%s' because no code references it by name. If the engine, a hook or a string reaches it, it fails at run time. Name it in code (for example register_hook_proc(N, %s)) or compile with -O0" % (el["name"], el["name"]),
                file=file,
                procedure=el["name"],
                line=el.get("line"),
            )
        )
    return out


def check_stripped_call_targets(text: str, eliminated, file=None):
    """call "name" to a procedure the compiler removed. Certain failure, so an error."""
    gone = {el["name"].lower() for el in eliminated}
    code = blank_comments_and_strings(text, keep_strings=True)
    blank = blank_comments_and_strings(text)
    out = []
    for m in _CALL_RE.finditer(blank):
        target = code[m.start(1) : m.end(1)]
        name = target.strip('"')
        # an unquoted call keeps its target, unless the calling procedure is dead code itself
        if target.startswith('"') and name.lower() in gone:
            out.append(
                finding(
                    "call-target-stripped",
                    "error",
                    'call "%s" fails in game: the compiler removed that procedure because only a string names it. Use: call %s;' % (name, name),
                    file=file,
                    procedure=name,
                    line=code.count("\n", 0, m.start()) + 1,
                )
            )
    return out


def check_script_name_rules(base: str, engine: str, registers_hooks: bool, file=None):
    out = []
    low = base.lower()
    if low.startswith("hs_") and engine in ("ce", "dual"):
        out.append(
            finding(
                "hs-script-on-ce",
                "error",
                "CE does not load hs_*.int hook scripts; register the hook from a gl*.int global script with register_hook_proc",
                file=file,
            )
        )
    elif registers_hooks and not low.startswith("gl") and not low.startswith("hs_"):
        out.append(
            finding(
                "hook-script-not-global",
                "warning",
                "script registers hooks but its name does not start with 'gl'; only global scripts (gl*.int, listed in scripts.lst) are loaded as global scripts",
                file=file,
            )
        )
    return out


# ---------------------------------------------------------------------------
# comparison of a recompiled script with the original
# ---------------------------------------------------------------------------

ADDR_CONSUMERS = {O_JMP, O_IF, O_WHILE, O_D_TO_A, O_CALL, O_CALL_AT, O_CALL_CONDITION, O_FETCH_PROC_ADDRESS, 0x8017}
_ANDOR = (("o", O_AND), ("o", O_OR))
_SCAFFOLD_OPS = {("o", O_DUP), ("o", 0x8018), ("o", O_IF), ("o", O_POP), ("o", 0x8045)}


# fetch external, store external, export variable, export procedure
NAME_CONSUMERS = {0x8014, 0x8015, 0x8016, 0x8017}


def tokenize(intf: IntFile, fold: bool = True):
    """Per instruction: a comparable token and the jump target index (or None). Strings are resolved to text.

    A literal followed by NEGATE (push 1, negate) is folded into one negative literal, because the
    optimizer and the decompiler disagree on how -1 is written. Returns (tokens, targets, remap, soft addresses)
    where remap[old instruction index] = new index."""
    toks, targets = [], []
    soft = {}
    ins = intf.instrs
    for i, (off, op, v) in enumerate(ins):
        tgt = None
        if op == OP_CONST_INT:
            nxt = ins[i + 1][1] if i + 1 < len(ins) else None
            if nxt in ADDR_CONSUMERS and v in intf.offset_to_index and v >= intf.code_start:
                tok = ("a",)
                tgt = intf.offset_to_index[v]
            else:
                tok = ("i", v)
                if v in intf.offset_to_index and v >= intf.code_start:
                    soft[i] = intf.offset_to_index[v]
        elif op == OP_CONST_STRING:
            # names of imported and exported variables live in the name table, not in the string table
            nxt = ins[i + 1][1] if i + 1 < len(ins) else None
            table = intf.names if nxt in NAME_CONSUMERS else intf.strings
            tok = ("s", table.get(v, "unresolved@%d" % v))
        elif op == OP_CONST_FLOAT:
            tok = ("f", round(v, 6) if v == v else "nan")
        elif op == OP_CONST_DYNSTRING:
            tok = ("d", v)
        else:
            tok = ("o", op)
        toks.append(tok)
        targets.append(tgt)
    out_t, out_g, remap = [], [], []
    for i, tok in enumerate(toks):
        if fold and tok == ("o", 0x8046) and out_t and out_t[-1][0] == "i" and remap and remap[-1] == len(out_t) - 1:
            out_t[-1] = ("i", -out_t[-1][1])
            remap.append(len(out_t) - 1)
            continue
        remap.append(len(out_t))
        out_t.append(tok)
        out_g.append(targets[i])
    out_g = [None if g is None else remap[g] if g < len(remap) else len(out_t) for g in out_g]
    soft_new = {remap[i]: (remap[g] if g < len(remap) else len(out_t)) for i, g in soft.items()}
    return out_t, out_g, remap, soft_new


def _segments(intf: IntFile, remap, total):
    items = sorted((remap[intf.offset_to_index.get(p["body"], 0)] if intf.offset_to_index.get(p["body"], 0) < len(remap) else total, p["name"]) for p in intf.procs if not _is_pseudo_name(p["name"]))
    segs = {}
    first = items[0][0] if items else total
    segs["(startup code)"] = (0, first)
    for i, (start, name) in enumerate(items):
        end = items[i + 1][0] if i + 1 < len(items) else total
        if name in segs:
            name = name + "#%d" % i
        segs[name] = (start, end)
    return segs


def render_token(tok, index: ApiIndex | None):
    if tok[0] == "o":
        op = tok[1]
        if index and op > CORE_LAST:
            nm = index.op_name(op)
            if not nm.startswith("opcode"):
                return "%s(0x%04x)" % (nm, op)
        return "op%04x" % op
    if tok[0] == "a":
        return "addr"
    if tok[0] == "s":
        return "str(%r)" % tok[1][:40]
    return "%s(%s)" % ({"i": "int", "f": "float", "d": "dyn"}[tok[0]], tok[1])


def compare_ints(orig: IntFile, new: IntFile, index: ApiIndex | None = None, limit: int = 60, lenient: bool = False):
    """Compare two compiled scripts opcode by opcode. Strings and names are compared as text, jump targets by position."""
    differences, sce_spots = [], []
    scaffolds = 0
    total = 0
    ta, ga, ra, soa = tokenize(orig, fold=lenient)
    tb, gb, rb, sob = tokenize(new, fold=lenient)
    norm = {"negative_literal_folds_original": len(orig.instrs) - len(ta), "negative_literal_folds_recompiled": len(new.instrs) - len(tb), "unreachable_jumps_skipped": 0, "address_integers_skipped": 0}
    if not lenient:
        soa, sob = {}, {}
    sa, sb = _segments(orig, ra, len(ta)), _segments(new, rb, len(tb))
    pa = [(p["name"], p["flags"], p["argc"], p["time"]) for p in orig.procs if not _is_pseudo_name(p["name"])]
    pb = [(p["name"], p["flags"], p["argc"], p["time"]) for p in new.procs if not _is_pseudo_name(p["name"])]
    if pa != pb:
        only_a = sorted(set(x[0] for x in pa) - set(x[0] for x in pb))
        only_b = sorted(set(x[0] for x in pb) - set(x[0] for x in pa))
        desc = []
        if only_a:
            desc.append("only in original: " + ", ".join(only_a))
        if only_b:
            desc.append("only in recompiled: " + ", ".join(only_b))
        if not desc:
            desc.append("procedure order, flags or argument counts differ")
        differences.append({"type": "procedure-table", "procedure": None, "message": "; ".join(desc)})
        total += 1 + len(only_a) + len(only_b)
    for name in sa:
        if name not in sb:
            continue
        a0, a1 = sa[name]
        b0, b1 = sb[name]
        A, B = ta[a0:a1], tb[b0:b1]
        if A == B:
            bad = None
            for i in range(len(A)):
                x, y = ga[a0 + i], gb[b0 + i]
                if x is None:
                    continue
                inside_a, inside_b = a0 <= x < a1, b0 <= y < b1
                if inside_a != inside_b or (inside_a and (x - a0) != (y - b0)):
                    bad = i
                    break
            if bad is not None:
                differences.append({"type": "jump-target", "procedure": name, "at": bad, "message": "a jump or call target differs at instruction %d" % bad})
                total += 1
            continue
        pre = 0
        while pre < len(A) and pre < len(B) and A[pre] == B[pre]:
            pre += 1
        suf = 0
        while suf < len(A) - pre and suf < len(B) - pre and A[-1 - suf] == B[-1 - suf]:
            suf += 1
        Am, Bm = A[pre : len(A) - suf], B[pre : len(B) - suf]
        if len(Am) * len(Bm) > 30_000_000:
            ops = [("replace", 0, len(Am), 0, len(Bm))]
        else:
            ops = difflib.SequenceMatcher(None, Am, Bm, autojunk=False).get_opcodes()
        amap = {k: k for k in range(pre)}
        for tag, i1, i2, j1, j2 in ops:
            if tag == "equal":
                for t in range(i2 - i1):
                    amap[pre + i1 + t] = pre + j1 + t
        for k in range(suf):
            amap[len(A) - suf + k] = len(B) - suf + k
        # jump targets of matched address tokens must land on matched places
        for pos, bpos in amap.items():
            if A[pos] == ("a",):
                x, y = ga[a0 + pos], gb[b0 + bpos]
                ina, inb = a0 <= x < a1, b0 <= y < b1
                bad = ina != inb or (ina and (x - a0) in amap and amap[x - a0] != y - b0)
                if bad:
                    differences.append({"type": "jump-target", "procedure": name, "at": pos, "message": "a jump or call target differs at instruction %d" % pos})
                    total += 1
                    break
        for tag, i1, i2, j1, j2 in ops:
            if tag == "equal":
                continue
            ab, bb = Am[i1:i2], Bm[j1:j2]
            pa_, pb_ = pre + i1, pre + j1
            if len(ab) == len(bb) and all(
                x[0] == "i" and y[0] == "i" and (a0 + pa_ + k) in soa and (b0 + pb_ + k) in sob
                and ((soa[a0 + pa_ + k] - a0) not in amap or amap[soa[a0 + pa_ + k] - a0] == sob[b0 + pb_ + k] - b0)
                for k, (x, y) in enumerate(zip(ab, bb))
            ):
                norm["address_integers_skipped"] += len(ab)
                continue  # integers that are code addresses stored as data, pointing at matched places
            if lenient and not bb and ab == [("a",)] and pa_ > 0 and A[pa_ - 1] == ("o", O_JMP) and pa_ + 1 < len(A) and A[pa_ + 1] == ("o", O_JMP):
                norm["unreachable_jumps_skipped"] += 1
                continue  # an unreachable second jump the decompiler does not carry
            total += max(len(ab), len(bb))
            a_ao = sum(1 for t in ab if t in _ANDOR)
            b_ao = sum(1 for t in bb if t in _ANDOR)
            d = {
                "type": "code",
                "procedure": name,
                "at": pa_,
                "original": [render_token(t, index) for t in ab[:10]] + (["..."] if len(ab) > 10 else []),
                "recompiled": [render_token(t, index) for t in bb[:10]] + (["..."] if len(bb) > 10 else []),
                "message": "%d original token(s) vs %d recompiled" % (len(ab), len(bb)),
            }
            scaffold = (not bb) and ab and ("o", O_IF) in ab and ("o", O_DUP) in ab and all(t[0] in ("i", "a") or t in _SCAFFOLD_OPS for t in ab)
            if scaffold:
                d["explained"] = "short-circuit"
                scaffolds += 1
            if b_ao > a_ao:
                before = sum(1 for t in B[:pb_] if t in _ANDOR)
                kinds = [t[1] for t in bb if t in _ANDOR]
                for extra in range(b_ao - a_ao):
                    sce_spots.append({"procedure": name, "ordinal": before + 1 + extra, "kind": "and" if kinds[extra] == O_AND else "or"})
                d["explained"] = "short-circuit"
            differences.append(d)
    if scaffolds != len(sce_spots):
        # the jump scaffolding and the plain and/or ops do not pair up: do not claim an explanation
        for d in differences:
            d.pop("explained", None)
        sce_spots = []
    unexplained = [d for d in differences if d.get("explained") != "short-circuit"]
    return {
        "identical": not differences,
        "difference_count": len(differences),
        "diff_tokens": total,
        "unexplained_count": len(unexplained),
        "differences": differences[:limit],
        "differences_truncated": max(0, len(differences) - limit),
        "sce_spots": sce_spots,
        "normalized": norm,
        "original_and_or": sum(1 for t in ta if t in _ANDOR),
        "recompiled_and_or": sum(1 for t in tb if t in _ANDOR),
        "original_instructions": len(orig.instrs),
        "recompiled_instructions": len(new.instrs),
    }


def and_or_class(orig: IntFile, plain_recompile: IntFile) -> str:
    """Spike-1 class: no-and-or, plain (no -s), all-sce (-s everywhere), mixed (restore andAlso/orElse by hand), odd."""
    x = sum(1 for _o, op, _v in orig.instrs if op in (O_AND, O_OR))
    y = sum(1 for _o, op, _v in plain_recompile.instrs if op in (O_AND, O_OR))
    if x == 0 and y == 0:
        return "no-and-or"
    if x == y:
        return "plain"
    if x == 0:
        return "all-sce"
    return "mixed" if x < y else "odd"


def apply_sce_fixes(source_text: str, spots: list):
    """Replace the n-th plain and/or of a procedure with andAlso/orElse. Returns (text, applied count, unmatched spots)."""
    code = blank_comments_and_strings(source_text)
    starts = {m.group(1).lower(): m.start() for m in re.finditer(r"\bprocedure\s+(\w+)\s*(?:\([^)]*\))?\s*begin\b", code, re.I)}
    allproc = [m.start() for m in re.finditer(r"\bprocedure\b", code, re.I)]
    edits, unmatched = [], []
    for spot in spots:
        s = starts.get(spot["procedure"].lower().split("#")[0])
        if s is None:
            unmatched.append(spot)
            continue
        e = next((p for p in allproc if p > s), len(code))
        toks = list(re.finditer(r"\b(and|or)\b", code[s:e], re.I))
        if spot["ordinal"] > len(toks) or toks[spot["ordinal"] - 1].group(1).lower() != spot["kind"]:
            unmatched.append(spot)
            continue
        m = toks[spot["ordinal"] - 1]
        edits.append((s + m.start(), s + m.end(), "andAlso" if spot["kind"] == "and" else "orElse"))
    text = source_text
    for a, b, rep in sorted(edits, reverse=True):
        text = text[:a] + rep + text[b:]
    return text, len(edits), unmatched
