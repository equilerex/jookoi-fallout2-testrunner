#!/usr/bin/env python3
"""build_sources.py: compile a tree of .ssl sources into a separate folder.

  build_sources.py SOURCE_DIR --output DIR [--headers DIR] [--compiler PATH]

Source repositories often hold no compiled scripts. The dependency graph and validate_mod.py read
compiled scripts, so build them first:

  validate_mod.py --mod-dir <folder with text/ and scripts.lst> --scripts-dir DIR/scripts ...
  build-dependency-graph.js <project> --compiled DIR ...

The .int files are written to DIR/scripts. The source folder is never written. DIR must be outside it.
SOURCE_DIR may be a whole repository: every .ssl under it is found, and of same-named files the one
outside old/backup folders is built. Sources that include ../sfall/ without shipping it are compiled
from a copy under DIR/src with the bundled sfall headers (assets/sfall-headers) placed there.

Output: JSON summary on stdout. Exit code: 0 all built, 1 some failed, 2 bad call or tool not found.
  build_sources.py PROJECT --list                 what is missing or older than its source
  build_sources.py PROJECT --in-place [--all]     build those into the project's own scripts folder

--in-place writes into the project: ask its owner first. It deletes nothing, replaces a compiled file
only when its source compiles, and builds only changed scripts and uncommitted new ones. Sources that
were committed without ever being compiled are left alone unless --all is given.
Flags are the compiler defaults (-p, no optimization). A project may build with other settings, so
--all can change files whose source did not change.
"""
import argparse
import concurrent.futures
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import f2lib as L
import f2locate

BUNDLED_SFALL = L.ASSETS_DIR / "sfall-headers"
SFALL_INCLUDE = re.compile(rb'^\s*#include\s+["<]\.\.[\\/]sfall[\\/]', re.M)


def is_inside(path, root):
    return path == root or root in path.parents


def stage_for_sfall(source, output):
    """Copy the sources and add sfall/ wherever an include expects it and it is absent."""
    found = [p for p in f2locate.walk(source) if p.suffix.lower() in (".ssl", ".h")]
    missing = {p.parent.parent / "sfall" for p in found
               if is_inside(p.parent.parent, source) and SFALL_INCLUDE.search(p.read_bytes())}
    missing = {folder for folder in missing if not folder.is_dir()}
    if not missing:
        return source, False
    staged = output / "src"
    if staged.exists():
        shutil.rmtree(staged)
    for path in found:
        target = staged / path.relative_to(source)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, target)
    for folder in missing:
        shutil.copytree(BUNDLED_SFALL, staged / folder.relative_to(source), dirs_exist_ok=True)
    return staged, True


def compile_one(compiler, includes, source, target, timeout):
    command = [compiler, "-q", "-l", "-p"] + ["-I" + str(i) for i in includes] + [source.name, "-o", str(target)]
    try:
        # cwd is the script's folder: projects include headers by relative path
        run = subprocess.run(command, cwd=source.parent, capture_output=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        return "compiler timed out"
    if run.returncode == 0 and target.is_file():
        return None
    text = (run.stdout + run.stderr).decode("latin-1")
    errors = [line.strip() for line in text.splitlines() if line.startswith("[Error]")]
    return errors[0] if errors else "compiler exit code %d" % run.returncode


def in_project(source, args):
    roots = f2locate.resource_roots(source)
    if not roots:
        raise L.UsageError("no scripts folder with compiled scripts or scripts.lst found under the project")
    target = roots[0]["scripts"]
    stale = f2locate.outdated(source, target)
    report = {"tool": "build_sources", "scripts_dir": target.as_posix(),
              "outdated": [{"file": s.relative_to(source).as_posix(), "reason": why} for s, _, why in stale.values()]}
    if args.list:
        print(json.dumps(report, indent=2))
        return 0
    paths = L.paths_from_args(args)
    compiler = L.need_tool(paths, "compiler", "compiler")
    headers = paths["headers"]["path"]
    with tempfile.TemporaryDirectory() as work:
        work = Path(work)
        root, _ = stage_for_sfall(source, work)
        chosen = f2locate.sources(source)[0]
        names = sorted(chosen if args.all else (n for n, v in stale.items() if v[2] != f2locate.NEVER_BUILT))
        existing = {p.stem.lower(): p for p in target.glob("*") if p.suffix.lower() == ".int"}

        def build(name):
            made = work / (name + ".int")
            error = compile_one(compiler, [headers] if headers else [], root / chosen[name].relative_to(source),
                                made, args.timeout)
            if not error:
                shutil.copyfile(made, existing.get(name, target / (name + ".int")))  # keep the file's spelling
            return error

        with concurrent.futures.ThreadPoolExecutor(os.cpu_count() or 4) as pool:
            errors = dict(zip(names, pool.map(build, names)))
    failed = [{"file": chosen[n].relative_to(source).as_posix(), "error": e} for n, e in errors.items() if e]
    report.update({"sources": len(names), "built": len(names) - len(failed), "failed": failed})
    report["left_alone"] = [x["file"] for x in report.pop("outdated") if x["reason"] == f2locate.NEVER_BUILT and not args.all]
    print(json.dumps(report, indent=2))
    return 1 if failed else 0


def main(argv=None):
    parser = argparse.ArgumentParser(description="Compile a tree of .ssl sources into a separate folder.")
    parser.add_argument("source", help="folder with .ssl files, read only")
    parser.add_argument("--output", help="separate build folder outside the source folder")
    parser.add_argument("--in-place", action="store_true", help="write into the project's own scripts folder")
    parser.add_argument("--list", action="store_true", help="only report what is missing or out of date")
    parser.add_argument("--all", action="store_true", help="with --in-place: rebuild every source, not just changed ones")
    parser.add_argument("--timeout", type=int, default=60, help="seconds per script (default 60)")
    L.add_path_options(parser)
    args = parser.parse_args(argv)
    try:
        source = Path(args.source).resolve()
        if not source.is_dir():
            raise L.UsageError("source folder does not exist")
        if sum((bool(args.output), args.in_place, args.list)) != 1:
            raise L.UsageError("give exactly one of --output, --in-place or --list")
        if args.in_place or args.list:
            return in_project(source, args)
        output = Path(args.output).resolve()
        if is_inside(output, source) or is_inside(source, output):
            raise L.UsageError("--output must be outside the source folder, and not contain it")
        paths = L.paths_from_args(args)
        compiler = L.need_tool(paths, "compiler", "compiler")
        headers = paths["headers"]["path"]
        built = output / "scripts"
        built.mkdir(parents=True, exist_ok=True)
        for old in built.glob("*.int"):
            old.unlink()  # a script that no longer builds must not leave its old result behind
        root, staged = stage_for_sfall(source, output)
        includes = [headers] if headers else []
        chosen, pairs = f2locate.sources(root)
        duplicates = [[kept.relative_to(root).as_posix(), other.relative_to(root).as_posix()] for kept, other in pairs]
        if not chosen:
            raise L.UsageError("no .ssl files under the source folder")

        with concurrent.futures.ThreadPoolExecutor(os.cpu_count() or 4) as pool:
            jobs = {pool.submit(compile_one, compiler, includes, path, built / (name + ".int"), args.timeout): path
                    for name, path in chosen.items()}
            failed = [{"file": jobs[job].relative_to(root).as_posix(), "error": job.result()}
                      for job in concurrent.futures.as_completed(jobs) if job.result()]
    except (L.UsageError, OSError) as exc:
        print("build_sources: %s" % exc, file=sys.stderr)
        return 2
    print(json.dumps({"tool": "build_sources", "sources": len(chosen), "built": len(chosen) - len(failed),
                      "failed": sorted(failed, key=lambda x: x["file"]),
                      "duplicate_names": duplicates, "used_source_copy": staged,
                      "scripts_dir": built.as_posix()}, indent=2))
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
