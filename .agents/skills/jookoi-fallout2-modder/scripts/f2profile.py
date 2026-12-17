"""Validation profile loading and source-backed default layer discovery."""
from __future__ import annotations

import configparser
import json
from pathlib import Path

from f2resources import ResourceError


def _resolved(path, base):
    value = Path(path).expanduser()
    return value.resolve() if value.is_absolute() else (base / value).resolve()


def load_profile(path):
    path = Path(path).resolve()
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise ResourceError("cannot read profile: %s" % exc) from exc
    if not isinstance(raw, dict) or raw.get("schema_version") != 1:
        raise ResourceError("profile must be an object with schema_version 1")
    base = path.parent
    profile = dict(raw)
    for key in ("game_dir", "release_dir", "mod_dir", "source_dir"):
        if profile.get(key):
            profile[key] = str(_resolved(profile[key], base))
    targets = profile.get("targets", {})
    if not isinstance(targets, dict):
        raise ResourceError("targets must be an object keyed by engine")
    resolved_targets = {}
    for engine, target in targets.items():
        if engine not in ("ce", "sfall") or not isinstance(target, dict):
            raise ResourceError("targets entries must be objects keyed by ce or sfall")
        target = dict(target)
        if target.get("executable"):
            target["executable"] = str(_resolved(target["executable"], base))
        resolved_targets[engine] = target
    profile["targets"] = resolved_targets
    layers = profile.get("layer_overrides", {})
    if not isinstance(layers, dict):
        raise ResourceError("layer_overrides must be keyed by engine")
    resolved_layers = {}
    for engine, specs in layers.items():
        if engine not in ("ce", "sfall") or not isinstance(specs, list):
            raise ResourceError("layer_overrides values must be arrays keyed by ce or sfall")
        resolved_layers[engine] = []
        for i, spec in enumerate(specs):
            if not isinstance(spec, dict) or not spec.get("path"):
                raise ResourceError("layer_overrides.%s[%d] requires a path" % (engine, i))
            item = dict(spec)
            item["path"] = str(_resolved(spec["path"], base))
            item.setdefault("declared", True)
            item.setdefault("source", "profile (owner-declared order)")
            resolved_layers[engine].append(item)
    profile["layer_overrides"] = resolved_layers
    profile["profile_path"] = str(path)
    return profile


def _read_ini(path):
    ini = configparser.ConfigParser(interpolation=None)
    ini.optionxform = str.lower
    try:
        ini.read(path, encoding="latin-1")
    except OSError:
        pass
    return ini


def _value(ini, section, key, default):
    name = next((item for item in ini.sections() if item.lower() == section.lower()), None)
    return ini.get(name, key, fallback=default) if name else default


def _path_layer(root, path, kind=None, label=None, source="release config"):
    p = Path(path)
    if not p.is_absolute():
        p = root / p
    if not p.exists():
        return None
    detected = kind or ("directory" if p.is_dir() else "dat2")
    return {"kind": detected, "path": str(p.resolve()), "label": label or "%s:%s" % ("release", p.name),
            "source": source, "declared": False}


def _mod_paths(root):
    path = root / "mods" / "mods_order.txt"
    if not path.is_file():
        return [], "mods/mods_order.txt is unavailable"
    entries = []
    for line in path.read_text(encoding="latin-1").splitlines():
        value = line.split(";", 1)[0].split("#", 1)[0].strip()
        if value:
            entries.append(value)
    return entries, None


def _numbered_patches(root, ini):
    template = _value(ini, "misc", "patchfile", "patch%03d.dat")
    loop = ini.getint("misc", "numberpatchloop", fallback=100)
    try:
        names = [template % i for i in range(max(1, min(loop, 1000)))]
    except (TypeError, ValueError):
        return [], "unsupported patch archive template %r" % template
    result = []
    for name in names:
        p = root / name
        if not p.exists():
            break
        result.append(p)
    return list(reversed(result)), None


def discover_layers(profile, engine):
    """Return highest-first layers plus discovery coverage notes.

    Explicit profile order wins. Auto-discovery only uses release-local files and
    the active Fallout config; the comparison installation is never merged by
    implication.
    """
    if engine in profile.get("layer_overrides", {}):
        return profile["layer_overrides"][engine], []
    release_dir = profile.get("release_dir")
    if not release_dir:
        return [], ["release root is unresolved; archive-aware checks were not run"]
    root = Path(release_dir)
    if not root.is_dir():
        return [], ["release root is unresolved; archive-aware checks were not run"]
    cfg = _read_ini(root / "fallout2.cfg")
    sfall_ini = _read_ini(root / "ddraw.ini")
    if not sfall_ini.sections():
        sfall_ini = _read_ini(root / "sfall.ini")
    notes = []
    layers = []

    # Source order is highest first. The profile builder marks non-profile
    # inference and emits uncertainty for active loader settings it cannot model.
    patch_dirs = []
    for key in ("master_patches", "critter_patches"):
        value = _value(cfg, "system", key, "")
        if value:
            layer = _path_layer(root, value, label="release:" + value, source="fallout2.cfg [system] " + key)
            if layer:
                resolved = str(Path(layer["path"]).resolve()).lower()
                if resolved not in patch_dirs:
                    patch_dirs.append(resolved)
                    layers.append(layer)

    mods, mod_problem = _mod_paths(root)
    if mod_problem:
        notes.append(mod_problem)
    for entry in reversed(mods):
        layer = _path_layer(root, Path("mods") / entry, label="mod:" + entry,
                            source="mods/mods_order.txt (later entries have priority per loader source)")
        if layer:
            layers.append(layer)
        else:
            notes.append("listed mod layer is missing: %s" % entry)

    patch_archives, patch_problem = _numbered_patches(root, sfall_ini)
    if patch_problem:
        notes.append(patch_problem)
    for path in patch_archives:
        layer = _path_layer(root, path, kind="dat2", source="configured numbered patch archive")
        if layer:
            layers.append(layer)

    system_dat = _value(cfg, "system", "f2_res_dat", "")
    sf_patches = ""
    if engine == "ce":
        candidates = [
            ("ce.dat", "CE base resources"),
            (system_dat, "fallout2.cfg [system] f2_res_dat"),
            (_value(cfg, "system", "critter_dat", "critter.dat"), "fallout2.cfg [system] critter_dat"),
            (_value(cfg, "system", "master_dat", "master.dat"), "fallout2.cfg [system] master_dat"),
        ]
    else:
        f2_ini = _read_ini(root / "f2_res.ini")
        sf_dat = _value(f2_ini, "main", "f2_res_dat", "f2_res.dat")
        sf_patches = _value(f2_ini, "main", "f2_res_patches", "")
        # sfall's load-order code adds sfall.dat, then the HRP archive and its
        # patch directory. Keep these distinct from CE's ce.dat/config chain.
        candidates = [
            ("sfall.dat", "sfall Modules/LoadOrder.cpp SfallResourceFile"),
            (_value(cfg, "system", "critter_dat", "critter.dat"), "fallout2.cfg [system] critter_dat"),
            (sf_patches, "f2_res.ini [Main] f2_res_patches"),
            (sf_dat, "f2_res.ini [Main] f2_res_dat"),
            (_value(cfg, "system", "master_dat", "master.dat"), "fallout2.cfg [system] master_dat"),
        ]
        localized_sfall = sorted(root.glob("sfall_??.dat"), key=lambda p: p.name.lower())
        if localized_sfall:
            candidates[0] = (localized_sfall[0].name, "sfall Modules/LoadOrder.cpp localized resource search")
            if len(localized_sfall) > 1:
                notes.append("multiple localized sfall_??.dat files exist; source selects the first filesystem result")
        if sf_patches:
            notes.append("sfall f2_res_patches/resource precedence requires exact runtime-chain verification")
    for name, source in candidates:
        if name:
            kind = "directory" if engine == "sfall" and name == sf_patches and sf_patches else "dat2"
            layer = _path_layer(root, name, kind=kind, source=source)
            if layer is None and name == sf_patches and engine == "sfall":
                notes.append("configured f2_res_patches path is missing: %s" % name)
            if layer and not any(x["path"].lower() == layer["path"].lower() for x in layers):
                layers.append(layer)

    # These archives supply the base game resources for both supported engines.
    # A comparison install is separate; missing files here leave runtime checks
    # partial even if the user's original game folder is available.
    for key, default in (("critter_dat", "critter.dat"), ("master_dat", "master.dat")):
        archive = _value(cfg, "system", key, default)
        if archive and not (root / archive).is_file():
            notes.append("required Fallout 2 archive is missing from the release root: %s "
                         "(fallout2.cfg [system] %s); copy it from a local game installation "
                         "or provide the correct runtime layer in the profile" % (archive, key))

    # Extra patch/resource settings can insert layers at loader-specific points.
    # Do not silently flatten these into a guessed order.
    extra_sections = ("extrapatches", "main")
    extras = []
    for section in extra_sections:
        name = next((item for item in sfall_ini.sections() if item.lower() == section), None)
        if name:
            extras.extend(k for k in sfall_ini[name] if k.lower().startswith("patchfile"))
    if extras:
        notes.append("configured ExtraPatches entries need an explicit source-verified layer order")
    if engine == "sfall" and not (root / "sfall.dat").exists() and not list(root.glob("sfall_??.dat")):
        notes.append("sfall.dat and localized sfall_??.dat resources are unavailable")
    return layers, notes


def derive_release_root(mod_dir, engine):
    """Derive only the common project layout: project/mods/<name> with active load list."""
    if not mod_dir:
        return None
    mod = Path(mod_dir).resolve()
    if len(mod.parents) < 2:
        return None
    root = mod.parents[1]
    executable = "fallout2-ce.exe" if engine == "ce" else "fallout2.exe"
    order = root / "mods" / "mods_order.txt"
    if not (root / executable).is_file() or not order.is_file():
        return None
    expected = mod.name.lower()
    entries = [line.split(";", 1)[0].split("#", 1)[0].strip().lower() for line in order.read_text(errors="replace").splitlines()]
    if expected not in entries:
        return None
    return root


def discover_comparison_layers(profile):
    """Return existing legacy-install files for presence checks only.

    This set has no inferred runtime precedence and must never be merged into
    discover_layers() or used to clear a selected-release finding.
    """
    if not profile.get("game_dir"):
        return [], ["original game comparison folder is not configured"]
    root = Path(profile["game_dir"])
    if not root.is_dir():
        return [], ["original game comparison folder is unavailable"]
    layers = []
    loose = root / "data"
    if loose.is_dir():
        layers.append({"kind": "directory", "path": str(loose.resolve()),
                       "label": "comparison:data", "source": "original installation presence check",
                       "declared": False})
    for name in ("patch000.dat", "ce.dat", "sfall.dat", "f2_res.dat", "critter.dat", "master.dat"):
        path = root / name
        if path.is_file():
            layers.append({"kind": "dat2", "path": str(path.resolve()),
                           "label": "comparison:" + name,
                           "source": "original installation presence check; no runtime order inferred",
                           "declared": False})
    if not layers:
        return [], ["no readable legacy resource folders or archives were found"]
    return layers, []
