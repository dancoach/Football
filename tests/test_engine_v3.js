// Extra tests for v3 engine features. Called from test_engine.js when FHE.backtest exists.
const assert = require('assert');
module.exports = function (FHE, all, t) {
  const q = { home: 'Northfield', away: 'Wexley', kickoff: '2026-11-29T15:00', div: 'E0' };
  t('v3: halfLife 0 + no zero-adjust reproduces v2 maths', () => {
    const e = FHE.estimate(all, q); // engine defaults = v2 behaviour
    assert.ok(Math.abs(e.pOver05 - 0.831) < 0.0006, e.pOver05); assert.strictEqual(e.zeroFactor, 1);
  });
  const ev3 = FHE.estimate(all, Object.assign({}, q, { options: FHE.V3_DEFAULTS }));
  t('v3: time-decay estimate valid and audited', () => { assert.ok(ev3.ok); assert.ok(ev3.audit.passed); assert.ok(ev3.sample.effHome < ev3.sample.homeAtHome); });
  t('v3: decay still leakage-free (future rows ignored)', () => {
    const e2 = FHE.estimate(all.concat([{ id: 'f', div: 'E0', date: '2026-12-20', home: 'Northfield', away: 'Ashford Town', hthg: 9, htag: 9 }]), Object.assign({}, q, { options: FHE.V3_DEFAULTS }));
    assert.strictEqual(e2.pOver05, ev3.pOver05);
  });
  t('v3: zero factor bounded and sensible', () => { assert.ok(ev3.zeroFactor >= 0.75 && ev3.zeroFactor <= 1.35); });
  const bt = FHE.backtest(all, { div: 'E0', lastN: 380, options: FHE.V3_DEFAULTS });
  t('v3: backtest runs walk-forward with no leakage', () => { assert.ok(bt.n > 300, bt.n); assert.ok(bt.leakFree); assert.ok(bt.brier > 0.1 && bt.brier < 0.3); });
  t('v3: calibration bins sum to n', () => { assert.strictEqual(bt.bins.reduce((s, b) => s + b.n, 0), bt.n); });
  t('v3: devig power & proportional', () => {
    const d = FHE.devig2(1.30, 3.40); assert.ok(d.margin > 0); assert.ok(d.proportional > 0.7 && d.proportional < 0.75);
    assert.ok(Math.abs(Math.pow(1 / 1.3, Math.log(d.power) / Math.log(1 / 1.3)) - d.power) < 1e-9);
    const s = Math.pow(1 / 1.3, Math.log(d.power) / Math.log(1 / 1.3)) + Math.pow(1 / 3.4, Math.log(d.power) / Math.log(1 / 1.3)); assert.ok(Math.abs(s - 1) < 1e-6, s);
    assert.strictEqual(FHE.devig2(1.3, null), null);
  });
  t('v3: Kelly capped and zero without edge', () => { assert.strictEqual(FHE.kelly(0.5, 1.8), 0); assert.ok(FHE.kelly(0.9, 1.5) <= 0.02); });
  t('v3: CLV', () => { assert.ok(Math.abs(FHE.clv(1.5, 1.4) - (1.5 / 1.4 - 1)) < 1e-12); });
  t('v3: team table covers 20 teams, counts match', () => { const tt = FHE.teamTable(all, 'E0', '2026-11-29'); assert.strictEqual(tt.length, 20); assert.strictEqual(tt.reduce((s, x) => s + x.H.n, 0), 920); });
  t('v3: cards estimate with referee', () => {
    const c = FHE.cardsEstimate(all, Object.assign({}, q, { ref: 'A Hartley' }));
    assert.ok(c.ok, c.reason); assert.ok(c.lambda > 1 && c.lambda < 8); assert.ok(c.over['3.5'] > 0 && c.over['3.5'] < 1);
  });
  t('v3: referee table', () => { assert.strictEqual(FHE.refereeTable(all, 'E0', '2026-11-29').length, 8); });
  t('v3: in-play remaining probability', () => {
    const a = FHE.inplay({ lambda1H: 1.2, minute: 0 }), b = FHE.inplay({ lambda1H: 1.2, minute: 40 }), c = FHE.inplay({ lambda1H: 1.2, minute: 50, stoppage: 2 });
    assert.ok(Math.abs(a.pGoalBeforeHT - (1 - Math.exp(-1.2))) < 1e-12); assert.ok(b.pGoalBeforeHT < a.pGoalBeforeHT); assert.strictEqual(c.pGoalBeforeHT, 0);
  });
  t('v3: aliases rebuild ids', () => { const r = FHE.applyAliases([{ div: 'E0', date: '2025-01-01', home: 'Man Utd', away: 'B', id: 'x' }], { 'Man Utd': 'Man United' }); assert.strictEqual(r[0].id, 'E0|2025-01-01|Man United|B'); });
  if (FHE.marketEstimate) {
    t('v5: market estimate blends odds, stays leakage-free', () => {
      const f = { home: 'Northfield', away: 'Wexley', kickoff: '2026-11-29T15:00', div: 'E0', o25: 1.8, u25: 2.0, options: Object.assign({}, FHE.V3_DEFAULTS, { priorStrength: 30 }) };
      const m = FHE.marketEstimate(all, f); assert.ok(m.ok && !m.marketless, m.reason); assert.ok(m.p > 0.4 && m.p < 0.95); assert.ok(m.audit.passed);
      const m2 = FHE.marketEstimate(all.concat([{ id: 'q', div: 'E0', date: '2026-12-02', home: 'Northfield', away: 'Wexley', hthg: 9, htag: 9, fthg: 9, ftag: 9, o25: 1.1, u25: 8 }]), f);
      assert.strictEqual(m2.p, m.p);
      const lower = FHE.marketEstimate(all, Object.assign({}, f, { o25: 2.6, u25: 1.5 })); assert.ok(lower.p < m.p, 'lower goal expectation -> lower p');
    });
    t('v5: signal rules', () => {
      const e = { ok: true, p: 0.75, tier: 'adequate' };
      assert.strictEqual(FHE.signal(e, 1.45).level, 'signal'); assert.strictEqual(FHE.signal(e, 1.37).level, 'watch'); assert.strictEqual(FHE.signal(e, 1.25).level, 'no');
      assert.strictEqual(FHE.signal(Object.assign({}, e, { tier: 'low' }), 1.6).level, 'blocked'); assert.strictEqual(FHE.signal(e, null).level, 'none');
    });
    t('v5: muFromOver inverts poissonOver', () => { const mu = FHE.muFromOver(0.55); assert.ok(Math.abs(FHE.poissonOver(mu, 2.5) - 0.55) < 1e-6); });
  }
  if (FHE.cardsMarket) t('v5.1: cards model sane, monotone in line, leakage-free', () => {
    const q = { home: 'Northfield', away: 'Wexley', div: 'E0', kickoff: '2026-11-29' };
    const c = FHE.cardsMarket(all, q); assert.ok(c.ok, c.reason); assert.ok(c.over[2.5] > c.over[3.5] && c.over[3.5] > c.over[4.5]); assert.ok(c.audit.passed);
    const c2 = FHE.cardsMarket(all.concat([{ id: 'c', div: 'E0', date: '2026-12-05', home: 'Northfield', away: 'Wexley', hthg: 0, htag: 0, hy: 9, ay: 9, hr: 2, ar: 2 }]), q); assert.strictEqual(c2.lambda, c.lambda);
    assert.ok(Math.abs(FHE.nbOver(3, 1, 2.5) - FHE.poissonOver(3, 2.5)) < 1e-12); assert.ok(FHE.nbOver(4, 1.3, 5.5) > FHE.poissonOver(4, 5.5));
  });
  console.log('  backtest:', JSON.stringify({ n: bt.n, brier: bt.brier.toFixed(4), base: bt.baseBrier.toFixed(4), skill: bt.brierSkill.toFixed(4), ll: bt.logLoss.toFixed(4), meanP: bt.meanP.toFixed(3), hit: bt.hitRate.toFixed(3), z: ev3.zeroFactor.toFixed(3) }));
};
