// Unit tests for engine.js — usage: node test_engine.js <path-to-engine.js> <sample-dir>
const assert = require('assert');
const fs = require('fs');
const FHE = require(require('path').resolve(process.argv[2]));
const dir = process.argv[3];
let passed = 0; const t = (name, fn) => { try { fn(); passed++; console.log('  ✓', name); } catch (e) { console.log('  ✗', name, '\n    ', e.message); process.exitCode = 1; } };

console.log('engine', FHE.VERSION);
t('CSV: quotes, embedded commas, CRLF, BOM', () => {
  const p = FHE.parseCSV('﻿Date,HomeTeam,AwayTeam\r\n01/02/25,"Brighton, Hove",Spurs\r\n\r\n');
  assert.deepStrictEqual(p.headers, ['Date', 'HomeTeam', 'AwayTeam']);
  assert.strictEqual(p.rows.length, 1); assert.strictEqual(p.rows[0][1], 'Brighton, Hove');
});
t('CSV: semicolon delimiter detected', () => { const p = FHE.parseCSV('Date;Home;Away\n2025-01-01;A;B'); assert.strictEqual(p.delimiter, ';'); assert.strictEqual(p.rows[0][2], 'B'); });
t('Dates: dd/mm/yy, dd/mm/yyyy, ISO, invalid', () => {
  assert.strictEqual(FHE.parseDate('09/08/24'), '2024-08-09');
  assert.strictEqual(FHE.parseDate('09/08/2024'), '2024-08-09');
  assert.strictEqual(FHE.parseDate('2024-08-09'), '2024-08-09');
  assert.strictEqual(FHE.parseDate('08/09/2024', 'mdy'), '2024-08-09');
  assert.strictEqual(FHE.parseDate('31/02/2024'), null);
  assert.strictEqual(FHE.parseDate('rubbish'), null);
});
t('Auto-map Football-Data headers', () => {
  const m = FHE.autoMap(['Div', 'Date', 'Time', 'HomeTeam', 'AwayTeam', 'FTHG', 'FTAG', 'HTHG', 'HTAG', 'Referee', 'HY', 'AY']);
  assert.strictEqual(FHE.missingRequired(m).length, 0); assert.strictEqual(m.htag, 8); assert.strictEqual(m.ref, 9);
});
t('Missing required column reported', () => { const m = FHE.autoMap(['Date', 'HomeTeam', 'AwayTeam', 'FTHG', 'FTAG']); assert.deepStrictEqual(FHE.missingRequired(m), ['Half-time home goals', 'Half-time away goals']); });
t('Import validation: bad rows skipped, fixtures separated', () => {
  const csv = 'Div,Date,HomeTeam,AwayTeam,FTHG,FTAG,HTHG,HTAG\nE0,01/08/25,A,B,1,0,1,0\nE0,xx,A,B,1,0,0,0\nE0,02/08/25,A,B,1,0,2,0\nE0,03/08/25,A,A,1,1,0,0\nE0,04/08/25,C,D,,,,\nE0,05/08/25,C,D,2,1,x,0';
  const p = FHE.parseCSV(csv); const r = FHE.importRows(p, FHE.autoMap(p.headers));
  assert.strictEqual(r.matches.length, 1); assert.strictEqual(r.fixtures.length, 1);
  assert.strictEqual(r.report.skipped.badDate, 1); assert.strictEqual(r.report.skipped.inconsistent, 1); assert.strictEqual(r.report.skipped.sameTeam, 1); assert.strictEqual(r.report.skipped.badHalfTime, 1);
});
const res = FHE.parseCSV(fs.readFileSync(dir + '/SAMPLE_synthetic_results.csv', 'utf8'));
const imp = FHE.importRows(res, FHE.autoMap(res.headers));
const all = FHE.mergeById([], imp.matches).merged;
t('Sample import: 920 matches, no skips', () => { assert.strictEqual(imp.report.imported, 920); assert.strictEqual(Object.values(imp.report.skipped).reduce((a, b) => a + b, 0), 0); });
t('Dedupe on re-import', () => { const m2 = FHE.mergeById(all, imp.matches); assert.strictEqual(m2.added, 0); assert.strictEqual(m2.duplicates, 920); });
t('Leakage: historyBefore excludes same-day and future', () => {
  const { used, excludedCount } = FHE.historyBefore(all, '2025-01-01');
  assert.ok(used.every(m => m.date < '2025-01-01')); assert.strictEqual(used.length + excludedCount, all.length);
});
t('Leakage: requires kick-off date', () => { const e = FHE.estimate(all, { home: 'Northfield', away: 'Wexley', kickoff: '' }); assert.strictEqual(e.ok, false); assert.match(e.reason, /kick-off/); });
const est = FHE.estimate(all, { home: 'Northfield', away: 'Wexley', kickoff: '2026-11-29T15:00', div: 'E0' });
t('Estimate: ok, adequate tier, probability sane, interval brackets point', () => {
  assert.ok(est.ok, est.reason); assert.strictEqual(est.tier, 'adequate');
  assert.ok(est.pOver05 > 0.4 && est.pOver05 < 0.9, est.pOver05);
  assert.ok(est.interval80[0] <= est.pOver05 && est.interval80[1] >= est.pOver05);
  assert.ok(est.audit.passed); assert.ok(est.audit.maxDateUsed < '2026-11-29');
  assert.ok(Math.abs(est.pOver05 - (1 - Math.exp(-est.lambda))) < 1e-12);
});
t('Estimate is invariant to adding FUTURE matches (no leakage)', () => {
  const future = [{ id: 'x1', div: 'E0', date: '2026-12-01', home: 'Northfield', away: 'Ashford Town', hthg: 9, htag: 9 }, { id: 'x2', div: 'E0', date: '2026-11-29', home: 'Wexley', away: 'Blackmoor', hthg: 0, htag: 9 }];
  const e2 = FHE.estimate(all.concat(future), { home: 'Northfield', away: 'Wexley', kickoff: '2026-11-29T15:00', div: 'E0' });
  assert.strictEqual(e2.pOver05, est.pOver05); assert.strictEqual(e2.excludedFuture, est.excludedFuture + 2);
});
t('Estimate DOES change when a past match changes (sanity)', () => {
  const tweaked = all.map(m => m.home === 'Northfield' && m.date < '2026-11-01' ? Object.assign({}, m, { hthg: m.hthg + 2 }) : m);
  const e3 = FHE.estimate(tweaked, { home: 'Northfield', away: 'Wexley', kickoff: '2026-11-29T15:00', div: 'E0' });
  assert.ok(e3.pOver05 > est.pOver05);
});
t('Sample guard: early season blocked (insufficient league history)', () => {
  const e = FHE.estimate(all, { home: 'Northfield', away: 'Wexley', kickoff: '2024-08-20', div: 'E0' });
  assert.strictEqual(e.ok, false); assert.strictEqual(e.tier, 'insufficient');
});
t('Sample guard: low tier with few venue matches', () => {
  // first season, ~4 rounds in: league ok (>=30) but each team only ~2-3 home games
  const e = FHE.estimate(all, { home: 'Northfield', away: 'Wexley', kickoff: '2024-09-25', div: 'E0', options: { minLeagueMatches: 30 } });
  assert.ok(['insufficient', 'low'].includes(e.tier), e.tier);
});
t('Unknown team gives suggestions', () => { const e = FHE.estimate(all, { home: 'Northfeld', away: 'Wexley', kickoff: '2026-11-29', div: 'E0' }); assert.strictEqual(e.ok, false); assert.ok(e.suggestions.includes('Northfield')); });
t('Replay detection when fixture result exists', () => { const m = all.find(x => x.date === '2026-11-22'); const e = FHE.estimate(all, { home: m.home, away: m.away, kickoff: m.date, div: 'E0' }); assert.ok(e.replay); assert.ok(e.audit.maxDateUsed < m.date); });
t('Deterministic interval (seeded)', () => { const e = FHE.estimate(all, { home: 'Northfield', away: 'Wexley', kickoff: '2026-11-29T15:00', div: 'E0' }); assert.deepStrictEqual(e.interval80, est.interval80); });
t('Poisson over helper', () => { assert.ok(Math.abs(FHE.poissonOver(1, 0.5) - (1 - Math.exp(-1))) < 1e-12); assert.ok(Math.abs(FHE.poissonOver(1, 1.5) - (1 - 2 * Math.exp(-1))) < 1e-12); });
t('Metrics', () => { assert.strictEqual(FHE.brier([{ p: 1, y: 1 }, { p: 0, y: 1 }]), 0.5); assert.ok(Math.abs(FHE.logLoss([{ p: 0.5, y: 1 }]) - Math.log(2)) < 1e-12); });
if (FHE.backtest) require('./test_engine_v3.js')(FHE, all, t);
console.log(`\n${passed} passed${process.exitCode ? ' — FAILURES above' : ''}`);
console.log('example:', JSON.stringify({ p: est.pOver05.toFixed(3), i80: est.interval80.map(x => x.toFixed(3)), lH: est.lambdaH.toFixed(2), lA: est.lambdaA.toFixed(2), tier: est.tier, sample: est.sample, league: { muH: est.league.muH.toFixed(2), muA: est.league.muA.toFixed(2), obs: est.league.over05Observed.toFixed(3), pois: est.league.over05Poisson.toFixed(3) } }));
