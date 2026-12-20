/* Fallout 2 project scanner: folder of files in, dependency graph out.
 * Runs unchanged in the browser (file://) and in Node 18+. No dependencies.
 * File entry: { path, size, read(start, end) -> Promise<Uint8Array> } */
(function (root) {
  "use strict";

  const OP_INT = 0xc001, OP_FLOAT = 0xa001, OP_STRING = 0x9001, OP_DYNSTRING = 0x9801;
  const OPERAND = new Set([OP_INT, OP_FLOAT, OP_STRING, OP_DYNSTRING]);
  const CORE_LAST = 0x804b, O_FETCH = 0x8032, O_STORE = 0x8031, O_DUP = 0x801b, O_SWAPA = 0x8012;
  const MESSAGE_OPS = { message_str: [2, 0, 1], gsay_reply: [2, 0, 1], gsay_option: [4, 0, 1], gsay_message: [3, 0, 1], giq_option: [5, 1, 2] };
  const HOOK_OPS = { register_hook: 1, register_hook_proc: 2, register_hook_proc_spec: 2 };
  const SFALL_FUNC = new Map();
  for (let i = 0; i < 7; i++) SFALL_FUNC.set(0x8276 + i, i);
  SFALL_FUNC.set(0x8280, 7).set(0x8281, 8);
  const BASE_ARCHIVES = ["master.dat", "critter.dat", "f2_res.dat", "sfall.dat", "ce.dat"];
  const EVIDENCE_LIMIT = 20;
  /* calls that give an object a script: [argument count, which one is the script number] */
  const SCRIPT_ASSIGN = { set_script: [2, 1], create_object_sid: [4, 3], create_spatial: [4, 0] };

  const latin1 = new TextDecoder("latin1");
  const Story = typeof module === "object" ? require("./story.js") : root.F2Story;
  const themeOf = typeof module === "object" ? require("./themes.js") : root.F2Theme;

  function sweepBaseScripts(graph, { includeAll = false, canClassify = false } = {}) {
    const baseScripts = [...graph.nodes.values()].filter((node) => node.kind === "script" && node.props.base_archive);
    if (includeAll || !baseScripts.length || !canClassify) return {
      candidates: baseScripts.length,
      kept: baseScripts.length,
      omitted: 0,
      conservative: !includeAll && baseScripts.length > 0 && !canClassify,
      routeScriptIds: baseScripts.map((node) => node.id),
    };

    const unused = new Set(["no use found", "not in scripts.lst"]);
    const routeScripts = baseScripts.filter((node) => !unused.has(node.props.attachment));
    return {
      candidates: baseScripts.length,
      kept: routeScripts.length,
      omitted: baseScripts.length - routeScripts.length,
      conservative: false,
      routeScriptIds: routeScripts.map((node) => node.id),
    };
  }

  const isExcludedResourcePath = (filePath) => /(?:^|\/)(?:savegame|f2-sessions|f2-checkpoints|f2-timeouts)(?:\/|$)/i.test(String(filePath).replace(/\\/g, "/"));

  /* ---------- API index ---------- */

  function parseApiIndex(tsv) {
    const lines = tsv.split(/\r?\n/).filter(Boolean);
    const head = lines.shift().split("\t");
    const index = { byOpcode: new Map(), byMetarule: new Map(), byHook: new Map(), byName: new Map() };
    const push = (map, key, value) => (map.get(key) || map.set(key, []).get(key)).push(value);
    for (const line of lines) {
      const cells = line.split("\t");
      const row = Object.fromEntries(head.map((name, i) => [name, cells[i] || ""]));
      push(index.byName, row.name, row);
      if ((row.kind === "vanilla" || row.kind === "sfall opcode") && row.opcode) push(index.byOpcode, parseInt(row.opcode, 16), row);
      else if (row.kind === "metarule" && row.opcode.includes("/")) {
        const [base, arity] = row.opcode.split("/");
        const [low, high] = arity.includes("-") ? arity.split("-").map(Number) : [Number(arity), Number(arity)];
        push(index.byMetarule, base, { low, high, row });
      } else if (row.kind === "hook" && /^\d+$/.test(row.opcode)) index.byHook.set(Number(row.opcode), row);
    }
    return index;
  }

  function stackEffect(index, op) {
    if (OPERAND.has(op)) return [0, 1];
    if (op >= 0x8033 && op <= 0x8042) return [2, 1];
    if ((op >= 0x8043 && op <= 0x8046) || op === O_FETCH || op === O_SWAPA) return [1, 1];
    if (op === O_DUP) return [1, 2];
    if (op <= CORE_LAST) return null;
    const row = (index.byOpcode.get(op) || [])[0];
    if (!row) return null;
    const signature = row.args.trim();
    const counted = /^\((\d+) args\)/.exec(signature);
    let argc;
    if (counted) argc = Number(counted[1]);
    else {
      const inner = /^\(([^]*?)\)\s*(->|$)/.exec(signature);
      if (!inner) return null;
      const body = inner[1].trim();
      argc = !body || body === "void" ? 0 : body.split(",").length;
    }
    return [argc, /->\s*void/.test(signature) ? 0 : 1];
  }

  /* ---------- .int ---------- */

  function parseInt2(bytes) {
    if (bytes.length < 0x2e + 8) throw new Error("too small to be a compiled script (" + bytes.length + " bytes)");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const procCount = view.getUint32(0x2a);
    if (procCount > 5000 || 0x2e + 24 * procCount > bytes.length) throw new Error("procedure count " + procCount + " is not plausible");
    let pos = 0x2e + 24 * procCount;
    const readTable = () => {
      const size = view.getUint32(pos);
      pos += 4;
      const entries = new Map();
      if (size === 0xffffffff) return entries;
      if (pos + size + 4 > bytes.length) throw new Error("table runs past the end of the file");
      for (let at = 0; at + 2 <= size; ) {
        const length = view.getUint16(pos + at);
        const raw = latin1.decode(bytes.subarray(pos + at + 2, pos + at + 2 + length));
        entries.set(at + 6, raw.split("\0")[0]);
        at += 2 + length;
      }
      pos += size + 4;
      return entries;
    };
    const names = readTable();
    const strings = readTable();
    const procs = [];
    /* In table order: a procedure argument in the code is an index into this. */
    const procNames = [];
    for (let i = 0; i < procCount; i++) {
      const base = 0x2e + 24 * i;
      const name = names.get(view.getUint32(base)) || "?";
      procNames.push(name);
      if (!/^\.+$/.test(name)) procs.push({ name, body: view.getUint32(base + 16) });
    }
    procs.sort((a, b) => a.body - b.body);
    const code = [], indexAt = new Map();
    while (pos < bytes.length) {
      const offset = pos, op = view.getUint16(pos);
      let value = null;
      indexAt.set(offset, code.length);
      if (OPERAND.has(op)) {
        value = op === OP_INT ? view.getInt32(pos + 2) : view.getUint32(pos + 2);
        pos += 6;
      } else {
        if (op < 0x8000 || op >= 0x8400) throw new Error("bad opcode 0x" + op.toString(16) + " at 0x" + offset.toString(16));
        pos += 2;
      }
      code.push([offset, op, value]);
    }
    return { procs, procNames, strings, code };
  }

  /* Instructions that build each argument of the call at code[k], walking back over stack effects. */
  function argumentGroups(script, index, k, argc) {
    const groups = [];
    let at = k - 1;
    for (let arg = 0; arg < argc; arg++) {
      const end = at;
      for (let need = 1; need > 0; at--) {
        if (at < 0) return null;
        const effect = stackEffect(index, script.code[at][1]);
        if (!effect || effect[1] === 0) return null;
        need += effect[0] - effect[1];
      }
      groups.unshift([at + 1, end]);
    }
    return groups;
  }

  function literal(script, group) {
    if (!group || group[0] !== group[1]) return null;
    const [, op, value] = script.code[group[0]];
    if (op === OP_INT) return { int: value };
    if (op === OP_STRING) return { str: script.strings.get(value) || "" };
    return null;
  }

  /* What each procedure says, offers, calls and changes, and under which conditions.
   * Conditions are read back from the compiled `if` jumps, so no source is needed. */
  const DIALOG_OPS = {
    gsay_reply: ["replies", { list: 0, msg: 1 }],
    gsay_message: ["replies", { list: 0, msg: 1 }],
    gsay_option: ["options", { list: 0, msg: 1, to: 2, reaction: 3 }],
    giq_option: ["options", { iq: 0, list: 1, msg: 2, to: 3, reaction: 4 }],
  };
  const REACTIONS = { 49: "good", 50: "neutral", 51: "bad" };
  /* Calls that change what the player can do next. */
  const EFFECT = /^(set_(global|local|map)_var|obj_(lock|unlock|open|close|jam_lock)|jam_lock|mark_area_known|wm_area_set_pos|load_map|give_exp_points|add_obj_to_inven|add_mult_objs_to_inven|rm_obj_from_inven|rm_mult_objs_from_inven|move_obj_inven_to_obj|item_caps_adjust|create_object_sid|destroy_object|destroy_mult_objs|kill_critter|critter_add_trait|critter_injure|critter_heal|attack_complex|gdialog_mod_barter|set_obj_visibility|game_ui_disable|endgame_slideshow|endgame_movie|start_gdialog|set_exit_grids|party_add|party_remove|set_critter_stat|critter_mod_skill|add_timer_event|reg_anim_func)$/;
  const BINARY = ["==", "!=", "<=", ">=", "<", ">", "+", "-", "*", "/", "%", "and", "or", "bwand", "bwor", "bwxor"];
  const TEXT_LIMIT = 160;

  function traceProcedures(script, index) {
    const { procs, procNames, code, strings } = script;
    const text = (value) => (value ? (value.text.length > TEXT_LIMIT ? value.text.slice(0, TEXT_LIMIT) + "…" : value.text) : "?");
    const number = (value) => (value && value.int !== undefined ? value.int : null);
    // Keep declared empty handlers in the graph: empty procedures can be valid dialogue exits.
    const out = Object.fromEntries([...new Set(procNames.filter(Boolean))].map((name) => [name, {}]));
    let next = 0, stack = [], guards = [], joins = [], current = null;
    const when = () => (guards.length ? guards.map((guard) => text(guard.condition)) : undefined);
    const add = (list, entry) => {
      const found = out[current] || (out[current] = {});
      const conditions = when();
      if (conditions) entry.when = conditions;
      (found[list] || (found[list] = [])).push(entry);
    };
    const addRaw = (list, entry) => {
      const found = out[current] || (out[current] = {});
      (found[list] || (found[list] = [])).push(entry);
    };
    const blockStarts = {};
    const markBlock = (procName, off) => {
      if (!procName || off === null || off === undefined) return;
      (blockStarts[procName] || (blockStarts[procName] = new Set())).add(off);
    };
    const pop = () => stack.pop();
    const negate = (value) => ({ text: "not (" + text(value) + ")", negated: value });

    for (let k = 0; k < code.length; k++) {
      const [offset, op, operand] = code[k];
      while (next < procs.length && procs[next].body <= offset) {
        current = procs[next++].name;
        markBlock(current, procs[next - 1].body);
        stack = []; guards = []; joins = [];
      }
      if (current === null) continue;
      /* end of a short-circuit `and` / `or`: the right side is on top */
      while (joins.length && joins[joins.length - 1].at <= offset) {
        const join = joins.pop(), right = pop();
        stack.push({ text: "(" + text(join.left) + " " + join.operator + " " + text(right) + ")" });
      }
      guards = guards.filter((guard) => guard.until > offset);

      if (op === OP_INT) stack.push({ text: String(operand), int: operand });
      else if (op === OP_STRING) stack.push({ text: JSON.stringify(strings.get(operand) || ""), str: strings.get(operand) || "" });
      else if (op === OP_FLOAT || op === OP_DYNSTRING) stack.push({ text: op === OP_FLOAT ? "float" : "string" });
      else if (op === 0x802f || op === 0x8030) {
        const condition = pop(), target = number(pop());
        if (target === null) { stack = []; continue; }
        markBlock(current, target);
        if (code[k + 1]) markBlock(current, code[k + 1][0]);
        addRaw("branches", { offset, target, condition: text(condition) });
        if (code[k + 1] && code[k + 1][1] === 0x801a) {
          const or = condition && condition.negated;
          joins.push({ at: target, left: or || condition, operator: or ? "or" : "and" });
        } else guards.push({ condition, until: target });
      } else if (op === 0x8004) {
        const end = number(pop()), last = guards[guards.length - 1];
        if (end !== null) {
          markBlock(current, end);
          if (code[k + 1]) markBlock(current, code[k + 1][0]);
        }
        if (end !== null && last && last.until === offset + 2 && end > last.until) guards[guards.length - 1] = { condition: negate(last.condition), until: end };
      } else if (op === 0x8005) {
        const called = number(pop()), argc = number(pop()) || 0;
        stack.length = Math.max(0, stack.length - argc);
        const name = procNames[called];
        if (name) add("calls", { to: name, offset });
        stack.push({ text: (name || "?") + "()" });
      } else if (op === O_FETCH || op === O_SWAPA) {
        const at = pop();
        stack.push({ text: (op === O_FETCH ? "local" : "script_variable") + "[" + text(at) + "]" });
      } else if (op === 0x8014) {
        /* a variable exported by another script, named by the string just pushed */
        const name = pop();
        stack.push({ text: name ? name.text.replace(/^"|"$/g, "") : "?" });
      } else if (op === O_STORE || op === 0x8013 || op === 0x8015) {
        const val = pop(), dst = pop();
        const kind = op === O_STORE ? "frame" : op === 0x8013 ? "script" : "export";
        add("writes", { offset, kind, target: text(dst), value: text(val) });
      }
      else if (op === O_DUP) stack.push(stack[stack.length - 1]);
      else if (op === 0x8018) { const a = pop(), b = pop(); stack.push(a, b); }
      else if (op === 0x801a || op === 0x800d) pop();
      else if (op >= 0x8033 && op <= 0x8042) {
        const right = pop(), left = pop();
        stack.push({ text: "(" + text(left) + " " + BINARY[op - 0x8033] + " " + text(right) + ")" });
      } else if (op >= 0x8043 && op <= 0x8046) {
        const value = pop();
        stack.push(op === 0x8045 ? negate(value) : { text: (op === 0x8046 ? "-" : op === 0x8043 ? "bwnot " : "floor ") + text(value) });
      } else if (op > CORE_LAST) {
        const row = (index.byOpcode.get(op) || [])[0], effect = stackEffect(index, op);
        if (!row || !effect) { stack = []; continue; }
        const args = effect[0] ? stack.splice(Math.max(0, stack.length - effect[0])) : [];
        while (args.length < effect[0]) args.unshift(undefined);
        const name = row.name, dialog = DIALOG_OPS[name];
        if (dialog) {
          const [list, at] = dialog;
          const messageListId = number(args[at.list]);
          const msg = number(args[at.msg]);
          const entry = { messageListId, msg, offset };
          if (entry.msg === null) entry.msg_expression = text(args[at.msg]);
          entry.messageStatus = args[at.msg]?.str !== undefined ? "direct-string" : messageListId !== null && msg !== null ? "resolved" : "unresolved";
          if (at.to !== undefined) {
            const to = number(args[at.to]);
            entry.to = to === null ? null : procNames[to] ?? null;
            entry.toProcedureIndex = to;
            entry.handlerStatus = to === null ? "unresolved" : to === 0 ? "non-dispatchable" : entry.to ? "resolved" : "unresolved";
            entry.reaction = REACTIONS[number(args[at.reaction])] ?? null;
            if (at.iq !== undefined) entry.iq = number(args[at.iq]);
          }
          add(list, entry);
        } else if (EFFECT.test(name)) {
          const mapped = args.map(text);
          add("effects", { do: name, args: mapped, offset });
          if (name === "set_global_var" || name === "set_local_var" || name === "set_map_var") {
            add("writes", { offset, kind: name.slice(4, -4), target: mapped[0] ?? "?", value: mapped[1] ?? "?" });
          }
        }
        if (effect[1]) stack.push({ text: args.length ? name + "(" + args.map(text).join(", ") + ")" : name });
      } else if (op !== 0x800c && op !== 0x8000 && op !== 0x8002 && op !== 0x8003) stack = [];
    }
    for (const [procName, starts] of Object.entries(blockStarts)) {
      if (out[procName]) out[procName].blocks = [...starts].sort((a, b) => a - b);
    }
    return out;
  }

  const STATS = ["strength", "perception", "endurance", "charisma", "intelligence", "agility", "luck"];

  /* Global variable numbers become names once the .gam file is read, primary stat numbers right away. */
  function nameNumbers(nodes) {
    const names = new Map();
    for (const node of nodes) if (node.kind === "variable") names.set(node.props.number, node.label);
    /* most strings have neither pattern, and two regex passes over millions of them was the top cost of a scan */
    const rename = (value) => value.indexOf("global_var(") < 0 && value.indexOf("get_critter_stat(") < 0 ? value :
      value
        .replace(/(\bglobal_var\()(\d+)(\))/g, (all, open, number, close) => open + (names.get(Number(number)) || number) + close)
        .replace(/(\bget_critter_stat\([a-z_]+, )([0-6])(\))/g, (all, open, stat, close) => open + STATS[stat] + close);
    const walk = (value) => {
      if (Array.isArray(value)) return value.forEach((item, at) => (typeof item === "string" ? (value[at] = rename(item)) : walk(item)));
      if (value && typeof value === "object") Object.values(value).forEach(walk);
    };
    for (const node of nodes) {
      if (!node.props.procedures) continue;
      walk(node.props.procedures);
      for (const procedure of Object.values(node.props.procedures)) {
        for (const effect of procedure.effects || []) {
          if (effect.do === "set_global_var" && names.has(Number(effect.args[0]))) effect.args[0] = names.get(Number(effect.args[0]));
        }
      }
    }
  }

  /* ---------- resources ---------- */

  async function inflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function openDat(file) {
    const u32 = (bytes, at) => new DataView(bytes.buffer, bytes.byteOffset + at, 4).getUint32(0, true);
    if (file.size < 16) throw new Error("too small for a DAT2 archive");
    const tail = await file.read(file.size - 8, file.size);
    const treeSize = u32(tail, 0);
    if (u32(tail, 4) !== file.size || treeSize < 4 || treeSize > file.size - 8) throw new Error("not a Fallout 2 DAT2 archive");
    const tree = await file.read(file.size - 8 - treeSize, file.size - 8);
    const entries = [];
    for (let pos = 4, i = 0, count = u32(tree, 0); i < count; i++) {
      const length = u32(tree, pos);
      const name = latin1.decode(tree.subarray(pos + 4, pos + 4 + length)).replace(/\\/g, "/");
      pos += 4 + length;
      const packed = tree[pos] === 1, stored = u32(tree, pos + 5), offset = u32(tree, pos + 9);
      pos += 13;
      entries.push({ path: name, read: async () => {
        const raw = await file.read(offset, offset + stored);
        return packed ? inflate(raw) : raw;
      } });
    }
    return entries;
  }

  /* Higher rank wins. Mirrors the CE order: patch folders, mods, patchNNN.dat, base archives. */
  function layerOf(path, modOrder) {
    const lower = path.toLowerCase();
    const name = lower.split("/").pop();
    const mod = /(?:^|\/)mods\/([^/]+)/.exec(lower);
    if (mod) return { rank: 700 + Math.max(0, modOrder.indexOf(mod[1])), base: false };
    if (name.endsWith(".dat")) {
      const patch = /^patch(\d{3})\.dat$/.exec(name);
      if (patch) return { rank: 500 + Number(patch[1]) / 10, base: false };
      const base = BASE_ARCHIVES.indexOf(name);
      return base >= 0 ? { rank: 100 + base, base: true } : { rank: 600, base: false };
    }
    return { rank: /(^|\/)data\//.test(lower) ? 800 : 900, base: false };
  }

  const resourceKey = (path) => {
    const lower = path.toLowerCase();
    const found = /^(?:.*\/)?((?:scripts|text|maps|data|proto)\/.*)$/.exec(lower);
    return found ? found[1] : lower;
  };
  const extension = (path) => (/\.([a-z0-9]+)$/i.exec(path) || [, ""])[1].toLowerCase();
  const stem = (path) => path.split("/").pop().replace(/\.[^.]*$/, "");

  /* ---------- graph ---------- */

  const RANK = { ok: 0, "not-checked": 1, warning: 2, error: 3 };

  function createGraph() {
    const nodes = new Map(), edges = new Map();
    function node(kind, key, label, props) {
      const id = kind + ":" + String(key).toLowerCase();
      let found = nodes.get(id);
      if (!found) nodes.set(id, (found = { id, kind, label: label || String(key), status: "ok", props: {}, findings: [] }));
      Object.assign(found.props, props);
      return found;
    }
    function edge(from, relation, to, evidence) {
      const id = from.id + "|" + relation + "|" + to.id;
      let found = edges.get(id);
      if (!found) edges.set(id, (found = { from: from.id, to: to.id, relation, count: 0, evidence: [] }));
      found.count++;
      if (evidence && (evidence.message_id !== undefined || evidence.spatial || found.evidence.length < EVIDENCE_LIMIT)) found.evidence.push(evidence);
    }
    function finding(target, severity, check, message, where) {
      if (RANK[severity] > RANK[target.status]) target.status = severity;
      if (target.findings.length < 200) target.findings.push(Object.assign({ severity, check, message }, where));
    }
    return { nodes, edges, node, edge, finding };
  }

  function resolveMessageString(value, list, id, text) {
    return resolveMessageStrings(value, new Map([[list + ":" + id, text]]));
  }

  function resolveMessageStrings(value, lookup) {
    if (!lookup?.size) return value;
    const pattern = /message_str\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)/gi;
    if (typeof value === "string") return value.replace(pattern, (call, list, id) => {
      const text = lookup.get(Number(list) + ":" + Number(id));
      return text === undefined ? call : JSON.stringify(text);
    });
    if (Array.isArray(value)) return value.map((item) => resolveMessageStrings(item, lookup));
    if (value && typeof value === "object") {
      for (const key of Object.keys(value)) value[key] = resolveMessageStrings(value[key], lookup);
    }
    return value;
  }

  function engineProblem(row, engine) {
    const value = row[engine];
    if (value === "no") return ["error", "is not available on " + engine];
    if (value === "stub") return ["error", "is a stub on " + engine];
    if (value === "partial") return ["warning", "works only partly on " + engine];
    return null;
  }

  function scanCompiled(script, context) {
    const { graph, index, engine, target, messageRefs, varRefs, runtime } = context;
    const procs = script.procs;
    const procAt = (offset) => {
      let low = 0, high = procs.length;
      while (low < high) {
        const mid = (low + high) >> 1;
        if (procs[mid].body <= offset) low = mid + 1;
        else high = mid;
      }
      return low ? procs[low - 1].name : "(startup code)";
    };
    /* What the script asks the engine for. Asking for a CE-only function (or a computed name) tells the
     * engines apart, so it can guard anything. Any other question only guards the function it names. */
    const probed = new Set();
    let enginesApart = false;
    script.code.forEach(([, op], k) => {
      if (SFALL_FUNC.get(op) !== 1) return;
      const groups = argumentGroups(script, index, k, 2);
      const asked = groups && literal(script, groups[0]);
      if (!asked || (asked.str !== "metarule_exist" && asked.str !== "opcode_exists")) return;
      const subject = literal(script, groups[1]);
      if (!subject) return void (enginesApart = true);
      const rows = subject.str !== undefined ? index.byName.get(subject.str) : index.byOpcode.get(subject.int);
      for (const row of rows || []) {
        probed.add(row.name);
        if (row.sfall === "no" && row.ce === "yes") enginesApart = true;
      }
    });
    /* "function in procedure" -> how often its arguments could not be read from the file */
    const untraced = new Map();
    const miss = (call, procedure) => {
      const key = call + " in " + procedure;
      untraced.set(key, (untraced.get(key) || 0) + 1);
    };

    const useApi = (row, where) => {
      const api = graph.node("api", row.name, row.name, { theme: themeOf(row.name), api_kind: row.kind, arguments: row.args, source: row.source, note: row.note || undefined });
      const problem = engineProblem(row, engine);
      graph.edge(target, "calls", api, where);
      if (!problem) return;
      const text = "'" + row.name + "' " + problem[1] + (row.alternative ? ". Use instead: " + row.alternative : "");
      if (RANK[problem[0]] > RANK[api.status]) api.status = problem[0];
      if (problem[0] === "error" && (enginesApart || probed.has(row.name))) graph.finding(target, "warning", "engine-call-may-be-guarded", text + ". Script probes engine features, check the guard", where);
      else graph.finding(target, problem[0], "engine-support", text, where);
    };

    script.code.forEach(([offset, op], k) => {
      if (OPERAND.has(op) || op <= CORE_LAST) return;
      const where = { procedure: procAt(offset), offset };
      const rows = index.byOpcode.get(op);
      if (!rows) return graph.finding(target, "error", "opcode-unknown", "opcode 0x" + op.toString(16) + " is not in the API index", where);
      const name = rows[0].name;

      if (SFALL_FUNC.has(op)) {
        const arity = SFALL_FUNC.get(op);
        const groups = argumentGroups(script, index, k, arity + 1);
        const called = groups && literal(script, groups[0]);
        if (!called || called.str === undefined) return miss(name, where.procedure);
        const known = index.byMetarule.get(called.str);
        if (!known) return graph.finding(target, "error", "metarule-unknown", "sfall_func" + arity + "(\"" + called.str + "\") is not a known metarule", where);
        const match = known.find((entry) => entry.low <= arity && arity <= entry.high);
        if (!match) graph.finding(target, "warning", "metarule-arity", "metarule '" + called.str + "' called with " + arity + " argument(s), index lists other counts", where);
        return useApi((match || known[0]).row, where);
      }
      useApi(rows[0], where);

      if (SCRIPT_ASSIGN[name]) {
        const [argc, idAt] = SCRIPT_ASSIGN[name];
        const groups = argumentGroups(script, index, k, argc);
        const id = groups && literal(script, groups[idAt]);
        if (!id || id.int === undefined) runtime.computed++;
        else if (id.int > 0) {
          const line = (id.int & 0x0fffffff) - 1;
          (runtime.ids.get(line) || runtime.ids.set(line, new Set()).get(line)).add(target.id.slice(7));
        }
      }
      if (name === "global_var" || name === "set_global_var") {
        const groups = argumentGroups(script, index, k, name === "global_var" ? 1 : 2);
        const number = groups && literal(script, groups[0]);
        if (!number || number.int === undefined) return miss(name, where.procedure);
        const value = name === "global_var" ? undefined : literal(script, groups[1]);
        varRefs.push({ target, number: number.int, value: value === undefined ? undefined : value && value.int !== undefined ? value.int : null, where });
      } else if (HOOK_OPS[name]) {
        const groups = argumentGroups(script, index, k, HOOK_OPS[name]);
        const number = groups && literal(script, groups[0]);
        if (!number || number.int === undefined) return miss(name, where.procedure);
        const row = index.byHook.get(number.int);
        const hook = graph.node("hook", number.int, row ? row.name : "hook " + number.int);
        graph.edge(target, "registers hook", hook, where);
        const problem = row ? engineProblem(row, engine) : ["error", "is not in the API index"];
        if (problem) {
          if (RANK[problem[0]] > RANK[hook.status]) hook.status = problem[0];
          graph.finding(target, problem[0], "hook-support", hook.label + " " + problem[1], where);
        }
      } else if (MESSAGE_OPS[name]) {
        const [argc, listAt, idAt] = MESSAGE_OPS[name];
        const groups = argumentGroups(script, index, k, argc);
        const list = groups && literal(script, groups[listAt]);
        const id = groups && literal(script, groups[idAt]);
        if (id && id.str !== undefined) return;
        if (list && id && list.int !== undefined && id.int !== undefined) messageRefs.push({ target, list: list.int, id: id.int, where });
        else miss(name, where.procedure);
      }
    });
    const procedures = traceProcedures(script, index);
    target.props.procedureTable = script.procNames.map((name, procedureIndex) => ({ procedureIndex, name: name || null }));
    if (Object.keys(procedures).length) target.props.procedures = procedures;
    if (untraced.size) {
      const total = [...untraced.values()].reduce((a, b) => a + b, 0);
      const calls = [...untraced].map(([key, count]) => "• " + key + (count > 1 ? " ×" + count : ""));
      graph.finding(target, "not-checked", "not-literal", total + " call(s) build their arguments at run time, so they were not checked:\n" + calls.join("\n"));
    }
  }

  /* Source without a compiled .int: include and name matching only. */
  function scanSource(text, context) {
    const { graph, index, engine, target } = context;
    /* strings are matched too, so that "//" or "/*" inside one does not start a comment */
    const code = text.replace(/("(?:\\.|[^"\\\n])*")|\/\*[^]*?\*\/|\/\/[^\n]*/g, (match, string) => string || " ");
    for (const match of code.matchAll(/^\s*#include\s+["<]([^">]+)[">]/gm)) {
      const name = match[1].replace(/\\/g, "/").split("/").pop();
      graph.edge(target, "includes", graph.node("header", name, name));
    }
    const words = new Set(code.replace(/"(\\.|[^"\\])*"/g, " ").match(/\b[A-Za-z_]\w*\b/g));
    for (const word of words) {
      const row = (index.byName.get(word) || []).find((entry) => entry.kind !== "hook");
      if (!row) continue;
      const api = graph.node("api", row.name, row.name, { theme: themeOf(row.name), api_kind: row.kind, arguments: row.args, source: row.source });
      graph.edge(target, "mentions", api);
      const problem = engineProblem(row, engine);
      if (problem) graph.finding(target, "warning", "engine-support-source", "'" + word + "' " + problem[1] + " (source text match, guards not evaluated)");
    }
  }

  async function scanProject(files, options) {
    const engine = options.engine || "ce";
    const includeAllBaseScripts = Boolean(options.includeBase);
    files = files.filter((file) => !isExcludedResourcePath(file.path));
    const index = options.index || parseApiIndex(options.apiTsv);
    const progress = options.progress || (async () => {});
    const graph = createGraph();
    const coverage = [], problems = [];
    files = files.map((file) => Object.assign({}, file, { path: file.path.replace(/\\/g, "/"), read: file.read }));

    const modOf = (path) => ((/(?:^|\/)mods\/([^/]+)\//i.exec(path) || /(?:^|\/)mods\/([^/]+\.dat)$/i.exec(path) || [])[1] || "").toLowerCase();
    /* mods/mods_order.txt is the list of what the engine loads; a line with ; or # is skipped (CE sfall_ext.cc) */
    const orderFile = files.find((file) => /(^|\/)mods\/mods_order\.txt$/i.test(file.path));
    let modOrder, unloaded = [];
    if (orderFile) {
      modOrder = latin1.decode(await orderFile.read(0, orderFile.size)).split(/\r?\n/).map((line) => line.trim().toLowerCase()).filter((line) => line && !/[;#]/.test(line));
      unloaded = [...new Set(files.map((file) => modOf(file.path)).filter((name) => name && !modOrder.includes(name)))];
      files = files.filter((file) => !unloaded.includes(modOf(file.path)));
    } else {
      modOrder = [...new Set(files.map((file) => modOf(file.path)).filter(Boolean))].sort();
    }

    const resources = [];
    let hasBase = false;
    for (const file of files) {
      const layer = layerOf(file.path, modOrder);
      if (extension(file.path) !== "dat" || /(^|\/)worldmap\.dat$/i.test(file.path)) {
        resources.push({ key: resourceKey(file.path), path: file.path, from: "loose", modified: file.modified, rank: layer.rank, base: layer.base, read: () => file.read(0, file.size) });
        continue;
      }
      await progress("Reading archive " + file.path);
      try {
        for (const entry of await openDat(file)) {
          resources.push({ key: resourceKey(entry.path), path: file.path + ":" + entry.path, from: file.path, rank: layer.rank, base: layer.base, read: entry.read });
        }
        if (/(^|\/)master\.dat$/i.test(file.path)) hasBase = true;
      } catch (error) {
        problems.push(file.path + ": " + error.message);
      }
    }
    /* within one layer, a live folder beats a kept older copy */
    const stale = (path) => /\b(old|backup|bak|originals?|disused|un ?touched|obsolete)\b[^/]*\//i.test(path) ? 1 : 0;
    resources.sort((a, b) => b.rank - a.rank || stale(a.path) - stale(b.path));
    const winners = new Map();
    for (const resource of resources) if (!winners.has(resource.key)) winners.set(resource.key, resource);

    /* one unreadable file is reported and skipped, it does not end the scan */
    const readOrReport = async (resource) => {
      try {
        return await resource.read();
      } catch (error) {
        problems.push(resource.path + ": " + error.message);
        return null;
      }
    };

    const listFile = winners.get("scripts/scripts.lst") || resources.find((r) => r.key.endsWith("/scripts.lst") || r.key === "scripts.lst");
    const listBytes = listFile ? await readOrReport(listFile) : null;
    const scriptLines = listBytes ? latin1.decode(listBytes).split("\n") : [];
    const scriptList = listBytes ? scriptLines.map((line) => stem(line.split(/[;#]/)[0].trim())) : null;
    const scriptListIndices = new Map();
    if (scriptList) scriptList.forEach((name, index) => {
      const key = name.toLowerCase();
      if (!key) return;
      (scriptListIndices.get(key) || scriptListIndices.set(key, []).get(key)).push(index + 1);
    });
    const scriptListProps = (name) => {
      if (!scriptList) return { listed: undefined };
      const indices = scriptListIndices.get(name.toLowerCase()) || [];
      return { listed: indices.length > 0, scriptListIndices: indices, ...(indices.length === 1 ? { scriptListIndex: indices[0] } : {}) };
    };

    /* two files of one name in the same layer: only one is scanned, and the engine may use the other */
    const sameName = new Map();
    for (const resource of resources) {
      const kind = extension(resource.key);
      if (kind !== "int" && kind !== "ssl") continue;
      const id = resource.rank + "|" + stem(resource.key) + "." + kind;
      (sameName.get(id) || sameName.set(id, []).get(id)).push(resource.path);
    }
    const clashes = [...sameName.values()].filter((paths) => paths.length > 1);

    /* one script per name: the highest layer wins */
    const compiled = new Map(), sources = new Map(), headers = [];
    for (const resource of resources) {
      const kind = extension(resource.key), name = stem(resource.key);
      if (kind === "int" && !compiled.has(name)) compiled.set(name, resource);
      else if (kind === "ssl" && !sources.has(name)) sources.set(name, resource);
      else if (kind === "h") headers.push(resource);
    }

    const messageRefs = [], varRefs = [], scripts = new Map(), runtime = { ids: new Map(), computed: 0 };
    let done = 0, failed = 0;
    for (const [name, resource] of compiled) {
      if (done++ % 100 === 0) await progress("Scanning compiled scripts " + done + " / " + compiled.size);
      const target = graph.node("script", name, stem(resource.path), { file: resource.path, base_archive: Boolean(resource.base), ...scriptListProps(name) });
      scripts.set(name, target);
      if (sources.has(name)) target.props.source_file = sources.get(name).path;
      try {
        scanCompiled(parseInt2(await resource.read()), { graph, index, engine, target, messageRefs, varRefs, runtime });
      } catch (error) {
        failed++;
        graph.finding(target, "error", "int-unparsable", error.message);
      }
    }
    let sourceOnly = 0;
    for (const [name, resource] of [...sources, ...headers.map((h) => [stem(h.key), h])]) {
      const isHeader = extension(resource.key) === "h";
      if (!isHeader && compiled.has(name)) continue;
      const fileName = resource.path.split("/").pop();
      const target = isHeader ? graph.node("header", fileName, fileName, { file: resource.path }) : graph.node("script", name, stem(resource.path), { file: resource.path, source_only: true, base_archive: Boolean(resource.base), ...scriptListProps(name) });
      if (!isHeader && sourceOnly++ % 100 === 0) await progress("Scanning sources " + sourceOnly);
      const bytes = await readOrReport(resource);
      if (bytes) scanSource(latin1.decode(bytes), { graph, index, engine, target });
    }

    /* file dates only: a fresh clone gives every file the same one */
    if (compiled.size || sources.size) {
      const date = (ms) => new Date(ms).toISOString().slice(0, 10);
      const built = [...compiled.values()].map((r) => r.modified).filter(Boolean);
      const newest = built.length ? built.reduce((a, b) => Math.max(a, b)) : 0;
      const changed = [...sources].filter(([name, r]) => compiled.get(name) && r.modified > compiled.get(name).modified + 2000).length;
      const missing = [...sources.keys()].filter((name) => !compiled.has(name)).length;
      const parts = [];
      if (!compiled.size) parts.push("No compiled scripts: this graph is read from source and only shows includes and name matches. Compile for full results.");
      else {
        if (missing) parts.push(missing + " sources have no compiled script and are only partly read.");
        if (changed) parts.push(changed + " sources look changed after their build (by file date). The graph shows the compiled version.");
      }
      const notice = parts.length > 0;
      if (newest) parts.push("Newest compiled script: " + date(newest) + ".");
      if (parts.length) coverage.push({ domain: "build", status: notice ? "needs compiling" : "compiled", detail: parts.join(" "), notice });
    }

    await progress("Resolving " + messageRefs.length + " message references");
    const messageFiles = new Map();
    const messageTexts = Object.create(null);
    for (let refIndex = 0; refIndex < messageRefs.length; refIndex++) {
      if (refIndex && refIndex % 1000 === 0) await progress("Resolving message references " + refIndex.toLocaleString() + " / " + messageRefs.length.toLocaleString());
      const ref = messageRefs[refIndex];
      const base = scriptList && scriptList[ref.list - 1];
      if (!base) {
        const list = graph.node("message-list", ref.list, "message list " + ref.list);
        graph.edge(ref.target, "uses list", list, ref.where);
        const severity = scriptList ? "error" : "not-checked";
        graph.finding(list, severity, "list-unresolved", scriptList ? "not in scripts.lst" : "no scripts.lst in this project");
        graph.finding(ref.target, severity, "list-unresolved", "message list " + ref.list + " cannot be resolved", ref.where);
        continue;
      }
      const key = "text/" + (options.language || "english") + "/dialog/" + base.toLowerCase() + ".msg";
      let entry = messageFiles.get(key);
      if (!entry) {
        const resource = winners.get(key);
        const bytes = resource ? await readOrReport(resource) : null;
        entry = { node: graph.node("message-file", key, key, { file: resource && resource.path }), ids: bytes ? Story.parseMsg(bytes) : null, unreadable: Boolean(resource) && !bytes };
        messageFiles.set(key, entry);
      }
      if (entry.ids?.has(ref.id)) messageTexts[key + "#" + ref.id] = entry.ids.get(ref.id);
      graph.edge(ref.target, "uses message file", entry.node, Object.assign({ message_list_id: ref.list, message_id: ref.id }, ref.where));
      if (entry.unreadable) {
        graph.finding(ref.target, "not-checked", "msg-file-unreadable", key + " could not be read (id " + ref.id + ")", ref.where);
      } else if (!entry.ids) {
        const severity = hasBase ? "error" : "not-checked";
        graph.finding(entry.node, severity, "msg-file-missing", hasBase ? "no layer provides this file" : "not in the project; base game archives are not in this folder");
        graph.finding(ref.target, severity, "msg-file-missing", key + " is missing (id " + ref.id + ")", ref.where);
      } else if (!entry.ids.has(ref.id)) {
        /* a missing line is a finding on its file and its script, never a node of its own */
        graph.finding(entry.node, "error", "msg-id-missing", "id " + ref.id + " is not in " + key, ref.where);
        const own = ref.target.id.slice(7), other = base.toLowerCase() !== own && base.toLowerCase() !== "generic";
        graph.finding(ref.target, "error", "msg-id-missing", "id " + ref.id + " is not in " + key + (other ? ". That is another script's file: check the script number in the source" : ""), ref.where);
      }
      /* Lines are never nodes. The "uses message file" edge evidence (message_id, procedure, offset) groups them
       * under the script that asks for them, and message_texts holds each text once. */
    }

    messageFiles.clear();
    messageRefs.length = 0;

    /* scripts not read as compiled code (source only or absent): their variables are unknown */
    const unscanned = new Set([...(scriptList || []).map((n) => n.toLowerCase()), ...sources.keys()].filter((n) => n && !compiled.has(n))).size;
    const story = await Story.addStory({ engine, graph, winners, scripts, scriptLines, varRefs, runtime, progress, problems, language: options.language || "english" });
    nameNumbers([...graph.nodes.values()]);

    /* A base game script is "used by the mod" when a mod-layer script or map links to it. The viewer hides the
     * rest unless base scripts are explicitly included. The data stays, Route needs it. */
    for (const link of graph.edges.values()) {
      const from = graph.nodes.get(link.from), to = graph.nodes.get(link.to);
      if (!from || !to) continue;
      for (const [base, other] of [[from, to], [to, from]]) {
        if (base.kind === "script" && base.props.base_archive && ["script", "map"].includes(other.kind) && !other.props.base_archive) base.props.mod_used = true;
      }
    }
    const hasBaseMaps = [...winners.values()].some((resource) => resource.base && resource.key.startsWith("maps/") && resource.key.endsWith(".map"));
    const hasBasePrototypes = [...winners.values()].some((resource) => resource.base && resource.key.startsWith("proto/") && resource.key.endsWith(".pro"));
    const baseSweep = sweepBaseScripts(graph, { includeAll: includeAllBaseScripts, canClassify: Boolean(scriptList?.length && hasBaseMaps && hasBasePrototypes) });

    const baseSweepNote = includeAllBaseScripts
      ? `kept all ${baseSweep.candidates} base archive scripts for the full graph and route view`
      : baseSweep.conservative
        ? `full graph retains all ${baseSweep.candidates}; Route conservatively keeps all candidates because base scripts.lst, map and prototype placement data was not available`
        : baseSweep.candidates
          ? `full graph retains all ${baseSweep.candidates}; Route uses ${baseSweep.kept} referenced, placed or global base scripts and omits ${baseSweep.omitted} with no detected use`
          : "no base archive scripts were found in the selected folder";

    coverage.push(
      { domain: "quests and variables", status: story.quests ? "checked" : "none found", detail: story.quests + " quests, " + story.variables + " named variables" },
      { domain: "maps", status: story.maps ? "scripts only" : "none found", detail: story.maps + " maps, " + story.brokenMaps + " unreadable. Object placement is not checked" },
      { domain: "compiled scripts", status: compiled.size ? "checked" : "none found", detail: compiled.size + " .int, " + failed + " unparsable" },
      { domain: "source-only scripts", status: "approximate", detail: sourceOnly + " .ssl without .int: includes and name matches only" },
      { domain: "messages", status: hasBase ? "checked" : "partial", detail: hasBase ? "base archives present" : "master.dat not in folder, missing files are unchecked" },
      { domain: "prototypes", status: story.protos ? "checked" : "none found", detail: story.protos + " read" },
      { domain: "scripts assigned at run time", status: runtime.computed ? "partial" : "checked", detail: runtime.ids.size + " scripts assigned by literal id, " + runtime.computed + " calls with a computed id" },
      { domain: "world map encounters", status: story.encounters ? "scripts only" : "none found", detail: story.encounters + " scripts named in worldmap.txt" },
      { domain: "base script sweep", status: includeAllBaseScripts ? "all" : baseSweep.conservative ? "conservative" : baseSweep.candidates ? "referenced" : "none found", detail: baseSweepNote },
      { domain: "map and local variables", status: "not checked", detail: "not scanned" }
    );
    if (unloaded.length) coverage.push({ domain: "mods", status: "skipped", detail: "not listed in mods_order.txt: " + unloaded.join(", ") });
    if (clashes.length) coverage.push({ domain: "duplicate script names", status: "partial", detail: clashes.length + " names have several files in one layer, one of each was scanned. " + clashes.slice(0, 3).map((paths) => paths.join(" and ")).join("; ") });
    for (const problem of problems) coverage.push({ domain: "file", status: "unreadable", detail: problem });
    const sourceManifest = [];
    for (const file of files) {
      sourceManifest.push({ source: file.source || "project", path: file.path, size: file.size, modified: file.modified, ...(file.sha256 ? { sha256: await file.sha256() } : {}) });
    }
    sourceManifest.sort((a, b) => a.source.localeCompare(b.source) || a.path.localeCompare(b.path));
    return { graph_schema_version: 2, builder_version: "2026-12-20.2", project: options.project || "project", engine, language: options.language || "english", include_base: Boolean(options.includeBase), hides_unused_base: true, base_script_sweep: { candidates: baseSweep.candidates, route_kept: baseSweep.kept, route_omitted: baseSweep.omitted, conservative: baseSweep.conservative }, route_script_ids: baseSweep.routeScriptIds, source_manifest: sourceManifest, message_texts: messageTexts, coverage, unused_variables: story.unused, unscanned_scripts: unscanned, nodes: [...graph.nodes.values()], edges: [...graph.edges.values()] };
  }

  const api = { scanProject, parseApiIndex, parseInt2, sweepBaseScripts, isExcludedResourcePath, resolveMessageString, resolveMessageStrings };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.F2Scan = api;
})(typeof globalThis === "object" ? globalThis : this);
