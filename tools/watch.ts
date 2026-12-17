// Rebuild the dependency graph and rerun a planned route when one of its inputs changes.
// Usage: node tools/watch.ts <route.json> --mod DIR --game-dir DIR [--source DIR] [--plan-only]
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const value = (name: string, fallback?: string) => {
  const index = args.indexOf(`--${name}`);
  return index < 0 ? fallback : args[index + 1];
};
const usage = 'node tools/watch.ts <route.json> --mod DIR --game-dir DIR [--source DIR] [--debounce MS] [--plan-only]';
if (args.includes('--help') || args.includes('-h')) {
  console.log(`${usage}\nPlans from the CE dependency graph, then reruns only when a planned script, its header, message file, or scripts.lst changes. The test runner targets CE fork builds only. Use --source for editable scripts and --mod for the staged game mod; the game build comes from the run folder's configuration.`);
  process.exit(0);
}
const route = args.find((item) => !item.startsWith('--'));
if (!route) throw new Error(`usage: ${usage}`);
const modArg = value('mod');
const gameDirArg = value('game-dir');
if (!modArg || !gameDirArg) throw new Error('--mod and --game-dir are required');
const mod = path.resolve(root, modArg);
const sourceDir = path.resolve(root, value('source', modArg)!);
const gameDir = path.resolve(root, gameDirArg);
if (!fs.existsSync(mod) || !fs.existsSync(sourceDir) || !fs.existsSync(gameDir)) throw new Error('--mod, --source and --game-dir must name existing directories');
const runsRoot = `${path.resolve(root, '../_runs')}${path.sep}`.toLowerCase();
if (!gameDir.toLowerCase().startsWith(runsRoot)) throw new Error('--game-dir must be a dedicated copy under ../_runs');
if (args.includes('--engine') && value('engine') !== 'ce') throw new Error('this runner uses the CE fork only; --engine must be ce');
const local = JSON.parse(fs.readFileSync(path.join(root, 'f2.local.json'), 'utf8'));
const graphTool = path.join(root, '.agents', 'skills', 'jookoi-fallout2-modder', 'scripts', 'build-dependency-graph.js');
const sourceBuilder = path.join(root, '.agents', 'skills', 'jookoi-fallout2-modder', 'scripts', 'build_sources.py');
const compiler = path.resolve(root, local.compiler);
const headers = path.resolve(root, local.headers ?? '.agents/skills/jookoi-fallout2-modder/assets/sfall-headers');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'f2-guided-watch-'));
const compiled = path.join(scratch, 'compiled');
const graphFile = path.join(scratch, 'graph.json');
const specFile = path.join(scratch, 'route.spec.json');
const modFiles = fs.readdirSync(mod, { recursive: true, encoding: 'utf8' });
const scriptsList = modFiles
  .filter((file) => path.basename(file).toLowerCase() === 'scripts.lst')
  .sort((a, b) => fs.statSync(path.join(mod, b)).size - fs.statSync(path.join(mod, a)).size)[0];
if (!scriptsList) throw new Error(`no scripts.lst under ${mod}`);

function build() {
  const hasSources = fs.readdirSync(sourceDir, { recursive: true, encoding: 'utf8' }).some((file) => path.extname(file).toLowerCase() === '.ssl');
  const compiledArgs: string[] = [];
  if (hasSources) {
    fs.mkdirSync(compiled, { recursive: true });
    let reportText = '';
    try {
      reportText = execFileSync('python', [sourceBuilder, sourceDir, '--output', compiled, '--compiler', compiler, '--headers', headers], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error: any) {
      // Some source trees contain old, unused scripts that do not compile with current headers.
      // Keep successful outputs, then fail below only if the planned route needs a failed source.
      if (error.status !== 1) throw error;
      reportText = String(error.stdout ?? '');
    }
    const report = JSON.parse(reportText);
    if (report.failed.length) console.warn(`${report.failed.length}/${report.sources} source scripts did not compile; route dependencies will be checked against the successful outputs`);
    compiledArgs.push('--compiled', compiled);
  }
  const addArgs = sourceDir === mod ? [] : ['--add', sourceDir];
  execFileSync(process.execPath, [graphTool, mod, ...addArgs, ...compiledArgs, '--export', graphFile, '--engine', 'ce'], { cwd: root, stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(root, 'tools', 'plan.ts'), path.resolve(root, route), '--graph', graphFile, '--mod', mod, '--out', specFile], { cwd: root, stdio: 'inherit' });
}

function dependencies() {
  const graph = JSON.parse(fs.readFileSync(graphFile, 'utf8'));
  const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
  const listed = fs.readFileSync(path.join(mod, scriptsList), 'latin1').split(/\r?\n/).map((line) => path.basename(line.split(/[;#]/)[0].trim()).replace(/\.int$/i, '').toLowerCase());
  const scripts = new Set(spec.steps.filter((step: any) => step.do === 'talk' && Number.isInteger(Number(step.script))).map((step: any) => listed[Number(step.script) - 1]).filter(Boolean));
  const nodes = new Map(graph.nodes.map((node: any) => [node.id, node]));
  const edgesBySource = new Map<string, any[]>();
  for (const edge of graph.edges) edgesBySource.set(edge.from, [...(edgesBySource.get(edge.from) ?? []), edge]);
  const dependencies = new Set<string>([path.resolve(mod, scriptsList)]);
  const addDependency = (file: string) => {
    const candidates = [path.resolve(mod, file), path.resolve(sourceDir, file)];
    dependencies.add(candidates.find((candidate) => fs.existsSync(candidate)) ?? candidates[0]);
  };
  const visited = new Set<string>();
  const queue = [...scripts].map((name) => `script:${name}`);
  while (queue.length) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const node: any = nodes.get(id);
    if (!node) continue;
    if (node.props?.source_file && fs.existsSync(path.resolve(sourceDir, node.props.source_file))) {
      const made = path.join(compiled, 'scripts', `${id.slice(7)}.int`);
      if (!fs.existsSync(made)) throw new Error(`planned script ${id} has a source file that failed to compile: ${node.props.source_file}`);
    }
    for (const file of [node.props?.source_file, node.props?.file]) if (file) addDependency(file);
    for (const edge of edgesBySource.get(id) ?? []) {
      const target: any = nodes.get(edge.to);
      if (!target) continue;
      if (edge.relation === 'calls' && target.kind === 'script') queue.push(target.id);
      if (['includes', 'uses message file'].includes(edge.relation) && target.props?.file) addDependency(target.props.file);
    }
  }
  if (!scripts.size) throw new Error('the planned route contains no talk steps; there are no script dependencies to watch');
  return dependencies;
}

function stageCompiledSources() {
  const graph = JSON.parse(fs.readFileSync(graphFile, 'utf8'));
  const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
  const listed = fs.readFileSync(path.join(mod, scriptsList), 'latin1').split(/\r?\n/).map((line) => path.basename(line.split(/[;#]/)[0].trim()).replace(/\.int$/i, '').toLowerCase());
  const nodes = new Map(graph.nodes.map((node: any) => [node.id, node]));
  const names = new Set(spec.steps.filter((step: any) => step.do === 'talk' && Number.isInteger(Number(step.script))).map((step: any) => listed[Number(step.script) - 1]).filter(Boolean));
  const gameFiles = fs.readdirSync(mod, { recursive: true, encoding: 'utf8' });
  for (const name of names) {
    const node: any = nodes.get(`script:${name}`);
    if (!node?.props?.source_file || !fs.existsSync(path.resolve(sourceDir, node.props.source_file))) continue;
    const output = fs.readdirSync(path.join(compiled, 'scripts')).find((file) => file.toLowerCase() === `${name}.int`);
    if (!output) throw new Error(`planned script ${name} has no compiled source output`);
    const matches = gameFiles.filter((file) => path.basename(file).toLowerCase() === `${name}.int`);
    if (matches.length !== 1) throw new Error(`expected one installed ${name}.int under --mod; found ${matches.length}`);
    const destination = path.resolve(gameDir, matches[0]);
    if (!destination.toLowerCase().startsWith(`${gameDir.toLowerCase()}${path.sep}`) || !fs.existsSync(destination)) throw new Error(`no matching ${name}.int in --game-dir at ${matches[0]}`);
    fs.copyFileSync(path.join(compiled, 'scripts', output), destination);
    console.log(`staged ${name}.int into the run copy`);
  }
}

function stageModDependencies() {
  for (const input of watched) {
    const relative = path.relative(mod, input);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || !fs.existsSync(input)) continue;
    if (!['.msg', '.int', '.lst'].includes(path.extname(input).toLowerCase())) continue;
    const destination = path.resolve(gameDir, relative);
    if (!destination.toLowerCase().startsWith(`${gameDir.toLowerCase()}${path.sep}`)) throw new Error(`dependency escapes the run copy: ${relative}`);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(input, destination);
  }
}

function runRoute() {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, 'tools', 'f2.ts'), 'run', specFile, '--game-dir', gameDir], {
      cwd: root,
      env: { ...process.env, F2_GAME_DIR: gameDir },
      stdio: 'inherit',
      windowsHide: true,
    });
    child.once('error', reject);
    child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`route run exited with ${code}`)));
  });
}

let watched: Set<string>;
try {
  build();
  watched = dependencies();
} catch (error) {
  fs.rmSync(scratch, { recursive: true, force: true });
  throw error;
}
console.log(`watching ${watched.size} route dependencies under ${mod}`);
if (args.includes('--plan-only')) {
  console.log([...watched].map((file) => `  ${path.relative(mod, file)}`).join('\n'));
  fs.rmSync(scratch, { recursive: true, force: true });
  process.exit(0);
}

stageModDependencies();
stageCompiledSources();
await runRoute();
console.log('route passed once; watching for dependency changes (Ctrl+C to stop)');
let timer: ReturnType<typeof setTimeout> | undefined;
const watchRoots = sourceDir === mod ? [mod] : [mod, sourceDir];
const watchers = watchRoots.map((base) => fs.watch(base, { recursive: true }, (_event, fileName) => {
  if (!fileName) return;
  const changed = path.resolve(base, String(fileName));
  if (!watched.has(changed)) return;
  clearTimeout(timer);
  timer = setTimeout(() => { void rerun(changed); }, Number(value('debounce', '700')));
}));
let running = false;
let pending: string | undefined;
async function rerun(changed: string) {
  if (running) { pending = changed; return; }
  running = true;
  try {
    console.log(`changed ${path.relative(mod, changed)}; rebuilding graph and route`);
    build();
    watched = dependencies();
    stageModDependencies();
    stageCompiledSources();
    await runRoute();
  } catch (error) {
    console.error(`watch rerun failed: ${(error as Error).message}`);
  } finally {
    running = false;
    if (pending) {
      const next = pending;
      pending = undefined;
      void rerun(next);
    }
  }
}
process.once('SIGINT', () => { for (const watcher of watchers) watcher.close(); if (timer) clearTimeout(timer); });
