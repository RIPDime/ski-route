/* Turns a plan item (lap, meal, go home) into a route + guide. Shared by the app and the data check. */
(function (root) {
  const node = typeof module !== 'undefined' && module.exports;
  const R = node ? require('./routing.js') : root.SkiRoute;
  const N = node ? require('./nav.js') : root.SkiNav;
  const P = node ? require('./plans.js') : root.SKI_PLANS;
  const COLOR = { 1: '초록', 2: '파랑', 3: '검정' };

  function liftPoint(g, a) {
    const le = a && R.findLift(g, a.lift);
    if (!le) return null;
    const key = a.end === 'top' ? le.top : le.bot;
    return { key, coord: g.pos.get(key), le };
  }
  function dining(g, data, d) {
    const anchor = liftPoint(g, d.anchor);
    const cands = (data.lodges || []).filter(l => l.name.toLowerCase().includes(d.osm))
      .sort((a, b) => anchor ? R.dist(a.coord, anchor.coord) - R.dist(b.coord, anchor.coord) : 0);
    let coord = null;
    if (cands.length && (!anchor || R.dist(cands[0].coord, anchor.coord) < 700)) coord = cands[0].coord;
    if (!coord && anchor) coord = anchor.coord;
    if (!coord) return null;
    // a base lodge right next to its lift: use the lift itself, not a stray service path nearby
    if (anchor && d.anchor.end === 'bot' && R.dist(coord, anchor.coord) < 300) return { key: anchor.key, coord, label: d.name, walk: R.dist(coord, anchor.coord) };
    const n = R.nearestNode(g, coord, 300);
    if (n) return { key: n.key, coord, label: d.name, walk: n.d };
    return anchor ? { key: anchor.key, coord: anchor.coord, label: d.name } : null;
  }
  // Saved parking spot first, then the plan's base (a lift end or a coordinate).
  function parkTarget(g, plan, parking) {
    if (parking) { const n = R.nearestNode(g, parking, 900); if (n) return { key: n.key, coord: parking, label: '주차 위치', walk: n.d }; }
    const base = (plan && plan.base) || {};
    if (Array.isArray(base.coord) && base.coord.length === 2) {
      const n = R.nearestNode(g, base.coord, 900);
      if (n) return { key: n.key, coord: base.coord, label: base.label || '베이스', walk: n.d };
    }
    const b = liftPoint(g, base);
    return b ? { key: b.key, coord: b.coord, label: base.label || '베이스' } : null;
  }

  // ctx: { startKey, maxDiff, parking, plan }
  function routeFor(g, data, item, ctx) {
    const out = { item };
    let ride = null;
    if (item.ride) {
      ride = R.findLift(g, item.ride);
      if (!ride) return { error: `지도 데이터에서 '${item.ride}' 리프트를 찾지 못했어요.`, code: 'nodata' };
      if (ride.closed) return { error: `${ride.lift.name}가 오늘 운휴예요.`, closed: true, code: 'closed' };
    }
    // the point of this step is a particular run; if all of them are closed today, skip the step
    if (item.prefer && item.prefer.length && ctx.closedRuns && ctx.closedRuns.size) {
      // a preferred name ("skyline") covers the map runs it names ("Skyline Trail"); closed only if all of those are
      const shut = p => {
        const k = R.baseKey(p), runs = (data.runs || []).filter(r => r.name && R.baseKey(r.name).startsWith(k));
        return runs.length > 0 && runs.every(r => ctx.closedRuns.has(R.baseKey(r.name)));
      };
      if (item.prefer.every(shut)) return { error: `${item.prefer.join(', ')} 코스가 오늘 닫혀 있어요.`, closed: true, code: 'closed' };
    }
    let end = null, endKind = null;
    if (item.meal) {
      const d = P.DINING.find(x => x.key === item.meal);
      end = d && dining(g, data, d); endKind = 'food'; out.dining = d;
    } else if (item.home) {
      end = parkTarget(g, ctx.plan, ctx.parking); endKind = 'park';
    } else if (item.to && item.to.lift) {
      const le = R.findLift(g, item.to.lift);
      if (le && le.closed) return { error: `${le.lift.name}가 오늘 운휴예요.`, closed: true, code: 'closed' };
      if (le) end = { key: le.bot, coord: g.pos.get(le.bot), label: `${le.lift.name} 타는 곳` };
      endKind = 'lift';
    } else if (ride) {
      end = { key: ride.top, coord: g.pos.get(ride.top), label: `${ride.lift.name} 정상` }; endKind = 'top';
    }
    if (!end) return { error: '도착지를 지도 데이터에서 찾지 못했어요.', code: 'nodata' };
    const prefix = ctx.prefix && ctx.prefix.length ? ctx.prefix : null;   // e.g. finish the lift you are on first
    let start = prefix ? prefix[0] : ctx.startKey, note = '';
    if (!start) {
      if (!ride) return { error: '현재 위치를 아직 못 잡았어요. 하늘이 보이는 곳에서 잠시 기다려 주세요.', code: 'nogps' };
      start = ride.bot; note = 'GPS가 스키장 밖이라 리프트 타는 곳부터 안내해요.';
    }
    const keys = prefix ? prefix.slice() : [start];
    if (ride) { if (keys[keys.length - 1] !== ride.bot) keys.push(ride.bot); keys.push(ride.top); }
    if (end.key !== keys[keys.length - 1]) keys.push(end.key);
    const download = item.home ? true : (ride ? 'never' : false);
    let r = keys.length > 1 ? R.routeChain(g, keys, ctx.maxDiff, item.prefer, download) : { minutes: 0, steps: [], edges: [], legEnds: [] };
    if (!r && download === 'never') r = R.routeChain(g, keys, ctx.maxDiff, item.prefer, false);
    let harder = false;
    if (!r && ctx.allowHarder && ctx.maxDiff < 3) { r = R.routeChain(g, keys, ctx.maxDiff + 1, item.prefer, true); harder = !!r; }
    if (!r) return { error: `${COLOR[ctx.maxDiff] || ''} 코스 이하로 갈 수 있는 길이 없어요(닫힌 코스·리프트 때문일 수 있어요).`, code: 'noroute' };
    const guide = N.buildGuide(g, r, { maxDiff: harder ? ctx.maxDiff + 1 : ctx.maxDiff, endLabel: end.label, startPos: g.pos.get(start) });
    return Object.assign(out, { r, guide, end, endKind, note, keys, download, minutes: r.minutes, harder });
  }

  // After going off route: from a new start, to the waypoints not reached yet.
  function rerouteFrom(g, cur, fromKey, along, maxDiff) {
    const rest = (cur.guide.legEnds || []).filter(l => l.along > along + 20).map(l => l.key);
    if (!rest.length) rest.push(cur.end.key);
    const keys = [fromKey, ...rest.filter((k, i) => i || k !== fromKey)];
    if (keys.length < 2) return null;
    let r = R.routeChain(g, keys, maxDiff, cur.item.prefer, cur.download) || R.routeChain(g, keys, maxDiff, cur.item.prefer, true), harder = false;
    if (!r && maxDiff < 3) { r = R.routeChain(g, keys, maxDiff + 1, cur.item.prefer, true); harder = !!r; }
    if (!r) return null;
    const guide = N.buildGuide(g, r, { maxDiff: harder ? maxDiff + 1 : maxDiff, endLabel: cur.end.label, startPos: g.pos.get(fromKey) });
    return Object.assign({}, cur, { r, guide, keys, minutes: r.minutes, harder });
  }

  function isOpenAt(d, date) {
    if (!d || !d.hours) return null;
    const h = date.getHours() + date.getMinutes() / 60;
    return h >= d.hours[0] && h < d.hours[1];
  }
  const fmtH = h => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

  const api = { routeFor, rerouteFrom, dining, parkTarget, liftPoint, isOpenAt, fmtH };
  if (node) module.exports = api; else root.SkiPlanner = api;
})(this);
