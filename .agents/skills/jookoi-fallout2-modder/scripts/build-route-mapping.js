#!/usr/bin/env node
/* Build the viewer's derived route mapping from a dependency graph JSON snapshot. */
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const MAPPING_SCHEMA = 2;
const FANOUT_SHARE = 0.10;

function buildRouteMapping(graph, graphHash) {
  const cells = {}, cellByNode = new Map(), cellByLabel = new Map();
  let scriptCount = 0;
  for (const node of graph.nodes) {
    if (node.kind === "script") scriptCount++;
    if (node.kind !== "variable" || typeof node.props?.number !== "number") continue;
    const cellId = `global:${node.props.number}`;
    const cell = { cellId, nodeId: node.id, label: node.label, number: node.props.number, surfaces: [], class: "ungrouped", writerScripts: 0, readerScripts: 0 };
    cells[cellId] = cell;
    cellByNode.set(node.id, cell);
    cellByLabel.set(String(node.label), cell);
  }

  const writers = new Map(), readers = new Map(), writeStats = new Map(), procedureWrites = new Map();
  const add = (map, key, value) => {
    let set = map.get(key);
    if (!set) map.set(key, set = new Set());
    set.add(value);
  };
  for (const edge of graph.edges) {
    if (edge.relation === "tracked by") {
      const cell = cellByNode.get(edge.to);
      if (cell) (cell.quests ??= []).push(edge.from);
      continue;
    }
    if (edge.relation !== "sets" && edge.relation !== "reads") continue;
    const cell = cellByNode.get(edge.to);
    if (!cell) continue;
    if (edge.relation === "reads") { add(readers, cell.cellId, edge.from); continue; }
    add(writers, cell.cellId, edge.from);
    let stats = writeStats.get(cell.cellId);
    if (!stats) writeStats.set(cell.cellId, stats = { cellId: cell.cellId, zeroWrites: 0, oneWrites: 0, computedWrites: 0, otherLiteralWrites: 0, unknownWrites: 0 });
    const evidence = edge.evidence ?? [];
    for (const write of evidence) {
      if (write.value === 0 || write.value === "0") stats.zeroWrites++;
      else if (write.value === 1 || write.value === "1") stats.oneWrites++;
      else if (write.value === "computed") stats.computedWrites++;
      else if (write.value !== null && write.value !== "" && Number.isFinite(Number(write.value))) stats.otherLiteralWrites++;
      else stats.unknownWrites++;
      if (write.procedure) add(procedureWrites, `${edge.from}/${write.procedure}`, cell.cellId);
      else stats.unknownWrites++;
    }
    stats.unknownWrites += Math.max(0, (edge.count ?? evidence.length) - evidence.length);
  }

  const token = /global_var\(\s*([A-Za-z0-9_]+)|\bglobal:(\d+)\b|\b(GVAR_\w+)/g;
  const surfaces = new Map();
  for (const node of graph.nodes) {
    if (node.kind !== "script" || !node.props) continue;
    for (const match of JSON.stringify(node.props).matchAll(token)) {
      const [, inside, numbered, label] = match;
      const name = inside ?? numbered ?? label;
      const cell = /^\d+$/.test(name) ? cells[`global:${name}`] : cellByLabel.get(name);
      if (cell) add(surfaces, cell.cellId, inside ? `global_var(${inside})` : numbered ? `global:${numbered}` : label);
    }
  }
  for (const cell of Object.values(cells)) {
    cell.writerScripts = writers.get(cell.cellId)?.size ?? 0;
    cell.readerScripts = readers.get(cell.cellId)?.size ?? 0;
    cell.surfaces = [...(surfaces.get(cell.cellId) ?? [])].sort();
  }

  const booleanProcedureSets = new Map();
  for (const [procedure, written] of procedureWrites) for (const cellId of written) {
    const stats = writeStats.get(cellId);
    if (!stats || stats.zeroWrites + stats.oneWrites === 0 || stats.computedWrites || stats.otherLiteralWrites || stats.unknownWrites) continue;
    let procedures = booleanProcedureSets.get(cellId);
    if (!procedures) booleanProcedureSets.set(cellId, procedures = new Set());
    procedures.add(procedure);
  }
  const identicalWriterSets = new Map();
  for (const [cellId, procedures] of booleanProcedureSets) {
    if (procedures.size < 2) continue;
    const signature = [...procedures].sort().join("\n");
    let members = identicalWriterSets.get(signature);
    if (!members) identicalWriterSets.set(signature, members = []);
    members.push(cellId);
  }
  const groups = [];
  const candidates = [...identicalWriterSets].filter(([, members]) => members.length >= 2)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  for (const [signature, members] of candidates) {
    if (!members.every((cellId) => !cells[cellId].quests && cells[cellId].groupIndex === undefined)) continue;
    for (const cellId of members) cells[cellId].groupIndex = groups.length;
    groups.push({ exactProcedures: signature.split("\n").length, members: members.sort().map((cellId) => writeStats.get(cellId)) });
  }
  const fanoutCutoff = Math.floor(FANOUT_SHARE * scriptCount);
  for (const cell of Object.values(cells)) {
    const wide = fanoutCutoff > 0 && (cell.writerScripts >= fanoutCutoff || cell.readerScripts >= fanoutCutoff);
    if (cell.quests) { cell.class = "quest-variable"; if (wide) cell.wide = true; }
    else if (cell.groupIndex !== undefined) cell.class = "boolean-group-member";
    else if (wide) cell.class = "shared-meter";
  }
  const questWrites = {};
  for (const [procedure, written] of procedureWrites) {
    const questCells = [...written].filter((cellId) => cells[cellId].quests).sort();
    if (questCells.length) questWrites[procedure] = questCells;
  }
  return { mappingSchema: MAPPING_SCHEMA, graphHash, scriptCount, fanoutCutoff, cells, groups, questWrites };
}

function main(args) {
  const input = args[0];
  const outDirAt = args.indexOf("--out-dir");
  const outDir = outDirAt >= 0 ? args[outDirAt + 1] : undefined;
  if (!input || !outDir || !args[outDirAt + 1]) throw new Error("usage: node build-route-mapping.js <graph.json> --out-dir <work-dir>");
  const graph = JSON.parse(fs.readFileSync(path.resolve(input), "utf8"));
  const graphHash = crypto.createHash("sha256").update(JSON.stringify(graph)).digest("hex").slice(0, 16);
  const mapping = buildRouteMapping(graph, graphHash);
  const directory = path.resolve(outDir);
  fs.mkdirSync(directory, { recursive: true });
  const output = path.join(directory, `route-mapping-${graphHash}-${MAPPING_SCHEMA}.json`);
  const temporary = `${output}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(mapping, null, 2)}\n`);
  fs.renameSync(temporary, output);
  console.log(output);
}

if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { buildRouteMapping };
