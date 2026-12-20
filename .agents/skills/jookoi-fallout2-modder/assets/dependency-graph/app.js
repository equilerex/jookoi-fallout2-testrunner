/* Dependency graph browser. Needs globals: graphology, Sigma, F2Scan, F2_API_TSV, F2_SNAPSHOT, F2_MAPPING, F2_DEMO. */
"use strict";
/* the page as built, before anything is added to it: "Save as HTML" reuses it */
const PAGE = document.documentElement.outerHTML;
F2Ui.start();
const byId = (id) => document.getElementById(id);
/* the engine and reach controls are radio groups */
const chosen = (name) => document.querySelector(`input[name="${name}"]:checked`).value;
const choose = (name, value) => (document.querySelector(`input[name="${name}"][value="${value}"]`).checked = true);
/* node sizes are in screen pixels, so a small screen needs smaller ones; zooming in grows them */
const SMALL_SCREEN = matchMedia("(max-width: 899px), (max-height: 560px)").matches;
const SIZE_SCALE = SMALL_SCREEN ? 0.65 : 1;
const make = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};

const KINDS = {
  script: "#5b8fd6", header: "#8d7bd6", api: "#3fbfa6", hook: "#d67bc4",
  "message-file": "#7fa86a", "message-id": "#e8d35a", "message-list": "#c08a5a",
  variable: "#e8d35a", quest: "#ff9d3c", town: "#f4f4f4", map: "#b08968",
};
const BASE_SIZE = { "message-file": 2.5, quest: 6, town: 8, map: 5, variable: 4 };
const VIEWS = {
  all: { kinds: null, relations: [] },
  story: { kinds: ["script", "variable", "quest", "town", "map", "message-file", "message-id"], relations: ["registers hook"] },
  text: { kinds: ["script", "message-id", "variable", "quest", "map", "town", "hook"], relations: [] },
  code: { kinds: ["script", "api", "hook", "header"], relations: [] },
  quest: { kinds: ["script", "variable", "quest"], relations: [] },
  route: { kinds: ["script", "variable", "quest", "message-file", "message-list", "message-id", "town"], relations: [] },
};
const STATUS_COLOR = { error: "#ff5468", warning: "#f6bd60", "not-checked": "#8d8c80" };
const SEVERITY = ["error", "warning", "not-checked"];

let data = null, graph = null, renderer = null, files = null;
let nodes = new Map(), links = new Map(), home = null;
/* The full-graph layout is the slowest step of a load, so it is made only when Everything needs it. */
const homeLayout = () => (home ||= F2Layout.compute(data.nodes, nodes, links));
let selected = null, focus = null, history = [];
/* a folder handle from an earlier visit, so engine and base game choices can rescan it */
let remembered = false, searchTimer = null;
let loadEpoch = 0, startupCanceled = false;
let groups = [], shape = "", labels = null, location_ = "", pathStart = null, chain = null;
const hiddenKinds = new Set(), hiddenRelations = new Set();
/* Dialog option filters: scripts whose options need these IQ values, or whose conditions mention a text. */
const dialogIq = new Set();
let dialogInfo = new Map();
let view = "all";
/* Optional derived classes from the route tools, and the quest the Quest view is narrowed to. */
let mapping = null, questPick = null;
let mappingFiles = [];
/* Too many to draw at once; shown for the selected node, or all via the toggle. */
/* What a line means. Colour and weight say how much it matters, the arrow says which way the effect goes,
 * dashes mean "only checks or sits next to" (a read, a placement) as opposed to changing something. */
const EDGE_LOOK = {
  "tracked by": { color: "#ffd229", size: 1.3, arrow: true },
  sets: { color: "#e8833a", size: 0.7, arrow: true },
  reads: { color: "#5b8fd6", size: 0.5, dashed: true },
  "registers hook": { color: "#a77bd6", size: 0.7, arrow: true },
  feeds: { color: "#4fd1c5", size: 0.9, arrow: true },
  "uses message file": { color: "#7fa86a", size: 0.5 },
  "has script": { color: "#38362a", size: 0.3, dashed: true },
  "in town": { color: "#38362a", size: 0.3, dashed: true },
  calls: { color: "#4a4838", size: 0.3, arrow: true, dashed: true },
};
/* Two nodes get one line however many relations join them. The strongest relation decides how it looks. */
const RELATION_RANK = ["tracked by", "feeds", "sets", "registers hook", "uses message file", "reads", "calls", "has script", "in town"];
const relationRank = (relation) => { const i = RELATION_RANK.indexOf(relation); return i < 0 ? RELATION_RANK.length : i; };
const pairKey = (link) => (link.from < link.to ? link.from + "~" + link.to : link.to + "~" + link.from);
/* seen: Map of pair -> { key, rank }. Returns the edge key when a line was added. */
function putLine(seen, link, attributes, prefix = "") {
  const pair = pairKey(link), rank = relationRank(link.relation), current = seen.get(pair);
  if (current) {
    if (current.rank <= rank) return undefined;
    graph.dropEdge(current.key);
  }
  const key = prefix + link.from + "|" + link.relation + "|" + link.to;
  graph.addEdgeWithKey(key, link.from, link.to, attributes);
  seen.set(pair, { key, rank });
  return key;
}
const edgeLook = (relation) => EDGE_LOOK[relation] || { color: "#46422f", size: 0.4 };
const CLEAR = "rgba(0,0,0,0)";
const fade = (hex, alpha) => { const n = parseInt(hex.slice(1), 16); return "rgba(" + (n >> 16) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + alpha + ")"; };
/* Variables a quest tracks. Lines to them, and to quests, are the lines worth drawing in an overview. */
let questVariables = new Set();
const isMainLink = (link) => link.relation === "tracked by" || link.relation === "feeds" ||
  ((link.relation === "sets" || link.relation === "reads") && (questVariables.has(link.to) || nodes.get(link.to)?.kind === "quest"));
const ON_DEMAND = new Set(["calls", "reads", "sets", "has script"]);
/* What actually moves a story along. Places are only used when no such route exists. */
const STORY = new Set(["tracked by", "reads", "sets", "references", "missing ID"]);
const PLACES = new Set([...STORY, "has script", "in town"]);
/* followed by the "Interconnected" toggle */
const LINKED = new Set([...STORY, "uses message file", "registers hook", "feeds"]);
/* Links into a hub (a shared message file, a hook everyone uses) are also drawn only on selection. */
const HUB = 30;

/* ---------- graph ---------- */

/* a fault in a script nothing was found to use is shown only on request */
const shelved = (node) => byId("hide-unused").checked && F2Export.isUnused(node);
const statusColor = (node) => (shelved(node) ? undefined : STATUS_COLOR[node.status]);
/* Errors and warnings recolour a node. "Not checked" does not: it keeps its kind colour and gets a ring instead. */
const fillOf = (node) => (node.status === "not-checked" ? undefined : statusColor(node)) || KINDS[node.kind];
const nodeSize = (node) => SIZE_SCALE * (Math.min(node.kind in BASE_SIZE ? 10 : 7, (BASE_SIZE[node.kind] || 3.5) + Math.sqrt(links.get(node.id).length) / 10) + (node.status === "error" && !shelved(node) ? 1.5 : 0));

const clip = (text) => (text.length > 34 ? text.slice(0, 32) + "…" : text);
const graphLabel = (node) => clip(node.title && node.kind === "script" ? node.label + " · " + node.title : node.label);
const messageText = (file, id) => data?.message_texts?.[file + "#" + id];
/* Dialog view: one node per script (person). Its messages and functions live in the details.
 * Variables and quests appear only when read or set by a procedure that also shows text. */
let dialogueProjection = { nodes: new Set(), edges: [], talk: [], pool: [], talkAdj: new Map(), talkOut: new Map(), talkIn: new Map(), noteLinks: new Map(), layoutLinks: new Map() };
/* the notes (variables, quests, places, hooks) a dialogue node touches, shown only for the node in focus */
const dialogueNotes = (id) => new Set(dialogueProjection.noteLinks.get(id) || []);
/* the node, the dialogue nodes that feed it or are fed by it (as far as Interconnected reaches), and its own notes */
function dialogNear(id, linked) {
  const found = new Set([id]);
  found.links = new Set();
  const depth = linked ? Number(chosen("reach")) : 1;
  /* effects follow the lines forward, causes backward */
  for (const [book, end] of [[dialogueProjection.talkOut, "to"], [dialogueProjection.talkIn, "from"]]) {
    const seen = new Set([id]);
    let frontier = [id];
    for (let step = 0; step < depth && frontier.length; step++) {
      const next = [];
      for (const at of frontier) {
        /* a dialogue that half the others feed or read is shown but not followed through, like a shared meter */
        if (at !== id && (dialogueProjection.talkOut.get(at)?.length || 0) + (dialogueProjection.talkIn.get(at)?.length || 0) > 15) continue;
        for (const link of book.get(at) || []) {
        found.links.add(link);
        if (!seen.has(link[end])) { seen.add(link[end]); found.add(link[end]); next.push(link[end]); }
        }
      }
      frontier = next;
    }
  }
  for (const note of dialogueNotes(id)) found.add(note);
  return found;
}
/* "file#id" -> [{ script, procedure, offset }], built from "uses message file" evidence */
let messageUsers = new Map();
/* script id -> shared meters it reads or sets, listed in the details instead of drawn */
let meterUse = new Map();
/* Vanilla scripts no mod script or mod map links to, plus variables, maps, hooks and message nodes only they touch.
 * Computed once per load. Empty when the graph has no layer data or base scripts were asked for. */
let unusedBase = new Set();
function findUnusedBase() {
  unusedBase = new Set();
  if (!data.hides_unused_base || data.include_base) return;
  const dormant = (node) => node.kind === "script" && node.props.base_archive && !node.props.mod_used;
  for (const node of data.nodes) {
    if (dormant(node)) { unusedBase.add(node.id); continue; }
    if (!["variable", "map", "hook", "message-id", "message-file", "message-list"].includes(node.kind)) continue;
    /* a base game map with no script the mod uses is untouched vanilla, even when nothing links to it at all */
    if (node.kind === "map" && node.props.base_archive && !links.get(node.id).some((l) => { const o = nodes.get(l.from === node.id ? l.to : l.from); return o.kind === "script" && !dormant(o); })) { unusedBase.add(node.id); continue; }
    let owners = 0, live = false;
    for (const link of links.get(node.id)) {
      const other = nodes.get(link.from === node.id ? link.to : link.from);
      if (other.kind !== "script") continue;
      owners++;
      if (!dormant(other)) { live = true; break; }
    }
    if (owners && !live) unusedBase.add(node.id);
  }
}
function buildDialogueProjection() {
  const projected = new Set(), edges = [];
  messageUsers = new Map();
  meterUse = new Map();
  /* reads and sets per variable, counted once instead of per script */
  const stateUse = new Map();
  for (const link of data.edges) if (link.relation === "reads" || link.relation === "sets") stateUse.set(link.to, (stateUse.get(link.to) || 0) + 1);
  for (const script of data.nodes) {
    if (script.kind !== "script") continue;
    const procedures = new Set();
    for (const link of links.get(script.id)) {
      if (link.from !== script.id || link.relation !== "uses message file") continue;
      const file = nodes.get(link.to)?.label;
      for (const e of link.evidence || []) if (Number.isInteger(e.message_id)) {
        if (e.procedure) procedures.add(e.procedure);
        const key = file + "#" + e.message_id;
        if (!messageUsers.has(key)) messageUsers.set(key, []);
        messageUsers.get(key).push({ script, procedure: e.procedure, offset: e.offset });
      }
    }
    if (!procedures.size) continue;
    projected.add(script.id);
    /* hooks it registers and the maps/towns it is placed in: always shown, they are what the person connects to */
    const place = (map, link) => { projected.add(map.id); edges.push(link); };
    for (const link of links.get(script.id)) {
      if (link.from === script.id && link.relation === "registers hook") {
        const hook = nodes.get(link.to);
        if (hook) { projected.add(hook.id); edges.push(link); }
      } else if (link.to === script.id && link.relation === "has script") {
        const map = nodes.get(link.from);
        if (!map) continue;
        place(map, link);
        for (const inTown of links.get(map.id)) {
          const town = inTown.from === map.id && inTown.relation === "in town" ? nodes.get(inTown.to) : null;
          if (town) place(town, inTown);
        }
      }
    }
    /* every variable and quest the script reads or sets, so the dependency is visible even when the
     * writing function is not the one that shows text */
    const connect = (link, target) => { projected.add(target.id); edges.push(link); };
    for (const link of links.get(script.id)) {
      if (link.from !== script.id || !["reads", "sets"].includes(link.relation)) continue;
      const target = nodes.get(link.to);
      if (!target || !["variable", "quest"].includes(target.kind)) continue;
      /* shared meters (karma, reputation, counters) touch half the game: drawn lines would bury the graph */
      if (target.kind === "variable" && stateUse.get(target.id) > 20) {
        if (!meterUse.has(script.id)) meterUse.set(script.id, []);
        meterUse.get(script.id).push({ link, target });
        continue;
      }
      connect(link, target);
      if (target.kind === "variable") for (const tracked of links.get(target.id)) {
        const quest = tracked.relation === "tracked by" ? nodes.get(tracked.from) : null;
        if (quest?.kind === "quest") connect(tracked, quest);
      }
    }
  }
  /* every projected line is a real link, so layout reads the graph's own link lists */
  /* dialogue that depends on other dialogue: a script sets a variable another one reads */
  const setters = new Map(), readers = new Map();
  for (const id of projected) {
    if (nodes.get(id).kind !== "script") continue;
    for (const link of links.get(id)) {
      if (link.from !== id || (link.relation !== "reads" && link.relation !== "sets")) continue;
      const target = nodes.get(link.to);
      if (target?.kind !== "variable" || stateUse.get(target.id) > 20) continue;
      const book = link.relation === "sets" ? setters : readers;
      if (!book.has(target.id)) book.set(target.id, []);
      book.get(target.id).push(id);
    }
  }
  const byPair = new Map();
  for (const [variable, from] of setters) for (const source of from) for (const reader of readers.get(variable) || []) {
    if (reader === source) continue;
    const key = source + "|" + reader;
    if (!byPair.has(key)) byPair.set(key, { from: source, to: reader, relation: "feeds", evidence: [] });
    byPair.get(key).evidence.push({ via: nodes.get(variable).label });
  }
  const talk = [...byPair.values()], talkAdj = new Map(), talkOut = new Map(), talkIn = new Map(), noteLinks = new Map();
  const addTo = (map, key, value) => (map.get(key) || map.set(key, []).get(key)).push(value);
  for (const l of talk) { addTo(talkAdj, l.from, l.to); addTo(talkAdj, l.to, l.from); addTo(talkOut, l.from, l); addTo(talkIn, l.to, l); }
  for (const l of edges) { addTo(noteLinks, l.from, l.to); addTo(noteLinks, l.to, l.from); }
  const layoutLinks = new Map(links);
  for (const l of talk) for (const end of [l.from, l.to]) layoutLinks.set(end, [...layoutLinks.get(end), l]);
  dialogueProjection = { nodes: projected, edges, talk, pool: edges.concat(talk), talkAdj, talkOut, talkIn, noteLinks, layoutLinks };
}
const graphLabelFor = (node) => {
  return graphLabel(node);
};

/* two rows: the id, then what it is called */
function showTip(id) {
  const node = nodes.get(id), at = renderer.graphToViewport(graph.getNodeAttributes(id)), box = byId("graph").getBoundingClientRect(), tip = byId("tip");
  tip.replaceChildren(make("b", "", node.label), make("span", "", [node.title || node.kind, node.town].filter((part, i, all) => part && all.indexOf(part) === i).join(" · ")));
  tip.hidden = false;
  tip.style.left = Math.max(4, Math.min(at.x + 14, box.width - tip.offsetWidth - 4)) + "px";
  tip.style.top = Math.max(4, Math.min(at.y + 14, box.height - tip.offsetHeight - 4)) + "px";
}
const hideTip = () => (byId("tip").hidden = true);

/* the side panels and the sheet change the graph's size without a window resize */
const observer = new ResizeObserver(() => { if (renderer) { renderer.resize(); renderer.refresh(); } });

function load(result, keepCard, isExample) {
  data = result;
  choose("engine", data.engine);
  byId("base").checked = !!data.include_base;
  /* a saved page has no folder to read again, so these would do nothing or scan another project */
  byId("engine").disabled = byId("base").disabled = !files && !remembered;
  nodes = new Map(data.nodes.map((n) => [n.id, n]));
  links = new Map(data.nodes.map((n) => [n.id, []]));
  for (const link of data.edges) {
    links.get(link.from).push(link);
    if (link.to !== link.from) links.get(link.to).push(link);
  }
  questVariables = new Set(data.edges.filter((link) => link.relation === "tracked by").map((link) => link.to));
  findUnusedBase();
  buildDialogueProjection();
  if (renderer) renderer.kill();
  graph = new graphology.MultiDirectedGraph();
  for (const node of data.nodes) {
      graph.addNode(node.id, { x: 0, y: 0, label: graphLabelFor(node), size: nodeSize(node), color: fillOf(node), baseColor: fillOf(node), hidden: false, dim: false });
  }
  hiddenKinds.clear();
  hiddenRelations.clear();
  dialogIq.clear();
  byId("dialog-text").value = "";
  byId("dialog-conditional").checked = false;
  ON_DEMAND.forEach((r) => hiddenRelations.add(r));
  selected = focus = pathStart = chain = null;
  location_ = "";
  history = [];
  view = "all";
  mapping = questPick = null;
  byId("mapping-state").hidden = true;
  byId("mapping-options").selectedIndex = 0;
  byId("trace").hidden = byId("leave-focus").hidden = true;
  markView("all");
  /* a saved page holds its own graph, there is nothing to forget */
  byId("forget").hidden = !!F2_SNAPSHOT || !!isExample;
  buildLocations();
  home = null;
  shape = "";
  /* a graph with quests opens in Story, which lays itself out; nothing to draw first */
  if (!data.nodes.some((node) => node.kind === "quest")) place(homeLayout());

  unchecked = data.nodes.filter((node) => node.status === "not-checked").map((node) => node.id);
  renderer = new Sigma(graph, byId("graph"), {
    /* one dashed layer, constant pattern; an edge is solid when its gap colour equals its colour */
    primitives: { edges: { extremities: [Sigma.rendering.extremityArrow()], layers: [Sigma.rendering.layerDashed({
      dashColor: { attribute: "color" }, gapColor: { attribute: "gapColor" }, dashSize: { value: 7, mode: "pixels" }, gapSize: { value: 5, mode: "pixels" } })] } },
    styles: {
      nodes: [
        Sigma.DEFAULT_STYLES.nodes,
        { x: { attribute: "x" }, y: { attribute: "y" }, size: { attribute: "size" }, color: { attribute: "color" }, label: { attribute: "label" }, labelColor: "#f2f0e8" },
        /* the built-in hover box is white; #tip replaces it */
        { backdropVisibility: "hidden" },
        { when: (a) => a.dim, then: { color: "#282720", label: "" } },
        { when: (a) => a.forceLabel, then: { labelVisibility: "visible", depth: "topNodes" } },
        { when: (a) => a.hidden, then: { visibility: "hidden" } },
      ],
      edges: [
        Sigma.DEFAULT_STYLES.edges,
        { color: { attribute: "color" }, size: { attribute: "size" }, head: { attribute: "head" } },
        { when: (a) => a.lit, then: { size: 1.6, depth: "topEdges" } },
        { when: (a) => a.hidden, then: { visibility: "hidden" } },
      ],
    },
    settings: { allowInvalidContainer: true, autoRescale: "once", enableNodeDrag: true, hideEdgesOnMove: true, enableEdgeEvents: false, stagePadding: 40, itemSizesReference: "screen", zoomToSizeRatioFunction: (ratio) => Math.pow(ratio, 0.4), minEdgeThickness: 0.5 },
  });
  renderer.on("clickNode", ({ node }) => (pathStart ? tracePath(node) : select(node)));
  renderer.on("doubleClickNode", ({ node, event }) => { event.preventSigmaDefault(); select(node); setFocus(node, 1); });
  renderer.on("clickStage", () => select(null));
  renderer.on("enterNode", ({ node }) => { showTip(node); hoverIntent(node); });
  renderer.on("leaveNode", () => { hideTip(); hoverLeave(); });
  renderer.on("downNode", hideTip);
  renderer.getCamera().on("updated", hideTip);
  hideTip();

  labels?.remove();
  labels = make("canvas");
  labels.id = "groups";
  byId("graph").parentElement.append(labels);
  renderer.on("afterRender", drawGroups);
  byId("empty").hidden = !keepCard;
  byId("progress").hidden = true;
  byId("card-close").hidden = false;
  observer.observe(byId("graph"));
  byId("save").hidden = byId("save-text-label").hidden = byId("export").hidden = false;
  const scanned = data.generated_at ? new Date(data.generated_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "";
  byId("title").textContent = data.project + " · " + data.engine.toUpperCase() + " · " + data.nodes.length.toLocaleString() + " nodes · " + data.edges.length.toLocaleString() + " links" + (scanned ? " · scanned " + scanned + (data.from_saved ? " (saved)" : "") : "");
  byId("title").title = scanned ? "Scanned " + scanned + (data.from_saved ? " (saved scan, reopened without reading the folder)" : "") + ". Press Rescan if the mod files have changed since." : "";
  buildFilters();
  showFindings();
  showDetails();
  apply();
  window.f2graph = { data, graph, renderer, select, setFocus, reveal, startPath, tracePath, standalone, exported, groups: () => groups };
  /* quests are the easiest way in; a project without any starts with everything */
  if (data.nodes.some((node) => node.kind === "quest")) setView("story");
}

const otherEnd = (link, id) => (link.from === id ? link.to : link.from);
const linksOf = (id, ...relations) => links.get(id).filter((l) => relations.includes(l.relation)).length;

const cellOf = (node) => mapping?.cells["global:" + node.props.number];
const routeVariableIds = () => new Set(mapping
  ? Object.values(mapping.cells).filter((cell) => cell.class === "quest-variable").map((cell) => cell.nodeId)
  : data.edges.filter((link) => link.relation === "tracked by").map((link) => link.to));
function routeProjection() {
  const questVariables = routeVariableIds();
  const allowedBase = new Set(data.route_script_ids || []);
  const routeScripts = new Set();
  const allowedScript = (id) => {
    const script = nodes.get(id);
    return script?.kind === "script" && (!script.props.base_archive || !data.route_script_ids || allowedBase.has(id));
  };
  for (const link of data.edges) {
    if ((link.relation === "reads" || link.relation === "sets") && questVariables.has(link.to) && allowedScript(link.from)) routeScripts.add(link.from);
  }
  for (const [owner, cellIds] of Object.entries(mapping?.questWrites || {})) {
    const split = owner.lastIndexOf("/");
    if (split > 0 && cellIds.some((cellId) => questVariables.has(mapping.cells[cellId]?.nodeId)) && allowedScript(owner.slice(0, split))) routeScripts.add(owner.slice(0, split));
  }

  const routeVariables = new Set(questVariables);
  for (const link of data.edges) if (routeScripts.has(link.from) && (link.relation === "reads" || link.relation === "sets") && nodes.get(link.to)?.kind === "variable") routeVariables.add(link.to);
  const routeQuests = new Set(data.edges.filter((link) => link.relation === "tracked by" && routeVariables.has(link.to)).map((link) => link.from));
  const routeMessages = new Set(data.edges.filter((link) => link.relation === "uses message file" && routeScripts.has(link.from)).map((link) => link.to));
  const routeNodes = new Set([...routeVariables, ...routeQuests, ...routeScripts, ...routeMessages]);
  for (const link of data.edges) {
    if (link.relation === "in town" && routeQuests.has(link.from)) routeNodes.add(link.to);
    if ((link.relation === "missing ID" || link.relation === "references" || link.relation === "uses list") && (routeMessages.has(link.from) || routeScripts.has(link.from))) routeNodes.add(link.to);
  }
  const routeLinks = data.edges.filter((link) => {
    if (link.relation === "tracked by") return routeVariables.has(link.to) && routeQuests.has(link.from);
    if (link.relation === "reads" || link.relation === "sets") return routeScripts.has(link.from) && routeVariables.has(link.to);
    if (link.relation === "uses message file" || link.relation === "uses list") return routeScripts.has(link.from) && routeNodes.has(link.to);
    if (link.relation === "missing ID") return routeMessages.has(link.from) && routeNodes.has(link.to);
    if (link.relation === "references") return routeScripts.has(link.from) && routeNodes.has(link.to);
    return link.relation === "in town" && routeQuests.has(link.from) && routeNodes.has(link.to);
  });
  return { nodes: routeNodes, links: routeLinks };
}
const METER_CLASSES = ["boolean-group-member", "shared-meter", "high-fanout-unclassified"];

/* A variable the story views neither follow nor draw: the route mapping's slice stops, or without a mapping anything heavily shared. */
let meterMemo = new Map(), meterFor = null, meterMapping = null;
function isMeter(id) {
  const node = nodes.get(id);
  if (node.kind !== "variable") return false;
  if (meterFor !== data || meterMapping !== mapping) { meterMemo = new Map(); meterFor = data; meterMapping = mapping; }
  let known = meterMemo.get(id);
  if (known === undefined) meterMemo.set(id, (known = mapping ? METER_CLASSES.includes(cellOf(node)?.class) : linksOf(id, "reads", "sets") > 20));
  return known;
}
/* Shared meters stay on the canvas, but their lines are drawn only for the meter that is selected or hovered */
const meterLine = (link, owner) => link.from !== owner && link.to !== owner && (isMeter(link.from) || isMeter(link.to));

/* Things half the game touches: following them connects everything to everything. */
function isHub(id) {
  const kind = nodes.get(id).kind;
  /* Everything draws and walks the full graph */
  if (kind === "variable") return view !== "all" && isMeter(id);
  if (kind === "message-file") return linksOf(id, "uses message file") > HUB;
  if (kind === "script") return linksOf(id, "has script") > 10 || linksOf(id, "reads", "sets") > 60;
  return kind === "hook" || kind === "api";
}

/* Breadth first from the start, not continuing through hubs. With `only`, follows just those
 * relations. Returns id -> [steps, previous, link]. */
function walk(start, depth, stopAt, only) {
  // Everything keeps full paths. Its selection overlay stops at busy variables
  // so a shared reputation write cannot highlight most of the canvas.
  const highlight = view === "all" && only === LINKED;
  const hub = (id) => highlight && nodes.get(id).kind === "variable"
    ? linksOf(id, "reads", "sets") > 20 : isHub(id);
  const found = new Map([[start, [0]]]);
  let frontier = [start];
  for (let step = 1; step <= depth && frontier.length && !found.has(stopAt); step++) {
    const next = [];
    for (const at of frontier) {
      if (at !== start && hub(at)) continue;
      for (const link of links.get(at)) {
        if (only ? !only.has(link.relation) : link.relation === "calls" ? at !== start || depth > 1 : hiddenRelations.has(link.relation) && !ON_DEMAND.has(link.relation)) continue;
        const other = otherEnd(link, at);
        /* karma and the like would swamp a longer chain */
        if ((!highlight || step > 1) && other !== stopAt && nodes.get(other).kind === "variable" && hub(other)) continue;
        if (!found.has(other)) { found.set(other, [step, at, link]); next.push(other); }
      }
    }
    frontier = next;
  }
  return found;
}
const neighborhood = (id, depth) => new Set(walk(id, depth).keys());

/* Interconnected: what a change causes and what causes it. Effects: a script sets a variable, the scripts that read
 * that variable, what those set in turn, and the quest the variable tracks. Causes: the same chain backwards.
 * Only a real set/read/tracking link is followed, never "also touches the same variable". Returns the nodes with
 * the followed links in .links. */
function flow(start, depth) {
  const found = new Set([start]);
  found.links = new Set();
  for (const down of [true, false]) {
    const seen = new Set([start]);
    let frontier = [start];
    for (let step = 0; step < depth && frontier.length; step++) {
      const next = [];
      for (const at of frontier) {
        if (at !== start && (isMeter(at) || isHub(at))) continue;
        for (const link of links.get(at)) {
          let follows = false;
          if (link.relation === "sets" || link.relation === "tracked by") follows = down ? (link.relation === "sets" ? link.from === at : link.to === at) : (link.relation === "sets" ? link.to === at : link.from === at);
          else if (link.relation === "reads") follows = down ? link.to === at : link.from === at;
          if (!follows) continue;
          const other = otherEnd(link, at);
          found.links.add(link);
          if (!seen.has(other)) { seen.add(other); found.add(other); next.push(other); }
        }
      }
      frontier = next;
    }
  }
  /* what the node is directly attached to always counts: a map's scripts, a script's maps, message files and hooks */
  const direct = neighborhood(start, 1);
  for (const link of links.get(start)) {
    const other = otherEnd(link, start);
    if (direct.has(other) && other !== start) { found.add(other); found.links.add(link); }
  }
  return found;
}

/* A town or map: its quests and their variables, its maps, the scripts on them, what those use. */
function around(id) {
  const found = new Set([id]);
  const take = (from, test) => {
    for (const at of [...found]) if (nodes.get(at).kind === from) for (const link of links.get(at)) {
      const other = otherEnd(link, at);
      if (test(link, at) && !(nodes.get(other).kind === "variable" && isHub(other))) found.add(other);
    }
  };
  take("town", (l) => l.relation === "in town");
  take("quest", (l) => l.relation === "tracked by");
  take("map", (l) => l.relation === "has script");
  for (const at of [...found]) if (nodes.get(at).kind === "script" && isHub(at)) found.delete(at);
  take("script", (l) => ["uses message file", "references", "reads", "sets", "registers hook"].includes(l.relation));
  return found;
}

/* The picked quest (or every quest), its tracked variable, the scripts that set or read it, and
 * quests whose variable one of its writing procedures also reads or writes. */
function questScope() {
  const found = new Set();
  const quests = questPick ? [questPick] : data.nodes.filter((n) => n.kind === "quest").map((n) => n.id);
  for (const quest of quests) {
    found.add(quest);
    for (const tracked of links.get(quest)) {
      if (tracked.relation !== "tracked by" || isMeter(tracked.to)) continue;
      found.add(tracked.to);
      for (const link of links.get(tracked.to)) {
        if (link.relation !== "sets" && link.relation !== "reads") continue;
        found.add(link.from);
        if (link.relation !== "sets") continue;
        const writing = new Set(link.evidence.map((e) => e.procedure));
        for (const other of links.get(link.from)) {
          if ((other.relation !== "sets" && other.relation !== "reads") || other.to === tracked.to || isMeter(other.to)) continue;
          if (!other.evidence.some((e) => writing.has(e.procedure))) continue;
          for (const neighbor of links.get(other.to)) if (neighbor.relation === "tracked by") found.add(neighbor.from).add(other.to);
        }
      }
    }
  }
  for (const id of [...found]) if (nodes.get(id)?.kind === "script") {
    for (const link of links.get(id)) {
      const other = otherEnd(link, id), kind = nodes.get(other)?.kind;
      if ((link.relation === "uses message file" && kind === "message-file") ||
          ((link.relation === "references" || link.relation === "missing ID") && kind === "message-id") ||
          ((link.relation === "reads" || link.relation === "sets") && kind === "variable")) found.add(other);
    }
  }
  return found;
}

/* Sigma fixes its coordinate frame at the first draw. A layout made later has to tell it where its nodes are,
 * or they land off screen or squashed into a few pixels. */
function reframe(visible) {
  if (!renderer) return;
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const id of visible) {
    const { x, y } = graph.getNodeAttributes(id);
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  if (left > right) return;
  const pad = Math.max(right - left, bottom - top) * 0.03 + 1;
  renderer.setCustomBBox({ x: [left - pad, right + pad], y: [top - pad, bottom + pad] });
  renderer.getCamera().setState({ x: 0.5, y: 0.5, ratio: 1, angle: 0 });
}

function place(result) {
  groups = result.groups;
  for (const [id, [x, y]] of result.positions) graph.mergeNodeAttributes(id, { x, y });
}

/* Only the links that are drawn live in the renderer, so hidden ones cost nothing. */
/* Hovering a node in the overview: its lines in full colour (and the connected web's, when Interconnected is on),
 * every other line hidden until the pointer leaves. */
let hoverPairs = new Map(), hoverActive = false, hoverRevealed = [];
const rehideRevealed = () => { for (const id of hoverRevealed) if (graph.hasNode(id)) graph.setNodeAttribute(id, "hidden", true); hoverRevealed = []; };
function hoverLines(id) {
  if (!graph || selected || focus || chain || pathStart || location_ || !graph.hasNode(id)) return;
  if (hoverActive) { for (const { key } of hoverPairs.values()) if (graph.hasEdge(key)) graph.dropEdge(key); hoverPairs = new Map(); rehideRevealed(); }
  hoverActive = true;
  /* one hop, or as many as "How far to follow" says when Interconnected is on */
  const linked = byId("linked").checked && !isMeter(id);
  let web, near;
  if (view === "text") {
    near = dialogNear(id, linked);
    web = linked ? near : null;
    for (const note of dialogueNotes(id)) if (graph.getNodeAttribute(note, "hidden")) { graph.setNodeAttribute(note, "hidden", false); hoverRevealed.push(note); }
  } else {
    web = linked ? flow(id, Number(chosen("reach"))) : null;
    near = web || neighborhood(id, 1);
  }
  graph.updateEachEdgeAttributes((key, attributes) => { attributes.hidden = true; return attributes; });
  graph.updateEachNodeAttributes((node, a) => { a.dim = !near.has(node); return a; });
  const pool = view === "text" ? dialogueProjection.pool : data.edges;
  const shown = (node) => graph.hasNode(node) && !graph.getNodeAttribute(node, "hidden");
  const add = (link) => {
    if (!shown(link.from) || !shown(link.to) || meterLine(link, id)) return;
    const look = edgeLook(link.relation);
    putLine(hoverPairs, link, { lit: true, hidden: false, color: look.color, size: look.size, head: look.arrow ? "arrow" : "none", gapColor: look.dashed ? CLEAR : look.color }, "hover|");
  };
  (view === "text" ? pool.filter((link) => link.from === id || link.to === id) : links.get(id)).forEach(add);
  if (web) for (const link of web.links || []) add(link);
  renderer.refresh();
}
/* Hover with intent: a short wait before the first hover shows, a configurable wait before it goes away,
 * and no wait when the pointer moves straight from one node to another. */
let hoverTimer = 0, hoverNode = null;
const hoverDelay = () => Math.max(0, Number(byId("hover-delay").value) || 0);
function hoverIntent(id) {
  clearTimeout(hoverTimer);
  if (hoverActive) { hoverNode = id; hoverLines(id); return; }
  hoverNode = id;
  hoverTimer = setTimeout(() => hoverLines(id), Math.min(150, hoverDelay()));
}
function hoverLeave() {
  clearTimeout(hoverTimer);
  hoverNode = null;
  if (!hoverActive) return;
  hoverTimer = setTimeout(() => { if (!hoverNode) unhoverLines(); }, hoverDelay());
}
function unhoverLines() {
  if (!graph || !hoverActive) return;
  hoverActive = false;
  rehideRevealed();
  for (const { key } of hoverPairs.values()) if (graph.hasEdge(key)) graph.dropEdge(key);
  hoverPairs = new Map();
  graph.updateEachEdgeAttributes((key, attributes) => { attributes.hidden = false; return attributes; });
  graph.updateEachNodeAttributes((node, a) => { a.dim = false; return a; });
  renderer.refresh();
}

function drawLinks(visible, web, routeLinks) {
  graph.clearEdges();
  hoverPairs = new Map();
  const seen = new Map();
  /* The overview shows only the lines that matter, faintly. A selection or neighbourhood draws its lines in full. */
  const overview = !selected && !focus && !chain && !location_, minor = byId("minor-lines").checked;
  const add = (link) => {
    if (!visible.has(link.from) || !visible.has(link.to) || meterLine(link, selected)) return;
    /* only Everything thins its lines out; a focused view exists to show its own connections */
    if (overview && view === "all" && !minor && !isMainLink(link)) return;
    const lit = !!selected && (link.from === selected || link.to === selected || (web && web.has(link.from) && web.has(link.to)));
    const look = edgeLook(link.relation);
    const color = overview ? fade(look.color, isMainLink(link) ? 0.2 : 0.1) : look.color;
    putLine(seen, link, { lit, hidden: false, color, size: overview ? Math.max(look.size, isMainLink(link) ? 1.1 : 0.8) : look.size, head: look.arrow ? "arrow" : "none", gapColor: look.dashed ? CLEAR : color });
  };
  if (chain) return chain.links.forEach(add);
  /* A selection is a path to read: draw only its own lines, plus the ones between its connected nodes when asked */
  if (selected && !focus) {
    const pool = view === "text" ? dialogueProjection.pool : data.edges;
    const own = view === "text" ? pool.filter((link) => link.from === selected || link.to === selected) : links.get(selected);
    own.forEach(add);
    if (web) for (const link of web.links || []) add(link);
    return;
  }
  if (view === "route" && !focus) return routeLinks.forEach(add);
  if (view === "text" && !focus) return dialogueProjection.talk.forEach(add);
  if ((view === "quest" || view === "route") && !focus) {
    const routeCells = view === "route" ? routeVariableIds() : null;
    return data.edges.filter((l) => {
    if (l.relation === "tracked by") return view === "quest" || routeCells.has(l.to);
    if (l.relation !== "sets" && l.relation !== "reads") return false;
    if (view === "quest") return true;
    const variable = nodes.get(l.to);
    return variable?.kind === "variable" && routeCells.has(variable.id);
    }).forEach(add);
  }
  if (selected) links.get(selected).forEach(add);
  if (web) for (const link of web.links || []) add(link);
  if (selected && !focus) return;
  /* in a neighbourhood view every link between the shown nodes matters, except function calls */
  const local = focus || location_;
  const hidden = (link) => (local ? link.relation === "calls" || (hiddenRelations.has(link.relation) && !ON_DEMAND.has(link.relation)) : hiddenRelations.has(link.relation));
  const hub = (link) => !focus && link.relation === "uses message file" && isHub(link.to);
  /* the overview always shows its important lines, whatever the Links toggles say */
  for (const link of data.edges) if ((overview && isMainLink(link)) || (!hidden(link) && !hub(link))) add(link);
}

function apply() {
  if (!graph) return;
  /* a hover in progress is replaced by the new state; leaving the node must not undo a selection */
  clearTimeout(hoverTimer);
  hoverActive = false;
  hoverRevealed = [];
  const problems = byId("problems").checked, isolated = byId("isolated").checked;
  const steps = focus ? walk(focus.id, focus.depth, undefined, focus.depth > 1 ? STORY : undefined) : null;
  const scope = chain ? new Set(chain.ids) : steps ? new Set(steps.keys()) : null;
  const dialogScope = !scope ? dialogMatches() : null;
  const quest_ = view === "quest" && !scope ? questScope() : null;
  const route = view === "route" ? routeProjection() : null;
  const near = !scope && selected ? (view === "text" ? dialogNear(selected, byId("linked").checked && !isMeter(selected)) : byId("linked").checked && !isMeter(selected) ? flow(selected, Number(chosen("reach"))) : neighborhood(selected, 1)) : null;
  const place_ = location_ && !scope ? around(location_) : null;
  const visible = new Set(data.nodes.filter((node) => (scope ? scope.has(node.id)
    : view === "text" ? dialogueProjection.nodes.has(node.id) && !hiddenKinds.has(node.kind) && !(problems && !statusColor(node))
    : (!place_ || place_.has(node.id)) && (!quest_ || quest_.has(node.id)) && (!route || route.nodes.has(node.id)) && !hiddenKinds.has(node.kind) && !(problems && !statusColor(node)) && !(isolated && links.get(node.id).length > 0) && (!dialogScope || dialogScope.has(node.id)))).map((n) => n.id));

  /* Focused views leave out vanilla scripts the mod never touches, and what only they use. Everything keeps them. */
  if (!scope) for (const id of unusedBase) if (id !== selected && (view !== "all" || links.get(id).length === 0)) visible.delete(id);

  /* a different set of nodes gets its own layout, so filtering shows structure instead of holes */
  const next = chain ? "chain " + chain.ids.join() : focus ? "focus " + focus.id + " " + focus.depth : [view, questPick, mapping?.graphHash, ...hiddenKinds, problems, isolated, location_, dialogScope && dialogScope.size, ...dialogIq, byId("dialog-text").value, byId("dialog-conditional").checked].join();
  const moved = next !== shape && !(shape === "" && !scope && visible.size === data.nodes.length);
  const shown = () => data.nodes.filter((n) => visible.has(n.id));
  if (moved) {
    place(chain ? F2Layout.hops(shown(), new Map(chain.ids.map((id, i) => [id, i])))
      : focus ? (focus.depth === 1 ? F2Layout.focus(shown(), focus.id) : F2Layout.hops(shown(), new Map([...steps].map(([id, s]) => [id, s[0]]))))
      : visible.size === data.nodes.length ? homeLayout() : F2Layout.compute(shown(), nodes, view === "text" ? dialogueProjection.layoutLinks : links));
    reframe(visible);
  }
  shape = next;

  /* Dialog shows the dialogue nodes and how they feed each other. Their notes appear only for the node in focus. */
  let displayed = visible;
  if (view === "text" && !scope) {
    const notes = selected ? dialogueNotes(selected) : null;
    displayed = new Set([...visible].filter((id) => nodes.get(id).kind === "script" || id === selected || (notes && notes.has(id))));
  }
  graph.updateEachNodeAttributes((id, a) => {
    const kind = nodes.get(id).kind;
    a.hidden = !displayed.has(id);
    a.dim = !!near && !near.has(id);
    a.forceLabel = id === selected || (!!near && near.has(id) && near.size <= 40) || (visible.size <= 40 && visible.has(id)) || (!!scope && visible.size <= 60) || (kind === "town" && !near && !SMALL_SCREEN);
    a.color = id === selected ? "#ffffff" : a.baseColor;
    return a;
  });
  byId("reach").disabled = !byId("linked").checked;
  drawLinks(displayed, byId("linked").checked && near, route?.links || []);
  byId("linked-count").textContent = near && byId("linked").checked ? near.size.toLocaleString() + " connected" : "";
  renderer.refresh();
  if (moved) requestAnimationFrame(fit);
}

/* Neighbourhood view: only the selected node and what it connects to. */
function setFocus(id, depth) {
  chain = null;
  focus = id ? { id, depth } : null;
  if (!id) byId("trace").hidden = true;
  byId("leave-focus").hidden = !focus;
  apply();
}

/* ---------- connection between two nodes ---------- */

function startPath(id) {
  pathStart = id;
  byId("trace").hidden = false;
  byId("trace").textContent = "From " + nodes.get(id).label + ": now click or search the other end (Esc cancels)";
  F2Ui.hideDetails();
}

function tracePath(end) {
  const start = pathStart;
  pathStart = null;
  let found = walk(start, 12, end, STORY);
  const viaPlaces = !found.has(end);
  if (viaPlaces) found = walk(start, 12, end, PLACES);
  if (!found.has(end) || start === end) {
    byId("trace").textContent = "No connection from " + nodes.get(start).label + " to " + nodes.get(end).label + " (hubs and function calls are not followed)";
    return;
  }
  const ids = [end], used = [];
  for (let at = end; at !== start; ) {
    const [, previous, link] = found.get(at);
    used.unshift(link);
    ids.unshift((at = previous));
  }
  chain = { ids, links: used, viaPlaces };
  focus = selected = null;
  byId("trace").hidden = false;
  byId("trace").textContent = ids.length - 1 + " steps" + (viaPlaces ? ", only through a shared place" : " through quests and variables");
  byId("leave-focus").hidden = false;
  showDetails();
  apply();
}

/* ---------- views and locations ---------- */

function markView(name) {
  for (const button of document.querySelectorAll(".views button")) button.classList.toggle("on", button.dataset.view === name);
}

function setView(name) {
  if (!data) return;
  const shape_ = VIEWS[name];
  questPick = name === "quest" && selected && nodes.get(selected).kind === "quest" ? selected : null;
  view = name;
  hiddenKinds.clear();
  hiddenRelations.clear();
  clearDialogFilters();
  ON_DEMAND.forEach((r) => hiddenRelations.add(r));
  if (shape_.kinds) for (const node of data.nodes) if (!shape_.kinds.includes(node.kind)) hiddenKinds.add(node.kind);
  shape_.relations.forEach((r) => hiddenRelations.add(r));
  chain = focus = selected = null;
  byId("trace").hidden = byId("leave-focus").hidden = true;
  markView(name);
  F2Ui.closeMenu();
  buildFilters();
  showDetails();
  apply();
}

function buildLocations() {
  const list = byId("location");
  list.replaceChildren(new Option("All locations", ""));
  for (const kind of ["town", "map"]) {
    const group = make("optgroup");
    group.label = kind + "s";
    group.append(...data.nodes.filter((n) => n.kind === kind).sort((a, b) => a.label.localeCompare(b.label)).map((n) => new Option(n.label, n.id)));
    if (group.children.length) list.append(group);
  }
}

/* Group names, drawn over the graph. */
let unchecked = [];
function drawGroups() {
  const box = byId("graph").getBoundingClientRect(), scale = devicePixelRatio || 1;
  if (labels.width !== Math.round(box.width * scale) || labels.height !== Math.round(box.height * scale)) {
    labels.width = Math.round(box.width * scale);
    labels.height = Math.round(box.height * scale);
  }
  const pen = labels.getContext("2d");
  pen.setTransform(scale, 0, 0, scale, 0, 0);
  pen.clearRect(0, 0, box.width, box.height);
  pen.textAlign = "center";
  pen.lineJoin = "round";
  pen.globalAlpha = 1;
  /* "not checked" nodes get a ring, so their kind colour stays readable */
  pen.lineWidth = 1.2;
  pen.strokeStyle = "rgba(242,240,232,.6)";
  pen.beginPath();
  for (const id of unchecked) {
    const a = graph.getNodeAttributes(id);
    if (a.hidden || a.dim) continue;
    const radius = renderer.scaleSize(a.size) / 2;
    if (radius < 4) continue;
    const p = renderer.graphToViewport(a), r = radius + 2;
    if (p.x < -r || p.y < -r || p.x > box.width + r || p.y > box.height + r) continue;
    pen.moveTo(p.x + r, p.y);
    pen.arc(p.x, p.y, r, 0, 6.2832);
  }
  pen.stroke();
  for (const group of groups) {
    let left = Infinity, right = -Infinity, top = Infinity;
    let lit = false;
    for (const id of group.ids) {
      const a = graph.getNodeAttributes(id);
      if (a.hidden) continue;
      if (!a.dim) lit = true;
      const p = renderer.graphToViewport(a);
      left = Math.min(left, p.x); right = Math.max(right, p.x); top = Math.min(top, p.y);
    }
    const width = right - left;
    if (!(width > 34)) continue;
    pen.font = "600 " + Math.min(18, Math.max(11, width / 12)) + "px Tahoma, sans-serif";
    const text = group.name + " · " + group.ids.length;
    /* a place with nothing connected to the hovered or selected node fades with its nodes */
    pen.globalAlpha = lit ? 1 : 0.18;
    pen.lineWidth = 4;
    pen.strokeStyle = "#080808";
    pen.strokeText(text, (left + right) / 2, top - 7);
    pen.fillStyle = "#d9d3b4";
    pen.fillText(text, (left + right) / 2, top - 7);
    pen.globalAlpha = 1;
  }
}

/* Fit the camera to what is visible. */
function fit() {
  if (!renderer) return;
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  graph.forEachNode((id, attributes) => {
    if (attributes.hidden) return;
    const p = renderer.graphToViewport(attributes);
    left = Math.min(left, p.x); right = Math.max(right, p.x);
    top = Math.min(top, p.y); bottom = Math.max(bottom, p.y);
  });
  if (left > right) return;
  const { width, height } = byId("graph").getBoundingClientRect(), camera = renderer.getCamera();
  const centre = renderer.viewportToFramedGraph({ x: (left + right) / 2, y: (top + bottom) / 2 });
  const zoom = Math.max((right - left) / (width - 80), (bottom - top) / (height - 80));
  camera.animate({ x: centre.x, y: centre.y, ratio: camera.ratio * Math.max(zoom, 0.05) }, { duration: 300 });
}

function select(id, remember = true) {
  if (remember && selected && selected !== id) history.push(selected);
  selected = id;
  if (view === "quest" && (!id || nodes.get(id).kind === "quest")) questPick = id;
  showDetails();
  apply();
}

function reveal(id) {
  const node = nodes.get(id);
  hiddenKinds.delete(node.kind);
  buildFilters();
  if (focus) focus.id = id;
  chain = null;
  if (!focus) {
    /* drop whichever filter would leave the wanted node invisible */
    if (!statusColor(node)) byId("problems").checked = false;
    if (links.get(id).length) byId("isolated").checked = false;
    const scope = dialogMatches();
    if (scope && !scope.has(id)) clearDialogFilters();
    if (location_ && !around(location_).has(id)) location_ = byId("location").value = "";
  }
  select(id);
  if (focus) return;
  const shown = renderer.getNodeDisplayData(id);
  if (shown) renderer.getCamera().animate({ x: shown.x, y: shown.y, ratio: Math.min(renderer.getCamera().ratio, 0.12) }, { duration: 350 });
}

/* ---------- panels ---------- */

function toggleRow(container, name, count, color, hidden) {
  const row = make("label", "row");
  const box = make("input");
  box.type = "checkbox";
  box.checked = !hidden.has(name);
  box.onchange = () => { box.checked ? hidden.delete(name) : hidden.add(name); apply(); };
  const dot = make("i", "dot");
  dot.style.background = color;
  row.append(box, dot, make("span", "grow", name), make("span", "dim", count.toLocaleString()));
  container.append(row);
}

/* Per script: which IQ values gate its options, and the text of every condition it uses. */
function readDialogInfo() {
  dialogInfo = new Map();
  for (const node of data.nodes) {
    if (node.kind !== "script" || !node.props.procedures) continue;
    const info = { iq: new Set(), conditions: "", conditional: false };
    for (const procedure of Object.values(node.props.procedures)) {
      for (const part of ["replies", "options", "effects", "calls"]) for (const entry of procedure[part] || []) {
        if (entry.when) { info.conditional = true; info.conditions += " " + entry.when.join(" ").toLowerCase(); }
        if (part === "options" && entry.iq !== undefined && entry.iq !== null) info.iq.add(entry.iq);
      }
    }
    dialogInfo.set(node.id, info);
  }
}

const dialogActive = () => dialogIq.size > 0 || byId("dialog-text").value.trim() !== "" || byId("dialog-conditional").checked;

/* Scripts that match the dialog filters, plus the people, maps and other things attached to them. Null when no filter is on. */
function dialogMatches() {
  if (!dialogActive()) return null;
  const text = byId("dialog-text").value.trim().toLowerCase(), conditional = byId("dialog-conditional").checked;
  const hit = new Set();
  for (const [id, info] of dialogInfo) {
    if (dialogIq.size && ![...dialogIq].some((value) => info.iq.has(value))) continue;
    if (conditional && !info.conditional) continue;
    if (text && !info.conditions.includes(text)) continue;
    hit.add(id);
  }
  const scope = new Set(hit);
  for (const id of hit) for (const link of links.get(id)) {
    const other = otherEnd(link, id);
    if (!isHub(other) && nodes.get(other).kind !== "message-file") scope.add(other);
  }
  return scope;
}

function clearDialogFilters() {
  dialogIq.clear();
  byId("dialog-text").value = "";
  byId("dialog-conditional").checked = false;
  buildDialogFilters();
}

function buildDialogFilters() {
  const counts = new Map();
  for (const info of dialogInfo.values()) for (const value of info.iq) counts.set(value, (counts.get(value) || 0) + 1);
  const chips = byId("dialog-iq");
  chips.replaceChildren();
  byId("dialog-panel").hidden = !dialogInfo.size;
  for (const [value, count] of [...counts].sort((a, b) => a[0] - b[0])) {
    const chip = make("button", "chip" + (dialogIq.has(value) ? " on" : ""), iqLabel(value) + " · " + count);
    chip.title = count + " scripts have an option shown only at " + iqLabel(value).replace("IQ ", "intelligence ");
    chip.onclick = () => { dialogIq.has(value) ? dialogIq.delete(value) : dialogIq.add(value); chip.classList.toggle("on"); apply(); };
    chips.append(chip);
  }
  if (!counts.size) chips.append(make("span", "dim", "No IQ-gated options found."));
}

function buildFilters() {
  const notes = data.coverage.filter((c) => c.notice);
  byId("notice").textContent = notes.map((c) => c.detail).join(" ");
  byId("notice").hidden = !notes.length;
  const tally = (list, key) => list.reduce((m, item) => m.set(item[key], (m.get(item[key]) || 0) + 1), new Map());
  readDialogInfo();
  buildDialogFilters();
  byId("kinds").replaceChildren();
  for (const [kind, count] of tally(data.nodes, "kind")) toggleRow(byId("kinds"), kind, count, KINDS[kind], hiddenKinds);
  byId("relations").replaceChildren();
  for (const [relation, count] of tally(data.edges, "relation")) toggleRow(byId("relations"), relation, count, EDGE_LOOK[relation]?.color || "#e3b61a", hiddenRelations);
  byId("coverage").replaceChildren(...data.coverage.map((c) => {
    const item = make("p", "dim");
    item.append(make("b", "", c.domain + ": " + c.status), make("br"), c.detail);
    return item;
  }));
}

function nodeButton(id, extra) {
  const node = nodes.get(id);
  const button = make("button", "link");
  const dot = make("i", "dot");
  dot.style.background = STATUS_COLOR[node.status] || KINDS[node.kind];
  button.append(dot, make("span", "grow", node.title ? node.label + " · " + node.title : node.label));
  button.title = node.title || node.label;
  if (extra) button.append(make("span", "dim", extra));
  button.onclick = () => (pathStart ? tracePath(id) : reveal(id));
  return button;
}

/* Long lists render in pages so a hub node with thousands of links stays fast. */
function paged(container, items, render, size = 100) {
  let shown = 0;
  const more = make("button", "more");
  const next = () => {
    more.before(...items.slice(shown, shown + size).map(render));
    shown += size;
    more.textContent = "Show more (" + (items.length - shown).toLocaleString() + " left)";
    if (shown >= items.length) more.remove();
  };
  container.append(more);
  more.onclick = next;
  next();
}


/* Counted per script, not per missing line, so one broken script is one entry. */
function showFindings() {
  const box = byId("findings");
  const found = F2Export.issues(data, !byId("hide-unused").checked).length;
  byId("issues").hidden = !found;
  byId("issues-count").textContent = found.toLocaleString();
  const scripts = data.nodes.filter((n) => n.kind === "script");
  const byCheck = new Map();
  for (const node of scripts) for (const finding of shelved(node) ? [] : node.findings) {
    if (finding.severity === "not-checked") continue;
    if (!byCheck.has(finding.check)) byCheck.set(finding.check, new Map());
    byCheck.get(finding.check).set(node.id, (byCheck.get(finding.check).get(node.id) || 0) + 1);
  }
  const count = (status) => scripts.filter((n) => n.status === status && !shelved(n)).length;
  const broken = count("error"), warned = count("warning"), hidden = scripts.filter((n) => shelved(n) && (n.status === "error" || n.status === "warning")).length;
  const partial = scripts.filter((n) => n.findings.some((f) => f.severity === "not-checked"));
  box.replaceChildren(make("p", "dim", broken + " scripts with errors, " + warned + " with warnings. Found by reading the files; whether the game ever reaches that code is not checked." + (hidden ? " " + hidden + " unused scripts with faults are hidden." : "")));
  const unused = (id) => F2Export.isUnused(nodes.get(id));
  for (const [check, found] of byCheck) {
    /* scripts on a map first: those are the ones a player can meet */
    const rows = [...found].sort((x, y) => unused(x[0]) - unused(y[0]) || y[1] - x[1]);
    section(box, F2Export.CHECKS[check]?.[0] || check, rows, ([id, count]) => nodeButton(id, "×" + count + (unused(id) ? " · " + nodes.get(id).props.attachment : "")), false);
  }
  section(box, "Partly checked, not faults", partial, (n) => nodeButton(n.id), false);
  const spare = data.unused_variables || [];
  if (spare.length) {
    section(box, "Variables nothing scanned uses", spare, (v) => make("p", "dim", v.name), false);
    box.append(make("p", "dim", F2Export.variableCaveat(data)));
  }
}

const where = (e) => [e.procedure, e.offset !== undefined ? "@0x" + e.offset.toString(16) : "", e.value !== undefined ? "= " + e.value : "", e.placed_as].filter(Boolean).join(" ");

function textLine(id, text, note, query) {
  const line = make("div", "line" + (text === undefined ? " missing" : ""));
  line.append(make("span", "dim", id + (note ? " · " + note : "") + "  "));
  const body = text === undefined ? "(no such line)" : text || "(empty)";
  const at = query ? body.toLowerCase().indexOf(query) : -1;
  if (at < 0) line.append(body);
  else line.append(body.slice(0, at), make("mark", "", body.slice(at, at + query.length)), body.slice(at + query.length));
  return line;
}

function section(box, title, items, render, open) {
  if (!items.length) return;
  const part = make("details");
  part.open = open ?? items.length <= 40;
  part.append(make("summary", "", title + " (" + items.length.toLocaleString() + ")"));
  paged(part, items, render, 60);
  box.append(part);
}

/* What the player reads: the lines this script asks for, then the rest of its message files. */
function showDialog(box, node) {
  const used = links.get(node.id).filter((l) => l.from === node.id && l.relation === "uses message file");
  const spoken = used.flatMap((l) => {
    const file = nodes.get(l.to);
    return l.evidence.map((e) => ({ e: Object.assign({}, e, { text: messageText(file.label, e.message_id) }), file }));
  }).sort((a, b) => a.e.offset - b.e.offset);
  section(box, "Text this script shows", spoken, ({ e, file }) => textLine(e.message_id, e.text, e.procedure + " · " + file.label.split("/").pop()), true);
  for (const link of used) {
    const file = nodes.get(link.to);
    if (file.lines) section(box, "All of " + file.label.split("/").pop(), file.lines, ([id, text]) => textLine(id, text), false);
  }
}

const CLASS_NAMES = { "quest-variable": "quest variable", "boolean-group-member": "boolean-group member", "shared-meter": "shared meter", "high-fanout-unclassified": "high-fanout unclassified", ungrouped: "ungrouped" };

/* Identity and class of a variable. Presentation only, every edge stays listed below. */
function showCell(box, variable) {
  const cell = cellOf(variable), number = variable.props.number;
  const prop = (name, value) => {
    const p = make("p", "prop");
    p.append(make("b", "", name + " "), value);
    box.append(p);
  };
  prop("cell", "global:" + number + " · " + variable.id);
  prop("spelled", [...new Set([variable.label, "global:" + number, ...(cell?.surfaces || [])])].join(", "));
  prop("class", cell ? CLASS_NAMES[cell.class] + (cell.wide ? " (quest-variable-wide)" : "") : "unknown, no route mapping loaded");
  if (cell?.class === "quest-variable") {
    const writers = Object.entries(mapping.questWrites || {}).flatMap(([owner, cellIds]) => {
      if (!cellIds.includes(cell.cellId)) return [];
      const split = owner.lastIndexOf("/");
      return split < 0 ? [] : [[owner.slice(0, split), owner.slice(split + 1)]];
    });
    section(box, "Quest write procedures", writers, ([scriptId, procedure]) => nodeButton(scriptId, procedure), true);
  }
  if (cell?.class !== "boolean-group-member") return;
  box.append(make("p", "dim", "Written together with these. A read of one member is not a read of another."));
  for (const member of mapping.groups[cell.groupIndex].members) if (member.cellId !== cell.cellId) {
    box.append(nodeButton(mapping.cells[member.cellId].nodeId, "0 ×" + member.zeroWrites + " · 1 ×" + member.oneWrites));
  }
}

/* Who moves a variable, and who reacts to it. */
function showVariableUse(box, variable) {
  showCell(box, variable);
  for (const [relation, title] of [["sets", "Changed by"], ["reads", "Checked by"]]) {
    const list = links.get(variable.id).filter((l) => l.relation === relation);
    section(box, title, list, (link) => {
      const item = make("div");
      item.append(nodeButton(link.from, nodes.get(link.from).town || ""));
      item.append(make("div", "evidence dim", link.evidence.slice(0, 6).map(where).join(", ")));
      return item;
    }, true);
  }
}

function showChain(box) {
  box.append(make("h2", "", "Connection"), make("p", "dim", chain.viaPlaces ? "No story link found. This route only shares a place." : "Shortest route through quests and variables. Do-everything scripts are skipped."));
  chain.ids.forEach((id, i) => {
    box.append(nodeButton(id, nodes.get(id).kind));
    const link = chain.links[i];
    if (!link) return;
    const forward = link.from === id;
    box.append(make("div", "step", (forward ? "↓ " : "↑ ") + link.relation + (link.evidence[0] ? "  " + where(link.evidence[0]) : "")));
  });
}

/* What each procedure of a script does: lines said, options offered (with IQ gate and reaction), changes, calls, and the conditions for each. */
const procedureView = { mode: "flow", text: "", show: new Set(["replies", "options", "effects", "calls"]), conditional: false, iq: false };
/* A negative number in giq_option means "at most that intelligence". */
const iqLabel = (value) => (value < 0 ? "IQ ≤ " + -value : "IQ ≥ " + value);
const PROCEDURE_PARTS = [["replies", "Says"], ["options", "Offers"], ["effects", "Changes"], ["calls", "Calls"]];

function showProcedures(box, node, procedures) {
  /* message ids → text, from the message files this script uses */
  const texts = new Map();
  for (const link of links.get(node.id)) if (link.from === node.id && link.relation === "uses message file") {
    const file = nodes.get(link.to);
    for (const evidence of link.evidence || []) if (Number.isInteger(evidence.message_id)) {
      const text = messageText(file.label, evidence.message_id);
      if (text !== undefined) {
        texts.set("*:" + evidence.message_id, text);
        texts.set((evidence.message_list_id ?? "*") + ":" + evidence.message_id, text);
      }
    }
  }
  const expression = (value) => String(value).replace(/message_str\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)/gi,
    (call, list, id) => JSON.stringify(texts.get(Number(list) + ":" + Number(id)) ?? texts.get("*:" + Number(id)) ?? call));
  const said = (id, expression, list) => {
    if (id === null || id === undefined) return "(" + (expression || "computed") + ")";
    const text = texts.get((list ?? "*") + ":" + id) ?? texts.get("*:" + id);
    return text === undefined ? "line " + id + " (text not found)" : "“" + text + "”";
  };

  const names = Object.keys(procedures).sort((a, b) => {
    const weight = (n) => (procedures[n].replies || procedures[n].options ? 0 : procedures[n].effects ? 1 : 2);
    return weight(a) - weight(b) || a.localeCompare(b);
  });
  const head = make("h3", "", "Procedures (" + names.length + ")");
  const bar = make("div", "proc-bar");
  const find = make("input", "proc-find");
  find.type = "search";
  find.placeholder = "Filter text, condition, name";
  find.value = procedureView.text;
  find.setAttribute("aria-label", "Filter procedures");
  const list = make("div", "proc-list");
  const chip = (label, on, flip, title) => {
    const b = make("button", "chip" + (on() ? " on" : ""), label);
    if (title) b.title = title;
    b.onclick = () => { flip(); b.classList.toggle("on", on()); draw(); };
    return b;
  };
  const filters = make("div", "proc-filters");
  const modes = make("div", "proc-modes");
  for (const [mode, label, title] of [["flow", "Flow", "Follow the options from the start of the conversation. Each option opens the procedure it leads to."], ["list", "List", "Every procedure on its own, with filters"]]) {
    const b = make("button", "chip" + (procedureView.mode === mode ? " on" : ""), label);
    b.title = title;
    b.onclick = () => { procedureView.mode = mode; for (const m of modes.children) m.classList.toggle("on", m === b); filters.hidden = mode === "flow"; draw(); };
    modes.append(b);
  }
  filters.hidden = procedureView.mode === "flow";
  bar.append(modes, filters);
  filters.append(find);
  for (const [part, label] of PROCEDURE_PARTS) filters.append(chip(label, () => procedureView.show.has(part), () => (procedureView.show.has(part) ? procedureView.show.delete(part) : procedureView.show.add(part))));
  filters.append(
    chip("Only conditional", () => procedureView.conditional, () => (procedureView.conditional = !procedureView.conditional), "Hide entries that always happen"),
    chip("IQ gated", () => procedureView.iq, () => (procedureView.iq = !procedureView.iq), "Only options that need a minimum intelligence"),
  );

  const row = (kind, entry) => {
    const item = make("div", "proc-row " + kind);
    const when = entry.when ? entry.when.map(expression).join(" and ") : "";
    let main = "";
    if (kind === "replies") main = said(entry.msg, entry.msg_expression, entry.messageListId);
    else if (kind === "options") {
      main = said(entry.msg, entry.msg_expression, entry.messageListId);
      const tags = [];
      if (entry.iq !== undefined && entry.iq !== null) tags.push(iqLabel(entry.iq));
      if (entry.reaction) tags.push(entry.reaction);
      item.append(make("span", "proc-main", main));
      if (tags.length) item.append(make("span", "proc-tag" + (entry.iq !== undefined && entry.iq !== null ? " iq" : ""), tags.join(" · ")));
      if (entry.to) item.append(make("span", "proc-to", "→ " + entry.to));
      else item.append(make("span", "proc-to dim", "→ ends dialog"));
      if (when) item.append(make("div", "proc-when", "if " + when));
      return item;
    } else if (kind === "effects") main = entry.do + "(" + entry.args.map(expression).join(", ") + ")";
    else main = entry.to + "()";
    item.append(make("span", "proc-main", main));
    if (when) item.append(make("div", "proc-when", "if " + when));
    return item;
  };

  // Keep the full effect list in List. Flow attaches quest and meter changes
  // to each incoming choice, including links back to a previously shown block.
  const variables = new Map();
  for (const n of data.nodes) if (n.kind === "variable") {
    variables.set(n.label, n);
    variables.set(String(n.props.number), n);
  }
  const effectsFor = (entry) => {
    const quest = [], shared = [], other = [];
    for (const e of entry.effects || []) {
      if (e.do === "set_script_var" || e.do === "set_frame_var") continue;
      const target = e.do === "set_global_var" && variables.get(String(e.args[0]));
      if (target && links.get(target.id).some((l) => l.relation === "tracked by")) quest.push(e);
      else if (target && isMeter(target.id)) shared.push(e);
      else other.push(e);
    }
    return { quest, shared, other };
  };
  const appendChanges = (parent, { quest, shared }) => {
    for (const e of quest) parent.append(row("effects", e));
    if (shared.length) {
      const line = make("div", "proc-row effects", "reputation changes");
      line.title = shared.map((e) => e.args.join(", ") + (e.when?.length ? " if " + e.when.join(" and ") : "")).join("\n");
      parent.append(line);
    }
  };

  /* Conversation as a tree: an option opens the procedure it jumps to; a procedure already shown links back. */
  const flow = () => {
    const shownAt = new Map();
    const hasDialog = (n) => procedures[n] && (procedures[n].replies || procedures[n].options);
    const jump = (name, fromChoice = false) => {
      if (shownAt.has(name)) {
        const back = make("button", "link proc-back", "↩ " + name + " (shown above)");
        back.onclick = () => { for (let up = shownAt.get(name); up && up !== list; up = up.parentElement) if (up.tagName === "DETAILS") up.open = true; shownAt.get(name).scrollIntoView({ block: "center" }); };
        return back;
      }
      const wrap = make("div", "proc-nest");
      wrap.append(block(name, fromChoice));
      return wrap;
    };
    const block = (name, fromChoice = false) => {
      const entry = procedures[name], card = make("details", "proc");
      card.open = true;
      shownAt.set(name, card);
      card.append(make("summary", "", name));
      for (const e of entry.replies || []) card.append(row("replies", e));
      const changes = effectsFor(entry);
      if (!fromChoice) appendChanges(card, changes);
      for (const e of changes.other) card.append(row("effects", e));
      for (const e of entry.options || []) {
        const option = row("options", e);
        card.append(option);
        if (e.to && procedures[e.to]) {
          appendChanges(option, effectsFor(procedures[e.to]));
          card.append(jump(e.to, true));
        }
      }
      for (const e of entry.calls || []) {
        card.append(row("calls", e));
        if (hasDialog(e.to) && !shownAt.has(e.to)) card.append(jump(e.to));
      }
      return card;
    };
    const reached = new Set();
    for (const entry of Object.values(procedures)) for (const e of [...(entry.options || []), ...(entry.calls || [])]) if (e.to) reached.add(e.to);
    const roots = names.filter((n) => n === "talk_p_proc").concat(names.filter((n) => n !== "talk_p_proc" && !reached.has(n) && hasDialog(n)));
    for (const name of roots) if (!shownAt.has(name)) list.append(block(name));
    /* what is left is only reachable through a loop */
    for (const name of names) if (!shownAt.has(name) && hasDialog(name)) list.append(block(name));
    if (!list.children.length) list.append(make("p", "dim", "No dialog found in this script. Switch to List."));
  };

  const draw = () => {
    if (procedureView.mode === "flow") { list.replaceChildren(); return flow(); }
    procedureView.text = find.value;
    const needle = find.value.trim().toLowerCase();
    list.replaceChildren();
    let shown = 0;
    for (const name of names) {
      const entries = [];
      for (const [part] of PROCEDURE_PARTS) {
        if (!procedureView.show.has(part)) continue;
        for (const entry of procedures[name][part] || []) {
          if (procedureView.conditional && !entry.when) continue;
          if (procedureView.iq && !(part === "options" && entry.iq !== undefined && entry.iq !== null)) continue;
          const el = row(part, entry);
          if (needle && !(name.toLowerCase().includes(needle) || el.textContent.toLowerCase().includes(needle))) continue;
          entries.push(el);
        }
      }
      if (!entries.length) continue;
      shown++;
      const card = make("details", "proc");
      card.open = true;
      card.append(make("summary", "", name + " (" + entries.length + ")"), ...entries);
      list.append(card);
    }
    if (!shown) list.append(make("p", "dim", "Nothing matches these filters."));
  };
  find.oninput = draw;
  draw();
  box.append(head, bar, list);
}

function showDetails(query) {
  const box = byId("details");
  box.replaceChildren();
  document.querySelector('[data-export="tree.md"]').disabled = !selected;
  F2Ui.details(Boolean(selected || chain));
  if (chain && !selected) return showChain(box);
  if (!selected) {
    box.append(make("p", "dim", "Tap or click a node to inspect it. Double tap opens its neighbourhood. Drag to move."),
      make("p", "dim", "Questlines: press Story, or search a quest. To see how two things connect, select one and press Connect to…"));
    return;
  }
  const node = nodes.get(selected);
  box.append(make("h2", "", node.label), make("p", "dim", node.kind + (node.town ? " · " + node.town : "") + " · " + node.status));
  if (node.title) box.append(make("p", "", node.title));
  const bar = make("div", "bar");
  const action = (label, run) => { const b = make("button", "btn", label); b.onclick = run; bar.append(b); };
  action("Neighbours", () => setFocus(node.id, 1));
  if (byId("linked").checked) action("Isolate web", () => setFocus(node.id, 99));
  action("Chain 3", () => setFocus(node.id, 3));
  action("Connect to…", () => startPath(node.id));
  if (history.length) action("Back", () => { const id = history.pop(); select(id, false); if (focus) setFocus(id, focus.depth); });
  box.append(bar);
  for (const [key, value] of Object.entries(node.props)) if (value !== undefined && value !== "") {
    const p = make("p", "prop");
    if (typeof value === "object") {
      if (key === "procedures") showProcedures(box, node, value);
      continue;
    }
    p.append(make("b", "", key.replace(/_/g, " ") + " "), String(value));
    box.append(p);
  }
  if (node.findings.length) {
    box.append(make("h3", "", "Findings (" + node.findings.length + ")"));
    paged(box, node.findings, (f) => {
      const card = make("div", "finding " + f.severity);
      card.append(make("b", "", f.severity + " · " + f.check), make("div", "", f.message));
      if (where(f)) card.append(make("div", "dim", where(f)));
      return card;
    }, 30);
  }
  if (node.kind === "script") showDialog(box, node);
  if (node.kind === "script" && view === "text") {
    const connected = dialogueProjection.edges.filter((edge) => edge.from === node.id).map((edge) => ({ edge, target: nodes.get(edge.to) }));
    section(box, "Variables and quests", connected, ({ edge, target }) => {
      const row = make("div", "link");
      row.append(nodeButton(target.id, edge.relation));
      return row;
    }, true);
    section(box, "Shared meters (not drawn)", meterUse.get(node.id) || [], ({ link, target }) => {
      const row = make("div", "link");
      row.append(nodeButton(target.id, link.relation + (link.count > 1 ? " ×" + link.count : "")));
      return row;
    }, false);
  }
  if (node.kind === "message-id") {
    const uses = links.get(node.id).filter((link) => link.relation === "references").flatMap((link) => {
      const script = nodes.get(link.from);
      return (link.evidence || []).map((evidence) => {
        const procedure = script?.props?.procedures?.[evidence.procedure];
        const option = [...(procedure?.replies || []), ...(procedure?.options || [])].find((entry) => entry.offset === evidence.offset);
        return { script, procedure: evidence.procedure, target: option?.to };
      });
    });
    section(box, "Dialogue functions", uses, ({ script, procedure, target }) => {
      const row = make("div", "link");
      if (script) row.append(nodeButton(script.id, "script"));
      row.append(make("span", "dim", (procedure || "unknown procedure") + "()" + (target ? " → " + target + "()" : "")));
      return row;
    }, true);
  }
  if (node.kind === "variable") showVariableUse(box, node);
  if (node.kind === "quest") for (const link of links.get(node.id)) if (link.relation === "tracked by") showVariableUse(box, nodes.get(link.to));
  if (node.lines) section(box, "Lines", query ? [...node.lines].sort((a, b) => b[1].toLowerCase().includes(query) - a[1].toLowerCase().includes(query)) : node.lines, ([id, text]) => textLine(id, text, "", query), true);
  else if (node.kind === "message-id") {
    const text = messageText(node.props.message_file, node.props.message_id);
    if (text !== undefined) section(box, "Dialogue", [[node.props.message_id, text]], ([id, value]) => textLine(id, value, "", query), true);
  }

  const byRelation = new Map();
  for (const link of links.get(node.id)) {
    if (node.kind === "variable" && (link.relation === "sets" || link.relation === "reads")) continue;
    const out = link.from === node.id;
    const name = (out ? "→ " : "← ") + link.relation;
    if (!byRelation.has(name)) byRelation.set(name, []);
    byRelation.get(name).push({ link, other: out ? link.to : link.from });
  }
  for (const [name, list] of byRelation) {
    list.sort((a, b) => nodes.get(a.other).label.localeCompare(nodes.get(b.other).label));
    section(box, name, list, ({ link, other }) => {
      const item = make("div");
      item.append(nodeButton(other, link.count > 1 ? "×" + link.count : ""));
      const places = link.evidence.map(where).filter(Boolean);
      if (places.length) item.append(make("div", "evidence dim", places.slice(0, 4).join(", ") + (places.length > 4 ? " …" : "")));
      return item;
    }, list.length <= 25);
  }
}

function search() {
  const query = byId("search").value.trim().toLowerCase();
  const box = byId("results");
  box.replaceChildren();
  box.hidden = !query || !data;
  if (box.hidden) return;
  const names = (n) => [n.label, n.title || ""].map((t) => t.toLowerCase());
  const score = (n) => { const [label, title] = names(n); return label === query ? 0 : label.startsWith(query) ? 1 : label.includes(query) ? 2 : title.includes(query) ? 3 : 9; };
  const hits = data.nodes.map((n) => [score(n), n]).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0] || a[1].label.localeCompare(b[1].label));
  const pick = (button, after) => { button.addEventListener("click", () => { box.hidden = true; after?.(); }); return button; };
  box.append(...hits.slice(0, 25).map(([, n]) => pick(nodeButton(n.id, n.kind))));
  if (hits.length > 25) box.append(make("p", "dim", hits.length - 25 + " more names match"));

  const lines = [];
  if (query.length >= 3) {
    for (const [key, text] of Object.entries(data.message_texts || {})) if (text.toLowerCase().includes(query)) {
      const split = key.lastIndexOf("#"), id = Number(key.slice(split + 1));
      const file = key.slice(0, split);
      const users = [...new Map((messageUsers.get(file + "#" + id) || []).map((u) => [u.script.id, u.script])).values()];
      lines.push({ node: nodes.get("message-file:" + file.toLowerCase()), id, text, users });
    }
    for (const node of data.nodes) if (node.lines) for (const [id, text] of node.lines) if (text.toLowerCase().includes(query)) lines.push({ node, id, text });
  }
  if (lines.length) box.append(make("h3", "", "In dialog text (" + lines.length + ")"));
  box.append(...lines.slice(0, 30).map(({ node, id, text, users = [] }) => {
    if (!node) return make("span");
    const button = make("button", "link");
    const from = Math.max(0, text.toLowerCase().indexOf(query) - 25);
    button.append(make("span", "grow", (from ? "…" : "") + text.slice(from)), make("span", "dim", node.label.split("/").pop() + " " + id));
    button.title = text;
    button.onclick = () => reveal(users.length === 1 ? users[0].id : node.id);
    return pick(button, () => showDetails(query));
  }));
  if (!hits.length && !lines.length) box.append(make("p", "dim", "No match"));
}

/* ---------- project loading ---------- */

function progress(text) {
  byId("empty").hidden = false;
  byId("progress").hidden = byId("bar").hidden = false;
  byId("progress").classList.remove("stopped");
  byId("card-close").hidden = true;
  byId("status").textContent = text;
  const bar = byId("bar").firstElementChild, count = /(\d+) \/ (\d+)/.exec(text);
  bar.classList.toggle("measured", !!count);
  bar.style.width = count ? (100 * count[1]) / count[2] + "%" : "";
  /* let the browser paint before the next heavy step */
  return new Promise((done) => setTimeout(done, 30));
}

function stopped(message) {
  byId("progress").hidden = false;
  byId("bar").hidden = true;
  byId("progress").classList.add("stopped"); /* an error sits in the card, not over its buttons */
  byId("status").textContent = message;
  byId("card-close").hidden = !data;
}

function clearCurrentGraph() {
  if (renderer) renderer.kill();
  renderer = graph = data = null;
  nodes = new Map();
  links = new Map();
  home = null;
  labels?.remove();
  labels = null;
  mapping = questPick = selected = focus = pathStart = chain = null;
  shape = "";
  byId("graph").replaceChildren();
  byId("details").replaceChildren();
  byId("title").textContent = "";
  byId("mapping-state").hidden = true;
  byId("save").hidden = byId("save-text-label").hidden = byId("export").hidden = true;
}

/* Names the folder contents and the scanning code. A saved scan is reused only when this matches exactly. */
async function scanSignature() {
  const text = [typeof F2_BUILD === "string" ? F2_BUILD : "dev", chosen("engine"), byId("base").checked, files.name,
    ...files.list.map((file) => file.path + "|" + file.size + "|" + file.modified).sort()].join("\n");
  if (!crypto?.subtle) return text.length + ":" + text.slice(0, 64);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
/* the Rescan button asks for a fresh read; everything else may reuse the last scan */
let freshScan = false;

async function scan() {
  if (!files) return;
  const epoch = ++loadEpoch;
  const fresh = freshScan;
  freshScan = false;
  clearCurrentGraph();
  byId("bar").hidden = false;
  try {
    await progress("Found " + files.list.length.toLocaleString() + " game files in " + files.name);
    const signature = await scanSignature();
    const saved = fresh ? undefined : await recall("scan");
    if (epoch !== loadEpoch) return;
    if (saved?.signature === signature) {
      await progress("Loading the saved scan of " + files.name + " from " + new Date(saved.savedAt).toLocaleString());
      saved.result.from_saved = true;
      load(saved.result);
      byId("rescan").hidden = false;
      return;
    }
    const result = await F2Scan.scanProject(files.list, {
      apiTsv: F2_API_TSV, project: files.name, engine: chosen("engine"), includeBase: byId("base").checked, progress,
    });
    if (epoch !== loadEpoch) return;
    result.generated_at = Date.now();
    if (!result.nodes.length) return stopped("No scripts (.int or .ssl) found in " + files.name + ". Pick the game or mod folder.");
    await progress("Drawing " + result.nodes.length.toLocaleString() + " nodes");
    load(result);
    /* after drawing: storing a large scan blocks for a moment, and the page is already usable */
    remember("scan", { signature, savedAt: Date.now(), result });
  } catch (error) {
    if (epoch !== loadEpoch) return;
    stopped("Scan failed: " + error.message);
    console.error(error);
  }
}

const WANTED = /\.(int|ssl|h|msg|lst|dat|map|gam|pro)$|(mods_order|quests|maps|city|worldmap)\.txt$/i;
const entry = (path, file) => ({ path, size: file.size, modified: file.lastModified, read: async (start, end) => new Uint8Array(await file.slice(start, end).arrayBuffer()) });

/* Folder access API (Chrome, Edge): no "upload" prompt, and the folder can be reopened later. */
async function readFolder(handle) {
  const list = [];
  let seen = 0;
  const visit = async (folder, prefix) => {
    for await (const [name, child] of folder.entries()) {
      if (child.kind === "directory") { if (name !== ".git") await visit(child, prefix + name + "/"); continue; }
      if (++seen % 500 === 0) await progress("Listing folder: " + seen.toLocaleString() + " files");
      if (WANTED.test(prefix + name)) list.push(entry(prefix + name, await child.getFile()));
    }
  };
  await visit(handle, "");
  /* A mods folder that is a symlink or junction is not listed by the browser, so it can be added by hand */
  const modsHandle = await recall("mods");
  let modsNote = "";
  if (modsHandle) {
    try {
      if ((await modsHandle.queryPermission({ mode: "read" })) !== "granted") await modsHandle.requestPermission({ mode: "read" });
      /* the chosen folder is either one mod (it has data/, text/, scripts/ ...) or a folder holding mods */
      let single = false;
      for await (const [name, child] of modsHandle.entries()) if (child.kind === "directory" && /^(data|text|scripts|maps|proto|art|sound|premade)$/i.test(name)) { single = true; break; }
      await visit(modsHandle, single ? "mods/" + modsHandle.name + "/" : "mods/");
      modsNote = "Mods read from " + modsHandle.name + ".";
    } catch (error) { modsNote = "Added mods folder needs to be chosen again (" + error.message + ")."; }
  }
  if (!list.some((file) => file.path.startsWith("mods/")) && !list.some((file) => /\/mods\//.test("/" + file.path))) {
    modsNote = "No files under mods/ were read from this folder, so this is the base game only. If your mods live elsewhere, use Add mods folder.";
  }
  byId("mods-note").textContent = modsNote;
  byId("mods-note").hidden = !modsNote;
  files = { name: handle.name, list };
  byId("rescan").hidden = false;
  await scan();
}

async function chooseFolder() {
  if (!window.showDirectoryPicker) return byId("folder").click();
  try {
    const handle = await showDirectoryPicker({ id: "fallout2", mode: "read" });
    remember("folder", handle);
    await progress("Listing folder…");
    await readFolder(handle);
  } catch (error) {
    if (error.name !== "AbortError") stopped("Could not open the folder: " + error.message);
  }
}

async function chooseMods() {
  if (!window.showDirectoryPicker) return stopped("Adding a folder needs Chrome or Edge.");
  try {
    remember("mods", await showDirectoryPicker({ id: "fallout2-mods", mode: "read" }));
    const handle = await recall("folder");
    if (handle) { freshScan = true; await progress("Listing folder…"); await readFolder(handle); }
    else byId("mods-note").textContent = "Mods folder saved. Now open the game folder.", byId("mods-note").hidden = false;
  } catch (error) {
    if (error.name !== "AbortError") stopped("Could not open the folder: " + error.message);
  }
}
byId("pick-mods").onclick = chooseMods;

async function rescan() {
  freshScan = true;
  const handle = await recall("folder");
  if (!handle) return scan();
  if ((await handle.requestPermission({ mode: "read" })) !== "granted") {
    if (data) choose("engine", data.engine);
    return;
  }
  await progress("Listing folder…");
  await readFolder(handle);
}

/* Fallback for browsers without folder access. */
byId("folder").onchange = (event) => {
  const chosen = [...event.target.files];
  event.target.value = "";
  if (!chosen.length) return byId("folder").oncancel();
  progress("Reading " + chosen.length.toLocaleString() + " files…");
  const list = chosen.map((file) => entry(file.webkitRelativePath.split("/").slice(1).join("/") || file.name, file)).filter((file) => WANTED.test(file.path));
  files = { name: chosen[0].webkitRelativePath.split("/")[0], list };
  byId("rescan").hidden = true;
  scan();
};

/* ---------- memory between visits (IndexedDB) ---------- */

function store(mode, run) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("fallout2-dependency-graph", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("last");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const transaction = open.result.transaction("last", mode);
      const request = run(transaction.objectStore("last"));
      transaction.oncomplete = () => { open.result.close(); resolve(request.result); };
      transaction.onerror = () => reject(transaction.error);
    };
  });
}
/* a failure here only costs the convenience, so it is logged and ignored */
const remember = (key, value) => store("readwrite", (s) => s.put(value, key)).catch((error) => console.log("not remembered:", error.message));
const recall = (key) => store("readonly", (s) => s.get(key)).catch(() => undefined);
const forget = (key) => store("readwrite", (s) => s.delete(key)).catch(() => undefined);

/* ?example=<id> in a shared link asks for that example, whatever was opened here before */
const asked = () => F2_DEMO?.find((example) => example.id === new URLSearchParams(location.search).get("example"));

async function restore() {
  byId("progress").hidden = true;
  byId("bar").hidden = true;
  byId("cancel-startup").hidden = true;
  listExamples();
  await forget("graph");
  if (asked()) {
    byId("example").value = asked().id;
    if (location.protocol === "file:") {
      byId("load-demo").disabled = false;
      return;
    }
    return showExample();
  }
  const handle = await recall("folder");
  remembered = Boolean(handle);
  byId("rescan").hidden = !remembered;
  if (handle && window.showDirectoryPicker) {
    try {
      if (await handle.queryPermission({ mode: "read" }) === "granted") {
        await progress("Reopening " + handle.name + "…");
        await readFolder(handle);
      }
    } catch (error) { console.log("remembered folder needs to be picked again:", error.message); }
  }
}

function listExamples() {
  if (!F2_DEMO) return;
  const list = byId("example");
  list.replaceChildren(new Option("Choose a demo…", ""));
  for (const example of F2_DEMO) list.append(new Option(example.title, example.id));
  const localFile = location.protocol === "file:";
  byId("load-demo").hidden = !localFile;
  list.onchange = () => {
    byId("load-demo").disabled = !list.value;
    if (!localFile && list.value) location.search = "?example=" + list.value;
  };
  byId("own").href = location.pathname;
  byId("examples").hidden = false;
  byId("load-demo").onclick = () => byId("demo-file").click();
  byId("demo-file").onchange = async (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    try {
      await progress("Reading selected demo…");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const gzip = file.name.toLowerCase().endsWith(".gz") || (bytes[0] === 0x1f && bytes[1] === 0x8b);
      const payload = gzip
        ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text()
        : new TextDecoder().decode(bytes);
      const example = JSON.parse(payload);
      if (!Array.isArray(example.nodes) || !Array.isArray(example.edges)) throw new Error("selected file is not a dependency graph JSON");
      load(example, false, true);
    } catch (error) {
      stopped("Could not load the demo file: " + error.message);
    }
  };
}

/* First visit: the card stays open over a finished example. A shared link goes straight to the graph. */
async function showExample() {
  if (!F2_DEMO) return void (byId("progress").hidden = true);
  startupCanceled = false;
  byId("cancel-startup").hidden = false;
  const chosenExample = asked();
  if (!chosenExample) {
    byId("cancel-startup").hidden = true;
    byId("progress").hidden = true;
    return;
  }
  try {
    await progress("Loading the " + chosenExample.title + " example… This can take a while on a phone.");
    const response = await fetch("examples/" + chosenExample.id + ".json.gz");
    if (!response.ok) throw new Error(response.status + " " + chosenExample.id);
    const example = await gunzipJson(await response.arrayBuffer());
    await progress("Drawing the example…");
    if (!files && !startupCanceled) load(example, !asked(), true); /* not if a folder was picked meanwhile */
    byId("cancel-startup").hidden = true;
  } catch (error) {
    if (startupCanceled) return;
    byId("cancel-startup").hidden = true;
    stopped("Could not load the example: " + error.message);
  }
}

/* ---------- sharing ---------- */

async function pack(value) {
  const stream = new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function gunzipJson(bytes) {
  return JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
}

async function unpack(text) {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  return gunzipJson(bytes);
}

/* The same page with the graph baked in. Without text: no dialog lines, quest wording or script descriptions. */
async function standalone(withText) {
  const packed = await pack(withText ? data : F2Export.withoutText(data));
  return "<!doctype html>\n" + PAGE.replace(/const F2_SNAPSHOT = [^\n]*;\n/, () => 'const F2_SNAPSHOT = "' + packed + '";\n')
    .replace(/const F2_MAPPING = [^\n]*;\n/, () => 'const F2_MAPPING = ' + JSON.stringify(mapping) + ';\n')
    .replace(/const F2_DEMO = [^\n]*;\n/, () => "const F2_DEMO = null;\n");
}

function exported(kind) {
  const source = byId("save-text").checked ? data : F2Export.withoutText(data);
  const everything = !byId("hide-unused").checked;
  if (kind === "issues.md") return F2Export.issuesMarkdown(source, everything);
  if (kind === "issues.csv") return F2Export.issuesCsv(source, everything);
  if (kind === "graph.json") return JSON.stringify(source);
  const levels = Math.min(Number(chosen("reach")), 12);
  return F2Export.tree(source, selected, levels);
}

function download(content, suffix, type) {
  const blob = new Blob([content], { type });
  const link = make("a");
  link.href = URL.createObjectURL(blob);
  link.download = data.project.replace(/[^\w.-]+/g, "_") + "-" + suffix;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

const save = async () => download(await standalone(byId("save-text").checked), "graph.html", "text/html");

const downloadExport = (kind) => download(exported(kind), kind, "text/plain;charset=utf-8");
for (const button of document.querySelectorAll("[data-export]")) button.onclick = () => downloadExport(button.dataset.export);
byId("issues").onclick = () => downloadExport("issues.md");

byId("pick").onclick = () => {
  F2Ui.closeMenu();
  byId("empty").hidden = false;
  byId("progress").hidden = true;
  byId("card-close").hidden = !data;
};
byId("pick2").onclick = chooseFolder;
byId("cancel-startup").onclick = () => {
  startupCanceled = true;
  loadEpoch++;
  byId("cancel-startup").hidden = true;
  byId("progress").hidden = true;
  byId("card-close").hidden = !data;
};
byId("pick-files2").onclick = () => {
  /* the browser lists the whole folder before the page hears of it, so say so beforehand */
  progress("Waiting for the folder… the browser lists its files first, this can take a moment.");
  byId("folder").click();
};
byId("folder").oncancel = () => {
  byId("progress").hidden = true;
  byId("card-close").hidden = !data;
};
byId("rescan").onclick = rescan;
/* a reload is the first visit again: the example where the page is served, an empty board otherwise */
byId("forget").onclick = async () => {
  await store("readwrite", (s) => s.clear()).catch((error) => console.log("not cleared:", error.message));
  location.reload();
};
byId("card-close").onclick = () => (byId("empty").hidden = true);
/* click beside the card, or Escape, closes it whenever the close button is offered */
const dismissCard = () => { if (!byId("card-close").hidden) byId("empty").hidden = true; };
byId("empty").onclick = (event) => { if (event.target === byId("empty")) dismissCard(); };
document.addEventListener("keydown", (event) => { if (event.key === "Escape") dismissCard(); });
byId("save").onclick = save;
byId("engine").onchange = byId("base").onchange = () => (files ? scan() : rescan());
/* searching reads every dialog line, so wait for a pause in typing */
byId("search").oninput = () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { searchTimer = null; search(); }, 150);
};
byId("search").onkeydown = (event) => {
  if (event.key === "Enter") {
    if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; search(); }
    byId("results").querySelector("button")?.click();
  }
  if (event.key === "Escape") byId("results").hidden = true;
};
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !pathStart) return;
  pathStart = null;
  byId("trace").hidden = true;
});
byId("problems").onchange = apply;
byId("hide-unused").onchange = () => {
  if (!data) return;
  for (const node of data.nodes) {
    if (!graph.hasNode(node.id)) continue;
    const color = fillOf(node);
    graph.mergeNodeAttributes(node.id, { color, baseColor: color, size: nodeSize(node) });
  }
  showFindings();
  apply();
};
byId("isolated").onchange = apply;
byId("dialog-conditional").onchange = apply;
let dialogTimer = null;
byId("dialog-text").oninput = () => { clearTimeout(dialogTimer); dialogTimer = setTimeout(apply, 250); };
byId("fit").onclick = fit;
byId("linked").onchange = byId("reach").onchange = apply;
byId("leave-focus").onclick = () => setFocus(null);
byId("location").onchange = (event) => { location_ = event.target.value; chain = focus = selected = null; F2Ui.closeMenu(); showDetails(); apply(); };
async function installMapping(loaded, sourceName = "") {
  if (!data) return;
  const state = byId("mapping-state");
  state.hidden = false;
  try {
    if (loaded.mappingSchema !== 2 || !loaded.cells) throw new Error("not a schema 2 route mapping");
    const variablesByNumber = new Map(data.nodes.filter((node) => node.kind === "variable" && Number.isInteger(node.props?.number)).map((node) => ["global:" + node.props.number, node]));
    const cells = {};
    for (const [cellId, cell] of Object.entries(loaded.cells)) {
      const current = variablesByNumber.get(cellId);
      if (!current) continue;
      cells[cellId] = { ...cell, nodeId: current.id, label: current.label };
    }
    if (!Object.keys(cells).length) throw new Error("no mapped global variables match this graph");
    mapping = { ...loaded, cells };
    state.textContent = "Route mapping " + loaded.graphHash + " loaded (" + Object.keys(cells).length + " matched variables)" + (sourceName ? " · " + sourceName : "") + ".";
    showDetails();
    apply();
  } catch (error) {
    state.textContent = "Mapping not loaded: " + error.message;
  }
}
async function readMappingFile(file) {
  try { await installMapping(JSON.parse(await file.text()), file.name); }
  catch (error) {
    const state = byId("mapping-state");
    state.hidden = false;
    state.textContent = "Mapping not loaded: " + error.message;
  }
}
byId("mapping").onchange = async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (file) await readMappingFile(file);
};
byId("mapping-folder").onchange = async (event) => {
  const found = [...event.target.files].filter((file) => /^route-mapping-.*\.json$/i.test(file.name));
  event.target.value = "";
  mappingFiles = found;
  const select = byId("mapping-options");
  select.replaceChildren(new Option("Choose a route mapping (" + found.length + ")", ""));
  for (let i = 0; i < found.length; i++) select.append(new Option(found[i].webkitRelativePath || found[i].name, String(i)));
  select.hidden = false;
  if (!found.length) {
    const state = byId("mapping-state");
    state.hidden = false;
    state.textContent = "No route-mapping-*.json files found in that folder.";
  } else if (found.length === 1) {
    select.value = "0";
    await readMappingFile(found[0]);
  } else {
    select.selectedIndex = 0;
  }
};
byId("mapping-options").onchange = async (event) => {
  const index = Number(event.target.value);
  if (event.target.value && mappingFiles[index]) await readMappingFile(mappingFiles[index]);
};
for (const button of document.querySelectorAll(".views [data-view]")) button.onclick = () => setView(button.dataset.view);
/* back to the plain view: whatever was selected, focused or searched is dropped */
byId("reset").onclick = () => {
  if (!data) return;
  pathStart = null;
  location_ = byId("location").value = byId("search").value = "";
  history = [];
  byId("results").hidden = true;
  setView(document.querySelector(".views .on")?.dataset.view || "all");
  fit();
};

if (F2_SNAPSHOT) {
  progress("Unpacking graph").then(() => unpack(F2_SNAPSHOT)).then((snapshot) => {
    load(snapshot);
    if (F2_MAPPING) installMapping(F2_MAPPING, "embedded in this HTML");
  }).catch((error) => stopped("Could not unpack: " + error.message));
} else restore();
