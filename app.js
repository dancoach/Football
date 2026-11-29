/* FirstHalf Edge v6.0 — UI layer. Model logic lives in engine.js (window.FHE). */
'use strict';
const KEY = 'firsthalf_edge_v4', MKEY = 'firsthalf_edge_v4_matches', V3_KEY = 'firsthalf_edge_v3', V3_MKEY = 'firsthalf_edge_v3_matches', V2_KEY = 'firsthalf_edge_v2', V2_MKEY = 'firsthalf_edge_v2_matches', OLD_KEY = 'firsthalf_edge_v1';
const STATIC_LEAGUES = ['Premier League', 'La Liga', 'Bundesliga', 'Serie A', 'Ligue 1'];
const $ = id => document.getElementById(id);
/* Non-blocking dialogs: native alert/confirm/prompt are blocked in some hosted/mobile viewers */
function toast(msg) { let t = document.getElementById('toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.className = 'show'; clearTimeout(t._h); t._h = setTimeout(() => t.className = '', 4500); }
window.alert = msg => toast(String(msg));
const _confirmAt = {};
window.confirm = msg => { const now = Date.now(); if (_confirmAt[msg] && now - _confirmAt[msg] < 6000) { delete _confirmAt[msg]; return true; } _confirmAt[msg] = now; toast(msg + ' — press again within 6 seconds to confirm.'); return false; };
const emptyDb = () => ({ fixtures: [], players: [], cardPlayers: [], refs: [], predictions: [], live: [], importedFixtures: [], imports: [], aliases: {}, prices: {}, ou: {} });

function loadJSON(k, fallback) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; } }
let db = loadJSON(KEY, null), matches = loadJSON(MKEY, null);
if (!db) { // migrate v2.0, else v0.1 workspace if present
  const v3 = loadJSON(V3_KEY, null), v2 = loadJSON(V2_KEY, null), old = loadJSON(OLD_KEY, null);
  if (v3) { db = Object.assign(emptyDb(), v3); db.migratedFrom = 'v3.0'; matches = loadJSON(V3_MKEY, []); }
  else if (v2) { db = Object.assign(emptyDb(), v2); db.migratedFrom = 'v2.0'; matches = loadJSON(V2_MKEY, []); }
  else { db = Object.assign(emptyDb(), old || {}); if (old) db.migratedFrom = 'v0.1'; }
}
db = Object.assign(emptyDb(), db);
matches = matches || [];

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); localStorage.setItem(MKEY, JSON.stringify(matches)); }
  catch (e) { alert('Browser storage is full. Export a backup, then remove a league from the Historical dataset table.'); }
  refresh();
}
function showPage(p) { document.querySelectorAll('.page').forEach(x => x.classList.toggle('hidden', x.id !== p)); document.querySelectorAll('.nav button').forEach(x => x.classList.toggle('active', x.dataset.page === p)); window.scrollTo(0, 0); }
document.querySelectorAll('.nav button').forEach(b => b.onclick = () => showPage(b.dataset.page));
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
const pct = (x, d = 1) => (x * 100).toFixed(d) + '%';
const divs = () => [...new Set(matches.map(m => m.div))].sort();

/* ---------------- Goals Lab ---------------- */
function modelOptions() {
  return { priorStrength: Math.max(0, +$('optK').value || 0), minVenueMatches: Math.max(1, +$('optMin').value || 3), goodVenueMatches: Math.max(2, +$('optGood').value || 8),
    halfLifeDays: Math.max(0, +$('optHL').value || 0), zeroAdjust: $('optZero').checked };
}
let mode = 'history';
function setMode(m) {
  mode = m;
  document.querySelectorAll('#modeSeg button').forEach(b => b.classList.toggle('active', b.dataset.mode === m));
  $('manualInputs').classList.toggle('hidden', m !== 'manual');
  $('historyInputs').classList.toggle('hidden', m !== 'history');
  $('goalResult').classList.add('hidden'); window.lastCalc = null;
}
document.querySelectorAll('#modeSeg button').forEach(b => b.onclick = () => setMode(b.dataset.mode));

function oddsBlock(p, odds, tier) {
  const under = +$('oddsUnder').value || null, dv = FHE.devig2(odds, under);
  if (dv) {
    const edge = p - dv.power, k = tier === 'adequate' ? FHE.kelly(p, odds, 0.25, 0.02) : 0;
    return `<div class="small">Odds over ${odds.toFixed(2)} / under ${under.toFixed(2)} · bookmaker margin ${pct(dv.margin)} · fair (margin-removed) probability: power ${pct(dv.power)}, proportional ${pct(dv.proportional)}.<br>Model minus fair (power): <b class="${edge >= 0 ? 'positive' : 'negative'}">${(edge * 100).toFixed(1)} pts</b>. ${edge > 0 ? (tier === 'adequate' ? `Paper staking guide (¼ Kelly, capped at 2%): ${pct(k, 2)} of a notional bank.` : 'No staking guide shown: sample is not adequate.') : ''}<br><span class="muted">The market price is usually the better estimate — a gap is more often model error than value.</span></div>`;
  }
  const implied = FHE.impliedProb(odds);
  if (implied === null) return '<div class="muted small">Add bookmaker odds to compare implied probability (includes the bookmaker margin).</div>';
  const edge = p - implied;
  return `<div class="small">Odds ${odds.toFixed(2)} → implied ${pct(implied)} (margin not removed) · raw difference <b class="${edge >= 0 ? 'positive' : 'negative'}">${(edge * 100).toFixed(1)} pts</b>. A difference is more often model error than value.</div>`;
}

function calculateGoal() {
  const box = $('goalResult'); box.classList.remove('hidden');
  const odds = +$('odds').value || null;
  if (mode === 'manual') {
    const h = +$('hFor').value, a = +$('aFor').value, avg = +$('leagueAvg').value;
    if (!avg || h < 0 || a < 0) { alert('Enter valid non-negative rates and a positive league average.'); return; }
    const lambda = Math.max(.05, ((h + a) / 2) * 1.0); // original v0.1 baseline, preserved
    const p = 1 - Math.exp(-lambda);
    box.className = 'notice';
    box.innerHTML = `<span class="tag amber">EXPERIMENTAL · UNCALIBRATED</span> <span class="tag">Manual v0.1</span><br><b>Illustrative baseline estimate: ${pct(p)}</b><br>Expected first-half goals λ = ${lambda.toFixed(2)}. Uses only the two typed rates and a simple Poisson calculation; no defence strength, sample-size or leakage protection.<br>${oddsBlock(p, odds, 'manual')}`;
    window.lastCalc = { p, lambda, odds, mode: 'manual', tier: 'manual' };
    return;
  }
  if (!matches.length) { box.className = 'notice bad'; box.innerHTML = 'No historical matches imported yet. Import a Football-Data CSV in <b>Data & Imports</b>, or switch to Manual rates.'; window.lastCalc = null; return; }
  const lg = $('gLeague').value;
  const q = { home: $('home').value, away: $('away').value, kickoff: $('kickoff').value, div: divs().includes(lg) ? lg : undefined,
    options: modelOptions() };
  const e = FHE.estimate(matches, q);
  window.lastCalc = e.ok ? { p: e.pOver05, lambda: e.lambda, odds, mode: 'history', tier: e.tier, interval: e.interval80, div: e.div, cutoff: e.cutoff, replay: e.replay } : { p: null, mode: 'history', tier: e.tier || 'blocked', reason: e.reason };
  box.className = 'panel'; box.style.background = 'var(--panel2)';
  box.innerHTML = renderEstimate(e, odds);
  if (e.ok) { $('ipLambda').value = e.lambda.toFixed(2); }
}

function tierTag(t) { return t === 'adequate' ? '<span class="tag green">Adequate sample</span>' : t === 'low' ? '<span class="tag amber">Low sample</span>' : '<span class="tag red">Insufficient data</span>'; }

function renderEstimate(e, odds) {
  if (!e.ok) {
    return `<span class="tag amber">EXPERIMENTAL · UNCALIBRATED</span> ${tierTag('insufficient')}
      <div class="notice bad"><b>No estimate produced.</b> ${esc(e.reason)}${e.suggestions && e.suggestions.length ? `<br>Did you mean: ${e.suggestions.map(esc).join(', ')}?` : ''}</div>
      ${e.cutoff ? `<div class="muted small">Leakage guard: only matches before ${esc(e.cutoff)} were considered${e.excludedFuture != null ? ` (${e.excludedFuture} on/after excluded)` : ''}.</div>` : ''}`;
  }
  const hp = e.homeProfile, ap = e.awayProfile, L = e.league;
  const row = (lab, a, b) => `<tr><td>${lab}</td><td class="num">${a}</td><td class="num">${b}</td></tr>`;
  const f2 = x => x.toFixed(2);
  return `<div class="row"><div><span class="tag amber">EXPERIMENTAL · UNCALIBRATED</span> ${tierTag(e.tier)} ${e.replay ? '<span class="tag">Historical replay</span>' : ''}</div><span class="muted small">${esc(FHE.divName(e.div))}</span></div>
  <div style="margin:10px 0"><div class="muted small">Provisional P(over 0.5 first-half goals)</div><div class="big">${pct(e.pOver05)}</div>
  <div class="muted small">80% range ${pct(e.interval80[0])} – ${pct(e.interval80[1])} · λ = ${f2(e.lambda)} (home ${f2(e.lambdaH)}, away ${f2(e.lambdaA)}) · P(over 1.5) ${pct(e.pOver15)}</div></div>
  <div class="tablewrap"><table><thead><tr><th>First-half, before kick-off</th><th class="num">${esc(e.home)} (home)</th><th class="num">${esc(e.away)} (away)</th></tr></thead><tbody>
  ${row('Venue matches in this league', hp.H.n, ap.A.n)}
  ${row('All matches (any venue/league)', hp.nAll, ap.nAll)}
  ${row(e.options.halfLifeDays ? 'Time-weighted 1H goals scored / match' : 'Raw 1H goals scored / match', hp.H.w ? f2(hp.H.gf / hp.H.w) : '—', ap.A.w ? f2(ap.A.gf / ap.A.w) : '—')}
  ${row(e.options.halfLifeDays ? 'Time-weighted 1H goals conceded / match' : 'Raw 1H goals conceded / match', hp.H.w ? f2(hp.H.ga / hp.H.w) : '—', ap.A.w ? f2(ap.A.ga / ap.A.w) : '—')}
  ${row('Shrunk scoring rate', f2(e.rates.hAtt), f2(e.rates.aAtt))}
  ${row('Shrunk conceding rate', f2(e.rates.hDef), f2(e.rates.aDef))}
  ${row('Effective venue matches after time-decay', e.sample.effHome.toFixed(1), e.sample.effAway.toFixed(1))}
  ${row('Weight on team’s own data', pct(e.dataWeight.home, 0), pct(e.dataWeight.away, 0))}
  ${row('Raw 1H over 0.5 in venue matches', hp.H.n ? `${hp.H.over05}/${hp.H.n}` : '—', ap.A.n ? `${ap.A.over05}/${ap.A.n}` : '—')}
  </tbody></table></div>
  <div class="muted small" style="margin-top:8px">League baseline (${L.n} matches): home ${f2(L.muH)} · away ${f2(L.muA)} 1H goals/match · observed 1H over 0.5 ${pct(L.over05Observed)} vs Poisson-implied ${pct(L.over05Poisson)}.<br>Settings: k = ${e.options.priorStrength}, half-life ${e.options.halfLifeDays ? e.options.halfLifeDays + ' days' : 'off'}, 0-0 adjustment ${e.options.zeroAdjust ? `×${e.zeroFactor.toFixed(3)} (raw Poisson ${pct(e.pOver05Raw)})` : 'off'}.</div>
  ${e.warnings.length ? `<div class="notice"><ul class="tight">${e.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
  <div class="notice ${e.audit.passed ? 'ok' : 'bad'}">Leakage check ${e.audit.passed ? 'passed' : 'FAILED'}: ${e.audit.matchesUsed} matches dated before ${esc(e.cutoff)} were eligible (latest used ${esc(e.audit.maxDateUsed)}); ${e.excludedFuture} same-day or later matches excluded.</div>
  ${oddsBlock(e.pOver05, odds, e.tier)}`;
}

function saveFixture() {
  const home = $('home').value.trim(), away = $('away').value.trim();
  if (!home || !away) { alert('Enter both teams.'); return; }
  const lc = window.lastCalc && window.lastCalc.p != null ? window.lastCalc : null;
  const kickoff = $('kickoff').value, lgVal = $('gLeague').value;
  const f = { id: Date.now(), home, away, league: lgVal, kickoff, odds: +$('odds').value || null, prob: lc ? lc.p : null, tier: lc ? lc.tier : null, interval: lc && lc.interval || null, mode: lc ? lc.mode : null, status: 'Pre-match research' };
  db.fixtures.push(f);
  if (f.prob !== null) {
    const created = new Date().toISOString();
    const postKickoff = kickoff ? new Date(kickoff) <= new Date(created) : false;
    db.predictions.push({ id: f.id, match: `${home} vs ${away}`, home, away, div: lc.div || null, market: 'Over 0.5 first-half goals', p: f.prob, tier: f.tier, mode: f.mode, odds: f.odds, closingOdds: +$('oddsClose').value || null, kickoff, result: null, stake: 10, created, postKickoff, modelVersion: FHE.VERSION });
  }
  persist();
  alert(f.prob === null ? 'Fixture saved without a probability (no valid estimate).' : 'Fixture saved locally. Its probability is marked experimental and uncalibrated.' + (db.predictions.at(-1).postKickoff ? '\n\nKick-off is in the past, so this is logged as a replay and excluded from performance metrics.' : ''));
}

function analyseImported(id) {
  const f = db.importedFixtures.find(x => x.id === id); if (!f) return;
  setMode('history'); showPage('goals');
  $('home').value = f.home; $('away').value = f.away; $('gLeague').value = f.div;
  $('kickoff').value = `${f.date}T${/^\d{2}:\d{2}$/.test(f.time) ? f.time : '15:00'}`;
  calculateGoal();
}

/* ---------------- Player / cards / referee / live (preserved from v0.1) ---------------- */
function addPlayer() { const name = $('playerName').value.trim(); if (!name) { alert('Enter a player name'); return; }
  db.players.push({ name, g5: +$('pGoals5').value, sot5: +$('pSot5').value, min5: +$('pMin5').value, g10: +$('pGoals10').value, sot10: +$('pSot10').value, min10: +$('pMin10').value, status: $('xiStatus').value }); persist(); }
function addCardPlayer() { const n = $('cardPlayer').value.trim(); if (!n) { alert('Enter player name'); return; }
  db.cardPlayers.push({ name: n, y5: +$('yc5').value, y10: +$('yc10').value, mins: +$('cmins').value, fouls: +$('fouls').value }); persist(); }
function addRef() { const n = $('refName').value.trim(), m = +$('refMatches').value; if (!n || m <= 0) { alert('Enter referee and a positive match count'); return; }
  db.refs.push({ name: n, matches: m, yellows: +$('refYellows').value, reds: +$('refReds').value }); persist(); }
function saveLive() { const m = $('liveMatch').value.trim(); if (!m) { alert('Enter match'); return; }
  db.live.push({ match: m, minute: +$('liveMinute').value, score: $('liveScore').value, sotHome: +$('liveHomeSot').value, sotAway: +$('liveAwaySot').value, reds: +$('liveReds').value, at: new Date().toISOString() }); persist(); }
function renderLive() { $('liveList').innerHTML = db.live.length ? db.live.slice().reverse().map(x => `<div class="fixture"><b>${esc(x.match)}</b> · ${esc(x.score)} · ${x.minute}' · SOT ${x.sotHome}-${x.sotAway} · reds ${x.reds}<div class="muted small">${new Date(x.at).toLocaleString()}</div></div>`).join('') : '<div class="empty">No live snapshots saved.</div>'; }

/* ---------------- Scanner ---------------- */
function renderLeagueFilters() {
  const ds = divs(); const cur = $('leagueFilter').value || 'All leagues';
  const opts = ['All leagues', ...ds, ...STATIC_LEAGUES.filter(x => !ds.includes(x))];
  $('leagueFilter').innerHTML = opts.map(o => `<option value="${esc(o)}">${esc(ds.includes(o) ? FHE.divName(o) : o)}</option>`).join('');
  $('leagueFilter').value = opts.includes(cur) ? cur : 'All leagues';
  const g = $('gLeague').value;
  const gopts = [...ds, ...STATIC_LEAGUES];
  $('gLeague').innerHTML = (ds.length ? `<optgroup label="Imported leagues">${ds.map(d => `<option value="${esc(d)}">${esc(FHE.divName(d))}</option>`).join('')}</optgroup><optgroup label="Other (auto-detect in history mode)">` : '') + STATIC_LEAGUES.map(l => `<option>${esc(l)}</option>`).join('') + (ds.length ? '</optgroup>' : '');
  if (gopts.includes(g)) $('gLeague').value = g;
  $('teamList').innerHTML = FHE.teamsIn(matches).map(t => `<option value="${esc(t)}">`).join('');
}
function renderFixtures() {
  let f = db.fixtures; const filter = $('leagueFilter').value;
  if (filter && filter !== 'All leagues') f = f.filter(x => x.league === filter);
  $('fixtureList').className = f.length ? '' : 'empty';
  $('fixtureList').innerHTML = f.length ? f.slice().reverse().map(x => `<div class="fixture"><div class="row"><b>${esc(x.home)} vs ${esc(x.away)}</b><span><span class="tag">${esc(divs().includes(x.league) ? FHE.divName(x.league) : x.league)}</span> ${x.tier ? (x.tier === 'manual' ? '<span class="tag">Manual</span>' : tierTag(x.tier)) : ''} <button class="btn sm" onclick="removeFixture(${x.id})">Remove</button></span></div><div class="muted small">${x.kickoff ? new Date(x.kickoff).toLocaleString() : 'Kick-off not set'} · ${x.prob == null ? 'No probability recorded' : pct(x.prob) + ' provisional 1H goal estimate (experimental, uncalibrated)' + (x.interval ? ` · 80% range ${pct(x.interval[0], 0)}–${pct(x.interval[1], 0)}` : '')}</div></div>`).join('') : 'No fixtures in this filter.';
  const today = FHE.todayISO();
  const up = db.importedFixtures.filter(x => x.date >= today && (filter === 'All leagues' || !filter || x.div === filter)).sort((a, b) => (a.date + a.time) < (b.date + b.time) ? -1 : 1);
  $('importedFixtureList').className = up.length ? '' : 'empty';
  $('importedFixtureList').innerHTML = up.length ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th>League</th><th>Fixture</th><th></th></tr></thead><tbody>${up.slice(0, 60).map(x => `<tr><td>${esc(x.date)} ${esc(x.time)}</td><td>${esc(x.div)}</td><td>${esc(x.home)} vs ${esc(x.away)}</td><td><button class="btn sm primary" data-id="${esc(x.id)}" onclick="analyseImported(this.dataset.id)">Analyse</button></td></tr>`).join('')}</tbody></table></div>` : (db.importedFixtures.length ? 'All imported fixtures are in the past.' : 'No upcoming fixtures imported. Import a fixtures CSV (rows without scores) in Data & Imports.');
}
function removeFixture(id) { db.fixtures = db.fixtures.filter(f => f.id !== id); persist(); }

/* ---------------- Performance ---------------- */
function renderPerformance() {
  const eligible = db.predictions.filter(x => x.result !== null && !x.postKickoff);
  const wins = eligible.filter(x => x.result === 1).length;
  const priced = eligible.filter(x => x.odds > 1);
  const pl = priced.reduce((s, x) => s + (x.result === 1 ? x.stake * (x.odds - 1) : -x.stake), 0);
  const rows = eligible.map(x => ({ p: x.p, y: x.result }));
  const br = FHE.brier(rows), ll = FHE.logLoss(rows);
  $('settled').textContent = eligible.length;
  $('hitRate').textContent = eligible.length ? pct(wins / eligible.length) : '—';
  $('pl').textContent = (pl < 0 ? '-£' : '£') + Math.abs(pl).toFixed(2);
  $('pl').className = 'value ' + (pl > 0 ? 'positive' : pl < 0 ? 'negative' : '');
  $('brier').textContent = br === null ? '—' : `${br.toFixed(3)} / ${ll.toFixed(3)}`;
  const excluded = db.predictions.filter(x => x.postKickoff).length;
  $('perfNote').textContent = `Small samples are dominated by luck — treat these numbers as noise until a few hundred pre-match predictions are settled. ${excluded ? excluded + ' replay/post-kick-off prediction(s) excluded from metrics.' : ''} Mean predicted ${eligible.length ? pct(eligible.reduce((s, x) => s + x.p, 0) / eligible.length) : '—'} vs actual ${eligible.length ? pct(wins / eligible.length) : '—'}.`;
  renderCalibExtras(eligible);
  const sig = eligible.filter(x => x.signal === 'signal' && x.odds > 1);
  if (sig.length) { const spl = sig.reduce((s, x) => s + (x.result === 1 ? x.stake * (x.odds - 1) : -x.stake), 0); $('perfNote').textContent += ` · VALUE signals: ${sig.length} settled, ${sig.filter(x => x.result === 1).length} won, paper P/L ${spl < 0 ? '-' : ''}£${Math.abs(spl).toFixed(2)} (ROI ${(spl / (sig.length * 10) * 100).toFixed(1)}%).`; }
  $('predictionLog').className = db.predictions.length ? '' : 'empty';
  $('predictionLog').innerHTML = db.predictions.length ? db.predictions.slice().reverse().map(x => `<div class="fixture"><div class="row"><b>${esc(x.match)}</b><span>${x.postKickoff ? '<span class="tag">Replay · excluded</span> ' : ''}${x.tier ? (x.tier === 'manual' ? '<span class="tag">Manual</span>' : tierTag(x.tier)) : ''} <span class="tag ${x.result === null ? '' : x.result ? 'green' : 'red'}">${x.result === null ? 'Pending' : x.result ? 'Goal' : 'No goal'}</span></span></div><div class="muted small">${esc(x.market)} · model ${pct(x.p)} (experimental) · odds ${x.odds || 'not entered'}${x.closingOdds ? ` · closing ${x.closingOdds} · CLV ${x.odds ? pct(FHE.clv(x.odds, x.closingOdds)) : '—'}` : ''} · kick-off ${x.kickoff ? new Date(x.kickoff).toLocaleString() : 'not set'}</div><div class="actions">${x.result === null ? `<button class="btn good sm" onclick="settle(${x.id},1)">Record goal</button><button class="btn warn sm" onclick="settle(${x.id},0)">Record no goal</button>` : `<button class="btn sm" onclick="settle(${x.id},null)">Undo result</button>`}<input id="close_${x.id}" type="number" step=".01" min="1.01" placeholder="Closing odds" value="${x.closingOdds || ''}" style="max-width:130px;padding:5px 8px"><button class="btn sm" onclick="setClosing(${x.id})">Save closing</button><button class="btn sm danger" onclick="removePrediction(${x.id})">Delete</button></div></div>`).join('') : 'No predictions recorded yet.';
}
function setClosing(id) { const x = db.predictions.find(p => p.id === id); if (!x) return; const el = document.getElementById('close_' + id); const n = parseFloat(el && el.value); x.closingOdds = n > 1 ? n : null; persist(); toast(x.closingOdds ? 'Closing odds saved.' : 'Closing odds cleared.'); }
function renderCalibExtras(eligible) {
  if (eligible.length) {
    const sc = FHE.scoreRows(eligible.map(x => ({ p: x.p, y: x.result, base: x.p, tier: x.tier, maxUsed: '', date: '1' })));
    $('perfCalib').className = 'tablewrap';
    $('perfCalib').innerHTML = calibTable(sc.bins) + (eligible.length < 100 ? '<p class="muted small">Fewer than 100 settled predictions — bins are mostly noise.</p>' : '');
  } else { $('perfCalib').className = 'empty'; $('perfCalib').textContent = 'Settle pre-match predictions to see calibration.'; }
  const c = db.predictions.filter(x => !x.postKickoff && x.odds > 1 && x.closingOdds > 1).map(x => FHE.clv(x.odds, x.closingOdds));
  $('clvOut').innerHTML = c.length ? `<div class="kpi ${c.reduce((a, b) => a + b, 0) >= 0 ? 'positive' : 'negative'}">${pct(c.reduce((a, b) => a + b, 0) / c.length, 2)}</div><div class="muted small">Average CLV over ${c.length} priced pre-match prediction(s); ${c.filter(v => v > 0).length} beat the closing price. Positive = you took a bigger price than the close.</div>` : 'Enter taken odds and closing odds on predictions. Consistently beating the closing price is a better early signal than short-run profit.';
}
function calibTable(bins) {
  return `<table><thead><tr><th>Predicted band</th><th class="num">n</th><th class="num">Mean predicted</th><th class="num">Actual</th><th class="num">Gap</th></tr></thead><tbody>${bins.map(b => `<tr><td>${pct(b.lo, 0)}–${pct(b.hi, 0)}</td><td class="num">${b.n}</td><td class="num">${pct(b.meanP)}</td><td class="num">${pct(b.actual)}</td><td class="num ${b.actual - b.meanP >= 0 ? 'positive' : 'negative'}">${((b.actual - b.meanP) * 100).toFixed(1)}</td></tr>`).join('')}</tbody></table>`;
}
function settle(id, r) { const x = db.predictions.find(p => p.id === id); if (x) { x.result = r; persist(); } }
function removePrediction(id) { if (confirm('Delete this prediction?')) { db.predictions = db.predictions.filter(p => p.id !== id); persist(); } }
function autoSettle(quiet) {
  let n = 0;
  db.predictions.filter(x => x.result === null && x.home && x.kickoff && x.marketKey !== 'playercard').forEach(x => {
    const d = FHE.cutoffFromKickoff(x.kickoff);
    const m = matches.find(mm => mm.date === d && mm.home === x.home && mm.away === x.away);
    if (m) { if ((x.marketKey || 'goals').startsWith('cards')) { if (m.hy == null) return; x.result = (m.hy + m.ay + (m.hr || 0) + (m.ar || 0)) > x.line ? 1 : 0; } else x.result = m.hthg + m.htag > 0 ? 1 : 0; x.settledFrom = 'import'; n++; }
  });
  persist(); if (!quiet || n) alert(n ? `Settled ${n} prediction(s) from imported results.` : 'No pending predictions matched an imported result (same date, home and away team).');
}

/* ---------------- Data & imports ---------------- */
let pending = null; // { name, parsed, map }
$('csvFile').addEventListener('change', e => {
  const f = e.target.files[0]; if (!f) return;
  if (f.size > 15 * 1024 * 1024) { $('importStatus').textContent = 'File is larger than 15 MB — split it by season or league.'; return; }
  const r = new FileReader();
  r.onload = () => {
    const parsed = FHE.parseCSV(String(r.result));
    if (!parsed.headers.length || !parsed.rows.length) { $('importStatus').textContent = `${f.name}: no data rows found.`; return; }
    pending = { name: f.name, parsed, map: FHE.autoMap(parsed.headers) };
    $('importStatus').textContent = `Read ${f.name}: ${parsed.rows.length} data rows, ${parsed.headers.length} columns (delimiter “${parsed.delimiter === '\t' ? 'tab' : parsed.delimiter}”).`;
    renderMapping(); $('mapPanel').classList.remove('hidden'); previewImport();
  };
  r.readAsText(f);
});
function renderMapping() {
  const opts = ['<option value="-1">— not in file —</option>', ...pending.parsed.headers.map((h, i) => `<option value="${i}">${esc(h)}</option>`)].join('');
  $('mapFields').innerHTML = FHE.FIELDS.map(f => `<div class="maprow"><span>${esc(f.label)} ${f.required ? '<b class="req">*</b>' : ''}</span><select data-key="${f.key}" onchange="pending.map['${f.key}']=+this.value;previewImport()">${opts}</select></div>`).join('');
  $('mapFields').querySelectorAll('select').forEach(s => s.value = String(pending.map[s.dataset.key]));
}
function previewImport() {
  if (!pending) return;
  const miss = FHE.missingRequired(pending.map);
  if (!(pending.map.div >= 0) && !$('divOverride').value.trim()) miss.push('League code (map a Div column or type an override)');
  if (miss.length) { $('validation').innerHTML = `<div class="notice bad">Map the required columns first: ${miss.map(esc).join(', ')}.</div>`; $('importBtn').disabled = true; pending.result = null; return; }
  const res = FHE.importRows(pending.parsed, pending.map, { dateOrder: $('dateOrder').value, divOverride: $('divOverride').value.trim() || null, source: pending.name });
  pending.result = res;
  const s = res.report.skipped, skippedTotal = Object.values(s).reduce((a, b) => a + b, 0);
  const dup = FHE.mergeById(matches, res.matches).duplicates;
  const future = res.matches.filter(m => m.date > FHE.todayISO()).length;
  $('importBtn').disabled = !(res.matches.length || res.fixtures.length);
  $('validation').innerHTML = `<div class="notice ${skippedTotal ? '' : 'ok'}"><b>${res.report.imported}</b> completed matches with half-time scores · <b>${res.report.upcoming}</b> upcoming fixtures · <b>${skippedTotal}</b> rows skipped${skippedTotal ? ` (date ${s.badDate}, teams ${s.missingTeams}, half-time ${s.badHalfTime}, HT>FT ${s.inconsistent}, same team ${s.sameTeam})` : ''} · ${dup} already in workspace.<br>${res.report.dateRange ? `Dates ${esc(res.report.dateRange[0])} → ${esc(res.report.dateRange[1])} · ` : ''}${res.report.teams} teams · leagues: ${res.report.divisions.map(esc).join(', ') || '—'}${future ? `<br><b>Warning:</b> ${future} completed matches are dated in the future — check the date format.` : ''}${res.report.examples.length ? `<br><span class="muted">${res.report.examples.map(esc).join(' · ')}</span>` : ''}</div>
  ${res.matches.length ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th>Div</th><th>Home</th><th>Away</th><th class="num">HT</th><th class="num">FT</th></tr></thead><tbody>${res.matches.slice(0, 5).map(m => `<tr><td>${esc(m.date)}</td><td>${esc(m.div)}</td><td>${esc(m.home)}</td><td>${esc(m.away)}</td><td class="num">${m.hthg}-${m.htag}</td><td class="num">${m.fthg ?? '?'}-${m.ftag ?? '?'}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
}
$('dateOrder').onchange = previewImport; $('divOverride').oninput = previewImport;
function commitImport() {
  if (!pending || !pending.result) return;
  const res = pending.result;
  const merged = FHE.mergeById(matches, FHE.applyAliases(res.matches, db.aliases)); matches = merged.merged;
  res.fixtures = FHE.applyAliases(res.fixtures, db.aliases);
  const playedIds = new Set(matches.map(m => m.id));
  const fx = FHE.mergeById(db.importedFixtures, res.fixtures); db.importedFixtures = fx.merged.filter(f => !playedIds.has(f.id));
  db.imports.push({ file: pending.name, at: new Date().toISOString(), added: merged.added, duplicates: merged.duplicates, fixtures: fx.added });
  $('importStatus').textContent = `Imported ${pending.name}: ${merged.added} new matches, ${merged.duplicates} duplicates ignored, ${fx.added} upcoming fixtures.`;
  cancelImport(true); setMode('history'); persist();
}
function cancelImport(keepStatus) { pending = null; $('mapPanel').classList.add('hidden'); $('csvFile').value = ''; if (keepStatus !== true) $('importStatus').textContent = 'Import cancelled.'; }
function renderDataset() {
  const sum = FHE.summarise(matches);
  $('datasetMeta').textContent = matches.length ? `${matches.length} matches · ${db.importedFixtures.length} upcoming fixtures` : '';
  $('datasetTable').className = sum.length ? 'tablewrap' : 'empty';
  $('datasetTable').innerHTML = sum.length ? `<table><thead><tr><th>League</th><th class="num">Matches</th><th>From</th><th>To</th><th class="num">Teams</th><th class="num">1H goals / match</th><th class="num">1H over 0.5</th><th>Referees</th><th></th></tr></thead><tbody>${sum.map(d => `<tr><td>${esc(FHE.divName(d.div))}</td><td class="num">${d.n}</td><td>${esc(d.from)}</td><td>${esc(d.to)}</td><td class="num">${d.teams}</td><td class="num">${d.avg1H.toFixed(2)}</td><td class="num">${pct(d.over05)}</td><td>${d.hasRefs ? 'Yes' : '—'}</td><td><button class="btn sm danger" data-div="${esc(d.div)}" onclick="removeDiv(this.dataset.div)">Remove</button></td></tr>`).join('')}</tbody></table>` : 'No historical matches imported.';
}
function removeDiv(d) { if (!confirm(`Remove all ${d} matches and fixtures?`)) return; matches = matches.filter(m => m.div !== d); db.importedFixtures = db.importedFixtures.filter(f => f.div !== d); persist(); }
function exportData() { const blob = new Blob([JSON.stringify({ app: 'FirstHalf Edge', version: FHE.VERSION, exported: new Date().toISOString(), db, matches }, null, 2)], { type: 'application/json' }), a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'firsthalf-edge-backup.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
$('restoreFile').addEventListener('change', e => {
  const f = e.target.files[0]; if (!f) return; const r = new FileReader();
  r.onload = () => { try { const j = JSON.parse(r.result); const nd = j.db || j; if (!Array.isArray(nd.fixtures) || !Array.isArray(nd.predictions)) throw new Error('not a FirstHalf Edge backup');
    if (!confirm('Replace the current workspace with this backup?')) return; db = Object.assign(emptyDb(), nd); matches = Array.isArray(j.matches) ? j.matches : matches; persist(); alert('Backup restored.'); } catch (err) { alert('Could not restore: ' + err.message); } };
  r.readAsText(f); e.target.value = '';
});
function clearData() { if (confirm('Delete all locally saved FirstHalf Edge data, including imported matches?')) { db = emptyDb(); matches = []; persist(); } }

/* ---------------- Refresh ---------------- */
function refresh() {
  $('fixtureCount').textContent = db.fixtures.length; $('predictionCount').textContent = db.predictions.length;
  $('dataStatus').textContent = matches.length ? `${matches.length} matches · ${divs().length} league${divs().length === 1 ? '' : 's'}` : 'Import needed';
  renderLeagueFilters(); renderFixtures(); renderPerformance(); renderLive(); renderDataset(); renderV3Selects(); renderRefTable(); renderAliases(); if (typeof renderToday === 'function' && document.getElementById('todayList')) renderToday();
  $('playerList').innerHTML = db.players.length ? db.players.map(p => `<div class="fixture"><b>${esc(p.name)}</b> · ${esc(p.status)}<br><span class="muted">5 matches: ${p.g5} goals, ${p.sot5} SOT · 10 matches: ${p.g10} goals, ${p.sot10} SOT</span></div>`).join('') : 'No player records added.';
  $('cardPlayerList').innerHTML = db.cardPlayers.map(p => `<div class="fixture"><b>${esc(p.name)}</b> · ${p.y5} YC last 5 · ${p.y10} YC last 10 · ${p.fouls} fouls last 10</div>`).join('') || 'No card profiles added.';
  $('refList').innerHTML = db.refs.map(r => `<div class="fixture"><b>${esc(r.name)}</b> · ${(r.yellows / r.matches).toFixed(2)} yellows/match · ${(r.reds / r.matches).toFixed(2)} reds/match · ${r.matches} matches${r.matches < 10 ? ' <span class="tag amber">small sample</span>' : ''}</div>`).join('') || 'No referee records added.';
}
if (!matches.length) setMode('manual'); // nothing to model from yet
refresh();
if (db.migratedFrom && !localStorage.getItem(KEY)) persist();

/* ======================= v3.0 UI ======================= */
function leagueOptions(sel, keepAll) {
  const ds = divs(), cur = $(sel).value;
  $(sel).innerHTML = (keepAll ? '<option value="">All imported leagues</option>' : '') + ds.map(d => `<option value="${esc(d)}">${esc(FHE.divName(d))}</option>`).join('');
  if ([...$(sel).options].some(o => o.value === cur)) $(sel).value = cur;
}
function renderV3Selects() {
  leagueOptions('tsLeague'); leagueOptions('btLeague'); leagueOptions('cLeague');
  if (!$('tsDate').value) $('tsDate').value = FHE.todayISO();
  $('refDataList').innerHTML = [...new Set(matches.filter(m => m.ref).map(m => m.ref))].sort().map(r => `<option value="${esc(r)}">`).join('');
  if (!document.getElementById('teamstats').classList.contains('hidden')) renderTeamStats();
}

/* Scanner: score all upcoming imported fixtures */
function scoreAllUpcoming() {
  const today = FHE.todayISO(), up = db.importedFixtures.filter(x => x.date >= today);
  if (!up.length) { $('scoreAllOut').innerHTML = '<div class="notice">No upcoming imported fixtures to score.</div>'; return; }
  const opts = modelOptions();
  const rows = up.map(f => ({ f, e: FHE.estimate(matches, { home: f.home, away: f.away, kickoff: `${f.date}T${f.time || '15:00'}`, div: f.div, options: opts }) }))
    .sort((a, b) => (b.e.ok ? b.e.pOver05 : -1) - (a.e.ok ? a.e.pOver05 : -1));
  $('scoreAllOut').innerHTML = `<div class="notice">Scored ${rows.length} fixtures with the experimental, uncalibrated model. Sorted by estimate — this is a research ranking, not a list of bets.</div><div class="tablewrap"><table><thead><tr><th>Date</th><th>Fixture</th><th class="num">P(1H over 0.5)</th><th class="num">80% range</th><th>Sample</th><th></th></tr></thead><tbody>${rows.map(({ f, e }) => `<tr><td>${esc(f.date)} ${esc(f.time)}</td><td>${esc(f.home)} vs ${esc(f.away)}</td><td class="num">${e.ok ? pct(e.pOver05) : '—'}</td><td class="num">${e.ok ? `${pct(e.interval80[0], 0)}–${pct(e.interval80[1], 0)}` : esc(e.reason || '')}</td><td>${tierTag(e.ok ? e.tier : 'insufficient')}</td><td><button class="btn sm" data-id="${esc(f.id)}" onclick="analyseImported(this.dataset.id)">Open</button></td></tr>`).join('')}</tbody></table></div>`;
}

/* Team stats */
function renderTeamStats() {
  const div = $('tsLeague').value;
  if (!div) { $('tsTable').className = 'empty'; $('tsTable').textContent = 'Import data to see team first-half stats.'; return; }
  const cutoff = $('tsDate').value || FHE.todayISO(), win = +$('tsWindow').value;
  let pool = matches; if (win) { const from = new Date(Date.parse(cutoff) - win * 864e5).toISOString().slice(0, 10); pool = matches.filter(m => m.date >= from); }
  const tt = FHE.teamTable(pool, div, cutoff);
  const sTag = n => n < 3 ? '<span class="tag red">n<3</span>' : n < 8 ? '<span class="tag amber">n<8</span>' : '';
  const cell = (v, n) => n ? v : '—';
  $('tsTable').className = tt.length ? 'tablewrap' : 'empty';
  $('tsTable').innerHTML = tt.length ? `<table><thead><tr><th>Team</th><th class="num">Home n</th><th class="num">Home 1H GF</th><th class="num">Home 1H GA</th><th class="num">Home 1H o0.5</th><th class="num">Away n</th><th class="num">Away 1H GF</th><th class="num">Away 1H GA</th><th class="num">Away 1H o0.5</th></tr></thead><tbody>${tt.map(r => `<tr><td>${esc(r.team)}</td><td class="num">${r.H.n} ${sTag(r.H.n)}</td><td class="num">${cell((r.H.gf / r.H.n).toFixed(2), r.H.n)}</td><td class="num">${cell((r.H.ga / r.H.n).toFixed(2), r.H.n)}</td><td class="num">${cell(pct(r.H.o05 / r.H.n, 0), r.H.n)}</td><td class="num">${r.A.n} ${sTag(r.A.n)}</td><td class="num">${cell((r.A.gf / r.A.n).toFixed(2), r.A.n)}</td><td class="num">${cell((r.A.ga / r.A.n).toFixed(2), r.A.n)}</td><td class="num">${cell(pct(r.A.o05 / r.A.n, 0), r.A.n)}</td></tr>`).join('')}</tbody></table>` : `No ${esc(div)} matches before ${esc(cutoff)} in this window.`;
}

/* Backtest (chunked so the page stays responsive) */
function runBacktest() {
  const div = $('btLeague').value; if (!div) { $('btOut').innerHTML = '<div class="notice bad">Import a league first.</div>'; return; }
  const pool = matches.filter(m => m.div === div), n = Math.max(50, +$('btN').value || 760), targets = pool.slice(-n);
  const opts = Object.assign(modelOptions(), { sims: 0 }), rows = [], skipped = { insufficient: 0 };
  $('btRun').disabled = true; $('btProg').classList.remove('hidden');
  let i = 0;
  (function step() {
    const end = Math.min(targets.length, i + 40);
    for (; i < end; i++) {
      const m = targets[i], e = FHE.estimate(pool, { home: m.home, away: m.away, kickoff: m.date, div, options: opts });
      if (!e.ok) { skipped.insufficient++; continue; }
      const prior = pool.filter(x => x.date < m.date);
      rows.push({ id: m.id, date: m.date, p: e.pOver05, base: prior.filter(x => x.hthg + x.htag > 0).length / prior.length, y: m.hthg + m.htag > 0 ? 1 : 0, tier: e.tier, maxUsed: e.audit.maxDateUsed });
    }
    $('btProg').firstElementChild.style.width = (100 * i / targets.length) + '%';
    if (i < targets.length) return setTimeout(step, 0);
    $('btRun').disabled = false; $('btProg').classList.add('hidden');
    renderBacktest(FHE.scoreRows(rows, skipped), div, targets);
  })();
}
function renderBacktest(r, div, targets) {
  if (!r.n) { $('btOut').innerHTML = `<div class="notice bad">No match had enough prior data to be predicted (${r.skipped.insufficient} skipped). Import more seasons.</div>`; return; }
  const better = r.brier < r.baseBrier;
  const stat = (l, v, cls) => `<div class="stat"><div class="label">${l}</div><div class="value ${cls || ''}" style="font-size:20px">${v}</div></div>`;
  $('btOut').innerHTML = `<div class="notice ${r.leakFree ? 'ok' : 'bad'}">Leakage check ${r.leakFree ? 'passed' : 'FAILED'}: every one of ${r.n} predictions used only matches dated before that match. ${r.skipped.insufficient} matches skipped (insufficient prior data). Tested ${esc(targets[0].date)} → ${esc(targets[targets.length - 1].date)}, ${esc(FHE.divName(div))}.</div>
  <div class="grid">${stat('Brier (model / baseline)', `${r.brier.toFixed(4)} / ${r.baseBrier.toFixed(4)}`)}${stat('Brier skill vs baseline', `${(r.brierSkill * 100).toFixed(1)}%`, better ? 'positive' : 'negative')}${stat('Log loss (model / baseline)', `${r.logLoss.toFixed(4)} / ${r.baseLogLoss.toFixed(4)}`)}${stat('Mean predicted vs actual', `${pct(r.meanP)} / ${pct(r.hitRate)}`)}</div>
  <div class="notice">${better ? 'The model beat the league-average baseline on this sample, but by how much matters: a skill of a few percent is easily noise over a few hundred matches, and none of this means it beats bookmaker prices.' : 'The model did <b>not</b> beat simply using the league’s own first-half rate. Treat its team-level estimates with extra caution.'} The model remains labelled experimental and uncalibrated.</div>
  <div class="two"><div class="panel"><h3>Reliability diagram</h3><p class="muted small">Each dot is a 10% band of predictions; on the diagonal = predicted matched observed.</p>${reliabilitySVG(r.bins)}</div>
  <div class="panel"><h3>Calibration table</h3><div class="tablewrap">${calibTable(r.bins)}</div><p class="muted small">By sample tier: ${Object.entries(r.byTier).map(([t, v]) => `${esc(t)} ${v.n} (Brier ${v.brier.toFixed(3)})`).join(' · ')}</p></div></div>`;
  wireTips();
}
function reliabilitySVG(bins) {
  const W = 360, H = 300, L = 58, R = 20, T = 12, B = 40, x = v => L + v * (W - L - R), y = v => T + (1 - v) * (H - T - B);
  const ticks = [0, .2, .4, .6, .8, 1];
  const grid = ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" stroke="#293a52" stroke-width="1"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end" fill="#9aadc3" font-size="11">${t * 100}%</text><text x="${x(t)}" y="${H - B + 16}" text-anchor="middle" fill="#9aadc3" font-size="11">${t * 100}%</text>`).join('');
  const maxN = Math.max(...bins.map(b => b.n));
  const dots = bins.map(b => `<circle cx="${x(b.meanP)}" cy="${y(b.actual)}" r="${5 + 5 * Math.sqrt(b.n / maxN)}" fill="#54c7ec" stroke="#121d2e" stroke-width="2" data-tip="${pct(b.lo, 0)}–${pct(b.hi, 0)} band · n ${b.n} · predicted ${pct(b.meanP)} · actual ${pct(b.actual)}"/>`).join('');
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Reliability diagram: mean predicted probability against observed frequency">${grid}
  <line x1="${x(0)}" y1="${y(0)}" x2="${x(1)}" y2="${y(1)}" stroke="#9aadc3" stroke-width="1" opacity=".6"/>${dots}
  <text x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle" fill="#9aadc3" font-size="11">Mean predicted probability</text>
  <text transform="translate(14 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle" fill="#9aadc3" font-size="11">Observed frequency</text></svg><div class="tip hidden"></div></div>`;
}
function wireTips() {
  document.querySelectorAll('.chart').forEach(c => {
    const tip = c.querySelector('.tip');
    c.querySelectorAll('[data-tip]').forEach(el => {
      el.addEventListener('mouseenter', () => { const r = c.getBoundingClientRect(), b = el.getBoundingClientRect(); tip.textContent = el.dataset.tip; tip.style.left = (b.left - r.left + b.width / 2) + 'px'; tip.style.top = (b.top - r.top) + 'px'; tip.classList.remove('hidden'); });
      el.addEventListener('mouseleave', () => tip.classList.add('hidden'));
    });
  });
}

/* Cards */
function calcCards() {
  const e = FHE.cardsEstimate(matches, { home: $('cHome').value.trim(), away: $('cAway').value.trim(), ref: $('cRef').value.trim() || null, kickoff: $('cKick').value, div: $('cLeague').value || undefined });
  if (!e.ok) { $('cardsOut').innerHTML = `<div class="notice bad"><b>No estimate.</b> ${esc(e.reason)}</div>`; return; }
  $('cardsOut').innerHTML = `<span class="tag amber">EXPERIMENTAL · UNCALIBRATED</span> ${tierTag(e.tier)}
  <div style="margin:8px 0"><div class="muted small">Expected total yellow cards (full match)</div><div class="big">${e.lambda.toFixed(2)}</div><div class="muted small">P(over 2.5) ${pct(e.over['2.5'])} · P(over 3.5) ${pct(e.over['3.5'])} · P(over 4.5) ${pct(e.over['4.5'])}</div></div>
  <div class="small muted">Home yellows at home (shrunk) ${e.hRate.toFixed(2)} from ${e.hN} matches · away yellows away ${e.aRate.toFixed(2)} from ${e.aN} · referee factor ×${e.refFactor.toFixed(2)}${e.ref ? ` (${e.refN} matches)` : ' (none selected)'} · league ${e.leagueN} matches before ${esc(e.cutoff)}.</div>
  <div class="notice"><ul class="tight">${e.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>`;
}
function renderRefTable() {
  const rt = FHE.refereeTable(matches, null, FHE.todayISO());
  if (!rt.length) return;
  $('refTable').className = 'tablewrap';
  $('refTable').innerHTML = `<table><thead><tr><th>Referee</th><th class="num">Matches</th><th class="num">Yellows / match</th><th class="num">Reds / match</th><th class="num">1H over 0.5</th></tr></thead><tbody>${rt.slice(0, 40).map(r => `<tr><td>${esc(r.ref)}${r.n < 10 ? ' <span class="tag amber">small</span>' : ''}</td><td class="num">${r.n}</td><td class="num">${(r.y / r.n).toFixed(2)}</td><td class="num">${(r.red / r.n).toFixed(2)}</td><td class="num">${pct(r.o05 / r.n, 0)}</td></tr>`).join('')}</tbody></table>`;
}

/* In-play */
function useLastLambda() { if (window.lastCalc && window.lastCalc.lambda) { $('ipLambda').value = window.lastCalc.lambda.toFixed(2); } else alert('Run a Goals Lab estimate first.'); }
function calcInplay() {
  const r = FHE.inplay({ lambda1H: Math.max(0, +$('ipLambda').value || 0), minute: +$('ipMinute').value, stoppage: +$('ipStop').value, redCards: +$('ipReds').value });
  $('ipOut').innerHTML = `<span class="tag amber">EXPERIMENTAL · UNCALIBRATED</span><div class="big" style="margin-top:6px">${pct(r.pGoalBeforeHT)}</div><div class="muted small">Chance of at least one more goal before half-time · ${r.minutesLeft.toFixed(0)} minutes left · remaining λ ${r.lambdaRemaining.toFixed(2)}</div>`;
}

/* Aliases */
function addAlias() {
  const from = FHE.normaliseTeam($('aliasFrom').value), to = FHE.normaliseTeam($('aliasTo').value);
  if (!from || !to || from === to) { alert('Enter two different names.'); return; }
  db.aliases[from] = to;
  const before = matches.length;
  matches = FHE.mergeById([], FHE.applyAliases(matches, db.aliases)).merged;
  db.importedFixtures = FHE.mergeById([], FHE.applyAliases(db.importedFixtures, db.aliases)).merged;
  persist(); alert(`Alias saved. ${before - matches.length} duplicate match(es) merged.`);
}
function removeAlias(from) { delete db.aliases[from]; persist(); }
function renderAliases() {
  const a = Object.entries(db.aliases || {});
  $('aliasList').innerHTML = a.length ? a.map(([f, t]) => `<div class="fixture">${esc(f)} → <b>${esc(t)}</b> <button class="btn sm" data-from="${esc(f)}" onclick="removeAlias(this.dataset.from)">Remove</button></div>`).join('') : 'No aliases yet.';
}
renderV3Selects();
document.querySelector('.nav button[data-page="teamstats"]').addEventListener('click', renderTeamStats);

/* Copy backup (downloads are blocked in some viewers) and one-tap sample data */
async function copyBackup() {
  const txt = JSON.stringify({ app: 'FirstHalf Edge', version: FHE.VERSION, exported: new Date().toISOString(), db, matches });
  try { await navigator.clipboard.writeText(txt); toast('Backup JSON copied to clipboard — paste it into a note or file to keep it.'); } catch (e) { toast('Copy was blocked by this browser. Use Export JSON backup instead.'); }
}
async function loadSample() {
  try {
    for (const f of ['SAMPLE_synthetic_results.csv', 'SAMPLE_synthetic_fixtures.csv']) {
      const r = await fetch('sample-data/' + f); if (!r.ok) throw new Error(r.status);
      const p = FHE.parseCSV(await r.text()), res = FHE.importRows(p, FHE.autoMap(p.headers), { source: f });
      matches = FHE.mergeById(matches, FHE.applyAliases(res.matches, db.aliases)).merged;
      const played = new Set(matches.map(m => m.id));
      db.importedFixtures = FHE.mergeById(db.importedFixtures, res.fixtures).merged.filter(x => !played.has(x.id));
    }
    setMode('history'); persist(); toast('Synthetic sample loaded (fictional teams) — try Daily Scanner → Score all upcoming.');
  } catch (e) { toast('Could not load the sample here (opening the file directly blocks this). Choose the CSVs from the sample-data folder instead.'); }
}

/* ======================= v4.0: automatic daily data ======================= */
let autoManifest = null;
async function autoLoad(manual) {
  let man;
  if (location.protocol === 'file:') { if (manual) toast('Automatic data only works from the app’s web address (GitHub Pages), not from a file on this device.'); renderAutoInfo(null); return; }
  try {
    const r = await fetch('data/manifest.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    man = await r.json();
  } catch (e) {
    if (manual) toast('No automatic data found at this address. Open the app from its GitHub Pages link, or import CSVs by hand.');
    renderAutoInfo(null); return;
  }
  autoManifest = man;
  const fresh = man.updated !== db.autoUpdated;
  if (fresh || manual) {
    $('autoBadge').textContent = '● Updating data…';
    try {
      const all = [], fixtures = [];
      for (const f of man.files.filter(x => x.path)) {
        const r = await fetch('data/' + f.path + '?v=' + encodeURIComponent(man.updated), { cache: 'no-store' });
        if (!r.ok) continue;
        const p = FHE.parseCSV(await r.text());
        const res = FHE.importRows(p, FHE.autoMap(p.headers), { source: 'auto:' + f.path });
        all.push(...res.matches); fixtures.push(...res.fixtures);
      }
      // Replace previously auto-loaded rows; keep anything you imported by hand
      const manualMatches = matches.filter(m => !String(m.src || '').startsWith('auto:'));
      matches = FHE.mergeById(manualMatches, FHE.applyAliases(all, db.aliases)).merged;
      const played = new Set(matches.map(m => m.id));
      const manualFx = db.importedFixtures.filter(f => !String(f.src || '').startsWith('auto:'));
      db.importedFixtures = FHE.mergeById(manualFx, FHE.applyAliases(fixtures, db.aliases)).merged.filter(f => !played.has(f.id));
      db.autoUpdated = man.updated;
      setMode('history'); persist(); autoSettle(true);
      if (manual) toast(`Data refreshed: ${all.length} matches, ${fixtures.length} fixtures.`);
    } catch (e) { toast('Automatic data could not be loaded: ' + e.message); }
  }
  renderAutoInfo(man); renderToday(); loadApiData();
}
function renderAutoInfo(man) {
  if (!man) { $('autoBadge').textContent = matches.length ? '● Manual data' : '● No data yet'; return; }
  const when = new Date(man.updated);
  const ageH = (Date.now() - when) / 36e5;
  $('autoBadge').textContent = `● Auto data · ${when.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${when.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
  $('autoBadge').style.color = ageH > 36 ? 'var(--amber)' : '';
  const res = man.files.filter(f => f.kind === 'results'), fx = man.files.find(f => f.kind === 'fixtures');
  $('autoInfo').innerHTML = `Last refreshed ${esc(when.toLocaleString())}${ageH > 36 ? ' <span class="tag amber">over 36 hours old</span>' : ''} · ${res.length} season files (${esc((man.seasons || []).join(', '))}) · ${fx && fx.rows != null ? fx.rows + ' upcoming fixtures' : 'no fixtures file'}${man.errors && man.errors.length ? `<br><span class="tag amber">${man.errors.length} download warning(s)</span> ${man.errors.slice(0, 4).map(esc).join(' · ')}` : ''}`;
}
let todayCache = {};
function todayEstimate(f, market, opts) {
  if (market === 'goals') {
    const ou = db.ou[f.id] || {};
    const o25 = ou.o || f.o25, u25 = ou.u || f.u25;
    const e = FHE.marketEstimate(matches, { home: f.home, away: f.away, kickoff: `${f.date}T${f.time || '15:00'}`, div: f.div, o25, u25, options: opts });
    e.ouUsed = { o: o25, u: u25, mine: !!ou.o };
    return e;
  }
  const line = parseFloat(market.slice(5)), c = FHE.cardsMarket(matches, { home: f.home, away: f.away, div: f.div, kickoff: `${f.date}T${f.time || '15:00'}` });
  if (!c.ok) return { ok: false, reason: c.reason, tier: c.tier };
  const p = c.over[line]; return { ok: true, p, fair: 1 / p, tier: c.tier, cards: c, line };
}
function renderToday() {
  const today = FHE.todayISO(), tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const fx = db.importedFixtures.filter(f => f.date >= today && f.date <= tomorrow);
  if (!fx.length) { if (db.importedFixtures.length || matches.length) { $('todayList').className = 'empty'; $('todayList').textContent = 'No imported fixtures for today or tomorrow.'; } return; }
  const market = $('todayMarket').value, isGoals = market === 'goals', line = isGoals ? null : market.slice(5);
  const opts = modelOptions(), nowHM = new Date().toTimeString().slice(0, 5);
  todayCache = {};
  let rows = fx.map(f => { const e = todayEstimate(f, market, opts); todayCache[f.id] = { f, e, market }; return { f, e }; });
  rows.sort($('todaySort').value === 'p' ? ((a, b) => (b.e.ok ? b.e.p : -1) - (a.e.ok ? a.e.p : -1)) : ((a, b) => (a.f.date + a.f.time < b.f.date + b.f.time ? -1 : 1)));
  $('todayMeta').textContent = isGoals ? `${rows.length} fixtures · market-informed first-half model · type the bookmaker’s 1H over 0.5 price to check for value`
    : `${rows.length} fixtures · total match cards (yellow + red) model · type the bookmaker’s over ${line} cards price`;
  $('todayList').className = 'tablewrap';
  $('todayList').innerHTML = `<table><thead><tr><th>Kick-off</th><th>Fixture</th><th class="num">${isGoals ? 'Model P(1H goal)' : `Model P(over ${line} cards)`}</th><th class="num">Fair odds</th><th>Your ${isGoals ? '1H over 0.5' : `over ${line} cards`} price</th><th>Signal</th><th></th></tr></thead><tbody>${rows.map(({ f, e }) => {
    const started = f.date === today && f.time && f.time <= nowHM, pk = priceKey(f.id, market);
    const logged = db.predictions.some(p => p.fixtureId === f.id && (p.marketKey || 'goals') === market);
    const sub = isGoals
      ? (e.ouUsed && e.ouUsed.o ? `<details class="small"><summary>O/U 2.5: ${e.ouUsed.o} / ${e.ouUsed.u || '?'} ${e.ouUsed.mine ? '(your latest)' : '(Fri/Tue avg)'} · update after lineups</summary><div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><input type="number" inputmode="decimal" step=".01" placeholder="Over 2.5" id="ouo_${cssId(f.id)}" value="${(db.ou[f.id] || {}).o || ''}" style="max-width:100px"><input type="number" inputmode="decimal" step=".01" placeholder="Under 2.5" id="ouu_${cssId(f.id)}" value="${(db.ou[f.id] || {}).u || ''}" style="max-width:100px"><button class="btn sm primary" data-id="${esc(f.id)}" onclick="saveOU(this.dataset.id)">Update</button>${e.ouUsed.mine ? `<button class="btn sm" data-id="${esc(f.id)}" onclick="clearOU(this.dataset.id)">Reset</button>` : ''}</div></details>` : '<span class="small">No over/under odds yet</span>')
      : (e.ok ? `<span class="small">Expected cards ${e.cards.lambda.toFixed(2)} (home ${e.cards.lambdaHome.toFixed(1)}, away ${e.cards.lambdaAway.toFixed(1)})</span>` : '');
    return `<tr><td>${f.date === today ? 'Today' : 'Tomorrow'} ${esc(f.time)}${started ? ' <span class="tag">Started</span>' : ''}</td>
    <td><b>${esc(f.home)} vs ${esc(f.away)}</b><div class="muted small">${esc(FHE.DIV_NAMES[f.div] || f.div)}</div><div class="muted">${sub}</div>${lineupHTML(f)}</td>
    <td class="num"><b>${e.ok ? pct(e.p) : '—'}</b><div class="small">${tierTag(e.ok ? e.tier : 'insufficient')}</div></td>
    <td class="num">${e.ok ? e.fair.toFixed(2) : '—'}</td>
    <td><input type="number" inputmode="decimal" step=".01" min="1.01" placeholder="e.g. ${isGoals ? '1.40' : '1.90'}" value="${db.prices[pk] || ''}" data-id="${esc(f.id)}" oninput="priceInput(this)" style="max-width:120px"></td>
    <td id="sig_${cssId(f.id)}">${sigHTML(e, db.prices[pk])}</td>
    <td><button class="btn sm ${logged ? '' : 'primary'}" data-id="${esc(f.id)}" onclick="logPaper(this.dataset.id)" ${logged || started ? 'disabled' : ''}>${logged ? 'Logged' : 'Log paper bet'}</button> <button class="btn sm" data-id="${esc(f.id)}" onclick="analyseImported(this.dataset.id)">Open</button></td></tr>`; }).join('')}</tbody></table>
  <p class="muted small">Fair odds = 1 ÷ model probability. Value = model probability × your price − 1. <b>Signal</b> needs value ≥ 5% and an adequate sample. ${isGoals ? 'After lineups are announced, open “update after lineups” and type the current over/under 2.5 prices — the estimate then reflects the bookmakers’ view of the actual teams.' : 'Cards model counts yellows + reds (a second yellow appears as a yellow and a red). Bookmaker card rules differ — check how yours counts reds. Lineups and referee are not used: the referee made forecasts worse in testing.'} Paper-log every signal until a few hundred results show a real edge.</p>`;
}
function priceKey(id, market) { return market === 'goals' ? id : `${id}|${market}`; }
function saveOU(id) { const o = parseFloat($('ouo_' + cssId(id)).value), u = parseFloat($('ouu_' + cssId(id)).value);
  if (!(o > 1 && u > 1)) { toast('Enter both the over 2.5 and under 2.5 prices.'); return; }
  db.ou[id] = { o, u, at: new Date().toISOString() }; persist(); toast('Estimate updated with your latest over/under prices.'); }
function clearOU(id) { delete db.ou[id]; persist(); }
function cssId(id) { return String(id).replace(/[^a-zA-Z0-9]/g, '_'); }
function sigHTML(e, odds) {
  if (!e || !e.ok) return '<span class="tag red">No estimate</span>';
  if (!odds) return '<span class="muted small">Enter price</span>';
  const s = FHE.signal(e, odds), v = s.value == null ? '' : `${s.value >= 0 ? '+' : ''}${(s.value * 100).toFixed(1)}%`;
  if (s.level === 'signal') return `<span class="tag green">VALUE ${v}</span>`;
  if (s.level === 'watch') return `<span class="tag amber">Watch ${v}</span>`;
  if (s.level === 'blocked') return `<span class="tag">${v} · ${esc(s.why)}</span>`;
  return `<span class="tag">No value ${v}</span>`;
}
function priceInput(el) {
  const id = el.dataset.id, v = parseFloat(el.value), c0 = todayCache[id], pk = priceKey(id, c0 ? c0.market : 'goals');
  if (v > 1) db.prices[pk] = v; else delete db.prices[pk];
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { }
  const c = todayCache[id]; const cell = document.getElementById('sig_' + cssId(id)); if (c && cell) cell.innerHTML = sigHTML(c.e, db.prices[pk]);
}
function logPaper(id) {
  const c = todayCache[id]; if (!c || !c.e.ok) { toast('No estimate for this fixture.'); return; }
  const odds = db.prices[priceKey(id, c.market)] || null, s = FHE.signal(c.e, odds), isG = c.market === 'goals';
  db.predictions.push({ id: Date.now(), fixtureId: id, marketKey: c.market, line: isG ? 0.5 : c.e.line, match: `${c.f.home} vs ${c.f.away}`, home: c.f.home, away: c.f.away, div: c.f.div, market: isG ? 'Over 0.5 first-half goals' : `Over ${c.e.line} match cards`, p: c.e.p, tier: c.e.tier, mode: isG ? 'v5-market' : 'v5.1-cards', odds, closingOdds: null, kickoff: `${c.f.date}T${c.f.time || '15:00'}`, result: null, stake: 10, created: new Date().toISOString(), postKickoff: new Date(`${c.f.date}T${c.f.time || '15:00'}`) <= new Date(), modelVersion: FHE.VERSION, signal: s.level, value: s.value, paper: true });
  persist(); toast(odds ? `Paper bet logged at ${odds} (${s.level === 'signal' ? 'signal' : s.level}).` : 'Prediction logged without a price — add the price to track profit.');
}
renderToday();
autoLoad(false);
if (location.protocol.startsWith('http')) setInterval(() => autoLoad(false), 30 * 60 * 1000); // pick up the morning refresh if left open

/* ======================= v6.0: API-Football player cards ======================= */
let API = { ok: false };
async function getJSON(p) { try { const r = await fetch('data/api/' + p + '?t=' + Date.now(), { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch (e) { return null; } }
let WEBLU = {}, MATCHDAY = {};
async function loadApiData() {
  if (location.protocol === 'file:') return;
  WEBLU = (await getJSON('../lineups_web.json')) || {}; MATCHDAY = (await getJSON('../matchday.json')) || {}; renderToday();
  const [fx, lu, inj, prev, tprev, sfx, meta, probe] = await Promise.all(['fixtures.json', 'lineups.json', 'injuries.json', 'previous_lineups.json', 'team_previous_fixture.json', 'season_fixtures.json', 'meta.json', 'probe.json'].map(getJSON));
  if (!fx) { API = { ok: false, probe, meta }; renderPlayerCards(); return; }
  const teamIds = [...new Set(fx.fixtures.flatMap(f => [f.home.id, f.away.id]))];
  const lists = await Promise.all(teamIds.map(id => getJSON(`players/${id}.json`)));
  const players = {}; const byTeam = {};
  lists.forEach((l, i) => { if (!l) return; byTeam[teamIds[i]] = l.players; l.players.forEach(p => players[p.id] = p); });
  const seasonList = sfx ? Object.values(sfx).flat() : [];
  API = { ok: true, fixtures: fx.fixtures, lineups: lu || {}, injuries: inj || {}, prev: prev || {}, tprev: tprev || {}, players, byTeam, priors: FHE.positionPriors(Object.values(byTeam)),
    refs: FHE.refereeCards(seasonList, matches, FHE.todayISO()), meta, probe, updated: fx.updated };
  const sel = $('pcFixture'), cur = sel.value, now = Date.now() - 2 * 36e5;
  const list = API.fixtures.filter(f => Date.parse(f.kickoff) > now).sort((a, b) => a.kickoff < b.kickoff ? -1 : 1);
  sel.innerHTML = list.map(f => `<option value="${f.id}">${esc(new Date(f.kickoff).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' }))} · ${esc(f.home.name)} v ${esc(f.away.name)}</option>`).join('') || '<option value="">No fixtures today or tomorrow</option>';
  if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
  renderPlayerCards();
}
function teamNameToFD(apiName, div) { let best = null, bs = 0; FHE.teamsIn(matches, div).forEach(t => { const s = FHE.nameScore(apiName, t); if (s > bs) { bs = s; best = t; } }); return bs >= 0.9 ? best : null; }
function xiFor(f, side) {
  const tid = f[side].id, conf = (API.lineups[String(f.id)] || {}).lineups || [];
  const actual = conf.find(l => l.teamId === tid);
  const prevFx = API.tprev[String(tid)], prevL = prevFx && API.prev[String(prevFx)] ? (API.prev[String(prevFx)].lineups || []).find(l => l.teamId === tid) : null;
  const injured = new Set((API.injuries[String(f.id)] || []).filter(i => i.teamId === tid).map(i => i.playerId));
  const expected = prevL ? prevL.startXI.filter(p => !injured.has(p.id)) : [];
  return { actual: actual ? actual.startXI : null, formation: actual ? actual.formation : prevL && prevL.formation, expected, expectedFrom: prevL ? 'last match XI' : null, injuredN: injured.size };
}
function renderPlayerCards() {
  if (!$('pcOut')) return;
  if (!API.ok) {
    const pr = API.probe;
    $('pcStatus').innerHTML = pr ? (pr.currentSeasonAccess ? `API key connected (${esc(pr.plan || 'plan')}). Player data arrives with the next morning refresh or the next lineup check.` : `<span class="tag red">API key connected but the current season is not available on this plan</span> ${esc(pr.seasonError || '')}`) : 'Player data appears here once your API-Football key is added to GitHub (repo Settings → Secrets and variables → Actions → APIFOOTBALL_KEY).';
    $('pcOut').innerHTML = ''; return;
  }
  const f = API.fixtures.find(x => String(x.id) === $('pcFixture').value);
  const m = API.meta && API.meta.daily;
  $('pcStatus').innerHTML = `API-Football data updated ${esc(new Date(API.updated).toLocaleString())}${m && m.remaining != null ? ` · ${m.remaining} requests left today` : ''}${m && m.errors && m.errors.length ? ` · <span class="tag amber">${m.errors.length} warning(s)</span>` : ''}`;
  if (!f) { $('pcOut').innerHTML = '<div class="empty">No fixture selected.</div>'; return; }
  const hx = xiFor(f, 'home'), ax = xiFor(f, 'away');
  const confirmed = !!(hx.actual && ax.actual);
  const homeXI = hx.actual || hx.expected, awayXI = ax.actual || ax.expected;
  if (!homeXI.length || !awayXI.length) { $('pcOut').innerHTML = '<div class="empty">No lineup yet for this fixture (expected XI needs each team’s previous match; confirmed XI arrives 20–40 minutes before kick-off).</div>'; return; }
  const fdH = teamNameToFD(f.home.name, f.div), fdA = teamNameToFD(f.away.name, f.div);
  const tc = fdH && fdA ? FHE.cardsMarket(matches, { home: fdH, away: fdA, div: f.div, kickoff: f.kickoff.slice(0, 10) }) : { ok: false };
  const lg = matches.filter(x => x.div === f.div && x.hy != null && x.date < f.kickoff.slice(0, 10));
  const leagueMean = lg.length ? lg.reduce((s, x) => s + x.hy + x.ay + (x.hr || 0) + (x.ar || 0), 0) / lg.length : 4;
  const refName = f.referee ? String(f.referee).split(',')[0].trim() : ((API.lineups[String(f.id)] || {}).referee || '').split(',')[0].trim();
  const ref = refName ? (API.refs[refName] || Object.values(API.refs).find(r => FHE.nameScore(r.ref, refName) >= 0.9)) : null;
  const res = FHE.playerCards({ homeXI, awayXI, players: API.players, priors: API.priors, homeTeamLambda: tc.ok ? tc.lambdaHome : leagueMean * 0.45, awayTeamLambda: tc.ok ? tc.lambdaAway : leagueMean * 0.55, referee: ref, leagueCardMean: leagueMean, useReferee: $('pcRef').checked });
  const changes = (x) => { if (!x.actual || !x.expected.length) return ''; const e = new Set(x.expected.map(p => p.id)), a = new Set(x.actual.map(p => p.id));
    const inn = x.actual.filter(p => !e.has(p.id)).map(p => p.name), out = x.expected.filter(p => !a.has(p.id)).map(p => p.name);
    return inn.length || out.length ? `<div class="small">Changes vs expected: ${inn.length ? '<b>in</b> ' + inn.map(esc).join(', ') : ''}${out.length ? ' · <b>out</b> ' + out.map(esc).join(', ') : ''}</div>` : '<div class="small">Confirmed XI matches the expected XI.</div>'; };
  const inj = (API.injuries[String(f.id)] || []);
  const table = (rows, team) => `<h3 style="margin-top:14px">${esc(team)}</h3><div class="tablewrap"><table><thead><tr><th>Player</th><th class="num">Season mins</th><th class="num">Cards</th><th class="num">Card rate /90</th><th class="num">Fouls /90</th><th>Lined up against (fouls drawn /90)</th><th class="num">P(card)</th><th class="num">Fair</th><th>Your price</th><th>Signal</th><th></th></tr></thead><tbody>${rows.map(p => {
    const pk = `pc|${f.id}|${p.id}`, logged = db.predictions.some(x => x.priceKey === pk);
    return `<tr><td><b>${esc(p.name)}</b> <span class="muted small">${esc(p.pos || '')}</span>${p.s ? '' : ' <span class="tag">no stats</span>'}</td><td class="num">${p.s ? p.s.minutes : '—'}</td><td class="num">${p.s ? `${p.s.yellow}${p.s.red ? ' +' + p.s.red + 'R' : ''}` : '—'}</td><td class="num">${p.y90.toFixed(2)}</td><td class="num">${p.fc90.toFixed(2)}</td><td>${p.opp ? `${esc(p.opp.name)} (${p.opp.fd90.toFixed(2)})${p.matchup > 1.05 ? ' <span class="tag amber">draws fouls</span>' : ''}` : '—'}</td><td class="num"><b>${pct(p.p)}</b></td><td class="num">${p.fair.toFixed(2)}</td>
    <td><input type="number" inputmode="decimal" step=".01" min="1.01" placeholder="e.g. 4.50" value="${db.prices[pk] || ''}" data-pk="${esc(pk)}" data-p="${p.p}" oninput="pcPrice(this)" style="max-width:100px"></td><td id="pcs_${cssId(pk)}">${pcSig(p.p, db.prices[pk])}</td>
    <td><button class="btn sm ${logged ? '' : 'primary'}" data-pk="${esc(pk)}" data-p="${p.p}" data-name="${esc(p.name)}" data-fx="${f.id}" onclick="pcLog(this)" ${logged ? 'disabled' : ''}>${logged ? 'Logged' : 'Log'}</button></td></tr>`; }).join('')}</tbody></table></div>`;
  $('pcOut').innerHTML = `<div class="notice ${confirmed ? 'ok' : ''}">${confirmed ? `<b>Confirmed lineups</b> (fetched ${esc(new Date((API.lineups[String(f.id)] || {}).fetched).toLocaleTimeString())})` : `<b>Expected lineups</b> — each team’s last starting XI minus ${hx.injuredN + ax.injuredN} injured/suspended player(s). Confirmed XIs replace these 20–40 minutes before kick-off.`}${changes(hx)}${changes(ax)}</div>
  <div class="small">Referee: <b>${esc(refName || 'not announced')}</b>${ref ? ` · ${ref.n} matches this season · ${(ref.cards / ref.n).toFixed(2)} cards/match vs league ${leagueMean.toFixed(2)} · factor ×${res.refFactor.toFixed(2)}${$('pcRef').checked ? '' : ' (switched off)'}` : refName ? ' · no card history matched' : ''} · Team expected cards: ${tc.ok ? `${tc.lambdaHome.toFixed(2)} / ${tc.lambdaAway.toFixed(2)} (tested team model)` : 'league average (team names not matched)'}</div>
  ${inj.length ? `<div class="small muted" style="margin-top:6px">Out: ${inj.map(i => `${esc(i.name)} (${esc(i.reason || i.type || '')})`).join(' · ')}</div>` : ''}
  ${table(res.home, f.home.name)}${table(res.away, f.away.name)}
  <p class="muted small">P(card) = chance of at least one card while on the pitch (starters assumed to play about 80 minutes). Card rate is pulled toward the position average with 5 matches’ weight. “Lined up against” is estimated from formation positions and may be wrong when teams change shape. In testing, the referee did not improve total-card forecasts, so treat the referee factor with caution. Player-card signals are not validated yet — log them and review after a few hundred.</p>`;
}
function pcSig(p, odds) { const v = FHE.value(p, odds); if (v == null) return '<span class="muted small">Enter price</span>'; const t = `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`; return v >= 0.05 ? `<span class="tag green">VALUE ${t}</span>` : v >= 0.02 ? `<span class="tag amber">Watch ${t}</span>` : `<span class="tag">No value ${t}</span>`; }
function pcPrice(el) { const v = parseFloat(el.value); if (v > 1) db.prices[el.dataset.pk] = v; else delete db.prices[el.dataset.pk]; try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { } const c = document.getElementById('pcs_' + cssId(el.dataset.pk)); if (c) c.innerHTML = pcSig(+el.dataset.p, db.prices[el.dataset.pk]); }
function pcLog(btn) {
  const f = API.fixtures.find(x => String(x.id) === btn.dataset.fx), odds = db.prices[btn.dataset.pk] || null, p = +btn.dataset.p, v = FHE.value(p, odds);
  db.predictions.push({ id: Date.now(), priceKey: btn.dataset.pk, marketKey: 'playercard', match: `${f.home.name} vs ${f.away.name}`, home: f.home.name, away: f.away.name, div: f.div, market: `Player card: ${btn.dataset.name}`, p, tier: 'experimental', mode: 'v6-playercards', odds, closingOdds: null, kickoff: f.kickoff.slice(0, 16), result: null, stake: 10, created: new Date().toISOString(), postKickoff: Date.parse(f.kickoff) <= Date.now(), modelVersion: FHE.VERSION, signal: v == null ? 'none' : v >= 0.05 ? 'signal' : v >= 0.02 ? 'watch' : 'no', value: v, paper: true });
  persist(); renderPlayerCards(); toast('Player card paper bet logged — settle it in Performance after the match.');
}

/* Confirmed lineups read from BBC/Sky by the scheduled lineup reader (data/lineups_web.json) */
function lineupHTML(f) {
  const L = WEBLU[f.id], M = (MATCHDAY.fixtures || {})[f.id];
  if (!L && !M) return '<div class="small muted" style="margin-top:4px">Team sheet: waiting for the morning matchday update</div>';
  const conf = L && (L.status === 'confirmed' || L.status === 'single-source');
  const xiLine = (s, name, label) => s && s.xi && s.xi.length ? `<div><b>${esc(name)}</b>${s.formation ? ' (' + esc(s.formation) + ')' : ''} <span class="muted">${label}</span>: ${s.xi.map(esc).join(', ')}</div>` : `<div><b>${esc(name)}</b>: ${label === 'confirmed' ? 'not yet published' : 'no predicted XI found'}</div>`;
  const ch = (s) => s && s.changes && ((s.changes.out || []).length || (s.changes.in || []).length) ? `<div class="muted">↳ vs expected/last: ${(s.changes.out || []).length ? 'out ' + s.changes.out.map(esc).join(', ') : ''}${(s.changes.in || []).length ? ' · in ' + s.changes.in.map(esc).join(', ') : ''}</div>` : '';
  const abs = (arr) => arr && arr.length ? `<div class="muted">Out/doubtful: ${arr.map(x => `${esc(x.name)}${x.status ? ' (' + esc(x.status) + (x.reason ? ', ' + esc(x.reason) : '') + ')' : ''}`).join(' · ')}</div>` : '';
  let body = '';
  if (conf) body = xiLine(L.home, f.home, 'confirmed') + ch(L.home) + xiLine(L.away, f.away, 'confirmed') + ch(L.away);
  else if (M) body = xiLine(M.home, f.home, 'expected') + abs(M.home && M.home.absent) + xiLine(M.away, f.away, 'expected') + abs(M.away && M.away.absent);
  const ref = M && M.referee;
  const refLine = ref && ref.name ? `<div><b>Referee:</b> ${esc(ref.name)}${ref.cardsPerGame ? ` · ${(+ref.cardsPerGame).toFixed(2)} cards/game${ref.games ? ' in ' + esc(ref.games) + ' games' : ''}${ref.season ? ' (' + esc(ref.season) + ')' : ''}` : ''}${ref.source ? ` <span class="muted">— ${esc(ref.source)}</span>` : ''}</div>` : '<div class="muted">Referee: not announced yet</div>';
  const tag = conf ? (L.status === 'confirmed' ? '<span class="tag green">Confirmed XI</span>' : '<span class="tag amber">XI — one source</span>') : '<span class="tag">Expected XI</span>';
  const refTag = ref && ref.name ? ` <span class="tag">Ref: ${esc(ref.name)}${ref.cardsPerGame ? ' · ' + (+ref.cardsPerGame).toFixed(1) + ' cards' : ''}</span>` : '';
  const src = [...(conf && L.sources ? L.sources : []), ...(!conf && M && M.sources ? M.sources : [])];
  return `<details class="small" style="margin-top:4px"><summary>${tag}${refTag}</summary>${refLine}${body}${src.length ? `<div class="muted">Sources: ${src.map(esc).join(', ')}</div>` : ''}</details>`;
}
