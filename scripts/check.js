// Runs today's plan file (data/plan.json) against the real map and the latest lift/trail status,
// like the app would, and writes a readable report to data/check.txt.
const fs = require('fs');
const R = require('../routing.js'), N = require('../nav.js'), PL = require('../planner.js'), P = require('../plans.js');
const raw = JSON.parse(fs.readFileSync('data/osm.json', 'utf8'));
let st = {}; try { st = JSON.parse(fs.readFileSync('data/status.json', 'utf8')); } catch (e) {}
let planFile = null; try { planFile = JSON.parse(fs.readFileSync('data/plan.json', 'utf8')); } catch (e) {}
const plans = planFile && planFile.plans ? planFile.plans : Object.values(P.PLANS);
const data = R.parse(raw);
const norm = R.norm, same = (a, b) => { if (!a || !b) return false; if (a === b) return true; const x = a.split(' ')[0], y = b.split(' ')[0]; return x.startsWith(y) || y.startsWith(x); };
const liftSt = l => { const n = norm(l.name); for (const [k, v] of Object.entries(st.lifts || {})) if (norm(k) === n) return v; for (const [k, v] of Object.entries(st.lifts || {})) if (same(norm(k), n)) return v; return null; };
const closed = new Set(data.lifts.filter(l => l.name && liftSt(l) === 'closed').map(l => l.id));
const tc = R.trailClosures(st.trails || {}), closedRuns = tc.closed;
const g = R.build(data, { closed, closedRuns }), gAll = R.build(data);
const out = [], p = (...a) => out.push(a.join(' '));
p('OSM', raw.fetched, '| lifts', data.lifts.length, '| runs', data.runs.length);
p('STATUS', st.fetched || '-', st.error || '', '| closed lifts:', data.lifts.filter(l => closed.has(l.id)).map(l => l.name).join(', ') || '(none)');
p('TRAILS', Object.keys(st.trails || {}).length, 'known,', closedRuns.size, 'closed | feed keys:', (st.feed_keys || []).join(','));
const runNames = new Set(data.runs.filter(r => r.name).map(r => R.baseKey(r.name)));
const unmatched = Object.keys(st.trails || {}).filter(k => !runNames.has(R.baseKey(k)));
p('CLOSED (whole run):', [...closedRuns].join(', ') || '(none)');
p('PARTLY CLOSED:', [...tc.partly].map(([k, v]) => `${k}: ${v.join('/')}`).join('; ') || '(none)');
p('OFFICIAL TRAIL NAMES NOT IN MAP:', unmatched.join(', ') || '(none)');
p('PLAN FILE', planFile ? planFile.version : '(none, built-in plans)');
for (const plan of plans) {
  p(`\n==================== ${plan.title} ${plan.date || ''} (homeBy ${plan.homeBy}) ====================`);
  let at = null, tot = 0;
  for (const it of plan.items) {
    const res = PL.routeFor(g, data, it, { startKey: at, maxDiff: 2, plan, parking: null, closedRuns, allowHarder: !!(it.home || it.meal) });
    if (res.error) {
      const open = PL.routeFor(gAll, data, it, { startKey: at, maxDiff: 2, plan, parking: null });
      p(`## ${it.t}\n  !! TODAY: ${res.error}${open.error ? ' | also fails with everything open: ' + open.error : ' | (works when open)'}`);
      continue;
    }
    const s = N.describeRoute(res.guide); tot += res.minutes * (it.repeat || 1);
    p(`## ${it.t}${it.repeat > 1 ? ' x' + it.repeat : ''}: ${res.minutes} min${res.harder ? ' (HARDER)' : ''} | lifts ${s.lifts.join('→') || '-'}${s.downs.length ? ' | down ' + s.downs : ''} | runs ${s.runs.join(' → ')}`);
    for (const m of res.guide.maneuvers) p(`    [${Math.round(m.along)}m] ${m.text}${m.warn ? ' / ' + m.warn : ''}`);
    at = res.end.key;
  }
  p(`  riding total ~${tot} min (no lines)`);
}
fs.writeFileSync('data/check.txt', out.join('\n') + '\n');
console.log(out.filter(l => !l.startsWith('    [')).join('\n'));
