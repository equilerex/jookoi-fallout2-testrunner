"""Read-only Fallout resource layers and DAT2 archive access."""
from __future__ import annotations

import struct
import zlib
from dataclasses import dataclass, field
from pathlib import Path


class ResourceError(Exception):
    pass


class DatArchive:
    """Indexed DAT2 reader. The archive is opened once and never modified."""

    def __init__(self, path):
        self.path = Path(path)
        self.fh = self.path.open("rb")
        try:
            self.fh.seek(0, 2)
            size = self.fh.tell()
            if size < 16:
                raise ResourceError("too small for a DAT2 archive")
            self.fh.seek(size - 8)
            tail = self.fh.read(8)
            if len(tail) != 8:
                raise ResourceError("truncated DAT2 footer")
            tree_size, data_size = struct.unpack("<II", tail)
            if data_size != size or tree_size < 4 or tree_size > size - 8:
                raise ResourceError("invalid DAT2 size fields")
            dir_start = size - 8 - tree_size
            self.fh.seek(dir_start)
            count_raw = self.fh.read(4)
            if len(count_raw) != 4:
                raise ResourceError("truncated DAT2 directory")
            count = struct.unpack("<I", count_raw)[0]
            blob = self.fh.read(tree_size - 4)
            if count > len(blob) // 17 + 1:
                raise ResourceError("implausible DAT2 entry count")
            self.entries = {}
            pos = 0
            data_limit = dir_start
            for _ in range(count):
                if pos + 4 > len(blob):
                    raise ResourceError("truncated DAT2 entry name length")
                n = struct.unpack_from("<I", blob, pos)[0]
                pos += 4
                if n == 0 or n > len(blob) - pos or pos + n + 13 > len(blob):
                    raise ResourceError("invalid DAT2 entry name length")
                name = blob[pos:pos + n].decode("latin-1").replace("\\", "/")
                pos += n
                comp, real, packed, off = struct.unpack_from("<BIII", blob, pos)
                pos += 13
                if comp not in (0, 1) or off > data_limit or packed > data_limit - off:
                    raise ResourceError("invalid DAT2 entry bounds or compression flag")
                if not name or name.startswith("/") or ".." in name.split("/"):
                    raise ResourceError("unsafe DAT2 member name")
                self.entries[name.lower()] = (name, comp, real, packed, off)
        except Exception:
            self.fh.close()
            raise

    def names(self):
        return [v[0] for v in self.entries.values()]

    def has(self, name):
        return normalize_resource_path(name).lower() in self.entries

    def read(self, name):
        key = normalize_resource_path(name).lower()
        if key not in self.entries:
            raise KeyError(name)
        _name, comp, real, packed, off = self.entries[key]
        self.fh.seek(off)
        raw = self.fh.read(packed)
        if len(raw) != packed:
            raise ResourceError("truncated DAT2 member data")
        try:
            data = zlib.decompress(raw) if comp else raw
        except zlib.error as exc:
            raise ResourceError("invalid compressed DAT2 member") from exc
        if len(data) != real:
            raise ResourceError("DAT2 member size does not match directory")
        return data

    def close(self):
        if not self.fh.closed:
            self.fh.close()

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        self.close()


def normalize_resource_path(name):
    value = str(name).replace("\\", "/").strip("/")
    parts = value.split("/")
    if not value or any(part in ("", ".", "..") for part in parts):
        raise ResourceError("resource path must be relative and cannot contain dot segments")
    return "/".join(parts)


@dataclass
class Layer:
    kind: str
    path: Path
    label: str
    source: str = "profile"
    declared: bool = True
    archive: DatArchive | None = None
    problem: str | None = None

    @classmethod
    def from_spec(cls, spec, index):
        kind = spec.get("kind")
        if kind not in ("directory", "dat2"):
            raise ResourceError("layer %d kind must be directory or dat2" % index)
        path = Path(spec["path"]).expanduser()
        label = spec.get("label") or "%s:%s" % (kind, path.name)
        layer = cls(kind, path, label, spec.get("source", "profile"), bool(spec.get("declared", True)))
        if kind == "dat2":
            try:
                layer.archive = DatArchive(path)
            except (OSError, ResourceError) as exc:
                layer.problem = str(exc)
        elif not path.is_dir():
            layer.problem = "directory layer is unavailable"
        return layer

    def close(self):
        if self.archive:
            self.archive.close()


@dataclass
class Resolution:
    status: str
    resource: str
    content: bytes | None = None
    winner: dict | None = None
    shadowed: list = field(default_factory=list)
    uncertainties: list = field(default_factory=list)
    reason: str | None = None

    def as_dict(self, include_content=False):
        out = {"status": self.status, "resource": self.resource, "winner": self.winner,
               "shadowed": self.shadowed, "uncertainties": self.uncertainties}
        if self.reason:
            out["reason"] = self.reason
        if include_content and self.content is not None:
            out["content_bytes"] = len(self.content)
        return out


class ResourceResolver:
    """Resolve one logical path across layers ordered highest priority first."""

    def __init__(self, layers):
        self.layers = [Layer.from_spec(x, i) if isinstance(x, dict) else x for i, x in enumerate(layers)]

    def close(self):
        for layer in self.layers:
            layer.close()

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        self.close()

    @staticmethod
    def _directory_path(root: Path, resource: str):
        current = root
        for part in resource.split("/"):
            try:
                entries = [p for p in current.iterdir() if p.name.lower() == part.lower()]
            except OSError as exc:
                return "unresolved", None, str(exc)
            if len(entries) > 1:
                return "unresolved", None, "ambiguous case-insensitive path component %r" % part
            if not entries:
                return "absent", None, None
            current = entries[0]
        return "found", current, None

    @classmethod
    def _directory_hit(cls, root: Path, resource: str):
        status, current, problem = cls._directory_path(root, resource)
        if status != "found":
            return status, None, problem
        if current.is_file():
            try:
                return "found", current.read_bytes(), None
            except OSError as exc:
                return "unresolved", None, str(exc)
        return "absent", None, None

    def iter_resources(self, prefix="", suffix=None):
        """List candidate paths from layers and resolve each through normal precedence."""
        normalized_prefix = normalize_resource_path(prefix).lower() if prefix else ""
        suffix = suffix.lower() if suffix else None
        names, problems = {}, []
        for layer in self.layers:
            if layer.problem:
                problems.append({"layer": layer.label, "reason": layer.problem,
                                 "coverage": "resource enumeration incomplete"})
                continue
            if layer.kind == "dat2":
                candidates = layer.archive.names()
            else:
                status, folder, issue = self._directory_path(layer.path, normalized_prefix) if normalized_prefix else ("found", layer.path, None)
                if status == "unresolved":
                    problems.append({"layer": layer.label, "reason": issue,
                                     "coverage": "resource enumeration incomplete"})
                    continue
                if status == "absent" or not folder.is_dir():
                    continue
                try:
                    candidates = [p.relative_to(layer.path).as_posix() for p in folder.rglob("*") if p.is_file()]
                except OSError as exc:
                    problems.append({"layer": layer.label, "reason": str(exc),
                                     "coverage": "resource enumeration incomplete"})
                    continue
            for name in candidates:
                key = name.replace("\\", "/")
                low = key.lower()
                prefix_ok = (not normalized_prefix) or (low == normalized_prefix) or low.startswith(normalized_prefix + "/")
                if prefix_ok and (suffix is None or low.endswith(suffix)):
                    names.setdefault(low, key)
        results = [self.resolve(name) for name in sorted(names.values(), key=str.lower)]
        return results, problems

    def resolve(self, name):
        resource = normalize_resource_path(name)
        winner = None
        content = None
        shadowed = []
        uncertainties = []
        prior_uncertain = []
        for layer in self.layers:
            if layer.problem:
                issue = {"layer": layer.label, "reason": layer.problem}
                uncertainties.append(issue)
                if winner is None:
                    prior_uncertain.append(issue)
                continue
            if layer.kind == "dat2":
                try:
                    found = layer.archive.has(resource)
                    data = layer.archive.read(resource) if found else None
                except (OSError, ResourceError, KeyError) as exc:
                    issue = {"layer": layer.label, "reason": str(exc)}
                    uncertainties.append(issue)
                    if winner is None:
                        prior_uncertain.append(issue)
                    continue
                path_key = resource.lower()
            else:
                status, data, problem = self._directory_hit(layer.path, resource)
                if status == "unresolved":
                    issue = {"layer": layer.label, "reason": problem}
                    uncertainties.append(issue)
                    if winner is None:
                        prior_uncertain.append(issue)
                    continue
                found = status == "found"
                path_key = resource
            if not found:
                continue
            entry = {"layer": layer.label, "kind": layer.kind, "path": path_key,
                     "source": layer.source, "declared": layer.declared}
            if winner is None:
                winner, content = entry, data
            else:
                shadowed.append(entry)
        if prior_uncertain:
            return Resolution("unresolved", resource, content, winner, shadowed, uncertainties,
                              "a higher-priority layer could change the winning resource")
        if winner:
            return Resolution("found", resource, content, winner, shadowed, uncertainties)
        if uncertainties:
            return Resolution("unresolved", resource, uncertainties=uncertainties,
                              reason="one or more candidate layers could not be checked")
        return Resolution("absent", resource)
