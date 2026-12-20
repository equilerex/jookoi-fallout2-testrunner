/* Scan results as files: issues (.md, .csv), the whole graph (.json), one node's dependency tree. */
(function (root) {
  "use strict";
  const FOLLOW = new Set(["uses message file", "references", "missing ID", "reads", "sets", "tracked by", "registers hook", "includes", "has script", "in town"]);

  const isUnused = (node) => node.props.attachment === "no use found" || node.props.attachment === "not in scripts.lst";

  /* faults of scripts nothing was found to use are left out unless asked for */
  /* a base game script the mod never touches is not the mod's problem */
  const dormantBase = (data, n) => Boolean(data.hides_unused_base && !data.include_base && n.props.base_archive && !n.props.mod_used);
  const issues = (data, all) => data.nodes.filter((n) => n.kind === "script" && (all || (!isUnused(n) && !dormantBase(data, n)))).flatMap((node) => node.findings
    .filter((f) => f.severity !== "not-checked")
    .map((f) => ({ severity: f.severity, check: f.check, script: node.label, description: node.title || "", attachment: node.props.attachment || "", procedure: f.procedure || "", offset: f.offset === undefined ? "" : "0x" + f.offset.toString(16), message: f.message, file: node.props.file || "" })))
    .sort((a, b) => a.severity.localeCompare(b.severity) || a.check.localeCompare(b.check) || a.script.localeCompare(b.script));

  /* report order: what a player sees first. Each check: [title, how a person can verify it] */
  const CATEGORIES = [
    ["Missing dialog text", {
      "msg-id-missing": ["Asks for a dialog line that does not exist", "Open the named .msg file and look for the id. In game the line shows as an error text."],
      "msg-file-missing": ["Its dialog file does not exist", "Look for the .msg file in the mod and base game data."],
      "list-unresolved": ["Points at a script number that is not in scripts.lst", "Count the lines of scripts.lst and compare with the number."],
    }],
    ["Unreadable or unknown code", {
      "int-unparsable": ["Compiled script cannot be read", "Recompile the script, or decompile it with int2ssl to see if it opens."],
      "opcode-unknown": ["Unknown instruction", "Check which compiler and engine extension built the script."],
    }],
    ["Engine compatibility", {
      "engine-support": ["Uses a function this engine lacks or only partly has", "Play the procedure on the target engine, or check the engine source."],
      "engine-call-may-be-guarded": ["Unsupported function, but the script checks for engine features", "Read the condition around the call."],
      "engine-support-source": ["Source mentions a function this engine lacks", "Text match only. Read the line and its guard."],
      "metarule-unknown": ["Unknown sfall function", "Compare the name with the sfall documentation."],
      "metarule-arity": ["Unusual argument count", "Compare the call with the sfall documentation."],
      "hook-support": ["Hook this engine lacks", "Trigger the hook in game on the target engine."],
    }],
  ];
  const CHECKS = Object.assign({}, ...CATEGORIES.map(([, checks]) => checks));

  const SKILL = "https://github.com/equilerex/jookoi-fallout2-modder/tree/main/.agents/skills/jookoi-fallout2-modder";
  /* goes under the report heading. Folded, so the findings stay near the top */
  const DEEPER_SCAN = [
    "> **This is a rough listing** from the quick checks of the dependency page. For a more accurate scan, ask an AI assistant that has the [jookoi-fallout2-modder skill](" + SKILL + "), or run the [scripts](" + SKILL + "/scripts) yourself.",
    "",
    "<details>",
    "<summary>How to run the scripts in a Windows terminal (PowerShell)</summary>",
    "",
    "Needs [Python 3](https://www.python.org/downloads/) and [Git](https://git-scm.com/download/win). Replace the `C:\\...` paths with your own. The checks do not change your mod.",
    "",
    "Get the scripts once:",
    "",
    "```powershell",
    "git clone https://github.com/equilerex/jookoi-fallout2-modder.git",
    "cd jookoi-fallout2-modder\\.agents\\skills\\jookoi-fallout2-modder\\scripts",
    "```",
    "",
    "**Whole mod, the main check** (compiled scripts and dialog files). `--engine` is `ce`, `sfall` or `dual`:",
    "",
    "```powershell",
    "python validate_mod.py --mod-dir \"C:\\MyMod\" --game-dir \"C:\\Games\\Fallout2\" --engine ce --lang english --report-md \"C:\\reports\\audit.md\"",
    "```",
    "",
    "**Single checks:**",
    "",
    "```powershell",
    "# which tools and folders were found, and what is missing. Run this first if something fails",
    "python f2_info.py",
    "",
    "# .msg syntax: braces, duplicate ids, too long fields. Needs Python only",
    "python msg_lint.py \"C:\\MyMod\\text\\english\" --report-md \"C:\\reports\\msg-lint.md\"",
    "",
    "# lines a translation is missing compared with English",
    "python msg_compare.py \"C:\\MyMod\\text\" --reference english --report-md \"C:\\reports\\translations.md\"",
    "",
    "# one script source against an engine. Needs compile.exe (sslc)",
    "python check_ssl.py \"C:\\MyMod\\source\\myscript.ssl\" --engine ce --compiler \"C:\\tools\\compile.exe\" --headers \"C:\\tools\\headers\"",
    "",
    "# decompile .int files to read the code. Needs int2ssl.exe",
    "python decompile.py \"C:\\MyMod\\scripts\" --out \"C:\\reports\\decompiled\" --decompiler \"C:\\tools\\int2ssl.exe\"",
    "",
    "# list sources that are not compiled or out of date. Needs compile.exe",
    "python build_sources.py \"C:\\MyMod\" --list",
    "```",
    "",
    "**This report again, without the browser** (needs [Node.js](https://nodejs.org/)):",
    "",
    "```powershell",
    "node build-dependency-graph.js \"C:\\MyMod\" --engine ce --export \"C:\\reports\\issues.md\"",
    "```",
    "",
    "Every script lists its options with `--help`.",
    "",
    "</details>",
    "",
  ];

  function issuesMarkdown(data, everything) {
    const all = issues(data, everything);
    const nodes = new Map(data.nodes.map((n) => [n.label, n]).filter(([, n]) => n.kind === "script"));
    const scripts = (rows) => new Set(rows.map((i) => i.script)).size;
    const count = (severity) => all.filter((i) => i.severity === severity).length;
    const known = new Set(CATEGORIES.flatMap(([, checks]) => Object.keys(checks)));
    const rest = [...new Set(all.map((i) => i.check).filter((check) => !known.has(check)))];
    const categories = [...CATEGORIES, ["Other", Object.fromEntries(rest.map((check) => [check, [check, ""]]))]]
      .map(([name, checks]) => [name, Object.entries(checks).map(([check, [title, verify]]) => ({ check, title, verify, rows: all.filter((i) => i.check === check) })).filter((g) => g.rows.length)])
      .filter(([, groups]) => groups.length);
    const out = ["# Issues: " + data.project, "", "Engine: " + data.engine + ". " + scripts(all) + " scripts, " + count("error") + " errors, " + count("warning") + " warnings.", "",
      "Found by reading the files. Whether the game reaches the code is not checked. Tick a box once you have verified it.", "", ...DEEPER_SCAN];
    if (categories.length) {
      out.push("| Category | Problem | Findings | Scripts |", "|---|---|---:|---:|");
      for (const [name, groups] of categories) for (const g of groups) out.push("| " + name + " | " + g.title + " | " + g.rows.length + " | " + scripts(g.rows) + " |");
      out.push("");
    } else out.push("No problems found.", "");
    for (const [name, groups] of categories) {
      out.push("## " + name, "");
      for (const g of groups) {
        out.push("### " + g.title + " (" + g.rows.length + ")", "", (g.verify ? "Verify: " + g.verify + " " : "") + "Check id: `" + g.check + "`.", "");
        for (const script of new Set(g.rows.map((i) => i.script))) {
          const rows = g.rows.filter((i) => i.script === script), node = nodes.get(script);
          const about = [rows[0].description, node && node.town, /^(no use found|not in scripts\.lst)$/.test(rows[0].attachment) ? rows[0].attachment : ""].filter((part, i, parts) => part && parts.indexOf(part) === i);
          out.push("- [ ] **" + script + "**" + (about.length ? ": " + about.join(" · ") : "") + (rows[0].file ? " (`" + rows[0].file + "`)" : ""));
          /* the same message from several places is one line */
          const places = new Map();
          for (const i of rows) {
            const key = i.severity + ": " + i.message.replace(/\n/g, " ");
            if (!places.has(key)) places.set(key, []);
            if (i.procedure) places.get(key).push("`" + i.procedure + "`" + (i.offset ? " " + i.offset : ""));
          }
          for (const [message, at] of places) out.push("  - " + message + (at.length ? " (" + at.join(", ") + ")" : ""));
        }
        out.push("");
      }
    }
    const left = everything ? [] : data.nodes.filter((n) => n.kind === "script" && isUnused(n) && n.findings.some((f) => f.severity !== "not-checked"));
    if (left.length) {
      out.push("## Left out: nothing found that uses the script (" + left.length + ")", "", "No map, prototype or literal script call attaches these. A computed id at run time could.", "");
      for (const n of left) out.push("- " + n.label + " (" + n.props.attachment + "): " + n.findings.filter((f) => f.severity !== "not-checked").length);
      out.push("");
    }
    if (data.unused_variables && data.unused_variables.length) {
      out.push("## Global variables nothing scanned uses (" + data.unused_variables.length + ")", "", variableCaveat(data), "", data.unused_variables.map((v) => v.name).join(", "), "");
    }
    const partial = data.nodes.filter((n) => n.findings.some((f) => f.severity === "not-checked")).length;
    out.push("## Coverage", "", ...data.coverage.map((c) => "- " + c.domain + ": " + c.status + ". " + c.detail), "- partly checked nodes (values built at run time): " + partial,
      "- `.msg` file syntax and encoding are not checked here. [validate_mod.py](https://github.com/equilerex/jookoi-fallout2-modder/blob/main/.agents/skills/jookoi-fallout2-modder/scripts/validate_mod.py) does that, with `--report-md`.", "");
    return out.join("\n");
  }

  const variableCaveat = (data) => "No literal read, write or quest refers to these. The engine or a computed number still can." + (data.unscanned_scripts ? " " + data.unscanned_scripts + " scripts were not read as compiled code (source only, base game scripts off, or missing), so treat this list as incomplete evidence." : "");

  function issuesCsv(data, everything) {
    const columns = ["severity", "check", "script", "description", "attachment", "procedure", "offset", "message", "file"];
    /* a leading = + - @ would run as a formula in a spreadsheet */
    const cell = (value) => '"' + String(value).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"';
    return [columns.join(","), ...issues(data, everything).map((i) => columns.map((c) => cell(i[c])).join(","))].join("\r\n") + "\r\n";
  }

  /* Indented dependency tree. Nodes are expanded once, so cycles end; caller-provided depth bounds it. */
  function tree(data, start, depth) {
    const nodes = new Map(data.nodes.map((n) => [n.id, n]));
    const links = new Map(data.nodes.map((n) => [n.id, []]));
    for (const link of data.edges) {
      links.get(link.from).push(link);
      links.get(link.to).push(link);
    }
    const first = nodes.get(start) || data.nodes.find((n) => n.label.toLowerCase() === String(start).toLowerCase());
    if (!first) throw new Error("no node named " + start);
    const name = (n) => n.kind + " **" + n.label + "**" + (n.title ? " (" + n.title + ")" : "");
    const out = ["# Dependency tree: " + first.label, "", data.project + ", " + data.engine + ", " + depth + " levels.", "", "- " + name(first)];
    const seen = new Set([first.id]);
    /* level by level, so each node sits at its shortest distance, then printed as a tree */
    const children = new Map();
    let frontier = [first.id];
    for (let level = 1; level <= depth; level++) {
      const next = [];
      for (const id of frontier) {
        const own = links.get(id).filter((l) => FOLLOW.has(l.relation) || (level === 1 && l.relation === "calls"));
        const rows = [];
        for (const link of own) {
          const other = link.from === id ? link.to : link.from;
          if (seen.has(other)) continue;
          seen.add(other);
          next.push(other);
          rows.push({ id: other, relation: (link.from === id ? "" : "← ") + link.relation });
        }
        children.set(id, rows.sort((a, b) => a.relation.localeCompare(b.relation) || nodes.get(a.id).label.localeCompare(nodes.get(b.id).label)));
      }
      frontier = next;
    }
    const print = (id, indent) => {
      const rows = children.get(id);
      if (!Array.isArray(rows)) return;
      const calls = rows.filter((row) => row.relation === "calls").map((row) => nodes.get(row.id).label);
      for (const row of rows.filter((r) => r.relation !== "calls")) {
        out.push(indent + "- " + row.relation + ": " + name(nodes.get(row.id)));
        print(row.id, indent + "  ");
      }
      if (calls.length) out.push(indent + "- calls " + calls.length + " engine functions: " + calls.join(", "));
    };
    print(first.id, "  ");
    return out.join("\n") + "\n";
  }

  /* The same graph without dialog lines, quest wording and script descriptions. Place names stay. */
  function withoutText(data) {
    const copy = JSON.parse(JSON.stringify(data, (key, value) => (key === "lines" || key === "text" || key === "title" || key === "message_texts" ? undefined : value)));
    for (const node of copy.nodes) if (node.kind === "quest") node.label = "quest " + node.id.slice(6);
    return copy;
  }

  const api = { CHECKS, issues, issuesMarkdown, issuesCsv, tree, withoutText, isUnused, variableCaveat };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.F2Export = api;
})(typeof globalThis === "object" ? globalThis : this);
