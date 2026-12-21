/* Turn-by-turn guidance on top of a route from routing.js.
   buildGuide(): route edges -> one polyline + maneuvers (board lift, unload, fork, turn, arrive)
   Tracker: snaps GPS fixes to the polyline, says what to announce and when.
   Works in the browser (window.SkiNav) and in Node (module.exports). */
(function (root) {
  const R = (typeof module !== 'undefined' && module.exports) ? require('./routing.js') : root.SkiRoute;
  const RAD = Math.PI / 180;
  const DIFF_KO = { 1: '초급', 2: '중급', 3: '상급', 4: '최상급' };
  const COLOR_KO = { 1: '초록', 2: '파랑', 3: '검정', 4: '검정' };

  function bearing(a, b) {
    const y = Math.sin((b[1] - a[1]) * RAD) * Math.cos(b[0] * RAD);
    const x = Math.cos(a[0] * RAD) * Math.sin(b[0] * RAD) - Math.sin(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.cos((b[1] - a[1]) * RAD);
    return (Math.atan2(y, x) / RAD + 360) % 360;
  }
  const turnAngle = (from, to) => ((to - from + 540) % 360) - 180; // + right, - left
  function dest(p, brg, m) {
    const d = m / 6371000, b = brg * RAD, la = p[0] * RAD, lo = p[1] * RAD;
    const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
    const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
    return [la2 / RAD, lo2 / RAD];
  }
  // Local flat projection in metres (fine at ski-area scale).
  const proj = (p, o) => [(p[1] - o[1]) * Math.cos(o[0] * RAD) * 111320, (p[0] - o[0]) * 110540];

  function dirOf(delta) {
    const a = Math.abs(delta);
    if (a < 25) return 'straight';
    if (a < 60) return delta < 0 ? 'slight-left' : 'slight-right';
    if (a < 135) return delta < 0 ? 'left' : 'right';
    return delta < 0 ? 'sharp-left' : 'sharp-right';
  }
  const DIR_KO = { straight: '직진', 'slight-left': '살짝 왼쪽', 'slight-right': '살짝 오른쪽', left: '왼쪽', right: '오른쪽', 'sharp-left': '크게 왼쪽으로 돌아', 'sharp-right': '크게 오른쪽으로 돌아' };
  const POS_KO = { left: '왼쪽 길', right: '오른쪽 길', middle: '가운데 길' };
  const spokenDist = m => m >= 1000 ? (Math.round(m / 100) / 10) + '킬로미터' : (m < 100 ? Math.max(10, Math.round(m / 10) * 10) : Math.round(m / 50) * 50) + '미터';
  const runLabel = (name, diff) => (name || '이름 없는 코스') + (diff ? ` (${COLOR_KO[diff]})` : '');

  function liftCoords(g, way) {
    if (!g._liftById) { g._liftById = new Map(); for (const le of g.liftEnds) g._liftById.set(le.lift.id, le.lift); }
    const l = g._liftById.get(way);
    return l ? l.coords : null;
  }

  // Follow a branch from node u through edge e for ~len metres (same run where possible).
  function followBranch(g, u, e, len) {
    const pts = [g.pos.get(u)];
    let d = 0, cur = e, guard = 0, way = e.kind === 'run' ? e.way : null;
    while (cur && d < len && guard++ < 40) {
      const p = g.pos.get(cur.to); if (!p) break;
      pts.push(p); d += cur.d || 0;
      if (cur.kind === 'walk') { way = null; }
      const outs = (g.adj.get(cur.to) || []).filter(x => x.kind === 'run');
      cur = outs.find(x => way != null && x.way === way) || (way == null ? outs[0] : null);
      if (cur && way == null) way = cur.way;
    }
    return { pts, d };
  }

  // Real downhill alternatives at node u other than the edge we take.
  function branchesAt(g, u, takeEdge, prevWay) {
    const out = [];
    for (const e of g.adj.get(u) || []) {
      if (e.to === takeEdge.to && e.kind === takeEdge.kind) continue;
      if (e.kind === 'run') {
        if (e.way === takeEdge.way) continue;
        out.push(e);
      } else if (e.kind === 'walk' && e.d <= 40) {
        const runs = (g.adj.get(e.to) || []).filter(x => x.kind === 'run' && x.way !== takeEdge.way && x.way !== prevWay);
        if (runs.length) out.push(Object.assign({}, runs[0], { via: e }));
      }
    }
    // one entry per run way
    const seen = new Set();
    return out.filter(e => (seen.has(e.way) ? false : (seen.add(e.way), true)));
  }

  function buildGuide(g, r, opts) {
    opts = opts || {};
    const E = (r && r.edges) || [];
    const pts = [], cum = [], segEdge = [], edgeStart = [];
    const pushPt = (p, ei) => {
      if (pts.length) {
        const d = R.dist(pts[pts.length - 1], p);
        if (d < 0.5) return;
        cum.push(cum[cum.length - 1] + d); segEdge.push(ei);
      } else cum.push(0);
      pts.push(p);
    };
    E.forEach((e, i) => {
      if (i === 0) pushPt(g.pos.get(e.from), 0);
      edgeStart[i] = pts.length - 1;
      let cs = null;
      if (e.kind === 'lift' || e.kind === 'liftdown') { cs = liftCoords(g, e.way); if (cs && e.kind === 'liftdown') cs = cs.slice().reverse(); }
      if (cs) for (let k = 1; k < cs.length; k++) pushPt(cs[k], i);
      else pushPt(g.pos.get(e.to), i);
    });
    if (!pts.length && opts.startPos) { pts.push(opts.startPos); cum.push(0); }
    const total = cum[cum.length - 1] || 0;
    const guide = { pts, cum, segEdge, edges: E, total, maneuvers: [], steps: [], opts };
    const pointAt = a => {
      if (a <= 0) return pts[0];
      if (a >= total) return pts[pts.length - 1];
      let lo = 0, hi = cum.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= a) lo = m; else hi = m; }
      const t = (a - cum[lo]) / ((cum[hi] - cum[lo]) || 1);
      return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t];
    };
    guide.pointAt = pointAt;
    guide.bearingAt = (a, ahead) => {
      ahead = ahead || 40;
      const p = pointAt(a), q = pointAt(Math.min(total, a + ahead));
      if (R.dist(p, q) > 3) return bearing(p, q);
      const b = pointAt(Math.max(0, a - ahead));
      return R.dist(b, p) > 3 ? bearing(b, p) : 0;
    };

    // Steps (for the list): merge consecutive edges of the same kind/run.
    for (let i = 0; i < E.length; i++) {
      const e = E[i], a = cum[edgeStart[i]];
      const last = guide.steps[guide.steps.length - 1];
      const same = last && last.kind === e.kind && (e.kind === 'walk' || (e.kind !== 'lift' && e.kind !== 'liftdown' && (last.way === e.way || (e.name && last.name === e.name))));
      if (same) { last.d += e.d || 0; last.end = cum[edgeStart[i + 1] != null ? edgeStart[i + 1] : pts.length - 1]; }
      else guide.steps.push({ kind: e.kind, way: e.way, name: e.name || '', diff: e.diff, type: e.type, d: e.d || 0, start: a, end: cum[edgeStart[i + 1] != null ? edgeStart[i + 1] : pts.length - 1] });
    }

    // Effective edge (skip short connectors) forward/backward from index i.
    const effNext = i => { for (let k = i; k < E.length; k++) if (E[k].kind !== 'walk' || E[k].d >= 60) return E[k]; return E[E.length - 1]; };
    const effPrev = i => { for (let k = i; k >= 0; k--) if (E[k].kind !== 'walk' || E[k].d >= 60) return E[k]; return E[0]; };
    const man = [];
    const maxDiff = opts.maxDiff || 2;

    for (let i = 0; i < E.length; i++) {
      const e = E[i], at = cum[edgeStart[i]], u = e.from;
      const prev = i ? E[i - 1] : null;
      const inB = guide.bearingAt(Math.max(0, at - 30), 30);
      const outB = guide.bearingAt(at, 40);
      const delta = i ? turnAngle(inB, outB) : 0;
      if (e.kind === 'lift') {
        const mins = Math.max(1, Math.round(((e.d || 0) / 4) / 60));
        man.push({ kind: 'board', along: at, name: e.name || '리프트', mins, text: `${e.name || '리프트'} 탑승`, detail: `정상까지 약 ${mins}분` });
        continue;
      }
      if (e.kind === 'liftdown') {
        man.push({ kind: 'download', along: at, name: e.name || '곤돌라', text: `${e.name || '곤돌라'} 타고 내려가기`, detail: '내려가는 탑승' });
        continue;
      }
      if (!prev) {
        const n = effNext(i);
        if (n.kind === 'run') man.push({ kind: 'start', along: at, name: n.name, diff: n.diff, text: `출발 · ${runLabel(n.name, n.diff)}`, detail: '' });
        continue;
      }
      if (prev.kind === 'lift' || prev.kind === 'liftdown') {
        const n = effNext(i);
        const branches = branchesAt(g, u, e, null);
        const dir = dirOf(delta);
        man.push({ kind: 'unload', along: at, name: n.name, diff: n.diff, dir, delta, alts: branches.map(b => ({ pts: followBranch(g, u, b.via || b, 60).pts, diff: b.diff, name: b.name })),
          text: n.kind === 'run' ? `하차 후 ${DIR_KO[dir]} · ${runLabel(n.name, n.diff)}` : `하차 후 ${DIR_KO[dir]}`, detail: '' });
        continue;
      }
      if (e.kind === 'uphill') {
        if (prev.kind !== 'uphill') man.push({ kind: 'warn', along: at, text: '코스를 거슬러 걷는 구간 (데이터 확인 필요)', name: e.name });
        continue;
      }
      // run/walk -> run/walk: name change or a real fork
      const n = effNext(i), p = effPrev(i - 1);
      const branches = (e.kind === 'run' || e.kind === 'walk') ? branchesAt(g, u, e.kind === 'walk' ? (effNext(i)) : e, p.way) : [];
      // a short connector that leads onto the same run as before is not a decision
      const afterConnector = prev.kind === 'walk' && prev.d < 60;
      const nameChange = !afterConnector && n.kind === 'run' && p.kind === 'run' && (n.way !== p.way) && (n.name || '') !== (p.name || '');
      const longWalk = e.kind === 'walk' && e.d >= 60 && prev.kind !== 'walk';
      if (!branches.length && !nameChange && !longWalk) continue;
      let text, pos = null, dir = dirOf(delta), warn = '';
      const sameRun = n.kind === 'run' && p.kind === 'run' && (n.way === p.way || (!!n.name && n.name === p.name));
      if (branches.length) {
        const mine = turnAngle(inB, outB);
        const angles = branches.map(b => turnAngle(inB, bearing(g.pos.get(u), followBranch(g, u, b.via || b, 40).pts.slice(-1)[0])));
        const real = angles.filter(a => Math.abs(a - mine) >= 10);
        // Staying on the same run where another run just peels off: only worth saying if we must
        // turn away from the straighter line, or a too-hard run leaves close to our line.
        if (sameRun && !nameChange && real.length) {
          const straighter = real.some(a => Math.abs(a) < Math.abs(mine) - 5);
          const nearHard = branches.some((b, k) => b.diff > maxDiff && Math.abs(angles[k] - mine) >= 10 && Math.abs(angles[k] - mine) < 50);
          if (!straighter && !nearHard) real.length = 0;
        }
        if (real.length) {
          const left = real.every(a => a > mine), right = real.every(a => a < mine);
          pos = left ? 'left' : right ? 'right' : 'middle';
          const hard = branches.filter((b, k) => Math.abs(angles[k] - mine) >= 10 && b.diff > maxDiff);
          if (hard.length) {
            const side = turnAngle(mine, angles[branches.indexOf(hard[0])]) < 0 ? '왼쪽' : '오른쪽';
            warn = `${side}은 ${DIFF_KO[hard[0].diff]} 코스`;
          }
        }
      }
      if (pos) text = `갈림길에서 ${POS_KO[pos]}` + (n.kind === 'run' ? ` · ${runLabel(n.name, n.diff)}` : '');
      else if (longWalk) text = `연결 구간 ${Math.round(e.d)}m (평지면 스케이팅)`;
      else if (nameChange) text = (dir === 'straight' ? '직진' : DIR_KO[dir]) + ` · ${runLabel(n.name, n.diff)}`;
      else continue;
      man.push({ kind: pos ? 'fork' : 'turn', along: at, name: n.name, diff: n.diff, dir, delta, pos, warn, text,
        alts: branches.map(b => ({ pts: followBranch(g, u, b.via || b, 60).pts, diff: b.diff, name: b.name })) });
    }
    const endLabel = opts.endLabel || '목적지';
    man.push({ kind: 'arrive', along: total, text: `도착 · ${endLabel}`, name: endLabel });

    // Tidy: drop decisions right before a lift boarding or arrival, and merge ones too close together.
    const tidy = [];
    for (const m of man) {
      const last = tidy[tidy.length - 1];
      if (last && (last.kind === 'fork' || last.kind === 'turn') && (m.kind === 'board' || m.kind === 'arrive') && m.along - last.along < 40) tidy.pop();
      if (last && last.kind === 'unload' && m.kind === 'fork' && m.along - last.along < 70) {
        // a fork right after unloading: say it as part of the unload instruction
        Object.assign(last, { pos: m.pos, warn: m.warn, alts: m.alts, name: m.name || last.name, diff: m.diff || last.diff,
          text: `하차 후 ${POS_KO[m.pos]}` + (m.name || last.name ? ` · ${runLabel(m.name || last.name, m.diff || last.diff)}` : '') });
        continue;
      }
      const l2 = tidy[tidy.length - 1];
      if (l2 && m.text === l2.text && m.along - l2.along < 60) continue;   // same instruction repeated
      if (l2 && (m.kind === 'fork' || m.kind === 'turn') && (l2.kind === 'fork' || l2.kind === 'turn' || l2.kind === 'unload') && m.along - l2.along < 25) {
        if (m.kind === 'fork' && l2.kind !== 'unload') tidy[tidy.length - 1] = m; // the fork is the real decision
        continue;
      }
      if ((m.kind === 'fork' || m.kind === 'turn') && m.along < 15 && tidy.length && tidy[tidy.length - 1].kind === 'start') { tidy[tidy.length - 1] = m; continue; }
      tidy.push(m);
    }
    tidy.forEach((m, k) => { m.i = k; m.pt = pointAt(m.along); m.outB = guide.bearingAt(m.along, 40); });
    guide.maneuvers = tidy;
    guide.legEnds = (r.legEnds || []).map(l => ({ key: l.key, along: l.edge < edgeStart.length ? cum[edgeStart[l.edge]] : total }));
    return guide;
  }

  // ---- Live tracking ----
  class Tracker {
    constructor(guide) {
      this.g = guide; this.along = 0; this.off = 0; this.done = new Set(); this.lastAnnounce = -1e9; this.arrived = false;
      // loop (ends where it starts, e.g. at the same lift): the end must not be matched from the first half
      this.loop = guide.pts.length > 1 && R.dist(guide.pts[0], guide.pts[guide.pts.length - 1]) < 150;
      this.engaged = false;   // false until we are actually on the route (walking to the start doesn't count as off-route)
    }
    // Nearest point on the route between `from` and `to` metres. With tol, take the earliest
    // stretch within tol metres instead, so a run passing under the lift line is not jumped to.
    snap(p, from, to, tol) {
      const G = this.g, o = p;
      let best = { d: Infinity, along: this.along, pt: G.pts[0] }, early = null;
      for (let i = 0; i + 1 < G.pts.length; i++) {
        if (G.cum[i + 1] < from || G.cum[i] > to) continue;
        const a = proj(G.pts[i], o), b = proj(G.pts[i + 1], o);
        const vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy || 1;
        let t = -(a[0] * vx + a[1] * vy) / L2; t = Math.max(0, Math.min(1, t));
        const x = a[0] + vx * t, y = a[1] + vy * t, d = Math.hypot(x, y);
        const c = { d, along: G.cum[i] + (G.cum[i + 1] - G.cum[i]) * t, i };
        if (d < best.d) best = c;
        if (tol && d <= tol && (!early || c.along < early.along - 1)) early = early && early.along <= c.along ? early : c;
      }
      return early || best;
    }
    // p: [lat, lon], acc: metres, speed: m/s. Returns what to show and say.
    update(p, acc, speed) {
      const G = this.g, out = { speak: [], buzz: null };
      if (!G.pts.length) return out;
      if (G.pts.length < 2 || G.total < 5) {   // already at the destination (empty route)
        this.arrived = true;
        return Object.assign(out, { arrived: true, along: G.total, remaining: 0, dist: 0, snapped: G.pts[0], bearing: 0,
          next: G.maneuvers[G.maneuvers.length - 1], toNext: 0, step: G.steps[0] });
      }
      const cap = this.loop && this.along < G.total / 2 ? Math.max(G.total - 300, G.total / 2 + 50) : Infinity;
      let s = this.snap(p, this.along - 80, Math.min(this.along + 900, cap), Math.max(25, acc || 0));
      if (s.d > 45) { const s2 = this.snap(p, this.along - 300, cap, 30); if (s2.d < s.d && s2.d < 35) s = s2; }
      const thr = Math.max(45, (acc || 20) * 1.3);
      if (!this.engaged) {
        if (s.d <= thr) this.engaged = true;
        else {   // still getting to the start of the route: no off-route, no instructions yet
          out.approach = true; out.dist = R.dist(p, G.pts[0]); out.along = 0; out.remaining = G.total;
          out.snapped = G.pts[0]; out.bearing = bearing(p, G.pts[0]); out.next = G.maneuvers[0]; out.toNext = out.dist;
          return out;
        }
      }
      if (s.d > thr) this.off++; else { this.off = 0; if (s.along > this.along - 25) this.along = Math.max(this.along - 25, s.along); }
      // Near the finish the route often doubles back on itself (run end -> lift station), and the
      // snap can stay on the earlier stretch. Count it as arrived when we are at the end point.
      const endPt = G.pts[G.pts.length - 1];
      if (R.dist(p, endPt) <= Math.max(25, Math.min(acc || 25, 40)) && this.along >= G.total - 250) { this.along = G.total; this.off = 0; }
      out.offRoute = this.off >= 3;
      out.dist = s.d; out.along = this.along; out.remaining = Math.max(0, G.total - this.along);
      out.snapped = G.pointAt(this.along);
      out.bearing = G.bearingAt(this.along, 40);
      const step = G.steps.find(st => this.along >= st.start - 1 && this.along < st.end) || G.steps[G.steps.length - 1];
      out.step = step;
      const late = [];
      for (const m of G.maneuvers) if (this.along > m.along + 15 && !this.done.has(m.i + ':passed')) {
        this.done.add(m.i + ':passed');
        // passed between two fixes without the short reminder: still say it if we are just past
        if (/fork|turn|unload/.test(m.kind) && !this.done.has(m.i + ':near') && this.along - m.along < 60) { this.done.add(m.i + ':near'); late.push(`${m.pos ? POS_KO[m.pos] : DIR_KO[m.dir]}${m.name ? ', ' + m.name : ''}`); }
      }
      out.speak.push(...late);
      const next = G.maneuvers.find(m => !this.done.has(m.i + ':passed')) || G.maneuvers[G.maneuvers.length - 1];
      out.next = next; out.toNext = Math.max(0, next.along - this.along);
      if (out.offRoute) return out;
      const v = Math.max(3, speed || 0);
      const farD = Math.max(220, v * 18), nearD = Math.max(35, v * 5);
      const m = next, d = out.toNext, key = m.i;
      const say = (tag, text, buzz) => { if (!this.done.has(key + tag)) { this.done.add(key + tag); out.speak.push(text); if (buzz) out.buzz = buzz; } };
      const onLift = step && (step.kind === 'lift' || step.kind === 'liftdown');
      if (m.kind === 'arrive') {
        if (d <= 25 || this.along >= G.total - 25) { this.arrived = true; out.arrived = true; say(':near', `도착했어요. ${m.name}`, [200, 100, 200]); }
        else if (d <= Math.max(150, v * 12)) say(':far', `${spokenDist(d)} 앞 도착, ${m.name}`);
        return out;
      }
      if (m.kind === 'board') {
        if (d <= 60 && s.d < 40) say(':near', `${m.name} 타세요. ${m.detail}.`, [150, 80, 150]);
        else if (d <= Math.max(250, v * 15)) say(':far', `${spokenDist(d)} 앞, ${m.name} 타는 곳`);
        return out;
      }
      if (m.kind === 'unload' && onLift) {
        if (d <= 30) say(':near', `하차. ${m.pos ? POS_KO[m.pos] : DIR_KO[m.dir]}${m.name ? ', ' + m.name : ''}`, [100, 100, 100]);
        else if (d <= 300) say(':far', `곧 하차해요. ${m.text}${m.warn ? ', ' + m.warn : ''}.`, [120, 80, 120]);
        return out;
      }
      if (m.kind === 'download') { if (d <= 80) say(':near', `${m.text}.`); return out; }
      if (m.kind === 'start' || m.kind === 'warn') return out;   // shown on screen; the intro already said it
      const shortText = m.pos ? POS_KO[m.pos] : m.kind === 'unload' || m.kind === 'turn' ? DIR_KO[m.dir] : m.text;
      const buzzPat = (m.pos === 'left' || /left/.test(m.dir || '')) ? [100, 100, 100] : [100, 100, 100, 100, 100];
      if (d <= nearD) say(':near', `${shortText}${m.name ? ', ' + m.name : ''}`, buzzPat);
      else if (d <= farD) say(':far', `${spokenDist(d)} 앞, ${m.text}${m.warn ? '. ' + m.warn : ''}`);
      return out;
    }
  }

  function describeRoute(guide) {
    const lifts = guide.steps.filter(s => s.kind === 'lift').map(s => s.name || '리프트');
    const downs = guide.steps.filter(s => s.kind === 'liftdown').map(s => s.name || '곤돌라');
    const runs = guide.steps.filter(s => s.kind === 'run' && s.d > 150).map(s => s.name || '이름 없는 코스');
    return { lifts, downs, runs: runs.filter((r, i) => runs.indexOf(r) === i) };
  }

  const api = { buildGuide, Tracker, bearing, turnAngle, dest, dirOf, describeRoute, DIR_KO, POS_KO, DIFF_KO, COLOR_KO, spokenDist };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SkiNav = api;
})(this);
