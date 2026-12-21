// Runs both day plans against the real data (as the app would) and writes data/check.txt.
const fs = require('fs');
const R = require('../routing.js'), N = require('../nav.js'), PL = require('../planner.js'), P = require('../plans.js');
const raw = JSON.parse(fs.readFileSync('data/osm.json', 'utf8'));
let st = {}; try { st = JSON.parse(fs.readFileSync('data/status.json', 'utf8')); } catch (e) {}
const data = R.parse(raw), g = R.build(data);
const out = [], p = (...a) => out.push(a.join(' '));
p('OSM', raw.fetched, '| lifts', data.lifts.length, '| runs', data.runs.length, '| places', data.lodges.length, '| parking', data.parking.length);
p('LIFTS:', data.lifts.map(l => `${l.name || '#' + l.id}(${l.type})`).join(', '));
p('PLACES:', data.lodges.map(l => l.name).join(', '));
p(`RUNS: named ${data.runs.filter(r => r.name).length}/${data.runs.length}, difficulty known ${data.runs.filter(r => r.diffKnown).length}/${data.runs.length}`);
p('STATUS', st.fetched, st.error || '', JSON.stringify(st.lifts || {}));
const unmatched = Object.keys(st.lifts || {}).filter(k => !data.lifts.some(l => l.name && (R.norm(l.name) === R.norm(k) || R.norm(l.name).includes(R.norm(k)) || R.norm(k).includes(R.norm(l.name)))));
p('STATUS names not matched to OSM lifts:', unmatched.join(', ') || '(none)');
for (const d of P.DINING) { const t = PL.dining(g, data, d); p(`DINING ${d.name}:`, t ? `${t.coord.map(x => x.toFixed(5))} node-dist ${Math.round(t.walk || 0)}m` : 'NOT FOUND'); }
const km = d => (d / 1000).toFixed(2) + 'km';
function show(res) {
  if (res.error) { p('  !!', res.error); return; }
  p(`  ${res.minutes} min, ${km(res.guide.total)}${res.r.uphill ? ' UPHILL!' : ''} -> ${res.end.label}`);
  for (const m of res.guide.maneuvers) p(`    [${Math.round(m.along)}m] ${m.text}${m.warn ? ' / ' + m.warn : ''}`);
}
for (const day of [1, 2]) {
  const plan = P.PLANS[day];
  for (const maxDiff of [2]) {
    p(`\n==================== ${plan.title} (max ${maxDiff === 2 ? 'blue' : 'green'}) ====================`);
    let at = null;
    for (const it of plan.items) {
      p(`\n## ${it.t}`);
      const res = PL.routeFor(g, data, it, { startKey: at, maxDiff, plan, parking: null });
      show(res);
      if (!res.error) at = res.end.key;
    }
  }
  // lunch options from the middle of the day
  const mid = R.findLift(g, day === 1 ? 'sky' : 'dipper');
  if (mid) for (const d of P.DINING) {
    const res = PL.routeFor(g, data, { meal: d.key }, { startKey: mid.top, maxDiff: 2, plan, parking: null });
    p(`LUNCH from ${mid.lift.name} top -> ${d.name}: ${res.error || res.minutes + ' min'}`);
  }
}
fs.writeFileSync('data/check.txt', out.join('\n') + '\n');
console.log(out.join('\n'));
