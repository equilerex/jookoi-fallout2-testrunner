import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

type ManifestEntry = { source: string; path: string; size: number; modified: number; sha256: string };
type BuilderManifest = {
  graph_schema_version: number;
  builder_version: string;
  project: string;
  engine: string;
  language: string;
  include_base: boolean;
  source_manifest: ManifestEntry[];
};

export interface ProfileGraphCacheResult {
  graphPath: string;
  graphLabel: string;
  key: string;
  reused: boolean;
  reason: string;
}

export interface ProfileGraphOptions {
  repoRoot: string;
  profileName: string;
  language?: string;
  refresh?: boolean;
  builderPath?: string;
  cacheRoot?: string;
}

const hash = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
const stableManifest = (manifest: BuilderManifest): BuilderManifest => ({
  graph_schema_version: manifest.graph_schema_version,
  builder_version: manifest.builder_version,
  project: manifest.project,
  engine: manifest.engine,
  language: manifest.language,
  include_base: manifest.include_base,
  source_manifest: [...manifest.source_manifest].sort((a, b) => `${a.source}\0${a.path}`.localeCompare(`${b.source}\0${b.path}`)),
});

function runBuilder(builder: string, project: string, gameDir: string, language: string, excludes: string[], mode: 'manifest' | 'graph', graphOut?: string, includeBase = false) {
  const args = [project, '--game-dir', gameDir, '--language', language];
  if (includeBase) args.push('--include-base');
  for (const exclude of excludes) args.push('--exclude', exclude);
  if (mode === 'manifest') args.push('--manifest-only');
  else args.push('--export', graphOut!);

  const result = spawnSync(process.execPath, [builder, ...args], { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, windowsHide: true });
  if (result.error || result.status !== 0) {
    const detail = `${result.stderr ?? ''}${result.stdout ?? ''}`.trim().slice(-6000);
    throw new Error(`dependency graph ${mode} failed${result.error ? `: ${result.error.message}` : ` (exit ${result.status})`}${detail ? `\n${detail}` : ''}`);
  }
  if (mode === 'manifest') return JSON.parse(result.stdout.trim()) as BuilderManifest;
}

export function resolveProfileGraph(options: ProfileGraphOptions): ProfileGraphCacheResult {
  const repoRoot = path.resolve(options.repoRoot);
  const localFile = path.join(repoRoot, 'f2.local.json');
  if (!fs.existsSync(localFile)) throw new Error(`profile graph needs ${localFile}`);
  const local = JSON.parse(fs.readFileSync(localFile, 'utf8'));
  const profile = local.profiles?.[options.profileName];
  if (!profile?.gameDir) throw new Error(`profile "${options.profileName}" has no gameDir in f2.local.json`);

  const gameDir = path.resolve(repoRoot, profile.gameDir);
  if (!fs.existsSync(gameDir)) throw new Error(`game folder for profile "${options.profileName}" does not exist: ${gameDir}`);
  const language = String(options.language ?? profile.language ?? 'english').toLowerCase();
  const projectMode: 'empty' | 'runtime' = profile.graphProject === 'empty' ? 'empty' : 'runtime';
  const includeBase = profile.graphIncludeBase === true;
  const excludes = Array.isArray(profile.graphExcludes) ? profile.graphExcludes.map(String) : [];
  const builder = options.builderPath ?? path.join(repoRoot, '.agents', 'skills', 'jookoi-fallout2-modder', 'scripts', 'build-dependency-graph.js');
  if (!fs.existsSync(builder)) throw new Error(`maintained dependency graph builder not found: ${builder}`);

  const cacheRoot = path.resolve(options.cacheRoot ?? path.join(repoRoot, '_runs', 'f2-graph-cache'));
  const rootKey = hash(`${options.profileName}\0${gameDir.toLowerCase()}`).slice(0, 20);
  const cacheDir = path.join(cacheRoot, `${options.profileName.replace(/[^a-zA-Z0-9_-]/g, '-')}-${rootKey}`);
  const emptyProject = path.join(cacheDir, 'empty-project');
  const projectDir = projectMode === 'empty' ? emptyProject : gameDir;
  fs.mkdirSync(projectDir, { recursive: true });
  fs.mkdirSync(cacheDir, { recursive: true });

  const manifest = stableManifest(runBuilder(builder, projectDir, gameDir, language, excludes, 'manifest', undefined, includeBase)!);
  const key = hash(JSON.stringify({ rootKey, projectMode, excludes, manifest }));
  const metadataPath = path.join(cacheDir, 'current.json');
  let prior: { key?: string; graphFile?: string } | undefined;
  try { prior = JSON.parse(fs.readFileSync(metadataPath, 'utf8')); } catch {}

  if (!options.refresh && prior?.key === key && prior.graphFile && path.basename(prior.graphFile) === prior.graphFile) {
    const graphPath = path.join(cacheDir, prior.graphFile);
    if (fs.existsSync(graphPath)) {
      try {
        JSON.parse(fs.readFileSync(graphPath, 'utf8'));
        return { graphPath, graphLabel: `profile:${options.profileName}:${key.slice(0, 16)}`, key, reused: true, reason: 'builder identity and effective input manifest match' };
      } catch {
        // A truncated or invalid graph is rebuilt below.
      }
    }
  }

  const reason = options.refresh ? 'explicit refresh' : !prior ? 'no cached snapshot' : prior.key === key ? 'cached snapshot missing or invalid' : 'builder identity or effective inputs changed';
  const nonce = randomUUID().slice(0, 8);
  const rawTemp = path.join(cacheDir, `.snapshot-${nonce}.json`);
  const graphFile = `snapshot-${key.slice(0, 24)}-${nonce}.json`;
  const graphPath = path.join(cacheDir, graphFile);
  try {
    runBuilder(builder, projectDir, gameDir, language, excludes, 'graph', rawTemp, includeBase);
    const graph = JSON.parse(fs.readFileSync(rawTemp, 'utf8')) as BuilderManifest;
    if (hash(JSON.stringify(stableManifest(graph))) !== hash(JSON.stringify(manifest))) {
      throw new Error('builder graph input manifest differs from the pre-build manifest; refusing to cache an inconsistent snapshot');
    }
    fs.renameSync(rawTemp, graphPath);
    const metadataTemp = `${metadataPath}.${nonce}.tmp`;
    fs.writeFileSync(metadataTemp, `${JSON.stringify({ key, profile: options.profileName, rootKey, graphFile, manifest }, null, 2)}\n`);
    fs.renameSync(metadataTemp, metadataPath);
    if (prior?.graphFile && prior.graphFile !== graphFile && path.basename(prior.graphFile) === prior.graphFile) {
      fs.rmSync(path.join(cacheDir, prior.graphFile), { force: true });
    }
  } finally {
    fs.rmSync(rawTemp, { force: true });
  }
  return { graphPath, graphLabel: `profile:${options.profileName}:${key.slice(0, 16)}`, key, reused: false, reason };
}
