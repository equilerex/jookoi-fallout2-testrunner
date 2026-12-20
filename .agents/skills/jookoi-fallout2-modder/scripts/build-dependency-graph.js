#!/usr/bin/env node
/* Builds the self-contained dependency graph page.
 *   node build-dependency-graph.js                      -> assets/dependency-graph-viewer.html (pick a folder in the page)
 *   node build-dependency-graph.js <project> [--out f]  -> snapshot with that project's graph embedded
 *   node build-dependency-graph.js <project> --export issues.md|issues.csv|graph.json
 *   node build-dependency-graph.js <project> --export tree.md --tree <node name> [--depth 3]
 * More input folders (each may be repeated):
 *   --compiled <dir>    build_sources.py output, for a source repository
 *   --add <dir>         another folder of the same project, such as a translation
 *   --game-dir <dir>    Fallout 2 install; only root .dat archives are read, read only
 *   --exclude <text>    skip files whose path contains this text
 *   --language <name>   alias --lang, dialogue resource language (default english)
 *   --manifest-only     emit the same selected input manifest with SHA-256 hashes, without scanning
 * Issue lists leave out scripts nothing was found to use; --include-unused keeps them.
 * Options: --engine ce|sfall   --include-base (keep every base archive script; default keeps referenced/global scripts)
 *   --install-hooks   also add git hooks in <project> (a repository) that rebuild --out after
 *                     commit, merge, checkout and rebase; with --pre-commit, rebuild and stage it
 *                     into each commit instead */
"use strict";
const fs = require("fs");
const path = require("path");
const assets = path.join(__dirname, "..", "assets");
const source = path.join(assets, "dependency-graph");
const read = (...parts) => fs.readFileSync(path.join(...parts), "utf8");
const F2Scan = require(path.join(source, "scanner.js"));

function fileEntry(folder, relative, source = "project") {
  const full = path.join(folder, relative);
  const stat = fs.statSync(full);
  return {
    path: relative, source, size: stat.size, modified: stat.mtimeMs,
    read: async (start, end) => {
      const buffer = new Uint8Array(end - start);
      const handle = await fs.promises.open(full, "r");
      try { await handle.read(buffer, 0, buffer.length, start); } finally { await handle.close(); }
      return buffer;
    },
    sha256: async () => {
      const hash = require("crypto").createHash("sha256");
      for await (const chunk of fs.createReadStream(full)) hash.update(chunk);
      return hash.digest("hex");
    },
  };
}

function isExcluded(relative, isDirectory, excluded) {
  const normalized = relative.replace(/\\/g, "/").toLowerCase() + (isDirectory ? "/" : "");
  return excluded.some((text) => normalized.includes(text));
}

function listFiles(folder, prefix = "", out = [], excluded = [], source = "project", ancestors = new Set()) {
  const directory = path.join(folder, prefix);
  const real = fs.realpathSync(directory);
  if (ancestors.has(real)) return out;
  const nextAncestors = new Set(ancestors);
  nextAncestors.add(real);
  for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const relative = prefix ? prefix + "/" + entry.name : entry.name;
    let isDirectory = entry.isDirectory();
    let isFile = entry.isFile();
    if (entry.isSymbolicLink()) {
      try {
        const stat = fs.statSync(path.join(directory, entry.name));
        isDirectory = stat.isDirectory();
        isFile = stat.isFile();
      } catch { continue; }
    }
    if (isExcluded(relative, isDirectory, excluded)) continue;
    if (isDirectory) { if (entry.name !== ".git") listFiles(folder, relative, out, excluded, source, nextAncestors); }
    else if (isFile && /\.(int|ssl|h|msg|lst|dat|map|gam|pro)$|(mods_order|quests|maps|city|worldmap)\.txt$/i.test(entry.name)) {
      out.push(fileEntry(folder, relative, source));
    }
  }
  return out;
}

function listRootArchives(folder, excluded = [], source = "game-dir") {
  return fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    .filter((entry) => entry.isFile() && /\.dat$/i.test(entry.name) && !isExcluded(entry.name, false, excluded))
    .map((entry) => fileEntry(folder, entry.name, source));
}

/* A source repository has nothing compiled: build it. Without Python or the compiler, the source-only
 * scan still runs and the coverage list says so. */
function buildSources(project) {
  const out = path.join(require("os").tmpdir(), "f2-build", require("crypto").createHash("sha256").update(path.resolve(project)).digest("hex").slice(0, 12));
  console.error("no compiled scripts, building sources into " + out);
  for (const python of ["python", "python3"]) {
    const run = require("child_process").spawnSync(python, [path.join(__dirname, "build_sources.py"), project, "--output", out], { encoding: "utf8", maxBuffer: 1 << 26 });
    if (run.error || run.status > 1) { console.error((run.stderr || run.error.message).trim()); continue; }
    const built = JSON.parse(run.stdout);
    console.error("built " + built.built + " of " + built.sources + " sources, " + built.failed.length + " failed");
    return listFiles(out).filter((file) => file.path.startsWith("scripts/"));
  }
  console.error("sources not built, the graph has include and name matches only");
  return [];
}

/* Rebuild the graph whenever git moves the working copy. Existing hooks are kept. */
function installHooks(project, out, engine, commitIt, includeBase) {
  const run = (...a) => require("child_process").execFileSync("git", ["-C", project, ...a], { encoding: "utf8" }).trim();
  const top = run("rev-parse", "--show-toplevel");
  const hooks = path.resolve(top, run("rev-parse", "--git-path", "hooks"));
  const target = path.resolve(top, out);
  const inside = path.relative(top, target).replace(/\\/g, "/");
  if (commitIt && inside.startsWith("..")) throw new Error("--pre-commit needs --out inside the repository");
  const quote = (value) => "'" + value.replace(/\\/g, "/").replace(/'/g, "'\\''") + "'";
  const marker = "# fallout2-dependency-graph";
  let line = "node " + quote(__filename) + " . --out " + quote(inside.startsWith("..") ? target : inside) + " --engine " + engine + (includeBase ? " --include-base" : "") + " >/dev/null";
  if (commitIt) line += " && git add -- " + quote(inside);
  fs.mkdirSync(hooks, { recursive: true });
  for (const name of commitIt ? ["pre-commit"] : ["post-commit", "post-merge", "post-checkout", "post-rewrite"]) {
    const file = path.join(hooks, name);
    let body = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "#!/bin/sh\n";
    /* a shell line would break a hook written in another language */
    if (!/^#!.*\b(ba|da|z)?sh\b/.test(body)) {
      console.error("not a shell hook, left unchanged: " + file + "\nrun this from it yourself: " + line);
      continue;
    }
    body = body.split("\n").filter((l) => !l.endsWith(marker)).join("\n").replace(/\n*$/, "\n");
    /* right after the shebang, so an "exit" further down cannot skip it */
    const [first, ...rest] = body.split("\n");
    fs.writeFileSync(file, [first, line + "  " + marker, ...rest].join("\n"), { mode: 0o755 });
    console.log("hook " + file);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const option = (name) => { const at = args.indexOf(name); return at < 0 ? undefined : args.splice(at, 2)[1]; };
  const out = option("--out"), engine = option("--engine") || "ce";
  const language = option("--language") || option("--lang") || "english";
  const manifestOnly = args.includes("--manifest-only") && args.splice(args.indexOf("--manifest-only"), 1);
  const all = args.includes("--include-unused") && args.splice(args.indexOf("--include-unused"), 1);
  const exportTo = option("--export"), treeOf = option("--tree"), depth = Number(option("--depth") || 3);
  const includeBase = args.includes("--include-base");
  /* only for a page served over http: examples/<id>.json.gz sit next to it, listed in this file */
  const listed = option("--examples");
  const examples = listed ? JSON.parse(fs.readFileSync(listed, "utf8")) : null;
  const every = (name) => { const found = []; for (let value; (value = option(name)) !== undefined; ) found.push(value); return found; };
  const compiled = every("--compiled"), added = every("--add"), gameDirs = every("--game-dir");
  const userExclusions = every("--exclude");
  const excluded = ["f2-sessions/", "f2-checkpoints/", "f2-timeouts/", "savegame/", ...userExclusions]
    .map((text) => text.replace(/\\/g, "/").toLowerCase());
  const project = args.find((arg) => !arg.startsWith("--"));
  if (engine !== "ce" && engine !== "sfall") throw new Error("--engine is ce or sfall, not " + engine);
  if (args.includes("--install-hooks")) {
    if (!project || !out) throw new Error("--install-hooks needs <repository> and --out <file.html>");
    if (compiled.length || added.length || gameDirs.length || userExclusions.length) throw new Error("--install-hooks does not keep --compiled, --add, --game-dir or --exclude");
    installHooks(project, out, engine, args.includes("--pre-commit"), includeBase);
  }
  const apiTsv = read(assets, "api-index.tsv").replace(/\r\n/g, "\n");

  let snapshot = null;
  if (project) {
    if (!manifestOnly && !out && !exportTo) throw new Error("give --out <file.html> or --export <file.md|.csv|.json> with a project folder");
    const files = [project, ...added].flatMap((folder, i) => listFiles(folder, "", [], excluded, i ? "add:" + i : "project"));
    /* only the built scripts: a build folder also holds a staged copy of the sources */
    for (const folder of compiled) files.push(...listFiles(folder, "", [], excluded, "compiled").filter((file) => /(^|\/)scripts\/[^/]+\.int$/i.test(file.path)));
    for (const folder of gameDirs) files.push(...listRootArchives(folder, excluded));
    if (!files.some((file) => /\.int$/i.test(file.path)) && files.some((file) => /\.ssl$/i.test(file.path))) files.push(...buildSources(project));
    if (manifestOnly) {
      const sourceManifest = await Promise.all(files.map(async (file) => ({
        source: file.source,
        path: file.path,
        size: file.size,
        modified: file.modified,
        sha256: await file.sha256(),
      })));
      sourceManifest.sort((a, b) => `${a.source}\0${a.path}`.localeCompare(`${b.source}\0${b.path}`));
      console.log(JSON.stringify({
        graph_schema_version: 2,
        builder_version: "2026-12-20.2",
        project: path.basename(path.resolve(project)),
        engine,
        language,
        include_base: Boolean(includeBase),
        source_manifest: sourceManifest,
      }));
      return;
    }
    snapshot = await F2Scan.scanProject(files, { apiTsv, engine, includeBase, language, project: path.basename(path.resolve(project)) });
  }
  for (const note of snapshot ? snapshot.coverage.filter((c) => c.notice) : []) console.error(note.domain + ": " + note.detail);
  if (exportTo) {
    const F2Export = require(path.join(source, "export.js"));
    const type = path.extname(exportTo).toLowerCase();
    if (treeOf && type !== ".md") throw new Error("--tree writes Markdown, name the file .md");
    const write = { ".md": () => (treeOf ? F2Export.tree(snapshot, treeOf, depth) : F2Export.issuesMarkdown(snapshot, Boolean(all))), ".csv": () => F2Export.issuesCsv(snapshot, Boolean(all)), ".json": () => JSON.stringify(snapshot) }[type];
    if (!snapshot || !write) throw new Error("--export needs a project folder and a .md, .csv or .json file name");
    fs.writeFileSync(exportTo, write());
    console.log(exportTo);
    if (!out) return;
  }
  const embed = (value) => JSON.stringify(value).replace(/</g, "\\u003c");
  const pack = (value) => (value ? require("zlib").gzipSync(JSON.stringify(value)).toString("base64") : null);
  const script = (body) => "<script>\n" + body.replace(/<\/script/gi, "<\\/script") + "\n</script>";
  const scripts = [
    read(assets, "vendor", "graphology-0.26.0.umd.min.js"),
    read(assets, "vendor", "sigma-4.1.1.min.js"),
    "/* licenses\n" + read(assets, "vendor", "sigma-and-graphology-LICENSES.txt").replace(/\*\//g, "* /") + "*/",
    read(source, "themes.js"),
    read(source, "story.js"),
    read(source, "scanner.js"),
    read(source, "export.js"),
    read(source, "layout.js"),
    /* names the scanning code, so a saved scan is reused only by a page that would produce the same result */
    "const F2_BUILD = " + JSON.stringify(require("crypto").createHash("sha1").update(read(source, "scanner.js")).update(read(source, "story.js")).update(apiTsv).digest("hex").slice(0, 12)) + ";\nconst F2_API_TSV = " + embed(apiTsv) + ";\nconst F2_SNAPSHOT = " + embed(pack(snapshot)) + ";\nconst F2_MAPPING = null;\nconst F2_DEMO = " + embed(examples) + ";",
    read(source, "ui.js"),
    read(source, "app.js"),
  ].map(script).join("\n");

  const target = !out ? path.join(assets, "dependency-graph-viewer.html") : args.includes("--install-hooks") ? path.resolve(project, out) : out;
  fs.writeFileSync(target, read(source, "app.html").replace("/*STYLE*/", () => read(source, "app.css")).replace("<!--SCRIPTS-->", () => scripts));
  console.log(target + " " + (fs.statSync(target).size / 1e6).toFixed(1) + " MB");
  if (snapshot) {
    const tally = (list, key) => list.reduce((m, x) => ((m[x[key]] = (m[x[key]] || 0) + 1), m), {});
    console.log(JSON.stringify({ nodes: tally(snapshot.nodes, "kind"), status: tally(snapshot.nodes, "status"), edges: tally(snapshot.edges, "relation"), coverage: snapshot.coverage }, null, 1));
  }
}

main().catch((error) => { console.error(error.message); process.exit(1); });
