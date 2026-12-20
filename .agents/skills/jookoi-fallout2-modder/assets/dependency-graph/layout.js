/* Grouped layout: named clusters packed side by side, similar nodes close together inside each.
 * Deterministic. Recomputed for whatever subset is visible. */
(function (root) {
  "use strict";
  const SPACING = 40, GOLDEN = 2.39996, SIMILARITY_LIMIT = 700, NEIGHBOURS = 4;

  const caches = new WeakMap();
  /* GVAR_WEND_TUSK_WARNING -> WEND */
  const family = (label) => (/^[GM]VAR_([A-Z0-9]+)_/i.exec(label) || [])[1]?.toUpperCase() || "";

  /* Ties between variables with the same name start, so they end up as one clump. The list is sorted
   * by name, so neighbours in it share the longest start. */
  function namesakes(list) {
    const pairs = [], last = new Map();
    list.forEach((node, i) => {
      if (node.kind !== "variable") return;
      const token = family(node.label);
      if (!token) return;
      if (last.has(token)) {
        const j = last.get(token), third = (label) => label.split("_")[2];
        pairs.push([j, i, third(list[j].label) === third(node.label) ? 3 : 1.2]);
      }
      last.set(token, i);
    });
    return pairs;
  }
  const prefix = (label) => (/^[A-Za-z]{2}/.exec(label) || ["other"])[0].toUpperCase();

  /* nodes: visible nodes. all: Map id -> node. links: Map id -> edges (the whole graph, so
   * similarity still works when the shared neighbour is filtered out). */
  function compute(nodes, all, links) {
    const visible = new Set(nodes.map((n) => n.id));
    const otherEnd = (link, id) => (link.from === id ? link.to : link.from);

    /* message files follow their script; resolved and missing ids stay beside their script too */
    const anchor = new Map();
    for (const node of nodes) {
      const relation = node.kind === "message-file" ? "uses message file" : node.kind === "message-id" ? "references" : null;
      if (!relation) continue;
      const users = links.get(node.id).filter((l) => l.relation === relation).map((l) => otherEnd(l, node.id)).filter((id) => visible.has(id));
      const own = users.find((id) => all.get(id).label.toLowerCase() === node.label.split("/").pop().replace(/\.msg$/, "")) || users.sort()[0];
      if (own) anchor.set(node.id, own);
    }

    /* GVAR_WEND_x belongs where the other GVAR_WEND_ variables are */
    const votes = new Map(), counts = new Map();
    for (const node of all.values()) {
      if (node.kind !== "variable") continue;
      const token = family(node.label);
      counts.set(token, (counts.get(token) || 0) + 1);
      if (!node.town) continue;
      const towns = votes.get(token) || votes.set(token, new Map()).get(token);
      towns.set(node.town, (towns.get(node.town) || 0) + 1);
    }
    const variableGroup = (node) => {
      const token = family(node.label), towns = votes.get(token);
      if (token && towns) return [...towns].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
      return token && counts.get(token) >= 5 ? token + " variables" : "shared variables";
    };

    const sizes = new Map();
    /* karma, reputation and other shared counters sit together instead of scattering over the towns that use them */
    const isMeter = (node) => node.kind === "variable" && links.get(node.id).length > 20;
    /* A variable that names a place (GVAR_DAYGLOW_WEAPON_CARAVAN, GVAR_TOWN_REP_LAS_VEGAS) goes with that place */
    const GENERIC = new Set(["RANDOM", "DESERT", "MOUNTAIN", "COAST", "RANCH", "CAFE", "CHAPEL", "CARAVAN", "PALADINS", "BURROWS", "FARMSTEAD", "ENCOUNTER", "SPECIAL", "AREA", "VAULT", "FORT", "SHADOW", "NORMAN", "ARMOR", "FAKE", "RUINED", "GUARDIAN", "TOXIC", "PARIAHS", "BRAHMIN"]);
    const upper = (text) => text.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    const placeKeys = new Map();
    for (const n of all.values()) if (n.kind === "town" && n.props && n.props.world_x !== undefined) {
      const key = upper(n.label), first = key.split("_")[0];
      if (key.length >= 4 && !GENERIC.has(key)) placeKeys.set(key, n.label);
      if (first !== key && first.length >= 5 && !GENERIC.has(first) && !placeKeys.has(first)) placeKeys.set(first, n.label);
    }
    const placeList = [...placeKeys].sort((x, y) => y[0].length - x[0].length);
    const placeMemo = new Map();
    const placeNamed = (node) => {
      if (node.kind !== "variable" || !placeList.length) return undefined;
      if (placeMemo.has(node.id)) return placeMemo.get(node.id);
      const padded = "_" + upper(node.label) + "_";
      const found = placeList.find(([key]) => padded.includes("_" + key + "_"));
      placeMemo.set(node.id, found ? found[1] : undefined);
      return found ? found[1] : undefined;
    };
    /* Where each node belongs: its own town, a place named in its name, then what it is used with.
     * A variable or script that mostly touches one place's nodes joins that place. */
    const place = new Map();
    for (const n of all.values()) { const p = placeNamed(n) || n.town; if (p) place.set(n.id, p); }
    const SPREAD = new Set(["reads", "sets", "tracked by", "uses message file", "has script", "in town"]);
    for (let round = 0; round < 2; round++) {
      const found = [];
      for (const n of all.values()) {
        if (place.has(n.id) || !["variable", "script", "message-file"].includes(n.kind) || isMeter(n)) continue;
        const tally = new Map();
        let total = 0;
        for (const l of links.get(n.id)) {
          if (!SPREAD.has(l.relation)) continue;
          const other = otherEnd(l, n.id), o = all.get(other);
          if (!o || isMeter(o) || (o.kind === "message-file" && links.get(other).length > 20)) continue;
          const p = place.get(other);
          if (!p) continue;
          tally.set(p, (tally.get(p) || 0) + 1);
          total++;
        }
        if (!total) continue;
        const [top, count] = [...tally].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0];
        if (count / total >= 0.6) found.push([n.id, top]);
      }
      for (const [id, p] of found) place.set(id, p);
    }
    const groupName = (node) => (place.get(node.id) || (isMeter(node) ? "karma, reputation and shared counters" : node.town ? node.town : node.kind === "variable" ? variableGroup(node) : node.kind === "quest" ? "quests" : node.kind === "script" ? prefix(node.label) : node.kind === "api" ? (node.props && node.props.theme) || "engine functions" : node.kind === "message-file" ? prefix(node.label.split("/").pop()) : node.kind));
    const members = nodes.filter((n) => !anchor.has(n.id));
    for (const node of members) sizes.set(groupName(node), (sizes.get(groupName(node)) || 0) + 1);
    const groups = new Map();
    for (const node of members) {
      let name = groupName(node);
      if (!node.town && (node.kind === "script" || node.kind === "message-file") && sizes.get(name) < 5) name = "other scripts";
      (groups.get(name) || groups.set(name, []).get(name)).push(node);
    }

    const discs = [...groups].map(([name, list]) => {
      list.sort((a, b) => a.label.localeCompare(b.label));
      const functions = list[0].kind === "api";
      const spread = functions ? 1.25 : 1;
      let cache = caches.get(links);
      if (!cache) caches.set(links, (cache = new Map()));
      const key = list.map((n) => n.id).join("|");
      if (!cache.has(key)) cache.set(key, arrange(list, all, links));
      const points = cache.get(key).map((p) => ({ x: p.x * spread, y: p.y * spread }));
      /* leave room for satellites around each member */
      let radius = 0;
      for (const p of points) radius = Math.max(radius, Math.hypot(p.x, p.y));
      return { name, list, points, functions, radius: radius + SPACING * (functions ? 0.6 : 1) };
    }).sort((a, b) => b.functions - a.functions || b.radius - a.radius || a.name.localeCompare(b.name));

    /* Towns go where they sit on the world map (city.txt world_pos), pushed apart only as far as their clusters need. */
    const placed = [];
    const worldOf = new Map();
    for (const n of all.values()) if (n.kind === "town" && n.props && n.props.world_x !== undefined) worldOf.set(n.label, [n.props.world_x, n.props.world_y]);
    const anchored = discs.filter((d) => worldOf.has(d.name));
    if (anchored.length > 1) {
      const xs = anchored.map((d) => worldOf.get(d.name)[0]), ys = anchored.map((d) => worldOf.get(d.name)[1]);
      const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1);
      const scale = 2.2 * Math.sqrt(anchored.reduce((sum, d) => sum + d.radius * d.radius, 0)) / span;
      const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
      for (const d of anchored) {
        const [wx, wy] = worldOf.get(d.name);
        d.homeX = (wx - cx) * scale; d.homeY = (cy - wy) * scale; d.x = d.homeX; d.y = d.homeY;
      }
      for (let pass = 0; pass < 400; pass++) {
        for (let i = 0; i < anchored.length; i++) for (let j = i + 1; j < anchored.length; j++) {
          const a = anchored[i], b = anchored[j];
          let dx = b.x - a.x, dy = b.y - a.y, gap = Math.hypot(dx, dy);
          const need = a.radius + b.radius + SPACING;
          if (gap >= need) continue;
          if (gap < 0.01) { dx = 1; dy = 0; gap = 1; }
          const push = (need - gap) / 2 / gap;
          a.x -= dx * push; a.y -= dy * push; b.x += dx * push; b.y += dy * push;
        }
        for (const d of anchored) { d.x += (d.homeX - d.x) * 0.02; d.y += (d.homeY - d.y) * 0.02; }
      }
      placed.push(...anchored);
    }

    /* pack the other discs along a spiral, first free spot wins */
    for (const disc of discs) {
      if (placed.includes(disc)) continue;
      for (let step = 0; ; step++) {
        const angle = step * 0.35, distance = 14 * angle;
        const x = Math.cos(angle) * distance * 1.5, y = Math.sin(angle) * distance;
        if (placed.every((o) => Math.hypot(o.x - x, o.y - y) >= o.radius + disc.radius + SPACING * (o.functions && disc.functions ? 0.3 : 2))) {
          Object.assign(disc, { x, y });
          placed.push(disc);
          break;
        }
      }
    }

    const positions = new Map();
    for (const disc of placed) disc.list.forEach((node, i) => positions.set(node.id, [disc.x + disc.points[i].x, disc.y + disc.points[i].y]));
    const satellites = new Map();
    for (const node of nodes) {
      if (!anchor.has(node.id)) continue;
      let base = anchor.get(node.id);
      const index = satellites.get(base) || 0;
      satellites.set(base, index + 1);
      if (!positions.has(base)) base = anchor.get(base);
      const at = positions.get(base) || [0, 0];
      const angle = index * GOLDEN, distance = 9 + 2.5 * Math.sqrt(index);
      positions.set(node.id, [at[0] + Math.cos(angle) * distance, at[1] + Math.sin(angle) * distance]);
    }
    return { positions, groups: placed.map((d) => ({ name: d.name, ids: d.list.map((n) => n.id), x: d.x, y: d.y, radius: d.radius })) };
  }

  /* Strongest links between nodes that share neighbours; rare neighbours count for more. */
  function similar(list, all, links) {
    const features = list.map((node) => {
      const set = new Map();
      for (const link of links.get(node.id)) {
        const other = link.from === node.id ? link.to : link.from;
        set.set(other, 1 / Math.log2(2 + links.get(other).length));
      }
      return set;
    });
    const norms = features.map((set) => Math.sqrt([...set.values()].reduce((s, w) => s + w * w, 0)) || 1);
    const pairs = new Map();
    for (let i = 0; i < list.length; i++) {
      const scores = [];
      for (let j = 0; j < list.length; j++) {
        if (i === j) continue;
        const [small, big] = features[i].size < features[j].size ? [features[i], features[j]] : [features[j], features[i]];
        let dot = 0;
        for (const [key, weight] of small) if (big.has(key)) dot += weight * weight;
        if (dot) scores.push([dot / (norms[i] * norms[j]), j]);
      }
      scores.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
      for (const [score, j] of scores.slice(0, NEIGHBOURS)) pairs.set(i < j ? i + " " + j : j + " " + i, [i, j, score]);
    }
    return [...pairs.values()];
  }

  function arrange(list, all, links) {
    const n = list.length;
    const points = list.map((_, i) => ({ x: SPACING * Math.sqrt(i) * Math.cos(i * GOLDEN), y: SPACING * Math.sqrt(i) * Math.sin(i * GOLDEN) }));
    if (n < 3 || n > SIMILARITY_LIMIT) return points;
    const pairs = [...similar(list, all, links), ...namesakes(list)];
    const iterations = 250, REPEL = SPACING * SPACING;
    /* flat typed arrays: the pairwise loops below dominate load time, and objects in them are several times slower */
    const px = new Float64Array(n), py = new Float64Array(n), mx = new Float64Array(n), my = new Float64Array(n);
    points.forEach((p, i) => { px[i] = p.x; py[i] = p.y; });
    for (let round = 0; round < iterations; round++) {
      for (let i = 0; i < n; i++) { mx[i] = -px[i] * 0.04; my[i] = -py[i] * 0.04; }
      for (let i = 0; i < n; i++) {
        const xi = px[i], yi = py[i];
        let ax = mx[i], ay = my[i];
        for (let j = i + 1; j < n; j++) {
          const dx = xi - px[j], dy = yi - py[j];
          const force = REPEL / (dx * dx + dy * dy + 1);
          ax += dx * force; ay += dy * force;
          mx[j] -= dx * force; my[j] -= dy * force;
        }
        mx[i] = ax; my[i] = ay;
      }
      for (const [i, j, score] of pairs) {
        const dx = px[i] - px[j], dy = py[i] - py[j];
        const force = (Math.hypot(dx, dy) / SPACING) * score * 0.5;
        mx[i] -= dx * force; my[i] -= dy * force;
        mx[j] += dx * force; my[j] += dy * force;
      }
      const limit = SPACING * (1 - round / iterations) + 1;
      for (let i = 0; i < n; i++) {
        const length = Math.hypot(mx[i], my[i]) || 1;
        const scale = Math.min(length, limit) / length;
        px[i] += mx[i] * scale; py[i] += my[i] * scale;
      }
    }
    /* minimum distance, so nothing sits on top of anything else */
    const MIN = SPACING * 0.8;
    for (let pass = 0; pass < 40; pass++) {
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const dx = px[j] - px[i] || 0.1, dy = py[j] - py[i] || 0.1;
        const distance = Math.hypot(dx, dy);
        if (distance >= MIN) continue;
        const push = (MIN - distance) / (2 * distance);
        px[i] -= dx * push; py[i] -= dy * push;
        px[j] += dx * push; py[j] += dy * push;
      }
    }
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) { cx += px[i]; cy += py[i]; }
    cx /= n; cy /= n;
    return points.map((_, i) => ({ x: px[i] - cx, y: py[i] - cy }));
  }

  /* Neighbourhood: centre node in the middle, one labelled block per kind around it. Blocks are
   * grids wide enough for their labels, so nothing overlaps. */
  function focus(nodes, centre) {
    const SIDE = { script: -1, header: -1, api: 1, hook: 1, "message-list": 1, "message-file": -1, "message-id": 1, variable: -1, quest: -1, town: -1, map: -1 };
    const ORDER = ["quest", "town", "map", "variable", "message-file", "message-id", "script", "header", "api", "hook", "message-list"];
    const ROW = 34, COLUMN = 230, ROWS = 24;
    const positions = new Map([[centre, [0, 0]]]), groups = [];
    const bySide = new Map();
    for (const kind of ORDER) {
      const list = nodes.filter((n) => n.kind === kind && n.id !== centre).sort((a, b) => a.label.localeCompare(b.label));
      if (!list.length) continue;
      const side = SIDE[kind];
      (bySide.get(side) || bySide.set(side, []).get(side)).push({ kind, list, rows: Math.min(list.length, ROWS), columns: Math.ceil(list.length / ROWS) });
    }
    for (const [side, blocks] of bySide) {
      let y = -(blocks.reduce((sum, b) => sum + b.rows + 2, -2) * ROW) / 2;
      /* layout y grows upward, so fill from the top */
      for (const block of blocks) {
        block.list.forEach((node, i) => positions.set(node.id, [side * (300 + Math.floor(i / block.rows) * COLUMN), -(y + (i % block.rows) * ROW)]));
        groups.push({ name: block.kind, ids: block.list.map((n) => n.id) });
        y += (block.rows + 2) * ROW;
      }
    }
    return { positions, groups };
  }

  /* One column per hop from the start node, so a chain reads left to right. */
  function hops(nodes, distance) {
    const ROW = 34, COLUMN = 260, ROWS = 30;
    const positions = new Map(), groups = [], layers = [];
    for (const node of nodes) (layers[distance.get(node.id) || 0] ||= []).push(node);
    let x = 0;
    layers.forEach((list, hop) => {
      list.sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label));
      const rows = Math.min(list.length, ROWS), columns = Math.ceil(list.length / ROWS);
      list.forEach((node, i) => positions.set(node.id, [x + Math.floor(i / rows) * COLUMN, ((rows - 1) / 2 - (i % rows)) * ROW]));
      groups.push({ name: hop === 0 ? "start" : hop + (hop === 1 ? " step" : " steps"), ids: list.map((n) => n.id) });
      x += columns * COLUMN + 120;
    });
    return { positions, groups };
  }

  const api = { compute, focus, hops };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.F2Layout = api;
})(typeof globalThis === "object" ? globalThis : this);
