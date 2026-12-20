"""Shared code for the Fallout 2 modder validators.

Python standard library only, Python 3.10 or newer.
Used by f2_info.py, check_ssl.py, decompile.py and msg_lint.py.

Contents
  - tool and folder discovery (command line, environment, local config, auto-detect)
  - .int file parser (header, procedure table, name table, string table, code)
  - API index loader (assets/api-index.tsv, assets/macro-index.tsv)
  - compiler and decompiler runners
  - .msg parser that works on bytes
  - JSON output helpers
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

VERSION = "1.0"
from f2checks import *  # noqa: F401,F403  (check logic lives in f2checks.py)
from f2checks import UsageError  # noqa: F401

import atexit

_TEMP_DIRS = []


def _cleanup_temp_dirs():
    for d in _TEMP_DIRS:
        shutil.rmtree(d, ignore_errors=True)


atexit.register(_cleanup_temp_dirs)

SCRIPTS_DIR = Path(__file__).resolve().parent
SKILL_DIR = SCRIPTS_DIR.parent
ASSETS_DIR = SKILL_DIR / "assets"

# ---------------------------------------------------------------------------
# output helpers
# ---------------------------------------------------------------------------


def emit_json(obj) -> None:
    """Write JSON to stdout (ASCII only, so no console code page can break it)."""
    sys.stdout.write(json.dumps(obj, indent=2, ensure_ascii=True, default=str))
    sys.stdout.write("\n")
    sys.stdout.flush()


def eprint(*parts) -> None:
    """Diagnostics go to stderr."""
    print(*parts, file=sys.stderr)
    sys.stderr.flush()


# ---------------------------------------------------------------------------
# local config and discovery
# ---------------------------------------------------------------------------

CONFIG_FILE_NAME = "f2_local.json"
CONFIG_KEYS = {
    "compiler": "path to compile.exe (sslc, the script compiler)",
    "decompiler": "path to int2ssl.exe (the decompiler)",
    "headers": "folder with the include headers (sfall.h, define_lite.h, ...)",
    "game_dir": "Fallout 2 install folder (read only, never written)",
    "mod_dir": "folder of the mod to work on (read only unless you copy files in yourself)",
}
ENV_VARS = {
    "compiler": "F2_COMPILER",
    "decompiler": "F2_DECOMPILER",
    "headers": "F2_HEADERS",
    "game_dir": "F2_GAME_DIR",
    "mod_dir": "F2_MOD_DIR",
}
CONFIG_HELP = """\
Local config file (JSON, never committed). Searched in this order:
  1. --config FILE
  2. environment variable F2_CONFIG
  3. runner workspace f2.local.json (modder section)
  4. {name} in the current folder
  5. ~/.config/jookoi-fallout2-modder/{name}
Keys (all optional, relative paths are relative to the config file):
{keys}
Example:
  {{"compiler": "<tools-dir>/sslc/compile.exe", "decompiler": "<tools-dir>/int2ssl/int2ssl.exe",
    "headers": "<tools-dir>/sfall/scripting/headers", "game_dir": "<game-dir>",
    "mod_dir": "<game-dir>/mods/mymod"}}
Order for every path: command line, environment variable ({envs}), config file, auto-detect.
""".format(
    name=CONFIG_FILE_NAME,
    keys="\n".join("  %-10s %s" % (k, v) for k, v in CONFIG_KEYS.items()),
    envs=", ".join(ENV_VARS.values()),
)


def config_candidates(explicit: str | None) -> list[Path]:
    cands: list[Path] = []
    if explicit:
        cands.append(Path(explicit))
    env = os.environ.get("F2_CONFIG")
    if env:
        cands.append(Path(env))
    if SKILL_DIR.parent.name == "skills" and SKILL_DIR.parent.parent.name == ".agents":
        cands.append(SKILL_DIR.parent.parent.parent / "f2.local.json")
    cands.append(Path.cwd() / CONFIG_FILE_NAME)
    cands.append(Path.home() / ".config" / "jookoi-fallout2-modder" / CONFIG_FILE_NAME)
    return cands


def load_config(explicit: str | None = None) -> tuple[dict, str | None, list[str]]:
    """Return (config dict with absolute paths, config file used, problems)."""
    problems: list[str] = []
    if explicit and not Path(explicit).is_file():
        raise UsageError(
            "--config %s does not exist. Pass a JSON file or leave the option out. Format: see --help." % explicit
        )
    for cand in config_candidates(explicit):
        if cand.is_file():
            try:
                raw = json.loads(cand.read_text(encoding="utf-8"))
            except (OSError, ValueError) as exc:
                problems.append("config file %s is not valid JSON: %s" % (cand, exc))
                continue
            if not isinstance(raw, dict):
                problems.append("config file %s must hold a JSON object" % cand)
                continue
            if cand.name == "f2.local.json":
                overrides = raw.get("modder", {})
                if not isinstance(overrides, dict):
                    problems.append("modder must be an object in %s" % cand)
                    continue
                raw = {"compiler": raw.get("compiler"), "headers": raw.get("headers"),
                       "game_dir": raw.get("gameDir"), **overrides}
            cfg = {}
            for key, value in raw.items():
                if key not in CONFIG_KEYS:
                    problems.append("config file %s: unknown key %r (ignored)" % (cand, key))
                    continue
                if isinstance(value, str) and value:
                    p = Path(value)
                    if not p.is_absolute():
                        p = (cand.parent / p)
                    cfg[key] = str(p)
            return cfg, str(cand), problems
    return {}, None, problems


def _which_any(names) -> str | None:
    for n in names:
        p = shutil.which(n)
        if p:
            return p
    return None


def _walk_up(start: Path, rel_candidates, limit: int = 8):
    cur = start.resolve()
    for _ in range(limit):
        for rel in rel_candidates:
            p = cur / rel
            if p.exists():
                yield p
        if cur.parent == cur:
            break
        cur = cur.parent


def _autodetect(key: str) -> str | None:
    if key == "compiler":
        p = _which_any(["compile", "compile.exe", "sslc", "sslc.exe"])
        if p:
            return p
        for hit in _walk_up(Path.cwd(), ["sslc-bin/compile.exe", "sslc/compile.exe", "tools/compile.exe"]):
            return str(hit)
    elif key == "decompiler":
        p = _which_any(["int2ssl", "int2ssl.exe"])
        if p:
            return p
        for hit in _walk_up(Path.cwd(), ["int2ssl-bin/int2ssl.exe", "int2ssl/int2ssl.exe", "tools/int2ssl.exe"]):
            return str(hit)
    elif key == "headers":
        for hit in _walk_up(
            Path.cwd(),
            ["headers", "scripts/headers", "sfall/artifacts/scripting/headers", "artifacts/scripting/headers", "scripting/headers"],
        ):
            if (hit / "sfall.h").is_file():
                return str(hit)
    elif key == "game_dir":
        roots = []
        for env in ("ProgramFiles(x86)", "ProgramFiles"):
            if os.environ.get(env):
                roots.append(Path(os.environ[env]) / "Steam" / "steamapps" / "common" / "Fallout 2")
        roots += [Path.home() / "GOG Games" / "Fallout 2"]
        for r in roots:
            if (r / "master.dat").is_file():
                return str(r)
    elif key == "mod_dir":
        cur = Path.cwd().resolve()
        for cand in [cur] + list(cur.parents)[:4]:
            if (cand / "scripts" / "scripts.lst").is_file():
                return str(cand)
    return None


def resolve_paths(args_values: dict | None = None, config_file: str | None = None) -> dict:
    """Resolve each key. Returns {key: {"path": str|None, "source": str, "exists": bool}}."""
    args_values = args_values or {}
    cfg, cfg_path, problems = load_config(config_file)
    out = {}
    for key in CONFIG_KEYS:
        path, source = None, "missing"
        if args_values.get(key):
            path, source = str(args_values[key]), "command line"
        elif os.environ.get(ENV_VARS[key]):
            path, source = os.environ[ENV_VARS[key]], "environment " + ENV_VARS[key]
        elif key in cfg:
            path, source = cfg[key], "config " + str(cfg_path)
        else:
            det = _autodetect(key)
            if det:
                path, source = det, "auto-detect"
        if path:
            path = str(Path(path))
        out[key] = {"path": path, "source": source, "exists": bool(path and Path(path).exists())}
    out["_config_file"] = cfg_path
    out["_config_problems"] = problems
    return out


def add_path_options(parser) -> None:
    g = parser.add_argument_group("tool locations (command line wins over environment, config file and auto-detect)")
    g.add_argument("--config", metavar="FILE", help="local config JSON (format at the end of --help)")
    g.add_argument("--compiler", metavar="PATH", help="compile.exe (env F2_COMPILER)")
    g.add_argument("--decompiler", metavar="PATH", help="int2ssl.exe (env F2_DECOMPILER)")
    g.add_argument("--headers", metavar="DIR", help="include headers folder (env F2_HEADERS)")
    g.add_argument("--game-dir", metavar="DIR", help="Fallout 2 folder, read only (env F2_GAME_DIR)")
    g.add_argument("--mod-dir", metavar="DIR", help="mod folder, read only (env F2_MOD_DIR)")


def paths_from_args(args) -> dict:
    return resolve_paths(
        {
            "compiler": getattr(args, "compiler", None),
            "decompiler": getattr(args, "decompiler", None),
            "headers": getattr(args, "headers", None),
            "game_dir": getattr(args, "game_dir", None),
            "mod_dir": getattr(args, "mod_dir", None),
        },
        getattr(args, "config", None),
    )


def need_tool(paths: dict, key: str, what: str) -> str:
    p = paths[key]["path"]
    if not p or not Path(p).exists():
        flag = {"compiler": "--compiler", "decompiler": "--decompiler", "headers": "--headers"}.get(key, "--" + key)
        raise UsageError(
            "%s not found (%s). Pass %s PATH, set %s, or put %r in %s. Run f2_info.py to see what is found."
            % (what, paths[key]["source"], flag, ENV_VARS[key], key, CONFIG_FILE_NAME)
        )
    return p


# ---------------------------------------------------------------------------
# compiler and decompiler runners
# ---------------------------------------------------------------------------

_MSG_RE = re.compile(r"^\[(Error|Warning|Message)\]\s*(?:<(\w+)>\s*)?(?:<([^>]*)>:(-?\d+)(?::(\d+))?:\s*)?(.*)$")


class CompileResult:
    def __init__(self):
        self.cmd = []
        self.exit_code = None
        self.timed_out = False
        self.output = ""
        self.errors = []  # dicts: file, line, column, message
        self.warnings = []
        self.eliminated = []  # procedure names removed by the compiler (from -d messages)
        self.int_path = None  # path of the produced .int (in the temp dir unless copied)
        self.ok = False
        self.problem = None


def parse_compiler_output(text: str, res: CompileResult, source_name: str) -> None:
    res.output = text
    for line in text.splitlines():
        m = _MSG_RE.match(line.strip())
        if not m:
            if "An error occured during preprocessing" in line or "THERE WERE ERRORS" in line:
                continue
            continue
        kind, scope, file_, ln, col, msg = m.groups()
        item = {"file": file_, "line": int(ln) if ln is not None else None, "column": int(col) if col else None, "message": msg}
        if kind == "Error":
            res.errors.append(item)
        elif kind == "Warning":
            res.warnings.append(item)
        else:
            mm = re.match(r"Eliminating procedure (\S+)", msg)
            if mm and file_ and Path(file_).name.lower() == Path(source_name).name.lower():
                res.eliminated.append({"name": mm.group(1), "line": item["line"]})


def run_compiler(
    compiler: str,
    headers: str | None,
    source: str | Path,
    flags=(),
    extra_includes=(),
    timeout: int = 120,
    out_path: str | Path | None = None,
    keep_dir: str | None = None,
    debug: bool = True,
    work_dir: str | Path | None = None,
) -> CompileResult:
    """Compile one .ssl. The .int goes to a temp file first. Success needs exit code 0, no [Error] line and a parsable .int."""
    res = CompileResult()
    src = Path(source).resolve()
    if keep_dir:
        tmp = Path(keep_dir)
    else:
        tmp = Path(tempfile.mkdtemp(prefix="f2c_"))
        _TEMP_DIRS.append(str(tmp))
    tmp.mkdir(parents=True, exist_ok=True)
    produced = tmp / (src.stem + ".int")
    if produced.exists():
        produced.unlink()
    cmd = [str(compiler), "-q", "-l", "-p"]
    cmd += list(flags)
    if debug:
        cmd.append("-d")
    if headers:
        cmd.append("-I" + str(headers))
    for inc in extra_includes:
        cmd.append("-I" + str(inc))
    cmd += [src.name if work_dir is None else str(src), "-o", str(produced)]
    res.cmd = cmd
    try:
        proc = subprocess.run(
            cmd,
            cwd=str(work_dir or src.parent),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            timeout=timeout,
        )
        res.exit_code = proc.returncode
        text = proc.stdout.decode("utf-8", errors="replace")
    except subprocess.TimeoutExpired as exc:
        res.timed_out = True
        res.exit_code = None
        text = (exc.stdout or b"").decode("utf-8", errors="replace") if exc.stdout else ""
    except OSError as exc:
        res.problem = "cannot start compiler: %s" % exc
        text = ""
    parse_compiler_output(text, res, src.name)
    if res.timed_out:
        res.problem = "compiler timed out after %ds" % timeout
    elif res.problem is None:
        if res.exit_code != 0:
            res.problem = "compiler exit code %s" % res.exit_code
        elif res.errors:
            res.problem = "compiler printed %d [Error] line(s) although the exit code was 0" % len(res.errors)
        elif not produced.is_file():
            res.problem = "compiler reported success but wrote no .int file"
        else:
            try:
                parse_int(produced.read_bytes())
            except IntFormatError as exc:
                res.problem = "compiler wrote an .int that does not parse: %s" % exc
    res.ok = res.problem is None
    if produced.is_file():
        res.int_path = str(produced)
    if out_path and res.ok:
        Path(out_path).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(produced, out_path)
        res.int_path = str(out_path)
    return res


class DecompileResult:
    def __init__(self):
        self.ok = False
        self.problem = None
        self.timed_out = False
        self.exit_code = None
        self.seconds = 0.0
        self.output = ""
        self.ssl_path = None


def run_decompiler(decompiler: str, int_path, ssl_path, timeout: int = 30) -> DecompileResult:
    import time

    res = DecompileResult()
    ssl_path = Path(ssl_path)
    ssl_path.parent.mkdir(parents=True, exist_ok=True)
    if ssl_path.exists():
        ssl_path.unlink()
    t0 = time.time()
    try:
        proc = subprocess.run(
            [str(decompiler), str(int_path), str(ssl_path)],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            timeout=timeout,
        )
        res.exit_code = proc.returncode
        res.output = proc.stdout.decode("utf-8", errors="replace")
    except subprocess.TimeoutExpired as exc:
        res.timed_out = True
        res.output = (exc.stdout or b"").decode("utf-8", errors="replace") if exc.stdout else ""
    except OSError as exc:
        res.problem = "cannot start decompiler: %s" % exc
    res.seconds = round(time.time() - t0, 2)
    if res.timed_out:
        res.problem = "timeout after %ds" % timeout
        if ssl_path.exists():
            try:
                ssl_path.unlink()
            except OSError:
                pass
    elif res.problem is None:
        if res.exit_code != 0:
            err = [l for l in res.output.splitlines() if l.lower().startswith("error")]
            res.problem = "exit code %s%s" % (res.exit_code, (": " + err[0]) if err else "")
        elif not ssl_path.is_file() or ssl_path.stat().st_size == 0:
            res.problem = "no output written"
        elif "Error:" in res.output:
            err = [l for l in res.output.splitlines() if "Error:" in l]
            res.problem = "decompiler reported: " + err[0].strip()
    res.ok = res.problem is None
    if ssl_path.is_file():
        res.ssl_path = str(ssl_path)
    return res


def tool_version_line(exe: str, args=(), timeout: int = 15) -> str | None:
    try:
        p = subprocess.run([exe, *args], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout)
        for line in p.stdout.decode("utf-8", errors="replace").splitlines():
            if line.strip():
                return line.strip()
    except (OSError, subprocess.TimeoutExpired):
        return None
    return None


# ---------------------------------------------------------------------------
# misc
# ---------------------------------------------------------------------------


def find_files(root: str | Path, suffix: str) -> list[Path]:
    root = Path(root)
    if root.is_file():
        return [root]
    out = []
    for dirpath, _dirs, files in os.walk(root):
        for f in files:
            if f.lower().endswith(suffix):
                out.append(Path(dirpath) / f)
    return sorted(out)


def sha256_file(path) -> str:
    import hashlib

    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()
