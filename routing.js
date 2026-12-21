/* Ski area routing core: turns OpenStreetMap (Overpass JSON) lifts and pistes
   into a directed graph and finds routes with a difficulty limit.
   Works in the browser (window.SkiRoute) and in Node (module.exports). */
(function (root) {
  const LIFT_TYPES = new Set(['chair_lift', 'gondola', 'cable_car', 'mixed_lift',
    'drag_lift', 't-bar', 'j-bar', 'platter', 'rope_tow', 'magic_carpet']);
  const DOWNLOAD_TYPES = new Set(['gondola', 'cable_car']); // can ride these down
  // 1 green, 2 blue, 3 black, 4 double black / off-piste. Unknown counts as black (safe side).
  const DIFF = { novice: 1, easy: 1, intermediate: 2, advanced: 3, expert: 4, freeride: 4, extreme: 4 };
  const UNKNOWN_DIFF = 3;

  function dist(a, b) {
    const R = 6371000, r = Math.PI / 180;
    const dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
  }

  // "Heavenly Aerial Tram" -> "tram", "Sky Express" -> "sky"
  function norm(name) {
    return String(name || '').toLowerCase()
      .replace(/\b(heavenly|aerial|express|chair|chairlift|lift|the|quad|six|high[- ]speed)\b/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function parse(osm) {
    const els = (osm && osm.elements) || [];
    const relInfo = {};
    for (const e of els) {
      if (e.type !== 'relation' || !e.tags || e.tags['piste:type'] !== 'downhill') continue;
      for (const m of e.members || []) {
        if (m.type !== 'way') continue;
        const cur = relInfo[m.ref] || {};
        if (!cur.name && e.tags.name) cur.name = e.tags.name;
        if (!cur.diff && e.tags['piste:difficulty']) cur.diff = e.tags['piste:difficulty'];
        relInfo[m.ref] = cur;
      }
    }
    const lifts = [], runs = [], lodges = [], parking = [];
    const FOOD = /^(restaurant|cafe|fast_food|bar|pub|food_court)$/;
    for (const e of els) {
      const t = e.tags || {};
      if (!t.aerialway && !t['piste:type'] && ((t.name && /lodge/i.test(t.name)) || (t.name && FOOD.test(t.amenity || '')) || t.amenity === 'parking')) {
        const c = e.lat != null ? [e.lat, e.lon] : e.center ? [e.center.lat, e.center.lon] : null;
        if (!c) continue;
        if (t.amenity === 'parking') parking.push({ name: t.name || '', coord: c });
        else if (!lodges.some(l => l.name === t.name)) lodges.push({ name: t.name, coord: c });
        continue;
      }
      if (e.type !== 'way' || !e.geometry || !e.nodes || e.nodes.length < 2) continue;
      const coords = e.geometry.map(g => [g.lat, g.lon]);
      if (t.aerialway && LIFT_TYPES.has(t.aerialway)) {
        lifts.push({ id: e.id, name: t.name || '', type: t.aerialway, coords, nodes: e.nodes });
      } else if (t['piste:type'] === 'downhill') {
        const ri = relInfo[e.id] || {};
        const diffTag = t['piste:difficulty'] || ri.diff || '';
        const closed = e.nodes[0] === e.nodes[e.nodes.length - 1];
        runs.push({
          id: e.id,
          name: t.name || t['piste:name'] || ri.name || '',
          diff: DIFF[diffTag] || UNKNOWN_DIFF,
          diffKnown: !!DIFF[diffTag],
          area: closed && (t.area === 'yes' || coords.length > 3),
          coords, nodes: e.nodes
        });
      }
    }
    return { lifts, runs, lodges, parking };
  }

  // opts.closed: Set of lift ids to leave out (closed today)
  // "Round-a-Bout" -> "roundabout", "49'er" -> "49er": for matching official trail names
  const runKey = name => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  // Official trail names split some runs ("Ridge Run Upper/Lower", "Olympic Down Hill Upper", "Cloud Nine").
  const baseKey = name => runKey(String(name || '').replace(/\b(upper|lower|left|right)\b/ig, ' ')
    .replace(/down\s+hill/ig, 'downhill').replace(/\bnine\b/ig, '9'));
  // trails: {officialName: isOpen}. A map run is closed only if every official part of it is closed;
  // if just some parts are closed it is "partly closed" (route allowed, rider warned).
  function trailClosures(trails) {
    const groups = new Map();
    for (const [name, open] of Object.entries(trails || {})) {
      if (typeof open !== 'boolean') continue;
      const k = baseKey(name);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push({ name, open });
    }
    const closed = new Set(), partly = new Map();
    for (const [k, parts] of groups) {
      const shut = parts.filter(p => !p.open);
      if (!shut.length) continue;
      if (shut.length === parts.length) closed.add(k); else partly.set(k, shut.map(p => p.name));
    }
    return { closed, partly };
  }

  // opts.closed: lift ids closed today; opts.closedRuns: Set of runKey(name) for closed trails
  function build(data, opts) {
    const closed = (opts && opts.closed) || new Set();
    const closedRuns = (opts && opts.closedRuns) || new Set();
    const pos = new Map();            // nodeKey -> [lat, lon]
    const adj = new Map();            // nodeKey -> [edge]
    const add = (from, to, cost, meta) => {
      if (!adj.has(from)) adj.set(from, []);
      adj.get(from).push(Object.assign({ to, cost }, meta));
    };
    const runNodes = [];              // [key, wayId, isEnd]
    for (const r of data.runs) {
      if (r.area) continue;
      if (r.name && closedRuns.has(baseKey(r.name))) continue;   // trail closed today
      r.nodes.forEach((n, i) => {
        const k = 'n' + n;
        pos.set(k, r.coords[i]);
        runNodes.push([k, r.id, i === 0 || i === r.nodes.length - 1]);
      });
      for (let i = 0; i + 1 < r.nodes.length; i++) {
        const a = 'n' + r.nodes[i], b = 'n' + r.nodes[i + 1];
        const d = dist(r.coords[i], r.coords[i + 1]);
        const meta = { kind: 'run', way: r.id, name: r.name, diff: r.diff, d };
        add(a, b, d / 6, meta);   // ~22 km/h average for an intermediate rider
        add(b, a, d / 0.5 + 30, Object.assign({}, meta, { kind: 'uphill' })); // walking up: last resort
      }
    }
    const liftEnds = [];
    for (const l of data.lifts) {
      const bot = 'n' + l.nodes[0], top = 'n' + l.nodes[l.nodes.length - 1];
      pos.set(bot, l.coords[0]);
      pos.set(top, l.coords[l.coords.length - 1]);
      let len = 0;
      for (let i = 0; i + 1 < l.coords.length; i++) len += dist(l.coords[i], l.coords[i + 1]);
      const isClosed = closed.has(l.id);
      if (!isClosed) {
        add(bot, top, len / 4 + 180, { kind: 'lift', way: l.id, name: l.name, type: l.type, d: len });
        if (DOWNLOAD_TYPES.has(l.type)) add(top, bot, len / 4 + 180 + 1800, { pen: 1800, kind: 'liftdown', way: l.id, name: l.name, type: l.type, d: len });
      }
      liftEnds.push({ lift: l, bot, top, closed: isClosed });
    }
    // Spatial grid (~100 m cells) for nearby-node links.
    const cell = 0.001, grid = new Map();
    const gk = p => Math.floor(p[0] / cell) + ',' + Math.floor(p[1] / cell);
    for (const rn of runNodes) {
      const k = gk(pos.get(rn[0]));
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(rn);
    }
    const near = (p, radius) => {
      const out = [], cy = Math.floor(p[0] / cell), cx = Math.floor(p[1] / cell), s = Math.ceil(radius / 80);
      for (let y = cy - s; y <= cy + s; y++) for (let x = cx - s; x <= cx + s; x++)
        for (const rn of grid.get(y + ',' + x) || []) {
          const d = dist(p, pos.get(rn[0]));
          if (d <= radius) out.push([rn, d]);
        }
      return out;
    };
    const walk = d => ({ kind: 'walk', d });
    for (const le of liftEnds) {
      for (const [rn, d] of near(pos.get(le.top), 120)) { add(le.top, rn[0], d / 1.5 + 10, walk(d)); add(rn[0], le.top, d / 1.5 + 10, walk(d)); }
      for (const [rn, d] of near(pos.get(le.bot), 120)) { add(rn[0], le.bot, d / 1.5 + 10, walk(d)); add(le.bot, rn[0], d / 1.5 + 10, walk(d)); }
    }
    // Close small gaps where runs meet without sharing a node.
    for (const rn of runNodes) {
      if (!rn[2]) continue;
      for (const [o, d] of near(pos.get(rn[0]), 40)) {
        if (o[1] === rn[1] || o[0] === rn[0]) continue;
        add(rn[0], o[0], d / 1.5 + 5, walk(d));
        add(o[0], rn[0], d / 1.5 + 5, walk(d));
      }
    }
    return { pos, adj, liftEnds };
  }

  function nearestNode(g, p, radius) {
    if (!p) return null;
    let best = null, bd = radius || 300;
    for (const [k, q] of g.pos) {
      if (!g.adj.has(k)) continue;
      const d = dist(p, q);
      if (d < bd) { bd = d; best = k; }
    }
    return best ? { key: best, d: bd } : null;
  }

  function findLift(g, key) {
    const k = norm(key);
    return g.liftEnds.find(l => norm(l.lift.name) === k) || g.liftEnds.find(l => { const n = norm(l.lift.name); return n && (n.includes(k) || k.includes(n)); }) || null;
  }

  function dijkstra(g, from, targets, maxDiff, allowUphill, prefer, download) {
    const goal = new Set(targets);
    const best = new Map([[from, 0]]), prev = new Map();
    const heap = [[0, from]];
    const push = x => { heap.push(x); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    while (heap.length) {
      const [c, u] = pop();
      if (c > (best.get(u) ?? Infinity)) continue;
      if (goal.has(u)) {
        const edges = [];
        let v = u;
        while (prev.has(v)) { const p = prev.get(v); edges.unshift(Object.assign({ from: p.from }, p.edge)); v = p.from; }
        return { cost: c, edges, end: u };
      }
      for (const e of g.adj.get(u) || []) {
        if ((e.kind === 'run' || e.kind === 'uphill') && e.diff > maxDiff) continue;
        if (e.kind === 'uphill' && !allowUphill) continue;
        if (download === 'never' && e.kind === 'liftdown') continue;
        let cost = download === true ? e.cost - (e.pen || 0) : e.cost;
        if (prefer && e.kind === 'run' && e.name && prefer.some(p => e.name.toLowerCase().includes(p))) cost *= 0.5;
        const nc = c + cost;
        if (nc < (best.get(e.to) ?? Infinity)) { best.set(e.to, nc); prev.set(e.to, { from: u, edge: e }); push([nc, e.to]); }
      }
    }
    return null;
  }

  // Returns { minutes, steps, uphill } or null.
  function route(g, from, targets, maxDiff, prefer, download) {
    if (targets.includes(from)) return { minutes: 0, steps: [], uphill: false, edges: [] };
    const pf = (prefer || []).map(s => s.toLowerCase());
    const r = dijkstra(g, from, targets, maxDiff, false, pf, download) || dijkstra(g, from, targets, maxDiff, true, pf, download);
    if (!r) return null;
    const steps = [];
    let secs = 0;
    for (const e of r.edges) {
      secs += e.cost - (e.pen || 0);
      const coords = [g.pos.get(e.from), g.pos.get(e.to)];
      const last = steps[steps.length - 1];
      const sameRun = last && (e.kind === 'run' || e.kind === 'uphill') && last.kind === e.kind && (last.way === e.way || (e.name && last.name === e.name));
      if (sameRun || (last && e.kind === 'walk' && last.kind === 'walk')) {
        last.d += e.d; last.coords.push(coords[1]);
      } else {
        steps.push({ kind: e.kind, way: e.way, name: e.name || '', diff: e.diff, type: e.type, d: e.d, coords });
      }
    }
    return { minutes: Math.round(secs / 60), steps: steps.filter(s => !(s.kind === 'walk' && s.d < 60)), uphill: steps.some(s => s.kind === 'uphill'), cost: r.cost, edges: r.edges };
  }

  // Chain several legs: keys = [start, a, b, ...]; each leg routed with the same limits.
  function routeChain(g, keys, maxDiff, prefer, download) {
    const out = { minutes: 0, steps: [], uphill: false, edges: [], legEnds: [] };
    for (let i = 0; i + 1 < keys.length; i++) {
      const r = route(g, keys[i], [keys[i + 1]], maxDiff, prefer, download);
      if (!r) return null;
      out.minutes += r.minutes; out.steps.push(...r.steps); out.uphill = out.uphill || r.uphill;
      out.edges.push(...r.edges); out.legEnds.push({ key: keys[i + 1], edge: out.edges.length });
    }
    return out;
  }

  const api = { parse, build, route, routeChain, nearestNode, findLift, norm, runKey, baseKey, trailClosures, dist, DIFF, DOWNLOAD_TYPES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SkiRoute = api;
})(this);
