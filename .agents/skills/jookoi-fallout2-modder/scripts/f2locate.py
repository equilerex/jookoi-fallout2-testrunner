"""Find scripts, sources and resource folders under a parent folder. Mods have no fixed layout."""
import os
import re
import subprocess
from collections import Counter
from pathlib import Path

# folders that keep earlier copies of files next to the live ones
STALE = re.compile(r"\b(old|backup|bak|originals?|disused|un ?touched|obsolete)\b", re.I)


def is_stale(path, root):
    return any(STALE.search(part) for part in Path(path).relative_to(root).parts[:-1])


def walk(root):
    for folder, dirs, files in os.walk(root):
        dirs[:] = sorted(d for d in dirs if d != ".git")
        for name in files:
            yield Path(folder) / name


def sources(root):
    """(chosen {lower stem: path}, duplicates) for every .ssl under root.

    Of several files with one name, a live folder beats an old one, then the larger source tree wins.
    """
    root = Path(root)
    found = [p for p in walk(root) if p.suffix.lower() == ".ssl"]
    tree = lambda p: p.relative_to(root).parts[:-1][:2]
    size = Counter(tree(p) for p in found)
    found.sort(key=lambda p: (is_stale(p, root), -size[tree(p)], str(p).lower()))
    chosen, duplicates = {}, []
    for path in found:
        kept = chosen.setdefault(path.stem.lower(), path)
        if kept != path:
            duplicates.append((kept, path))
    return chosen, duplicates


def resource_roots(root):
    """Folders that hold scripts/ (and usually text/), best first: list of dicts."""
    root = Path(root)
    found = {}
    for path in walk(root):
        folder = path.parent
        if folder.name.lower() != "scripts" or is_stale(path, root):
            continue
        kind = path.suffix.lower()
        if kind != ".int" and path.name.lower() != "scripts.lst":
            continue
        entry = found.setdefault(folder.parent, {"root": folder.parent, "scripts": folder, "int": 0, "lst": False})
        if kind == ".int":
            entry["int"] += 1
        else:
            entry["lst"] = True
    for entry in found.values():
        entry["text"] = any(d.is_dir() and d.name.lower() == "text" for d in entry["root"].iterdir())
    return sorted(found.values(), key=lambda e: (not (e["lst"] and e["text"]), -e["int"], str(e["root"]).lower()))


def _git_times(root):
    """({path: last commit time}, {changed paths}) for the repository holding root, or None without git."""
    def git(*args):
        return subprocess.run(["git", "-C", str(root), "-c", "core.quotepath=off", *args],
                              capture_output=True, check=True).stdout.decode("utf-8", "replace")
    try:
        top = Path(git("rev-parse", "--show-toplevel").strip()).resolve()
        times, when = {}, 0
        for line in git("log", "--format=@%ct", "--name-only", "--no-renames").splitlines():
            if line.startswith("@"):
                when = int(line[1:])
            elif line:
                times.setdefault(top / line, when)  # newest commit comes first
        status = git("status", "--porcelain", "--no-renames", "--untracked-files=all")
        return times, {top / line[3:].strip('"') for line in status.splitlines()}
    except (OSError, subprocess.CalledProcessError):
        return None


NEVER_BUILT = "never compiled in this project"


def outdated(root, scripts_dir):
    """Which sources need building into scripts_dir: {stem: (source, compiled or None, reason)}.

    git history decides when there is one (file dates are meaningless after a clone), else file dates.
    """
    root = Path(root).resolve()
    chosen = sources(root)[0]
    built = {p.stem.lower(): p.resolve() for p in Path(scripts_dir).glob("*") if p.suffix.lower() == ".int"}
    history = _git_times(root)
    # a source never compiled counts only when the game can load it: listed, or a global or hook script
    lists = [p for p in Path(scripts_dir).glob("*") if p.name.lower() == "scripts.lst"]
    listed = {Path(line.split(";")[0].split("#")[0].strip()).stem.lower()
              for p in lists for line in p.read_text("latin-1").splitlines()}
    found = {}
    for name, source in chosen.items():
        target = built.get(name)
        if target is None:
            if lists and name not in listed and not name.startswith(("gl", "hs_")):
                continue
            # committed long ago without a compiled file: usually the game's own copy is meant to stay
            old = built and history and source not in history[1]
            found[name] = (source, None, NEVER_BUILT if old else "not compiled yet")
            continue
        newer_file = source.stat().st_mtime > target.stat().st_mtime + 2
        if history:
            times, changed = history
            if source in changed:
                stale = newer_file
            elif target in changed:
                stale = False
            else:
                stale = times.get(source, 0) > times.get(target, times.get(source, 0))
        else:
            stale = newer_file
        if stale:
            found[name] = (source, target, "source changed after the build")
    return found
