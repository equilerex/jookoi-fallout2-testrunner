"""Deterministic dependency graph records for the full-mod validator."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path


STATUS_RANK = {"ok": 0, "not-checked": 1, "warning": 2, "error": 3}


def _stable(prefix, value):
    digest = hashlib.sha256(value.encode("utf-8")).hexdigest()[:14]
    return "%s:%s" % (prefix, digest)


class GraphBuilder:
    def __init__(self, engine):
        self.engine = engine
        self.nodes = {}
        self.edges = {}
        self.script_ids = {}
        self.message_nodes = {}
        self.message_cache = {}
        self.script_list_id = "resource:scripts/scripts.lst"

    def node(self, kind, key, label, status="ok", **properties):
        identity = "%s:%s" % (kind, str(key).lower())
        current = self.nodes.get(identity)
        if current is None:
            current = {"id": identity, "kind": kind, "label": label, "status": status,
                       "target": self.engine, "properties": {}, "findings": [], "isolated": True}
            self.nodes[identity] = current
        elif STATUS_RANK.get(status, 0) > STATUS_RANK.get(current["status"], 0):
            current["status"] = status
        current["properties"].update({k: v for k, v in properties.items() if v is not None})
        return identity

    def edge(self, relation, source, target, evidence=None, **properties):
        key = (relation, source, target)
        current = self.edges.get(key)
        if current is None:
            identity = _stable("edge", "\0".join(key))
            current = {"id": identity, "relation": relation, "from": source, "to": target,
                       "target": self.engine, "evidence": [], "properties": {}}
            self.edges[key] = current
        if evidence and evidence not in current["evidence"]:
            current["properties"]["evidence_count"] = current["properties"].get("evidence_count", 0) + 1
            if len(current["evidence"]) < 2:
                current["evidence"].append(evidence)
        for key, value in properties.items():
            if value is None:
                continue
            if key == "message_ids":
                ids = current["properties"].setdefault("message_ids", [])
                for message_id in value:
                    if message_id not in ids and len(ids) < 100:
                        ids.append(message_id)
                current["properties"]["message_ids_truncated"] = current["properties"].get("message_ids_truncated", False) or len(value) > len(ids)
            else:
                current["properties"][key] = value
        return current["id"]

    def list_entries(self, entries, compiled_bases):
        self.node("resource", "scripts/scripts.lst", "scripts/scripts.lst",
                  "ok" if entries is not None else "not-checked",
                  purpose="Effective script registration list")
        if entries is None:
            return
        for entry in entries:
            base = entry["base"].strip()
            if not base:
                continue
            script_id = self.node("script", base, base,
                                  "ok" if base.lower() in compiled_bases else "warning",
                                  compiled=base.lower() in compiled_bases,
                                  scripts_lst_index=entry["index"],
                                  local_vars=entry["local_vars"],
                                  list_line=entry["raw"])
            self.script_ids[base.lower()] = script_id
            self.edge("registers", self.script_list_id, script_id,
                      {"resource": "scripts/scripts.lst", "line_index": entry["index"], "line": entry["raw"]})

    def script(self, base, compiled=True):
        normalized = base.lower()
        identity = self.script_ids.get(normalized)
        if identity is None:
            identity = self.node("script", base, base, compiled=compiled)
            self.script_ids[normalized] = identity
        else:
            self.nodes[identity]["properties"]["compiled"] = compiled
        return identity

    def api(self, script_id, row, evidence, status, details=""):
        name = row.get("name") or "unknown API"
        api_kind = row.get("kind", "API")
        api_id = self.node("api", name, name, status, api_kind=api_kind,
                           arguments=row.get("args"), returns=row.get("returns"),
                           engine_support=details, source=row.get("source"))
        self.edge("calls", script_id, api_id, evidence)

    def hook(self, script_id, number, row, evidence):
        label = row.get("name", "hook %s" % number) if row else "hook %s" % number
        status, details = ("ok", "")
        if row:
            support = row.get("%s" % self.engine, "")
            if support in ("no", "stub"):
                status = "error"
            elif support in ("partial", ""):
                status = "warning"
            details = support
        else:
            status, details = "error", "not present in API index"
        hook_id = self.node("hook", number, label, status, hook_number=number,
                            engine_support=details, source=row.get("source") if row else None)
        self.edge("registers hook", script_id, hook_id, evidence)

    def message(self, script_id, ref, entries, resolver, language, file_context, comparison=None):
        list_id = ref["list"]
        if entries is None or list_id < 1 or list_id > len(entries):
            list_node = self.node("message-list", list_id, "message list %s" % list_id, "error",
                                  message_list=list_id, resolution="not present in effective scripts.lst")
            self.edge("uses list", script_id, list_node, file_context)
            return
        base = entries[list_id - 1]["base"].strip()
        cache_key = (language.lower(), base.lower())
        cached = self.message_cache.get(cache_key)
        if cached is None:
            path = "text/%s/dialog/%s.msg" % (language, base)
            result = resolver.resolve(path)
            used_language = language
            if result.status == "absent" and language.lower() != "english":
                used_language = "english"
                path = "text/english/dialog/%s.msg" % base
                result = resolver.resolve(path)
            ids = set()
            if result.status == "found":
                from f2checks import parse_msg
                ids = {entry.id for entry in parse_msg(result.content)[0]}
            cached = (path, result, used_language, ids)
            self.message_cache[cache_key] = cached
        path, result, used_language, ids = cached
        file_status = "error" if result.status == "absent" else "not-checked" if result.status == "unresolved" else "ok"
        file_id = self.node("message-file", path, path, file_status,
                            winner=result.winner.get("layer") if result.winner else None,
                            resolution=result.status, selected_language=used_language,
                            comparison=comparison.get("status") if comparison else None)
        self.message_nodes[(list_id, base.lower())] = file_id
        evidence = {**file_context, "message_list": list_id, "message_id": ref["id"]}
        file_node = self.nodes[file_id]
        refs = file_node["properties"].setdefault("referenced_id_samples", [])
        if ref["id"] not in refs and len(refs) < 100:
            refs.append(ref["id"])
        file_node["properties"]["reference_count"] = file_node["properties"].get("reference_count", 0) + 1
        self.edge("uses message file", script_id, file_id, evidence,
                  message_ids=[ref["id"]], message_list=list_id)
        if result.status != "found":
            return
        id_key = "%s#%s" % (path.lower(), ref["id"])
        has_id = ref["id"] in ids
        if has_id:
            return
        id_status = "error"
        id_node = self.node("message-id", id_key, "%s #%s" % (base, ref["id"]), id_status,
                            message_file=path, message_id=ref["id"], present=False,
                            winner=result.winner.get("layer") if result.winner else None)
        self.edge("missing ID", file_id, id_node, {"message_id": ref["id"], "expected": True})
        self.edge("references", script_id, id_node, evidence)

    def findings(self, findings):
        for finding in findings:
            severity = finding.get("severity")
            status = "error" if severity == "error" else "warning" if severity == "warning" else "not-checked"
            file = finding.get("file", "")
            for file_part in str(file).split(","):
                file_part = file_part.strip()
                if file_part.lower().endswith(".int"):
                    base = file_part.replace("\\", "/").rsplit("/", 1)[-1][:-4]
                    identity = self.script_ids.get(base.lower())
                    if identity:
                        self._attach(identity, finding, status)
                elif file_part.lower().startswith("text/") and file_part.lower().endswith(".msg"):
                    for node in self.nodes.values():
                        if node["kind"] == "message-file" and node["label"].lower() == file_part.lower():
                            self._attach(node["id"], finding, status)
            resource = finding.get("resource") or finding.get("msg_file")
            if resource:
                normalized = str(resource).replace("\\", "/").lower()
                candidates = [node for node in self.nodes.values()
                              if node["kind"] == "message-file" and
                              (normalized in node["id"] or node["label"].lower().endswith(normalized))]
                for node in candidates:
                    self._attach(node["id"], finding, status)
            if finding.get("message_id") is not None:
                msg_name = str(finding.get("msg_file") or "").lower()
                for node in self.nodes.values():
                    if node["kind"] != "message-id":
                        continue
                    props = node["properties"]
                    if props.get("message_id") == finding["message_id"] and str(props.get("message_file", "")).lower().endswith(msg_name):
                        self._attach(node["id"], finding, status)
            if finding.get("hook") is not None:
                identity = "hook:%s" % str(finding["hook"]).lower()
                self._attach(identity, finding, status)
            if not file and not resource:
                coverage_id = self.node("coverage", finding.get("check", "general"),
                                        finding.get("check", "general"), status,
                                        detail=finding.get("message"))
                self._attach(coverage_id, finding, status)

    def _attach(self, identity, finding, status):
        node = self.nodes.get(identity)
        if not node:
            return
        if STATUS_RANK.get(status, 0) > STATUS_RANK.get(node["status"], 0):
            node["status"] = status
        record = {k: finding[k] for k in ("check", "severity", "message", "file", "procedure", "line", "offset", "message_id") if k in finding}
        if record not in node["findings"]:
            node["findings"].append(record)

    def finish(self, coverage):
        degree = {identity: 0 for identity in self.nodes}
        for edge in self.edges.values():
            degree[edge["from"]] = degree.get(edge["from"], 0) + 1
            degree[edge["to"]] = degree.get(edge["to"], 0) + 1
        for identity, node in self.nodes.items():
            node["isolated"] = degree.get(identity, 0) == 0
        for item in coverage:
            status = "ok" if item["status"] in ("complete", "available", "scoped to subject mod") else "warning" if item["status"] in ("partial", "incomplete") else "not-checked"
            node_id = self.node("coverage", item["domain"], item["domain"], status, detail=item.get("detail"))
            self.nodes[node_id]["isolated"] = True
        # These domains are intentionally visible until the live-record phases add edges.
        for key, label in (("map-prototype-links", "Map and prototype links"),
                           ("quest-variable-links", "Quest, GVAR and world-map links")):
            self.node("coverage", key, label, "not-checked",
                      detail="Not part of the current script/message dependency slice.")
        nodes = sorted(self.nodes.values(), key=lambda n: n["id"])
        edges = sorted(self.edges.values(), key=lambda e: e["id"])
        return {"schema": 1, "engine": self.engine, "nodes": nodes, "edges": edges,
                "counts": {"nodes": len(nodes), "edges": len(edges),
                           "isolated_nodes": sum(1 for n in nodes if n["isolated"]),
                           "problem_nodes": sum(1 for n in nodes if n["status"] in ("error", "warning", "not-checked"))},
                "coverage": coverage}


def merge_graphs(graphs):
    """Merge per-target graphs for a dual-engine view without merging identities."""
    if len(graphs) == 1:
        return graphs[0]
    nodes, edges, coverage = [], [], []
    for graph in graphs:
        target = graph["engine"]
        prefix = target + "|"
        for node in graph["nodes"]:
            item = dict(node)
            item["id"] = prefix + item["id"]
            item["target"] = target
            nodes.append(item)
        for edge in graph["edges"]:
            item = dict(edge)
            item["id"] = prefix + item["id"]
            item["from"] = prefix + item["from"]
            item["to"] = prefix + item["to"]
            item["target"] = target
            edges.append(item)
        coverage.extend({"target": target, **item} for item in graph["coverage"])
    nodes.sort(key=lambda n: n["id"])
    edges.sort(key=lambda e: e["id"])
    return {"schema": 1, "engine": "dual", "nodes": nodes, "edges": edges,
            "counts": {"nodes": len(nodes), "edges": len(edges),
                       "isolated_nodes": sum(1 for n in nodes if n["isolated"]),
                       "problem_nodes": sum(1 for n in nodes if n["status"] in ("error", "warning", "not-checked"))},
            "coverage": coverage}
