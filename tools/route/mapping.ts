// Derived variable mapping: identity and classes over an unchanged graph snapshot.
// Rules: docs/system-lifecycle.md, "Variable classes".

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Bump on any classifier change so an old file for the same graph is not reused. */
export const MAPPING_SCHEMA = 2;

const FANOUT_SHARE = 0.10;

export type CellClass = 'quest-variable' | 'boolean-group-member' | 'shared-meter' | 'high-fanout-unclassified' | 'ungrouped';

export interface MappedCell {
  cellId: string;
  nodeId: string;
  label: string;
  number: number;
  surfaces: string[];
  class: CellClass;
  writerScripts: number;
  readerScripts: number;
  /** Quest variable that also crosses the fan-out cutoff. It is still followed. */
  wide?: boolean;
  /** Quest node ids that track this variable. */
  quests?: string[];
  groupIndex?: number;
}

export interface GroupMember {
  cellId: string;
  zeroWrites: number;
  oneWrites: number;
  computedWrites: number;
  otherLiteralWrites: number;
  unknownWrites: number;
}

export interface RouteMapping {
  mappingSchema: number;
  graphHash: string;
  scriptCount: number;
  fanoutCutoff: number;
  cells: Record<string, MappedCell>;
  groups: Array<{ exactProcedures: number; members: GroupMember[] }>;
  /** "<script node id>/<procedure>" -> quest-variable cells that procedure writes. */
  questWrites: Record<string, string[]>;
}

export function isScratchFact(factKey: string): boolean {
  return factKey.startsWith('script:') || factKey.startsWith('frame:');
}

export function buildRouteMapping(graph: { nodes: any[]; edges: any[] }, graphHash: string): RouteMapping {
  const cells: Record<string, MappedCell> = {};
  const cellByNode = new Map<string, MappedCell>();
  const cellByLabel = new Map<string, MappedCell>();
  let scriptCount = 0;
  for (const node of graph.nodes) {
    if (node.kind === 'script') scriptCount++;
    if (node.kind !== 'variable' || typeof node.props?.number !== 'number') continue;
    const cellId = `global:${node.props.number}`;
    const cell: MappedCell = {
      cellId, nodeId: node.id, label: node.label, number: node.props.number,
      surfaces: [], class: 'ungrouped', writerScripts: 0, readerScripts: 0,
    };
    cells[cellId] = cell;
    cellByNode.set(node.id, cell);
    cellByLabel.set(String(node.label), cell);
  }

  const writers = new Map<string, Set<string>>();
  const readers = new Map<string, Set<string>>();
  const writeStats = new Map<string, GroupMember>();
  const procedureWrites = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, key: string, value: string) => {
    let set = map.get(key);
    if (!set) map.set(key, set = new Set());
    set.add(value);
  };

  for (const edge of graph.edges) {
    if (edge.relation === 'tracked by') {
      const cell = cellByNode.get(edge.to);
      if (cell) (cell.quests ??= []).push(edge.from);
      continue;
    }
    if (edge.relation !== 'sets' && edge.relation !== 'reads') continue;
    const cell = cellByNode.get(edge.to);
    if (!cell) continue;
    if (edge.relation === 'reads') {
      add(readers, cell.cellId, edge.from);
      continue;
    }
    add(writers, cell.cellId, edge.from);
    let stats = writeStats.get(cell.cellId);
    if (!stats) {
      writeStats.set(cell.cellId, stats = { cellId: cell.cellId, zeroWrites: 0, oneWrites: 0, computedWrites: 0, otherLiteralWrites: 0, unknownWrites: 0 });
    }
    const evidence: any[] = edge.evidence ?? [];
    for (const write of evidence) {
      if (write.value === 0 || write.value === '0') stats.zeroWrites++;
      else if (write.value === 1 || write.value === '1') stats.oneWrites++;
      else if (write.value === 'computed') stats.computedWrites++;
      else if (write.value !== null && write.value !== '' && Number.isFinite(Number(write.value))) stats.otherLiteralWrites++;
      else stats.unknownWrites++;
      if (write.procedure) add(procedureWrites, `${edge.from}/${write.procedure}`, cell.cellId);
      else stats.unknownWrites++;
    }
    stats.unknownWrites += Math.max(0, (edge.count ?? evidence.length) - evidence.length);
  }

  // Surface forms as scripts spell them. The snapshot keeps its own text.
  const token = /global_var\(\s*([A-Za-z0-9_]+)|\bglobal:(\d+)\b|\b(GVAR_\w+)/g;
  const surfaces = new Map<string, Set<string>>();
  for (const node of graph.nodes) {
    if (node.kind !== 'script' || !node.props) continue;
    for (const match of JSON.stringify(node.props).matchAll(token)) {
      const [, inside, numbered, label] = match;
      const name = inside ?? numbered ?? label;
      const cell = /^\d+$/.test(name) ? cells[`global:${name}`] : cellByLabel.get(name);
      if (!cell) continue;
      add(surfaces, cell.cellId, inside ? `global_var(${inside})` : numbered ? `global:${numbered}` : label);
    }
  }

  for (const cell of Object.values(cells)) {
    cell.writerScripts = writers.get(cell.cellId)?.size ?? 0;
    cell.readerScripts = readers.get(cell.cellId)?.size ?? 0;
    cell.surfaces = [...(surfaces.get(cell.cellId) ?? [])].sort();
  }

  // Boolean bundles are cells with identical complete writer-procedure sets. This
  // detects flags always maintained together while keeping partial co-writes separate.
  // Non-boolean side effects (notably computed reputation) do not affect the comparison.
  const booleanProcedureSets = new Map<string, Set<string>>();
  for (const [procedure, written] of procedureWrites) {
    for (const cellId of written) {
      const stats = writeStats.get(cellId);
      if (!stats || stats.zeroWrites + stats.oneWrites === 0
        || stats.computedWrites || stats.otherLiteralWrites || stats.unknownWrites) continue;
      let procedures = booleanProcedureSets.get(cellId);
      if (!procedures) booleanProcedureSets.set(cellId, procedures = new Set());
      procedures.add(procedure);
    }
  }
  const identicalWriterSets = new Map<string, string[]>();
  for (const [cellId, procedures] of booleanProcedureSets) {
    if (procedures.size < 2) continue; // One shared initializer is not a group.
    const signature = [...procedures].sort().join('\n');
    let members = identicalWriterSets.get(signature);
    if (!members) identicalWriterSets.set(signature, members = []);
    members.push(cellId);
  }
  const groups: RouteMapping['groups'] = [];
  const candidates = [...identicalWriterSets].filter(([, members]) => members.length >= 2)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  for (const [signature, members] of candidates) {
    const qualifies = members.every((cellId) => !cells[cellId].quests && cells[cellId].groupIndex === undefined);
    if (!qualifies) continue;
    for (const cellId of members) cells[cellId].groupIndex = groups.length;
    groups.push({ exactProcedures: signature.split('\n').length, members: members.sort().map((cellId) => writeStats.get(cellId)!) });
  }

  const fanoutCutoff = Math.floor(FANOUT_SHARE * scriptCount);
  for (const cell of Object.values(cells)) {
    const wide = fanoutCutoff > 0 && (cell.writerScripts >= fanoutCutoff || cell.readerScripts >= fanoutCutoff);
    if (cell.quests) {
      cell.class = 'quest-variable';
      if (wide) cell.wide = true;
    } else if (cell.groupIndex !== undefined) cell.class = 'boolean-group-member';
    else if (wide) cell.class = 'shared-meter';
  }

  const questWrites: Record<string, string[]> = {};
  for (const [procedure, written] of procedureWrites) {
    const questCells = [...written].filter((cellId) => cells[cellId].quests).sort();
    if (questCells.length) questWrites[procedure] = questCells;
  }

  return { mappingSchema: MAPPING_SCHEMA, graphHash, scriptCount, fanoutCutoff, cells, groups, questWrites };
}

/** Whether the backward slice keeps a guard fact on its action without searching for its writers. */
export function stopsSlice(mapping: RouteMapping, factKey: string, writerScripts: number): boolean {
  if (isScratchFact(factKey)) return true;
  const cell = mapping.cells[factKey];
  if (cell?.class === 'quest-variable') return false;
  if (cell && cell.class !== 'ungrouped') return true;
  // Facts with no variable node: fan-out comes from the producers in the route index.
  return mapping.fanoutCutoff > 0 && writerScripts >= mapping.fanoutCutoff;
}

export function mappingPath(cacheDir: string, graphHash: string): string {
  return path.join(cacheDir, `route-mapping-${graphHash}-${MAPPING_SCHEMA}.json`);
}

function readMapping(filePath: string, graphHash: string): RouteMapping | undefined {
  try {
    const mapping = JSON.parse(fs.readFileSync(filePath, 'utf8')) as RouteMapping;
    return mapping.graphHash === graphHash && mapping.mappingSchema === MAPPING_SCHEMA ? mapping : undefined;
  } catch {
    return undefined;
  }
}

export function writeRouteMapping(cacheDir: string, graph: { nodes: any[]; edges: any[] }, graphHash: string): RouteMapping {
  const filePath = mappingPath(cacheDir, graphHash);
  const existing = readMapping(filePath, graphHash);
  if (existing) return existing;
  const mapping = buildRouteMapping(graph, graphHash);
  fs.writeFileSync(`${filePath}.${process.pid}.tmp`, `${JSON.stringify(mapping)}\n`);
  fs.renameSync(`${filePath}.${process.pid}.tmp`, filePath);
  return mapping;
}

const DEFAULT_CACHE_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '_runs', 'f2-graph-cache');

/**
 * Mapping for an already built route index. Reads the derived file, or builds it from the
 * snapshot the index names. Returns undefined when that snapshot is gone or has changed.
 */
export function loadRouteMapping(source: { graphPath: string; graphHash: string }, cacheRoot = DEFAULT_CACHE_ROOT): RouteMapping | undefined {
  let graphFile = source.graphPath;
  const label = /^profile:([^:]+):([0-9a-f]+)$/.exec(source.graphPath);
  if (label) {
    if (!fs.existsSync(cacheRoot)) return undefined;
    const found = fs.readdirSync(cacheRoot).map((name) => path.join(cacheRoot, name)).find((dir) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(dir, 'current.json'), 'utf8')).key.startsWith(label[2]);
      } catch {
        return false;
      }
    });
    if (!found) return undefined;
    const current = JSON.parse(fs.readFileSync(path.join(found, 'current.json'), 'utf8'));
    graphFile = path.join(found, current.graphFile);
  }
  const cacheDir = path.dirname(graphFile);
  const existing = readMapping(mappingPath(cacheDir, source.graphHash), source.graphHash);
  if (existing) return existing;
  if (!fs.existsSync(graphFile)) return undefined;
  const graph = JSON.parse(fs.readFileSync(graphFile, 'utf8'));
  if (crypto.createHash('sha256').update(JSON.stringify(graph)).digest('hex').slice(0, 16) !== source.graphHash) return undefined;
  return writeRouteMapping(cacheDir, graph, source.graphHash);
}
