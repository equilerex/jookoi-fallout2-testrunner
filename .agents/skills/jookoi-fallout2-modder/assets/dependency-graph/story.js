/* Story layer: names, global variables, quests, maps and towns, read from game data files.
 * Formats: scripts.lst, Vault13.gam, quests.txt, maps.txt, city.txt, .map (CE map.cc, scripts.cc). */
(function (root) {
  "use strict";
  const decoder = new TextDecoder("windows-1252");

  function parseMsg(bytes) {
    const lines = new Map();
    const fields = decoder.decode(bytes).match(/\{[^}]*\}/g) || [];
    for (let i = 0; i + 2 < fields.length; i += 3) {
      lines.set(parseInt(fields[i].slice(1, -1), 10), fields[i + 2].slice(1, -1).replace(/\s+/g, " ").trim());
    }
    return lines;
  }

  /* [Section NN] key=value ; comment */
  function parseIni(text) {
    const sections = [];
    let current = null;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.split(";")[0].trim();
      const head = /^\[\s*(\w+)\s+(\d+)\s*\]$/.exec(line);
      if (head) sections.push((current = { type: head[1].toLowerCase(), number: Number(head[2]), values: {} }));
      else if (current && line.includes("=")) current.values[line.slice(0, line.indexOf("=")).trim().toLowerCase()] = line.slice(line.indexOf("=") + 1).trim();
    }
    return sections;
  }

  /* GAME_GLOBAL_VARS: NAME :=value; // comment. The position is the variable number, so lines are
   * counted as the engine counts them: all but empty ones and those starting with // (CE game.cc). */
  function parseGam(text) {
    const lines = text.split(/\r?\n/);
    const names = [];
    for (const raw of lines.slice(lines.findIndex((line) => line.startsWith("GAME_GLOBAL_VARS")) + 1)) {
      if (raw === "" || raw.startsWith("//")) continue;
      const code = raw.split(";")[0];
      const name = (/^\s*([A-Za-z_]\w*)/.exec(code) || [, ""])[1];
      const initial = Number((/=\s*([+-]?\d+)/.exec(code) || [, 0])[1]);
      const comment = (/\/\/\s*(.*)$/.exec(raw) || [, ""])[1].replace(/^\(\d+\)\s*/, "");
      names.push({ name, initial, comment });
    }
    return names;
  }

  function parseQuests(text) {
    return text.split(/\r?\n/).map((line) => line.split("#")[0].trim()).filter(Boolean)
      .map((line) => line.split(/[,\s]+/).map(Number)).filter((n) => n.length >= 5 && n.every(Number.isFinite))
      .map(([location, description, variable, shown, done]) => ({ location, description, variable, shown, done }));
  }

  /* Script indexes (0-based into scripts.lst) in use on a map: header script plus script records.
   * Maps keep records of deleted objects, so an item or critter record counts only when some
   * object after the script section still carries its id. */
  function parseMapScripts(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let pos = 0;
    const int = () => { const value = view.getInt32(pos); pos += 4; return value; };
    const version = int();
    if (version !== 19 && version !== 20) throw new Error("unknown map version " + version);
    pos += 16 + 4 * 3;
    const locals = int(), header = int(), flags = int();
    pos += 4;
    const globals = int();
    pos = 0xec + 4 * (Math.max(0, globals) + Math.max(0, locals));
    for (const bit of [2, 4, 8]) if (!(flags & bit)) pos += 40000;
    const found = [];
    if (header > 0) found.push({ index: header - 1, type: "map script" });
    const types = ["system", "spatial", "timed", "item", "critter"];
    for (let type = 0; type < 5; type++) {
      const count = int();
      if (count < 0 || count > 100000) throw new Error("bad script count in map");
      for (let extent = 0; extent * 16 < count; extent++) {
        for (let slot = 0; slot < 16; slot++) {
          const sid = view.getUint32(pos), kind = sid >>> 24;
          // CE scriptRead and builtTileGet* encode elevation above the rotation and tile bits.
          let spatial;
          if (kind === 1 && type === 1 && extent * 16 + slot < count) {
            const built = view.getUint32(pos + 8);
            const tile = built & 0x3ffffff, elevation = built >>> 29, radius = view.getInt32(pos + 12);
            const disabled = Boolean(view.getUint32(pos + 16) & 2);
            spatial = { tile, elevation, radius, disabled, valid: tile < 40000 && elevation < 3 && radius >= 0 };
          }
          pos += 8 + (kind === 1 ? 8 : kind === 2 ? 4 : 0);
          const index = view.getInt32(pos + 4);
          pos += 4 * 14;
          if (extent * 16 + slot < count && index >= 0) found.push({ index, type: types[type], ...(spatial ? { spatial } : {}), sid: kind === 3 || kind === 4 ? sid : null });
        }
        pos += 8;
      }
    }
    /* object records are all 32-bit fields, so aligned reads find every id, inventories included */
    const carried = new Set();
    for (; pos + 4 <= bytes.length; pos += 4) carried.add(view.getUint32(pos));
    return found.filter((script) => !script.sid || carried.has(script.sid));
  }

  /* The script a prototype gives its objects, as a 0-based line of scripts.lst (the file counts from 1). Layout: CE proto.cc. */
  function parseProtoScript(bytes) {
    const type = bytes[0];
    const at = type <= 3 ? 28 : type === 4 ? 20 : -1;
    if (at < 0 || bytes.length < at + 4) return -1;
    const sid = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getInt32(at);
    return sid === -1 ? -1 : (sid & 0xffffff) - 1;
  }

  async function addStory(context) {
    const { engine, graph, winners, scripts, scriptLines, varRefs, runtime, progress, problems, language } = context;
    const read = async (found) => {
      if (!found) return new Uint8Array(0);
      try {
        return await found.read();
      } catch (error) {
        problems.push(found.path + ": " + error.message);
        return new Uint8Array(0);
      }
    };
    const text = async (key) => decoder.decode(await read(winners.get(key)));
    const msg = async (name) => parseMsg(await read(winners.get("text/" + language + "/game/" + name) || winners.get("text/english/game/" + name)));
    const listName = (index) => ((scriptLines[index] || "").split(/[;#]/)[0].trim().replace(/\.int$/i, "") || "").toLowerCase();

    /* what each script is, from the scripts.lst comment */
    scriptLines.forEach((line, i) => {
      const node = scripts.get(listName(i));
      const comment = (/;\s*([^#]*)/.exec(line) || [, ""])[1].trim();
      if (node && comment) node.title = comment;
    });

    const variables = parseGam(await text("data/vault13.gam"));
    const variable = (number) => {
      const known = variables[number];
      const node = graph.node("variable", number, (known && known.name) || "GVAR " + number, { number, initial: known ? known.initial : undefined, note: known && known.comment || undefined });
      return node;
    };
    for (const ref of varRefs) {
      graph.edge(ref.target, ref.value === undefined ? "reads" : "sets", variable(ref.number), Object.assign({ value: ref.value === null ? "computed" : ref.value }, ref.where));
    }

    await progress("Reading quests and towns");
    const townNames = await msg("map.msg"), questText = await msg("quests.msg");
    const towns = new Map();
    const town = (name) => {
      const node = graph.node("town", name, name);
      towns.set(name.toLowerCase(), node);
      return node;
    };
    const quests = parseQuests(await text("data/quests.txt"));
    for (const quest of quests) {
      const place = townNames.get(quest.location) || "location " + quest.location;
      const label = questText.get(quest.description) || "quest text " + quest.description;
      const node = graph.node("quest", quest.location + "-" + quest.description + "-" + quest.variable, label, { town: place, shown_when: ">= " + quest.shown, completed_when: ">= " + quest.done });
      graph.edge(node, "tracked by", variable(quest.variable));
      graph.edge(node, "in town", town(place));
    }

    const mapsByName = new Map(), mapsByLookup = new Map();
    for (const section of parseIni(await text("data/maps.txt"))) {
      const file = (section.values.map_name || "").toLowerCase();
      if (!file) continue;
      const entry = { file, label: section.values.lookup_name || file };
      mapsByName.set(file, entry);
      mapsByLookup.set(entry.label.toLowerCase(), entry);
    }
    const mapNode = (file) => {
      const entry = mapsByName.get(file) || { file, label: file };
      return graph.node("map", file, entry.label, { map_file: file + ".map" });
    };

    const mapFiles = [...winners.values()].filter((r) => r.key.startsWith("maps/") && r.key.endsWith(".map"));
    let done = 0, broken = 0;
    for (const resource of mapFiles) {
      if (done++ % 20 === 0) await progress("Reading maps " + done + " / " + mapFiles.length);
      const file = resource.key.slice(5, -4);
      graph.node("map", file, undefined, { base_archive: Boolean(resource.base) });
      try {
        for (const placed of parseMapScripts(await resource.read())) {
          const node = scripts.get(listName(placed.index));
          if (node) graph.edge(mapNode(file), "has script", node, { placed_as: placed.type, ...(placed.spatial ? { spatial: placed.spatial } : {}) });
        }
      } catch (error) {
        broken++;
        problems.push(resource.path + ": " + error.message);
      }
    }

    const protoFiles = [...winners.values()].filter((r) => r.key.startsWith("proto/") && r.key.endsWith(".pro"));
    const inProto = new Set();
    let protosRead = 0;
    for (const resource of protoFiles) {
      if (protosRead++ % 500 === 0) await progress("Reading prototypes " + protosRead + " / " + protoFiles.length);
      try {
        const index = parseProtoScript(await resource.read());
        if (index >= 0) inProto.add(listName(index));
      } catch (error) {
        problems.push(resource.path + ": " + error.message);
      }
    }

    /* random encounters give their critters a script: "Script:N", N counting from 1 */
    const inEncounter = new Set();
    for (const line of (await text("data/worldmap.txt")).split(/\r?\n/)) {
      for (const found of line.split(";")[0].matchAll(/\bscript\s*:\s*(\d+)/gi)) {
        const name = listName(Number(found[1]) - 1);
        if (scripts.has(name)) inEncounter.add(name);
      }
    }

    /* How each script can get to run. Only judged when maps were read. */
    if (mapFiles.length) {
      const onMap = new Set([...graph.edges.values()].filter((l) => l.relation === "has script").map((l) => l.to));
      /* a script assigned at run time is in use only if the one assigning it is, so a script that
       * only creates more of itself does not count */
      /* CE runs gl*.int files that scripts.lst does not list; sfall also runs longer listed names and hs_ files */
      const isGlobal = (name) => name === "obj_dude" || (engine === "sfall" && name.startsWith("hs_"))
        || (name.startsWith("gl") && ((engine === "sfall" && name.length > 8) || (scripts.get(name) || { props: {} }).props.listed !== true));
      const direct = (name) => isGlobal(name) || onMap.has("script:" + name) || inProto.has(name) || inEncounter.has(name);
      const assigned = new Set();
      for (let grew = true; grew; ) {
        grew = false;
        for (const [line, callers] of runtime.ids) {
          const name = listName(line);
          if (assigned.has(name) || ![...callers].some((caller) => caller !== name && (direct(caller) || assigned.has(caller)))) continue;
          assigned.add(name);
          grew = true;
        }
      }
      for (const [name, node] of scripts) {
        node.props.attachment = isGlobal(name) ? "global, hook or player script"
          : onMap.has(node.id) ? "on a map"
          : inEncounter.has(name) ? "in a world map encounter"
          : inProto.has(name) ? "in a prototype"
          : assigned.has(name) ? "assigned by a script"
          : node.props.listed === false ? "not in scripts.lst"
          : "no use found";
      }
    }

    /* city.txt: entrance_N=state,x,y,map lookup name,... */
    for (const area of parseIni(await text("data/city.txt"))) {
      /* area_name is an internal key, often the vanilla name. The shown name is map.msg line 1500 + area number, as quests use. */
      const name = townNames.get(1500 + area.number) || area.values.area_name;
      if (!name) continue;
      /* world_pos is where the town sits on the world map; the layout uses it to place the town's cluster */
      const worldPos = /^(-?\d+)\s*,\s*(-?\d+)/.exec(area.values.world_pos || "");
      for (const [key, value] of Object.entries(area.values)) {
        if (!key.startsWith("entrance_")) continue;
        const map = mapsByLookup.get((value.split(",")[3] || "").trim().toLowerCase());
        if (map && graph.nodes.has("map:" + map.file)) graph.edge(mapNode(map.file), "in town", towns.get(name.toLowerCase()) || town(name));
      }
      const shown = towns.get(name.toLowerCase());
      if (worldPos && shown && shown.props.world_x === undefined) Object.assign(shown.props, { world_x: Number(worldPos[1]), world_y: Number(worldPos[2]) });
    }

    /* each script's town, when all its maps agree */
    const townOfMap = new Map(), townsOfScript = new Map();
    for (const link of graph.edges.values()) if (link.relation === "in town") townOfMap.set(link.from, graph.nodes.get(link.to).label);
    for (const link of graph.edges.values()) {
      if (link.relation !== "has script" || !townOfMap.has(link.from)) continue;
      (townsOfScript.get(link.to) || townsOfScript.set(link.to, new Set()).get(link.to)).add(townOfMap.get(link.from));
    }
    for (const [id, names] of townsOfScript) if (names.size === 1) graph.nodes.get(id).town = [...names][0];
    for (const node of graph.nodes.values()) {
      if (node.kind === "town") node.town = node.label;
      else if (node.kind === "quest") node.town = node.props.town;
      else if (node.kind === "map" && townOfMap.has(node.id)) node.town = townOfMap.get(node.id);
    }
    for (const link of graph.edges.values()) if (link.relation === "tracked by") {
      const node = graph.nodes.get(link.to);
      node.town = node.town || graph.nodes.get(link.from).town;
    }

    const used = new Set([...varRefs.map((r) => r.number), ...quests.map((q) => q.variable)]);
    const unused = variables.map((v, number) => ({ number, name: v.name })).filter((v) => v.name && !used.has(v.number));
    return { protos: protoFiles.length, unused, encounters: inEncounter.size, quests: quests.length, variables: variables.length, maps: mapFiles.length, brokenMaps: broken };
  }

  const api = { addStory, parseMsg, parseGam, parseQuests, parseMapScripts, parseProtoScript };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.F2Story = api;
})(typeof globalThis === "object" ? globalThis : this);
