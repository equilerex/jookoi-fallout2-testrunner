// Phase 6: Extended checkpoint manifests, ancestor compatibility validation,
// non-dialogue section dependency tracking, and safe compile staging without stale reuse.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { evaluatePredicate } from './predicate.ts';
import {
  ROUTE_SCHEMA_VERSION,
  type CandidateSection,
  type PredicateExpr,
  type WorkspaceIndex,
} from './schema.ts';

export interface CheckpointManifest {
  version: typeof ROUTE_SCHEMA_VERSION;
  id: string;
  name: string;
  depth: number;
  parentId?: string;
  parentHash?: string;
  saveHash: string;
  engineBinaryHash: string;
  protocolCapabilities: string[];
  modFingerprint: string;
  globalLayoutHash: string;
  resourceHashes: Record<string, string>;
  visitedMaps: Record<string, string>; // mapId -> hash at time of visit
  characterBuildHash: string;
  selectedOutcomes: string[];
  patched: boolean;
  assistedActions: string[];
  isolated: boolean;
  rngPolicy: 'normal' | 'seeded';
  observedFacts: Record<string, number | string | boolean>;
  pendingTimers: string[];
  proofIds: string[];
}

export interface CompatibilityEnvironment {
  engineBinaryHash: string;
  modFingerprint: string;
  globalLayoutHash: string;
  currentMapHashes: Record<string, string>;
  currentResourceHashes: Record<string, string>;
  characterBuildHash: string;
  requireUnassisted?: boolean;
}

export interface CompatibilityReport {
  compatible: boolean;
  reasons: string[];
}

export function hashManifest(manifest: CheckpointManifest): string {
  return crypto.createHash('sha256').update(JSON.stringify(manifest)).digest('hex').slice(0, 16);
}

export function checkCheckpointCompatibility(
  manifest: CheckpointManifest,
  env: CompatibilityEnvironment,
  entryPredicate: PredicateExpr,
  allManifestsById?: Map<string, CheckpointManifest>,
): CompatibilityReport {
  const reasons: string[] = [];
  const requireUnassisted = env.requireUnassisted !== false;

  if (manifest.version !== ROUTE_SCHEMA_VERSION) {
    reasons.push(`unsupported manifest version ${String(manifest.version)}`);
  }

  // Check inherited patched/assisted/isolated ancestry!
  if (requireUnassisted) {
    if (typeof manifest.patched !== 'boolean') reasons.push('checkpoint patch history unknown');
    if (manifest.parentId && !allManifestsById) reasons.push('checkpoint ancestry unavailable');
    if (manifest.patched) reasons.push('checkpoint is patched (unassisted required)');
    if (manifest.isolated) reasons.push('checkpoint comes from an isolated run');
    if (manifest.assistedActions.length > 0) {
      reasons.push(`checkpoint used assisted actions: ${manifest.assistedActions.join(', ')}`);
    }
    if (allManifestsById) {
      let curParentId = manifest.parentId;
      const seen = new Set<string>([manifest.id]);
      while (curParentId && !seen.has(curParentId)) {
        seen.add(curParentId);
        const parent = allManifestsById.get(curParentId);
        if (!parent) {
          reasons.push(`missing ancestor manifest "${curParentId}"`);
          break;
        }
        if (parent.patched !== false || parent.isolated || parent.assistedActions.length > 0) {
          reasons.push(`ancestor "${parent.id}" is patched/assisted/isolated`);
          break;
        }
        curParentId = parent.parentId;
        if (curParentId && seen.has(curParentId)) reasons.push('cyclic checkpoint ancestry');
      }
    }
  }

  if (manifest.engineBinaryHash !== env.engineBinaryHash) {
    reasons.push(`engine binary hash mismatch (${manifest.engineBinaryHash} != ${env.engineBinaryHash})`);
  }
  if (manifest.globalLayoutHash !== env.globalLayoutHash) {
    reasons.push(`global variable layout changed (${manifest.globalLayoutHash} != ${env.globalLayoutHash}); new game required`);
  }
  if (manifest.characterBuildHash !== env.characterBuildHash) {
    reasons.push(`character build mismatch (${manifest.characterBuildHash} != ${env.characterBuildHash})`);
  }

  // Visited map staleness check: a save retains a visited map even after its source changes!
  for (const [mapId, savedHash] of Object.entries(manifest.visitedMaps)) {
    const currentHash = env.currentMapHashes[mapId];
    if (currentHash === undefined) {
      reasons.push(`visited map "${mapId}" no longer exists in mod`);
    } else if (currentHash !== savedHash) {
      reasons.push(`stale visited map "${mapId}" (save=${savedHash}, current=${currentHash})`);
    }
  }

  // Check section entry predicate against checkpoint observed facts.
  const entryVal = evaluatePredicate(entryPredicate, (k) => manifest.observedFacts[k]);
  if (entryVal !== 'true') {
    reasons.push(`section entry predicate evaluated to ${entryVal}`);
  }

  return { compatible: reasons.length === 0, reasons };
}

export function selectCompatibleAncestor(
  manifests: CheckpointManifest[],
  env: CompatibilityEnvironment,
  entryPredicate: PredicateExpr,
): { selected?: CheckpointManifest; rejected: Array<{ id: string; reasons: string[] }> } {
  const byId = new Map(manifests.map((m) => [m.id, m]));
  // Prefer deepest (latest) compatible ancestor.
  const ordered = [...manifests].sort((a, b) => b.depth - a.depth || a.id.localeCompare(b.id));
  const rejected: Array<{ id: string; reasons: string[] }> = [];

  for (const m of ordered) {
    const report = checkCheckpointCompatibility(m, env, entryPredicate, byId);
    if (report.compatible) {
      return { selected: m, rejected };
    }
    rejected.push({ id: m.id, reasons: report.reasons });
  }
  return { selected: undefined, rejected };
}

// Collect all dependencies for a section, including non-dialogue triggers, maps, scripts, and messages.
export function collectSectionDependencies(section: CandidateSection, index: WorkspaceIndex): string[] {
  const deps = new Set<string>(section.dependencies);
  for (const step of section.steps) {
    const action = index.actions.find((a) => a.id === step.actionId);
    if (!action) continue;
    for (const d of action.dependencies) {
      deps.add(d);
      const owner = index.owners[d];
      if (owner?.msgFile) deps.add(`file:${owner.msgFile}`);
    }
    if (step.targetSelector && !step.targetSelector.startsWith('script-index:')) {
      deps.add(step.targetSelector);
    }
  }
  return [...deps].sort();
}

export function findAffectedSections(
  sections: CandidateSection[],
  index: WorkspaceIndex,
  prevDependencyHashes: Record<string, string>,
  nextDependencyHashes: Record<string, string>,
): { changedDeps: string[]; affectedSectionIds: string[] } {
  const changed = new Set<string>();
  const allKeys = new Set([...Object.keys(prevDependencyHashes), ...Object.keys(nextDependencyHashes)]);
  for (const k of allKeys) {
    if (prevDependencyHashes[k] !== nextDependencyHashes[k]) {
      changed.add(k);
    }
  }

  const affectedSectionIds: string[] = [];
  for (const sec of sections) {
    const secDeps = collectSectionDependencies(sec, index);
    if (secDeps.some((d) => changed.has(d))) {
      affectedSectionIds.push(sec.id);
    }
  }

  return {
    changedDeps: [...changed].sort(),
    affectedSectionIds,
  };
}

export interface CompileStageResult {
  ok: boolean;
  stagedDir?: string;
  outputHashes: Record<string, string>;
  reusedOldOutput: boolean;
  error?: string;
}

// Compile into a fresh isolated staging directory and verify hashes.
// On failure, removes staging and NEVER reuses old output.
export function stageCompiledOutputs(
  compileIntoDir: (stagingDir: string) => { ok: boolean; error?: string },
  runCopyTargetDir: string,
  tempParentDir: string,
): CompileStageResult {
  const freshStage = fs.mkdtempSync(path.join(tempParentDir, 'f2-stage-'));
  try {
    const res = compileIntoDir(freshStage);
    if (!res.ok) {
      fs.rmSync(freshStage, { recursive: true, force: true });
      return {
        ok: false,
        outputHashes: {},
        reusedOldOutput: false,
        error: res.error ?? 'compilation failed; refusing to reuse previous output',
      };
    }

    const files = fs.readdirSync(freshStage, { withFileTypes: true }).filter((e) => e.isFile());
    if (files.length === 0) {
      fs.rmSync(freshStage, { recursive: true, force: true });
      return {
        ok: false,
        outputHashes: {},
        reusedOldOutput: false,
        error: 'compilation produced zero outputs; refusing to reuse previous output',
      };
    }

    const outputHashes: Record<string, string> = {};
    fs.mkdirSync(runCopyTargetDir, { recursive: true });
    for (const f of files) {
      const src = path.join(freshStage, f.name);
      const data = fs.readFileSync(src);
      outputHashes[f.name] = crypto.createHash('sha256').update(data).digest('hex').slice(0, 16);
      fs.writeFileSync(path.join(runCopyTargetDir, f.name), data);
    }
    fs.rmSync(freshStage, { recursive: true, force: true });

    return {
      ok: true,
      stagedDir: runCopyTargetDir,
      outputHashes,
      reusedOldOutput: false,
    };
  } catch (err: any) {
    fs.rmSync(freshStage, { recursive: true, force: true });
    return {
      ok: false,
      outputHashes: {},
      reusedOldOutput: false,
      error: err?.message ?? String(err),
    };
  }
}
