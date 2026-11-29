#!/usr/bin/env node
/* Fits the full-parameter goals (1H over 0.5) and cards (total) models on Football-Data history,
 * validates them on held-out recent matches against the current models, and writes data/model.json.
 * Every feature is computed only from matches dated before each match. Run: node scripts/fit_models.js */
const fs = require('fs'), path = require('path');
const FHE = require(path.join(__dirname, '..', 'engine.js'));
const DATA = path.join(__dirname, '..', 'data');
const SPLIT = process.env.FHE_SPLIT || null; // validation split date; default = 30% most recent matches
let all = [];
for (const f of fs.readdirSync(path.join(DATA, 'results'))) { const p = FHE.parseCSV(fs.readFileSync(path.join(DATA, 'results', f), 'utf8')); all = all.concat(FHE.importRows(p, FHE.autoMap(p.headers)).matches); }
all = FHE.mergeById([], all).merged;
const idx = FHE.buildIndex(all);
const OPTS = Object.assign({}, FHE.V3_DEFAULTS, { priorStrength: 30, sims: 0 });
const T = m => m.hy + m.ay + (m.hr || 0) + (m.ar || 0);
const G = [], C = [];
const t0 = Date.now();
for (const m of all) {
  if (m.date < '2024-10-01') continue;
  const q = { home: m.home, away: m.away, kickoff: m.date, div: m.div, o25: m.o25, u25: m.u25, options: OPTS };
  const te = FHE.estimate(all, q);
  const gx = FHE.goalFeatures(idx, m, te);
  if (gx) { const v5 = FHE.marketEstimate(all, q); if (v5.ok && !v5.marketless) G.push({ date: m.date, div: m.div, x: gx, y: m.hthg + m.htag > 0 ? 1 : 0, base: v5.p }); }
  if (m.hy != null) { const tc = FHE.cardsMarket(all, { home: m.home, away: m.away, div: m.div, kickoff: m.date }); const cx = FHE.cardFeatures(idx, m, tc, null);
    if (cx) C.push({ date: m.date, div: m.div, x: cx, y: T(m), base: tc }); }
}
console.log(`features built: goals ${G.length}, cards ${C.length} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
const splitDate = rows => SPLIT || rows.map(r => r.date).sort()[Math.floor(rows.length * 0.7)];
const brier = rs => FHE.brier(rs), ll = rs => FHE.logLoss(rs);
function chooseL2(train, names, family, score) {
  const cut = train.map(r => r.date).sort()[Math.floor(train.length * 0.75)];
  const a = train.filter(r => r.date < cut), b = train.filter(r => r.date >= cut);
  let best = null;
  for (const l2 of [0.3, 3, 10, 30, 100, 300, 1000, 3000]) { const m = FHE.fitGLM(a, names, family, l2); const s = score(m, b); if (!best || s < best.s) best = { l2, s }; }
  return best.l2;
}
// ---------- goals ----------
const gSplit = splitDate(G), gTr = G.filter(r => r.date < gSplit), gTe = G.filter(r => r.date >= gSplit);
const gScore = (m, rows) => brier(rows.map(r => ({ p: FHE.glmPredict(m, r.x).value, y: r.y })));
const gL2 = chooseL2(gTr, FHE.GOAL_FEATURES, 'logistic', gScore);
const gModel = FHE.fitGLM(gTr, FHE.GOAL_FEATURES, 'logistic', gL2);
const gRes = { n: gTe.length, split: gSplit, l2: gL2,
  full: { brier: gScore(gModel, gTe), logLoss: ll(gTe.map(r => ({ p: FHE.glmPredict(gModel, r.x).value, y: r.y }))) },
  v5: { brier: brier(gTe.map(r => ({ p: r.base, y: r.y }))), logLoss: ll(gTe.map(r => ({ p: r.base, y: r.y }))) } };
const gBase = gTe.reduce((s, r) => s + r.y, 0) / gTe.length; gRes.leagueRate = { brier: brier(gTe.map(r => ({ p: gBase, y: r.y }))) };
gRes.skillVsV5 = 1 - gRes.full.brier / gRes.v5.brier;
// ---------- cards ----------
const cSplit = splitDate(C), cTr = C.filter(r => r.date < cSplit), cTe = C.filter(r => r.date >= cSplit);
const phiOf = (m, rows) => { const r = rows.map(x => { const mu = FHE.glmPredict(m, x.x).value; return { mu, y: x.y }; }); return Math.max(1, r.reduce((s, z) => s + (z.y - z.mu) ** 2 / z.mu, 0) / (r.length - FHE.CARD_FEATURES.length - 1)); };
const cDev = (m, rows) => rows.reduce((s, r) => { const mu = FHE.glmPredict(m, r.x).value; return s + (mu - r.y * Math.log(mu)); }, 0) / rows.length; // Poisson negative log-lik (up to const)
const cL2 = chooseL2(cTr, FHE.CARD_FEATURES, 'poisson', cDev);
const cModel = FHE.fitGLM(cTr, FHE.CARD_FEATURES, 'poisson', cL2);
cModel.phi = phiOf(cModel, cTr);
const lines = [3.5, 4.5, 5.5], cRes = { n: cTe.length, split: cSplit, l2: cL2, phi: cModel.phi, lines: {} };
for (const l of lines) {
  const full = cTe.map(r => ({ p: FHE.nbOver(FHE.glmPredict(cModel, r.x).value, cModel.phi, l), y: r.y > l ? 1 : 0 }));
  const cur = cTe.map(r => ({ p: r.base.over[l] != null ? r.base.over[l] : FHE.nbOver(r.base.lambda, r.base.phi, l), y: r.y > l ? 1 : 0 }));
  const rate = cTr.filter(r => r.y > l).length / cTr.length;
  cRes.lines[l] = { full: brier(full), current: brier(cur), leagueRate: brier(cTe.map(r => ({ p: rate, y: r.y > l ? 1 : 0 }))), skillVsCurrent: 1 - brier(full) / brier(cur) };
}
console.log('GOALS held-out', JSON.stringify(gRes));
console.log('CARDS held-out', JSON.stringify(cRes));
const show = (m, labels) => m.features.map((f, j) => [labels[f] || f, m.beta[j + 1]]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).map(([f, b]) => `${f}: ${b >= 0 ? '+' : ''}${b.toFixed(3)}`).join(' | ');
console.log('goal weights (per SD):', show(gModel, FHE.FEATURE_LABELS.goals));
console.log('card weights (per SD):', show(cModel, FHE.FEATURE_LABELS.cards));
// ---------- final fit on everything for live use ----------
const gFinal = FHE.fitGLM(G, FHE.GOAL_FEATURES, 'logistic', gL2);
const cFinal = FHE.fitGLM(C, FHE.CARD_FEATURES, 'poisson', cL2); cFinal.phi = phiOf(cFinal, C);
const out = { fitted: new Date().toISOString(), trainedOn: { goals: G.length, cards: C.length, from: '2024-10-01', to: all[all.length - 1].date },
  goals: gFinal, cards: cFinal, validation: { goals: gRes, cards: cRes } };
fs.writeFileSync(path.join(DATA, 'model.json'), JSON.stringify(out));
console.log('wrote data/model.json');
