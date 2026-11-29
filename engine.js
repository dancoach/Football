/* FirstHalf Edge — data & model engine v4.0.0
 * EXPERIMENTAL · UNCALIBRATED. Educational use only — not betting advice.
 * Works in the browser (window.FHE) and in Node (module.exports) so it can be unit tested.
 */
(function (root) {
  'use strict';
  const FHE = {};
  FHE.VERSION = '7.1.0';

  /* ---------------- CSV parsing (RFC 4180, quoted fields, BOM, CRLF) ---------------- */
  FHE.parseCSV = function (text) {
    text = String(text || '');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    // Detect delimiter from first line (comma, semicolon or tab)
    const firstLine = text.split(/\r?\n/, 1)[0] || '';
    const counts = { ',': (firstLine.match(/,/g) || []).length, ';': (firstLine.match(/;/g) || []).length, '\t': (firstLine.match(/\t/g) || []).length };
    const delim = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || ',';
    const rows = [];
    let row = [], field = '', inQuotes = false, i = 0;
    while (i < text.length) {
      const c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
          inQuotes = false; i++; continue;
        }
        field += c; i++; continue;
      }
      if (c === '"') { inQuotes = true; i++; continue; }
      if (c === delim) { row.push(field); field = ''; i++; continue; }
      if (c === '\r') { i++; continue; }
      if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
      field += c; i++;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    const clean = rows.filter(r => r.some(v => String(v).trim() !== ''));
    const headers = (clean.shift() || []).map(h => String(h).trim());
    return { headers, rows: clean, delimiter: delim };
  };

  /* ---------------- Column mapping ---------------- */
  FHE.FIELDS = [
    { key: 'div', label: 'League / division', aliases: ['Div', 'Division', 'League', 'Competition', 'Comp'] },
    { key: 'date', label: 'Match date', aliases: ['Date', 'MatchDate', 'Match Date', 'Kickoff Date'], required: true },
    { key: 'time', label: 'Kick-off time', aliases: ['Time', 'KO', 'Kickoff', 'Kick Off'] },
    { key: 'home', label: 'Home team', aliases: ['HomeTeam', 'Home', 'Home Team', 'Team1', 'HomeTeamName'], required: true },
    { key: 'away', label: 'Away team', aliases: ['AwayTeam', 'Away', 'Away Team', 'Team2', 'AwayTeamName'], required: true },
    { key: 'hthg', label: 'Half-time home goals', aliases: ['HTHG', 'HT Home Goals', 'HTHomeGoals', 'HalfTimeHomeGoals', 'HT_Home'], required: true },
    { key: 'htag', label: 'Half-time away goals', aliases: ['HTAG', 'HT Away Goals', 'HTAwayGoals', 'HalfTimeAwayGoals', 'HT_Away'], required: true },
    { key: 'fthg', label: 'Full-time home goals', aliases: ['FTHG', 'HG', 'FT Home Goals', 'HomeGoals'] },
    { key: 'ftag', label: 'Full-time away goals', aliases: ['FTAG', 'AG', 'FT Away Goals', 'AwayGoals'] },
    { key: 'ref', label: 'Referee', aliases: ['Referee', 'Ref'] },
    { key: 'hy', label: 'Home yellow cards', aliases: ['HY'] },
    { key: 'ay', label: 'Away yellow cards', aliases: ['AY'] },
    { key: 'hr', label: 'Home red cards', aliases: ['HR'] },
    { key: 'ar', label: 'Away red cards', aliases: ['AR'] },
    { key: 'hs', label: 'Home shots', aliases: ['HS'] },
    { key: 'as', label: 'Away shots', aliases: ['AS'] },
    { key: 'hst', label: 'Home shots on target', aliases: ['HST'] },
    { key: 'ast', label: 'Away shots on target', aliases: ['AST'] },
    { key: 'hf', label: 'Home fouls', aliases: ['HF'] },
    { key: 'af', label: 'Away fouls', aliases: ['AF'] },
    { key: 'hc', label: 'Home corners', aliases: ['HC'] },
    { key: 'ac', label: 'Away corners', aliases: ['AC'] },
    { key: 'o25', label: 'Avg odds over 2.5 goals (pre-match)', aliases: ['Avg>2.5', 'BbAv>2.5', 'B365>2.5', 'P>2.5', 'Max>2.5'] },
    { key: 'u25', label: 'Avg odds under 2.5 goals (pre-match)', aliases: ['Avg<2.5', 'BbAv<2.5', 'B365<2.5', 'P<2.5', 'Max<2.5'] }
  ];
  const norm = s => String(s || '').toLowerCase().replace(/[\s_\-.]/g, '');
  FHE.autoMap = function (headers) {
    const map = {};
    const normed = headers.map(norm);
    FHE.FIELDS.forEach(f => {
      let idx = -1;
      for (const a of f.aliases) { const j = normed.indexOf(norm(a)); if (j >= 0) { idx = j; break; } }
      map[f.key] = idx;
    });
    return map;
  };
  FHE.missingRequired = function (map) {
    return FHE.FIELDS.filter(f => f.required && !(map[f.key] >= 0)).map(f => f.label);
  };

  /* ---------------- Dates ---------------- */
  // order: 'dmy' (Football-Data / UK default), 'mdy', or 'auto'
  FHE.parseDate = function (s, order) {
    s = String(s || '').trim();
    if (!s) return null;
    let y, m, d, mt;
    if ((mt = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) { y = +mt[1]; m = +mt[2]; d = +mt[3]; }
    else if ((mt = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/))) {
      let a = +mt[1], b = +mt[2]; y = +mt[3];
      if (mt[3].length === 2) y = y < 70 ? 2000 + y : 1900 + y;
      if (order === 'mdy') { m = a; d = b; }
      else if (order === 'auto' && a <= 12 && b > 12) { m = a; d = b; }
      else { d = a; m = b; }
    } else return null;
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null; // e.g. 31/02
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };
  FHE.todayISO = () => new Date().toISOString().slice(0, 10);
  FHE.cutoffFromKickoff = function (kickoff) {
    // kickoff: 'YYYY-MM-DDTHH:MM' (datetime-local) or 'YYYY-MM-DD'. Cut-off is the kick-off DATE:
    // only matches strictly before that calendar day are used (same-day games are excluded because
    // many CSVs have no reliable kick-off time).
    const m = String(kickoff || '').match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : null;
  };

  FHE.normaliseTeam = s => String(s || '').replace(/\s+/g, ' ').trim();
  const intOrNull = v => { const t = String(v == null ? '' : v).trim(); if (t === '') return null; const n = Number(t); return Number.isInteger(n) && n >= 0 && n <= 99 ? n : NaN; };

  FHE.DIV_NAMES = {
    E0: 'Premier League', E1: 'Championship', E2: 'League One', E3: 'League Two', EC: 'National League',
    SC0: 'Scottish Premiership', SC1: 'Scottish Championship', SC2: 'Scottish League One', SC3: 'Scottish League Two',
    D1: 'Bundesliga', D2: '2. Bundesliga', I1: 'Serie A', I2: 'Serie B', SP1: 'La Liga', SP2: 'La Liga 2',
    F1: 'Ligue 1', F2: 'Ligue 2', N1: 'Eredivisie', B1: 'Belgian Pro League', P1: 'Primeira Liga', T1: 'Süper Lig', G1: 'Greek Super League'
  };
  FHE.divName = d => (FHE.DIV_NAMES[d] ? `${FHE.DIV_NAMES[d]} (${d})` : d || 'Unknown');

  /* ---------------- Import ---------------- */
  FHE.importRows = function (parsed, map, opts) {
    opts = opts || {};
    const order = opts.dateOrder || 'dmy';
    const get = (row, k) => (map[k] >= 0 ? row[map[k]] : undefined);
    const report = { total: parsed.rows.length, imported: 0, upcoming: 0, skipped: { badDate: 0, missingTeams: 0, badHalfTime: 0, inconsistent: 0, sameTeam: 0 }, examples: [] };
    const matches = [], fixtures = [];
    parsed.rows.forEach((row, i) => {
      const line = i + 2;
      const date = FHE.parseDate(get(row, 'date'), order);
      const home = FHE.normaliseTeam(get(row, 'home')), away = FHE.normaliseTeam(get(row, 'away'));
      const div = FHE.normaliseTeam(opts.divOverride || get(row, 'div') || 'UNK');
      const note = (why) => { if (report.examples.length < 8) report.examples.push(`Row ${line}: ${why}`); };
      if (!date) { report.skipped.badDate++; note('unreadable date'); return; }
      if (!home || !away) { report.skipped.missingTeams++; note('missing team name'); return; }
      if (home === away) { report.skipped.sameTeam++; note('home and away team identical'); return; }
      const hthg = intOrNull(get(row, 'hthg')), htag = intOrNull(get(row, 'htag'));
      const fthg = intOrNull(get(row, 'fthg')), ftag = intOrNull(get(row, 'ftag'));
      const id = `${div}|${date}|${home}|${away}`;
      const fl = k => { const v = parseFloat(String(get(row, k) == null ? '' : get(row, k)).trim()); return v > 1 && v < 100 ? v : null; };
      const o25 = fl('o25'), u25 = fl('u25');
      if (hthg === null && htag === null && (fthg === null || fthg === undefined) && (ftag === null || ftag === undefined)) {
        fixtures.push({ id, div, date, time: String(get(row, 'time') || '').trim(), home, away, o25, u25, src: opts.source || 'csv' });
        report.upcoming++; return;
      }
      if (hthg === null || htag === null || Number.isNaN(hthg) || Number.isNaN(htag)) { report.skipped.badHalfTime++; note('half-time score missing or invalid'); return; }
      if (fthg !== null && ftag !== null && !Number.isNaN(fthg) && !Number.isNaN(ftag) && (hthg > fthg || htag > ftag)) { report.skipped.inconsistent++; note('half-time goals exceed full-time goals'); return; }
      const num = k => { const v = intOrNull(get(row, k)); return v === null || Number.isNaN(v) ? null : v; };
      matches.push({
        id, div, date, time: String(get(row, 'time') || '').trim(), home, away, hthg, htag,
        fthg: Number.isNaN(fthg) ? null : fthg, ftag: Number.isNaN(ftag) ? null : ftag,
        ref: FHE.normaliseTeam(get(row, 'ref')) || null,
        hy: num('hy'), ay: num('ay'), hr: num('hr'), ar: num('ar'), hs: num('hs'), as: num('as'), hst: num('hst'), ast: num('ast'),
        hf: num('hf'), af: num('af'), hc: num('hc'), ac: num('ac'), o25, u25, src: opts.source || 'csv'
      });
      report.imported++;
    });
    const dates = matches.map(m => m.date).sort();
    report.dateRange = dates.length ? [dates[0], dates[dates.length - 1]] : null;
    report.divisions = [...new Set(matches.map(m => m.div))];
    report.teams = new Set(matches.flatMap(m => [m.home, m.away])).size;
    return { matches, fixtures, report };
  };

  FHE.mergeById = function (existing, incoming) {
    const byId = new Map(existing.map(m => [m.id, m]));
    let added = 0, duplicates = 0;
    incoming.forEach(m => { if (byId.has(m.id)) duplicates++; else { byId.set(m.id, m); added++; } });
    const merged = [...byId.values()].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    return { merged, added, duplicates };
  };

  /* ---------------- Leakage guard ---------------- */
  // Returns only matches played strictly before the cut-off date. This is the ONLY entry point the
  // model uses to read history, so no future result can reach a prediction.
  FHE.historyBefore = function (matches, cutoffISO) {
    if (!cutoffISO) throw new Error('A kick-off date is required so future matches can be excluded.');
    const used = [], excluded = [];
    for (const m of matches) (m.date < cutoffISO ? used : excluded).push(m);
    return { used, excludedCount: excluded.length };
  };

  /* ---------------- Random numbers (seeded, reproducible) ---------------- */
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function normal(rng) { let u = 0, v = 0; while (u === 0) u = rng(); while (v === 0) v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  function gamma(shape, rng) { // Marsaglia & Tsang; scale 1
    if (shape < 1) return gamma(shape + 1, rng) * Math.pow(rng(), 1 / shape);
    const d = shape - 1 / 3, c = 1 / Math.sqrt(9 * d);
    for (;;) { let x, v; do { x = normal(rng); v = 1 + c * x; } while (v <= 0); v = v * v * v; const u = rng();
      if (u < 1 - 0.0331 * x * x * x * x) return d * v; if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v; }
  }
  FHE._rng = { mulberry32, gamma };
  const quantile = (arr, q) => { const s = arr.slice().sort((a, b) => a - b); const p = (s.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p); return s[lo] + (s[hi] - s[lo]) * (p - lo); };

  /* ---------------- Helpers ---------------- */
  FHE.poissonOver = (lambda, line) => { // P(goals > line) for line = 0.5, 1.5, 2.5
    let cdf = 0, term = Math.exp(-lambda);
    for (let k = 0; k <= Math.floor(line); k++) { if (k > 0) term *= lambda / k; cdf += term; }
    return 1 - cdf;
  };
  const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length]; };
  FHE.suggestTeams = function (name, teams) {
    const n = norm(name); if (!n) return [];
    return teams.map(t => { const tn = norm(t); const contains = tn.includes(n) || n.includes(tn);
      return { t, score: contains ? 0 : lev(n, tn) / Math.max(n.length, tn.length) }; })
      .filter(x => x.score <= 0.34).sort((a, b) => a.score - b.score).slice(0, 5).map(x => x.t);
  };
  FHE.teamsIn = (matches, div) => [...new Set(matches.filter(m => !div || m.div === div).flatMap(m => [m.home, m.away]))].sort();

  FHE.DEFAULTS = { priorStrength: 6, minVenueMatches: 3, goodVenueMatches: 8, minLeagueMatches: 30, sims: 3000, seed: 20261128, halfLifeDays: 0, zeroAdjust: false, zeroPrior: 60 };
  // v3 UI defaults: Dixon–Coles style decay (half-life ≈ 1 year) and the empirical 0-0 adjustment
  FHE.V3_DEFAULTS = { halfLifeDays: 365, zeroAdjust: true };
  const dayDiff = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
  FHE.weightFn = (cutoff, halfLife) => halfLife > 0 ? (d => Math.pow(0.5, dayDiff(d, cutoff) / halfLife)) : (() => 1);

  /* ---------------- First-half goals model ----------------
   * Venue-split Poisson with hierarchical shrinkage:
   *   league 1H home/away means  →  team all-venue relative strength (shrunk to 1)
   *   →  team venue-specific rate (shrunk toward league venue mean × team strength).
   * λ_home = homeTeamAttackAtHome × awayTeamConcededAway / leagueHomeMean
   * λ_away = awayTeamAttackAway × homeTeamConcededAtHome / leagueAwayMean
   * P(1H over 0.5) = 1 − exp(−(λ_home + λ_away))
   * Uncertainty: Gamma posteriors on the four venue rates → 80% simulation interval.
   */
  FHE.estimate = function (allMatches, q) {
    const o = Object.assign({}, FHE.DEFAULTS, q.options || {});
    const home = FHE.normaliseTeam(q.home), away = FHE.normaliseTeam(q.away);
    const cutoff = FHE.cutoffFromKickoff(q.kickoff);
    const out = { ok: false, version: FHE.VERSION, experimental: true, calibrated: false, home, away, cutoff, warnings: [], options: o };
    if (!home || !away) { out.reason = 'Enter both teams.'; return out; }
    if (home === away) { out.reason = 'Home and away team must differ.'; return out; }
    if (!cutoff) { out.reason = 'A kick-off date is required so that only earlier matches are used.'; return out; }

    const { used, excludedCount } = FHE.historyBefore(allMatches, cutoff);
    out.excludedFuture = excludedCount;
    out.replay = allMatches.some(m => m.date === cutoff && m.home === home && m.away === away);

    // Determine division
    let div = q.div;
    if (!div) {
      const c = {}; used.filter(m => m.home === home || m.away === home).forEach(m => { c[m.div] = (c[m.div] || 0) + 1; });
      div = Object.keys(c).sort((a, b) => c[b] - c[a])[0];
    }
    out.div = div || null;
    const league = used.filter(m => m.div === div);
    out.league = { n: league.length };
    const teams = FHE.teamsIn(used);
    if (!teams.includes(home)) { out.reason = `No matches for “${home}” before ${cutoff}.`; out.suggestions = FHE.suggestTeams(home, teams); out.tier = 'insufficient'; return out; }
    if (!teams.includes(away)) { out.reason = `No matches for “${away}” before ${cutoff}.`; out.suggestions = FHE.suggestTeams(away, teams); out.tier = 'insufficient'; return out; }
    if (league.length < o.minLeagueMatches) { out.reason = `Only ${league.length} ${FHE.divName(div)} matches before ${cutoff}; at least ${o.minLeagueMatches} are needed for a league baseline.`; out.tier = 'insufficient'; return out; }

    const W = FHE.weightFn(cutoff, o.halfLifeDays);
    const wSum = league.reduce((s, m) => s + W(m.date), 0);
    const muH = league.reduce((s, m) => s + W(m.date) * m.hthg, 0) / wSum;
    const muA = league.reduce((s, m) => s + W(m.date) * m.htag, 0) / wSum;
    if (muH <= 0 || muA <= 0) { out.reason = 'League first-half baseline is zero — check the imported half-time columns.'; out.tier = 'insufficient'; return out; }
    out.league = Object.assign(out.league, {
      muH, muA, total: muH + muA,
      over05Observed: league.filter(m => m.hthg + m.htag > 0).length / league.length,
      over05Poisson: 1 - Math.exp(-(muH + muA)),
      zeros: league.filter(m => m.hthg + m.htag === 0).length,
      lastDate: league.length ? league[league.length - 1].date : null
    });

    const k = o.priorStrength;
    const profile = (team) => {
      // Uses ALL divisions before cut-off for the team (promoted teams keep their history), but
      // relative strength is measured against the league each match was played in.
      const ms = used.filter(m => m.home === team || m.away === team);
      const divMeans = {};
      const dm = d => { if (!divMeans[d]) { if (d === div) divMeans[d] = { h: muH, a: muA }; else { const l = used.filter(m => m.div === d); divMeans[d] = { h: l.reduce((s, m) => s + m.hthg, 0) / Math.max(1, l.length), a: l.reduce((s, m) => s + m.htag, 0) / Math.max(1, l.length) }; } } return divMeans[d]; };
      let relAtt = 0, relDef = 0, n = 0, nw = 0;
      const H = { n: 0, w: 0, gf: 0, ga: 0, over05: 0 }, A = { n: 0, w: 0, gf: 0, ga: 0, over05: 0 };
      ms.forEach(m => {
        const mm = dm(m.div); if (!(mm.h > 0 && mm.a > 0)) return;
        const w = W(m.date);
        if (m.home === team) { relAtt += w * m.hthg / mm.h; relDef += w * m.htag / mm.a; if (m.div === div) { H.n++; H.w += w; H.gf += w * m.hthg; H.ga += w * m.htag; if (m.hthg + m.htag > 0) H.over05++; } }
        else { relAtt += w * m.htag / mm.a; relDef += w * m.hthg / mm.h; if (m.div === div) { A.n++; A.w += w; A.gf += w * m.htag; A.ga += w * m.hthg; if (m.hthg + m.htag > 0) A.over05++; } }
        n++; nw += w;
      });
      const sAtt = (relAtt + k) / (nw + k), sDef = (relDef + k) / (nw + k);
      const otherDivs = [...new Set(ms.map(m => m.div))].filter(d => d !== div);
      return { team, nAll: n, nAllW: nw, H, A, sAtt, sDef, otherDivs, last: ms.length ? ms[ms.length - 1].date : null };
    };
    const hp = profile(home), ap = profile(away);
    if (hp.otherDivs.length) out.warnings.push(`${home} also has ${hp.otherDivs.map(FHE.divName).join(', ')} matches; they inform overall strength only.`);
    if (ap.otherDivs.length) out.warnings.push(`${away} also has ${ap.otherDivs.map(FHE.divName).join(', ')} matches; they inform overall strength only.`);

    // Venue-specific shrunk rates (per match)
    const pri = {
      hAtt: muH * hp.sAtt, hDef: muA * hp.sDef,  // home team at home: scores vs league-home mean, concedes vs league-away mean
      aAtt: muA * ap.sAtt, aDef: muH * ap.sDef
    };
    const post = {
      hAtt: { shape: hp.H.gf + k * pri.hAtt, rate: hp.H.w + k },
      hDef: { shape: hp.H.ga + k * pri.hDef, rate: hp.H.w + k },
      aAtt: { shape: ap.A.gf + k * pri.aAtt, rate: ap.A.w + k },
      aDef: { shape: ap.A.ga + k * pri.aDef, rate: ap.A.w + k }
    };
    const mean = p => p.shape / p.rate;
    const clamp = x => Math.min(4, Math.max(0.02, x));
    const lamH = clamp(mean(post.hAtt) * mean(post.aDef) / muH);
    const lamA = clamp(mean(post.aAtt) * mean(post.hDef) / muA);
    const lam = lamH + lamA;

    // Sample-size tiering (venue-specific matches in this league)
    const nMin = Math.min(hp.H.n, ap.A.n);
    out.sample = { homeAtHome: hp.H.n, awayAway: ap.A.n, homeAll: hp.nAll, awayAll: ap.nAll, league: league.length };
    if (nMin < o.minVenueMatches) {
      out.tier = 'insufficient';
      out.reason = `Not enough venue-specific history: ${home} have ${hp.H.n} home and ${away} have ${ap.A.n} away ${FHE.divName(div)} matches before ${cutoff} (minimum ${o.minVenueMatches} each).`;
      out.homeProfile = hp; out.awayProfile = ap;
      return out;
    }
    const wMin = Math.min(hp.H.w, ap.A.w);
    out.sample.effHome = hp.H.w; out.sample.effAway = ap.A.w;
    out.tier = (nMin >= o.goodVenueMatches && wMin >= o.goodVenueMatches * 0.75) ? 'adequate' : 'low';
    if (out.tier === 'low') out.warnings.push(o.halfLifeDays > 0 && nMin >= o.goodVenueMatches
      ? `Low effective sample: after time-decay one side carries the weight of only ${wMin.toFixed(1)} recent venue matches.`
      : `Low sample: fewer than ${o.goodVenueMatches} venue matches for one side. Estimate leans heavily on league averages.`);
    if (out.replay) out.warnings.push('This fixture’s own result is in your data. It was excluded — this is a historical replay, not a live prediction.');
    const staleDays = (new Date(cutoff) - new Date(hp.last > ap.last ? hp.last : ap.last)) / 864e5;
    if (staleDays > 120) out.warnings.push(`Most recent data for these teams is ${Math.round(staleDays)} days before kick-off — form may have changed.`);

    // Monte Carlo interval
    const rng = mulberry32(o.seed);
    const draws = [];
    for (let i = 0; i < o.sims; i++) {
      const s = key => gamma(Math.max(1e-6, post[key].shape), rng) / post[key].rate;
      const lh = clamp(s('hAtt') * s('aDef') / muH), la = clamp(s('aAtt') * s('hDef') / muA);
      draws.push(1 - Math.exp(-(lh + la)));
    }
    const shrinkW = (n) => n / (n + k);
    // Empirical 0-0 adjustment: ratio of observed league 1H 0-0 rate to Poisson-implied rate (prior data only),
    // shrunk toward 1 with zeroPrior pseudo-matches. Corrects the known Poisson under-count of goalless halves.
    let z = 1;
    if (o.zeroAdjust) {
      const p0 = Math.exp(-(muH + muA));
      z = ((L0 => L0)(out.league.zeros) + o.zeroPrior * p0) / ((league.length + o.zeroPrior) * p0);
      z = Math.min(1.35, Math.max(0.75, z));
    }
    out.zeroFactor = z;
    const adj = p => 1 - Math.min(0.995, (1 - p) * z);
    for (let i = 0; i < draws.length; i++) draws[i] = adj(draws[i]);
    Object.assign(out, {
      ok: true, lambdaH: lamH, lambdaA: lamA, lambda: lam,
      pOver05: adj(1 - Math.exp(-lam)), pOver05Raw: 1 - Math.exp(-lam), pOver15: FHE.poissonOver(lam, 1.5),
      pHomeScores: 1 - Math.exp(-lamH), pAwayScores: 1 - Math.exp(-lamA),
      interval80: draws.length ? [quantile(draws, 0.1), quantile(draws, 0.9)] : null,
      homeProfile: hp, awayProfile: ap,
      rates: { hAtt: mean(post.hAtt), hDef: mean(post.hDef), aAtt: mean(post.aAtt), aDef: mean(post.aDef) },
      dataWeight: { home: shrinkW(hp.H.w), away: shrinkW(ap.A.w) }
    });
    // Leakage audit: re-verify every match that fed the estimate pre-dates the cut-off
    const fed = used.filter(m => m.home === home || m.away === home || m.home === away || m.away === away || m.div === div);
    const maxDate = fed.reduce((mx, m) => m.date > mx ? m.date : mx, '0000-00-00');
    out.audit = { cutoff, maxDateUsed: maxDate, matchesUsed: used.length, passed: maxDate < cutoff };
    if (!out.audit.passed) { out.ok = false; out.reason = 'Leakage audit failed — a match on/after kick-off reached the model.'; }
    return out;
  };

  FHE.impliedProb = odds => (odds > 1 ? 1 / odds : null);

  /* ---------------- Dataset summary ---------------- */
  FHE.summarise = function (matches) {
    const by = {};
    matches.forEach(m => {
      const d = by[m.div] || (by[m.div] = { div: m.div, n: 0, from: m.date, to: m.date, teams: new Set(), g1h: 0, over05: 0, refs: 0 });
      d.n++; if (m.date < d.from) d.from = m.date; if (m.date > d.to) d.to = m.date;
      d.teams.add(m.home); d.teams.add(m.away); d.g1h += m.hthg + m.htag; if (m.hthg + m.htag > 0) d.over05++; if (m.ref) d.refs++;
    });
    return Object.values(by).map(d => ({ div: d.div, n: d.n, from: d.from, to: d.to, teams: d.teams.size, avg1H: d.g1h / d.n, over05: d.over05 / d.n, hasRefs: d.refs > 0 })).sort((a, b) => a.div < b.div ? -1 : 1);
  };

  /* ---------------- Scoring metrics ---------------- */
  FHE.brier = rows => rows.length ? rows.reduce((s, r) => s + (r.p - r.y) ** 2, 0) / rows.length : null;
  FHE.logLoss = rows => rows.length ? -rows.reduce((s, r) => { const p = Math.min(1 - 1e-9, Math.max(1e-9, r.p)); return s + (r.y ? Math.log(p) : Math.log(1 - p)); }, 0) / rows.length : null;


  /* ======================= v3.0 additions ======================= */

  /* Team-name aliases: { 'Man Utd': 'Man United' } applied to matches/fixtures (ids rebuilt) */
  FHE.applyAliases = function (list, aliases) {
    const a = aliases || {}; const fix = t => a[t] || t;
    return list.map(m => { const home = fix(m.home), away = fix(m.away); if (home === m.home && away === m.away) return m;
      return Object.assign({}, m, { home, away, id: `${m.div}|${m.date}|${home}|${away}` }); });
  };

  /* Walk-forward backtest. Every prediction uses only matches before that match's date. */
  FHE.backtest = function (allMatches, opts) {
    const o = Object.assign({ div: null, lastN: 760, options: {} }, opts || {});
    const pool = allMatches.filter(m => !o.div || m.div === o.div);
    const targets = pool.slice(-o.lastN);
    const rows = [], skipped = { insufficient: 0 };
    const est = Object.assign({}, o.options, { sims: 0 });
    for (const m of targets) {
      const e = FHE.estimate(pool, { home: m.home, away: m.away, kickoff: m.date, div: m.div, options: est });
      if (!e.ok) { skipped.insufficient++; continue; }
      const prior = pool.filter(x => x.date < m.date && x.div === m.div);
      const base = prior.filter(x => x.hthg + x.htag > 0).length / prior.length;
      rows.push({ id: m.id, date: m.date, p: e.pOver05, base, y: m.hthg + m.htag > 0 ? 1 : 0, tier: e.tier, maxUsed: e.audit.maxDateUsed });
    }
    return FHE.scoreRows(rows, skipped);
  };
  FHE.scoreRows = function (rows, skipped) {
    const bins = Array.from({ length: 10 }, (_, i) => ({ lo: i / 10, hi: (i + 1) / 10, n: 0, sumP: 0, hits: 0 }));
    rows.forEach(r => { const b = bins[Math.min(9, Math.floor(r.p * 10))]; b.n++; b.sumP += r.p; b.hits += r.y; });
    const brierM = FHE.brier(rows), brierB = FHE.brier(rows.map(r => ({ p: r.base, y: r.y })));
    const byTier = {}; rows.forEach(r => { (byTier[r.tier] = byTier[r.tier] || []).push(r); });
    return {
      n: rows.length, skipped: skipped || {}, rows,
      leakFree: rows.every(r => r.maxUsed < r.date),
      brier: brierM, logLoss: FHE.logLoss(rows), baseBrier: brierB, baseLogLoss: FHE.logLoss(rows.map(r => ({ p: r.base, y: r.y }))),
      brierSkill: brierB ? 1 - brierM / brierB : null,
      meanP: rows.length ? rows.reduce((s, r) => s + r.p, 0) / rows.length : null,
      hitRate: rows.length ? rows.reduce((s, r) => s + r.y, 0) / rows.length : null,
      bins: bins.filter(b => b.n).map(b => ({ lo: b.lo, hi: b.hi, n: b.n, meanP: b.sumP / b.n, actual: b.hits / b.n })),
      byTier: Object.fromEntries(Object.entries(byTier).map(([t, r]) => [t, { n: r.length, brier: FHE.brier(r) }]))
    };
  };

  /* Two-way margin removal (over/under). Proportional and power methods. */
  FHE.devig2 = function (oOver, oUnder) {
    if (!(oOver > 1 && oUnder > 1)) return null;
    const a = 1 / oOver, b = 1 / oUnder, book = a + b;
    let lo = 0.5, hi = 3; // power: find k with a^k + b^k = 1
    for (let i = 0; i < 80; i++) { const k = (lo + hi) / 2; (Math.pow(a, k) + Math.pow(b, k) > 1) ? lo = k : hi = k; }
    return { margin: book - 1, proportional: a / book, power: Math.pow(a, (lo + hi) / 2) };
  };
  /* Fractional Kelly as a PAPER staking guide only. */
  FHE.kelly = (p, odds, fraction, cap) => { if (!(odds > 1)) return 0; const f = (p * odds - 1) / (odds - 1); return Math.max(0, Math.min(cap == null ? 0.02 : cap, f * (fraction == null ? 0.25 : fraction))); };
  FHE.clv = (taken, closing) => (taken > 1 && closing > 1 ? taken / closing - 1 : null);

  /* First-half team table (venue split) as of a cut-off date */
  FHE.teamTable = function (allMatches, div, cutoff) {
    const { used } = FHE.historyBefore(allMatches, cutoff || '9999-12-31');
    const league = used.filter(m => m.div === div), t = {};
    const g = name => t[name] || (t[name] = { team: name, H: { n: 0, gf: 0, ga: 0, o05: 0, zeroZero: 0 }, A: { n: 0, gf: 0, ga: 0, o05: 0, zeroZero: 0 } });
    league.forEach(m => {
      const tot = m.hthg + m.htag, h = g(m.home).H, a = g(m.away).A;
      h.n++; h.gf += m.hthg; h.ga += m.htag; if (tot) h.o05++; else h.zeroZero++;
      a.n++; a.gf += m.htag; a.ga += m.hthg; if (tot) a.o05++; else a.zeroZero++;
    });
    return Object.values(t).sort((x, y) => (y.H.o05 + y.A.o05) / (y.H.n + y.A.n) - (x.H.o05 + x.A.o05) / (x.H.n + x.A.n));
  };

  /* Experimental cards model: team venue yellow rates × referee factor, all shrunk, prior data only */
  FHE.cardsEstimate = function (allMatches, q) {
    const cutoff = FHE.cutoffFromKickoff(q.kickoff);
    const out = { ok: false, experimental: true, calibrated: false, cutoff, warnings: [] };
    if (!cutoff) { out.reason = 'A kick-off date is required.'; return out; }
    const { used, excludedCount } = FHE.historyBefore(allMatches, cutoff); out.excludedFuture = excludedCount;
    const div = q.div || (used.find(m => m.home === q.home) || {}).div;
    const league = used.filter(m => m.div === div && m.hy != null && m.ay != null);
    if (league.length < 30) { out.reason = `Need at least 30 ${FHE.divName(div)} matches with yellow-card columns before ${cutoff} (found ${league.length}).`; return out; }
    const kT = 8, kR = 10;
    const muH = league.reduce((s, m) => s + m.hy, 0) / league.length, muA = league.reduce((s, m) => s + m.ay, 0) / league.length;
    const hm = league.filter(m => m.home === q.home), am = league.filter(m => m.away === q.away);
    if (hm.length < 3 || am.length < 3) { out.reason = `Not enough card history: ${q.home} ${hm.length} home, ${q.away} ${am.length} away matches (minimum 3 each).`; return out; }
    const hRate = (hm.reduce((s, m) => s + m.hy, 0) + kT * muH) / (hm.length + kT);
    const aRate = (am.reduce((s, m) => s + m.ay, 0) + kT * muA) / (am.length + kT);
    let refFactor = 1, refN = 0;
    if (q.ref) {
      const rm = league.filter(m => m.ref === q.ref); refN = rm.length;
      const tot = rm.reduce((s, m) => s + m.hy + m.ay, 0);
      refFactor = (tot + kR * (muH + muA)) / ((refN + kR) * (muH + muA));
      if (refN < 10) out.warnings.push(`Referee sample is small (${refN} matches) — factor pulled strongly toward 1.`);
    }
    const lam = (hRate + aRate) * refFactor;
    Object.assign(out, { ok: true, div, leagueN: league.length, muH, muA, hRate, aRate, hN: hm.length, aN: am.length, ref: q.ref || null, refN, refFactor, lambda: lam,
      over: { '2.5': FHE.poissonOver(lam, 2.5), '3.5': FHE.poissonOver(lam, 3.5), '4.5': FHE.poissonOver(lam, 4.5) },
      tier: Math.min(hm.length, am.length) >= 8 ? 'adequate' : 'low' });
    out.warnings.push('Card counts are over-dispersed; Poisson understates extreme totals. Full-match yellows only (no first-half split in Football-Data).');
    return out;
  };
  FHE.refereeTable = function (allMatches, div, cutoff) {
    const { used } = FHE.historyBefore(allMatches, cutoff || '9999-12-31');
    const r = {}; used.filter(m => (!div || m.div === div) && m.ref && m.hy != null).forEach(m => {
      const x = r[m.ref] || (r[m.ref] = { ref: m.ref, n: 0, y: 0, red: 0, o05: 0 }); x.n++; x.y += m.hy + m.ay; x.red += (m.hr || 0) + (m.ar || 0); if (m.hthg + m.htag) x.o05++; });
    return Object.values(r).sort((a, b) => b.n - a.n);
  };

  /* In-play: chance of at least one more goal before half-time (uniform-rate approximation) */
  FHE.inplay = function ({ lambda1H, minute, stoppage, redCards }) {
    const total = 45 + Math.max(0, stoppage || 0);
    const left = Math.max(0, total - Math.max(0, minute || 0));
    let lam = lambda1H * left / 45;
    if (redCards > 0) lam *= 1 + 0.1 * Math.min(2, redCards); // crude: open games after a dismissal — illustrative only
    return { minutesLeft: left, lambdaRemaining: lam, pGoalBeforeHT: 1 - Math.exp(-lam) };
  };


  /* ======================= v5.0: market-informed model & value signals ======================= */
  // Expected full-match goals implied by a fair P(over 2.5) under Poisson
  FHE.muFromOver = function (p) { let lo = 0.2, hi = 8; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; (FHE.poissonOver(m, 2.5) < p) ? lo = m : hi = m; } return (lo + hi) / 2; };
  FHE.MARKET = { weight: 0.75, calMatches: 380, minCal: 100, signalValue: 0.05, watchValue: 0.02 };
  /* Blend: λ = λ_market^0.75 × λ_team^0.25, where λ_market = league 1H share × goals implied by the
   * average over/under 2.5 price. P(no 1H goal) is recalibrated so that, over the league's previous
   * 380 matches with odds, the mean prediction equals what happened. Everything uses data before kick-off.
   * Real-data walk-forward test (1,088 held-out matches, 2026): Brier 0.2071 vs 0.2104 league baseline. */
  FHE.marketEstimate = function (allMatches, q) {
    const o = Object.assign({}, FHE.MARKET, q.market || {});
    const team = FHE.estimate(allMatches, q);
    const out = { ok: false, team, experimental: true };
    if (!team.ok) { out.reason = team.reason; return out; }
    const dv = FHE.devig2(q.o25, q.u25);
    if (!dv) { out.reason = 'No over/under 2.5 odds for this fixture — showing the team-only model.'; out.p = team.pOver05; out.lambda = team.lambda; out.marketless = true; out.ok = true; out.fair = 1 / out.p; return out; }
    const { used } = FHE.historyBefore(allMatches, team.cutoff);
    const prior = used.filter(m => m.div === team.div && m.fthg != null && m.ftag != null);
    const ftG = prior.reduce((s, m) => s + m.fthg + m.ftag, 0);
    const share = ftG ? prior.reduce((s, m) => s + m.hthg + m.htag, 0) / ftG : 0.44;
    const lamM = share * FHE.muFromOver(dv.power);
    const lamB = Math.exp(o.weight * Math.log(lamM) + (1 - o.weight) * Math.log(team.lambda));
    const cal = prior.filter(m => FHE.devig2(m.o25, m.u25)).slice(-o.calMatches);
    let z = team.zeroFactor || 1;
    if (cal.length >= o.minCal) {
      const pred0 = cal.reduce((s, m) => s + Math.exp(-share * FHE.muFromOver(FHE.devig2(m.o25, m.u25).power)), 0) / cal.length;
      const obs0 = cal.filter(m => m.hthg + m.htag === 0).length / cal.length;
      z = Math.min(1.5, Math.max(0.7, obs0 / pred0));
    }
    const p = 1 - Math.min(0.995, Math.exp(-lamB) * z);
    Object.assign(out, { ok: true, p, fair: 1 / p, lambda: lamB, lamMarket: lamM, lamTeam: team.lambda, share, z, calN: cal.length, overFair: dv.power, tier: team.tier,
      audit: { cutoff: team.cutoff, maxCalDate: cal.length ? cal[cal.length - 1].date : null, passed: team.audit.passed && (!cal.length || cal[cal.length - 1].date < team.cutoff) } });
    return out;
  };
  // Value of a bookmaker price against the model: p × odds − 1 (0.05 = 5% expected return per £1, if the model were right)
  FHE.value = (p, odds) => (odds > 1 && p > 0 ? p * odds - 1 : null);
  FHE.signal = function (est, odds) {
    const v = FHE.value(est.p, odds);
    if (v == null) return { level: 'none', value: null };
    if (est.marketless || est.tier !== 'adequate') return { level: 'blocked', value: v, why: est.marketless ? 'no market odds' : 'sample not adequate' };
    return { level: v >= FHE.MARKET.signalValue ? 'signal' : v >= FHE.MARKET.watchValue ? 'watch' : 'no', value: v };
  };


  /* ======================= v5.1: total match cards model ======================= */
  // Negative binomial P(X > line), mean mu, variance mu × phi (phi ≥ 1); falls back to Poisson.
  FHE.nbOver = function (mu, phi, line) {
    if (!(phi > 1.0001)) return FHE.poissonOver(mu, line);
    const r = mu / (phi - 1), p = r / (r + mu); let pk = Math.pow(p, r), cdf = pk;
    for (let k = 1; k <= Math.floor(line); k++) { pk *= (k - 1 + r) / k * (1 - p); cdf += pk; }
    return 1 - cdf;
  };
  /* Total cards (yellow + red) = home team's cards at home × how many cards the away team draws from
   * home opponents, plus the mirror for the away side; all shrunk toward league means (K = 15 matches).
   * League over-dispersion fitted from prior matches. Referee is NOT used: in a real-data test it made
   * forecasts slightly worse. Walk-forward test, 2,300 real matches 2025–26: Brier skill vs league
   * baseline +2.9% (over 3.5) and +2.1% (over 4.5), mean forecast 57.1% vs 57.1% actual. */
  FHE.CARDS = { K: 15, minLeague: 150, minVenue: 3, goodVenue: 8, lines: [2.5, 3.5, 4.5, 5.5] };
  FHE.cardsMarket = function (allMatches, q) {
    const o = FHE.CARDS, cutoff = FHE.cutoffFromKickoff(q.kickoff);
    const out = { ok: false, experimental: true, cutoff };
    if (!cutoff) { out.reason = 'Kick-off date required.'; return out; }
    const { used } = FHE.historyBefore(allMatches, cutoff);
    const prior = used.filter(m => m.div === q.div && m.hy != null && m.ay != null);
    if (prior.length < o.minLeague) { out.reason = `Only ${prior.length} matches with card data before kick-off (need ${o.minLeague}).`; return out; }
    const H = m => m.hy + (m.hr || 0), A = m => m.ay + (m.ar || 0), T = m => H(m) + A(m);
    const muH = prior.reduce((s, m) => s + H(m), 0) / prior.length, muA = prior.reduce((s, m) => s + A(m), 0) / prior.length;
    const mean = muH + muA, phi = Math.max(1, prior.reduce((s, m) => s + (T(m) - mean) ** 2, 0) / prior.length / mean);
    const hm = prior.filter(m => m.home === q.home), am = prior.filter(m => m.away === q.away);
    if (Math.min(hm.length, am.length) < o.minVenue) { out.reason = `Not enough card history: ${q.home} ${hm.length} home, ${q.away} ${am.length} away matches.`; out.tier = 'insufficient'; return out; }
    const K = o.K, shr = (arr, f, mu) => (arr.reduce((s, m) => s + f(m), 0) + K * mu) / (arr.length + K);
    const hOwn = shr(hm, H, muH), aOwn = shr(am, A, muA);
    const hDrawn = shr(am, H, muH) / muH, aDrawn = shr(hm, A, muA) / muA; // cards opponents pick up against them
    const lh = hOwn * hDrawn, la = aOwn * aDrawn, lam = lh + la;
    const over = {}; o.lines.forEach(l => over[l] = FHE.nbOver(lam, phi, l));
    const maxUsed = prior[prior.length - 1].date;
    Object.assign(out, { ok: true, lambda: lam, lambdaHome: lh, lambdaAway: la, phi, over, leagueMean: mean, nHome: hm.length, nAway: am.length,
      tier: Math.min(hm.length, am.length) >= o.goodVenue ? 'adequate' : 'low', audit: { cutoff, maxDateUsed: maxUsed, passed: maxUsed < cutoff } });
    return out;
  };


  /* ======================= v6.0: player cards ======================= */
  const normName = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/\b(fc|afc|cf|sc|ac|as|ssc|ss|us|ud|cd|rc|rcd|ogc|osc|vfb|vfl|tsg|sv|fsv|1\.|club|calcio|de|la|le)\b/g, ' ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const TEAM_ALIAS = { 'wolves': 'wolverhampton wanderers', 'spurs': 'tottenham hotspur', 'paris sg': 'paris saint germain', 'psg': 'paris saint germain',
    'm gladbach': 'borussia monchengladbach', 'monchengladbach': 'borussia monchengladbach', 'ein frankfurt': 'eintracht frankfurt', 'nott m forest': 'nottingham forest',
    'ath bilbao': 'athletic bilbao', 'athletic': 'athletic bilbao', 'ath madrid': 'atletico madrid', 'atl madrid': 'atletico madrid', 'sociedad': 'real sociedad', 'betis': 'real betis',
    'espanol': 'espanyol', 'celta': 'celta vigo', 'vallecano': 'rayo vallecano', 'inter': 'internazionale', 'inter milan': 'internazionale', 'milan': 'milan', 'sheffield utd': 'sheffield united',
    'fc koln': 'koln', 'cologne': 'koln', 'leverkusen': 'bayer leverkusen', 'man city': 'manchester city', 'man united': 'manchester united', 'qpr': 'queens park rangers' };
  const canon = s => { const n = normName(s); return normName(TEAM_ALIAS[n] || n); };
  FHE.nameScore = function (a, b) {
    a = canon(a); b = canon(b); if (!a || !b) return 0; if (a === b) return 1;
    if (a.includes(b) || b.includes(a)) return 0.9;
    const ta = a.split(' '), tb = b.split(' ');
    const tokMatch = (t, u) => t === u || (Math.min(t.length, u.length) >= 3 && (t.startsWith(u) || u.startsWith(t))) || (t.length > 3 && u.length > 3 && t.slice(0, 4) === u.slice(0, 4));
    const inter = tb.filter(t => ta.some(u => tokMatch(t, u))).length;
    return inter / Math.max(ta.length, tb.length);
  };
  // Link an API-Football fixture to a Football-Data row/fixture on the same date and league
  FHE.linkFixture = function (apiFx, candidates) {
    const d = String(apiFx.kickoff).slice(0, 10);
    let best = null, bs = 0;
    candidates.filter(c => c.div === apiFx.div && c.date === d).forEach(c => { const s = FHE.nameScore(apiFx.home.name, c.home) + FHE.nameScore(apiFx.away.name, c.away); if (s > bs) { bs = s; best = c; } });
    return bs >= 0.9 ? best : null;
  };
  // Referee card table from API season fixtures (referee names) joined to Football-Data card counts
  FHE.refereeCards = function (seasonFixtures, matches, cutoff) {
    const out = {}, byKey = {};
    matches.forEach(m => { if (m.hy != null) (byKey[m.div + '|' + m.date] = byKey[m.div + '|' + m.date] || []).push(m); });
    seasonFixtures.forEach(f => {
      const d = String(f.kickoff).slice(0, 10); if (!f.referee || (cutoff && d >= cutoff)) return;
      const m = FHE.linkFixture(f, byKey[f.div + '|' + d] || []); if (!m) return;
      const ref = String(f.referee).split(',')[0].trim();
      const r = out[ref] || (out[ref] = { ref, div: f.div, n: 0, cards: 0 }); r.n++; r.cards += m.hy + m.ay + (m.hr || 0) + (m.ar || 0);
    });
    return out;
  };
  FHE.POS_PRIOR = { G: { y: 0.04, fc: 0.15, fd: 0.2 }, D: { y: 0.19, fc: 1.1, fd: 0.9 }, M: { y: 0.21, fc: 1.2, fd: 1.3 }, F: { y: 0.13, fc: 1.0, fd: 1.5 } };
  const posKey = p => { const s = String(p || '').toUpperCase(); return s.startsWith('G') ? 'G' : s.startsWith('D') ? 'D' : s.startsWith('F') || s.startsWith('A') ? 'F' : 'M'; };
  // League position averages per 90 from the cached player stats (fallback to POS_PRIOR)
  FHE.positionPriors = function (playerLists) {
    const acc = {}; playerLists.flat().forEach(p => { if (!(p.minutes >= 270)) return; const k = posKey(p.position); const a = acc[k] || (acc[k] = { m: 0, y: 0, fc: 0, fd: 0 }); a.m += p.minutes; a.y += p.yellow + (p.red || 0); a.fc += p.foulsCommitted || 0; a.fd += p.foulsDrawn || 0; });
    const out = {}; Object.keys(FHE.POS_PRIOR).forEach(k => { const a = acc[k]; out[k] = a && a.m > 5000 ? { y: a.y / a.m * 90, fc: a.fc / a.m * 90, fd: a.fd / a.m * 90 } : FHE.POS_PRIOR[k]; });
    return out;
  };
  /* Player card probabilities for one match.
   * Each starter's weight = shrunk cards per 90 × matchup factor (fouls drawn by the opponent lined up
   * against them) × expected minutes. Weights are scaled so the team total equals 85% of the team's
   * expected cards from the tested team cards model (the rest typically goes to substitutes), times an
   * optional shrunk referee factor. Not yet validated at player level — paper-track before trusting. */
  FHE.playerCards = function (q) {
    const pri = q.priors || FHE.POS_PRIOR, K = 5;
    const stat = id => q.players[id] || null;
    const rate = (p, k, prior) => { if (!p) return prior; const n90 = (p.minutes || 0) / 90; return ((k === 'y' ? p.yellow + (p.red || 0) : k === 'fc' ? p.foulsCommitted || 0 : p.foulsDrawn || 0) + K * prior) / (n90 + K); };
    const xy = (pl, n) => { const g = String(pl.grid || '').split(':').map(Number); return { row: g[0] || 0, x: g[1] && n ? (g[1] - 0.5) / n : 0.5 }; };
    const prep = xi => { const rows = {}; xi.forEach(p => { const r = String(p.grid || '').split(':')[0]; rows[r] = (rows[r] || 0) + 1; });
      return xi.map(p => { const g = String(p.grid || '').split(':'); const n = rows[g[0]] || 1; const k = posKey(p.pos); const s = stat(p.id);
        return Object.assign({}, p, xy(p, n), { k, s, y90: rate(s, 'y', pri[k].y), fc90: rate(s, 'fc', pri[k].fc), fd90: rate(s, 'fd', pri[k].fd) }); }); };
    const H = prep(q.homeXI || []), A = prep(q.awayXI || []);
    const maxRow = xi => Math.max(1, ...xi.map(p => p.row));
    const opponentOf = (p, opp) => {
      if (p.k === 'G' || !opp.length) return null;
      const oMax = maxRow(opp);
      const pool = p.k === 'D' ? opp.filter(o => o.row >= oMax - 1 && o.k !== 'G') : p.k === 'M' ? opp.filter(o => o.k === 'M' || o.row === oMax - 1) : opp.filter(o => o.k === 'D');
      const tx = 1 - p.x; let best = null, bd = 9; (pool.length ? pool : opp.filter(o => o.k !== 'G')).forEach(o => { const d = Math.abs(o.x - tx); if (d < bd) { bd = d; best = o; } });
      return best;
    };
    const side = (xi, opp, teamLam) => {
      const rows = xi.map(p => { const o = opponentOf(p, opp); const m = o ? Math.min(1.35, Math.max(0.75, Math.sqrt(o.fd90 / pri[o.k].fd))) : 1;
        const mins = p.k === 'G' ? 1 : 80 / 90; return Object.assign(p, { opp: o ? { name: o.name, pos: o.pos, fd90: o.fd90 } : null, matchup: m, w: p.y90 * m * mins }); });
      const W = rows.reduce((s, p) => s + p.w, 0) || 1;
      rows.forEach(p => { p.lambda = teamLam * 0.85 * p.w / W; p.p = 1 - Math.exp(-p.lambda); p.fair = 1 / p.p; });
      return rows.sort((a, b) => b.p - a.p);
    };
    let rf = 1; const r = q.referee;
    if (r && q.useReferee !== false && q.leagueCardMean > 0) rf = Math.min(1.25, Math.max(0.8, (r.cards + 15 * q.leagueCardMean) / ((r.n + 15) * q.leagueCardMean)));
    return { refFactor: rf, home: side(H, A, q.homeTeamLambda * rf), away: side(A, H, q.awayTeamLambda * rf), experimental: true };
  };


  /* ======================= v7.0: simple player card % from season stats ======================= */
  const plain = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  FHE.matchPlayer = function (xiName, stats) {
    const n = plain(xiName); if (!n) return null; const toks = n.split(' '), last = toks[toks.length - 1];
    let best = null, bs = 0;
    stats.forEach(s => { const m = plain(s.name), mt = m.split(' '); let sc = 0;
      if (m === n) sc = 3; else if (mt[mt.length - 1] === last && (toks.length === 1 || mt[0][0] === toks[0][0])) sc = 2.5; else if (mt.includes(last)) sc = 2; else if (m.includes(n) || n.includes(m)) sc = 1.5;
      if (sc > bs || (sc === bs && best && (s.minutes || 0) > (best.minutes || 0))) { bs = sc; best = s; } });
    return bs >= 1.5 ? best : null;
  };
  FHE.CARD_PRIOR = { G: 0.04, D: 0.19, M: 0.21, F: 0.13, U: 0.17 };
  /* Each starter: cards per 90 this season, pulled toward the position average with 5 matches' weight,
   * × expected minutes; scaled so the XI shares 85% of the team's expected cards from the tested team model. */
  FHE.playerCardPct = function (xi, stats, teamLambda) {
    const K = 5;
    const rows = xi.map((name, i) => {
      const s = FHE.matchPlayer(name, stats || []);
      let pos = s && s.pos ? String(s.pos).toUpperCase()[0] : (i === 0 ? 'G' : 'U'); if (!FHE.CARD_PRIOR[pos]) pos = 'U';
      const prior = FHE.CARD_PRIOR[pos], mins = s ? (s.minutes || 0) : 0, cards = s ? (s.yellow || 0) + (s.red || 0) : 0;
      const rate = (cards + K * prior) / (mins / 90 + K);
      return { name, pos, stats: s, minutes: mins, cards, rate, w: rate * (pos === 'G' ? 1 : 80 / 90) };
    });
    const W = rows.reduce((t, r) => t + r.w, 0) || 1;
    rows.forEach(r => { r.lambda = teamLambda * 0.85 * r.w / W; r.p = 1 - Math.exp(-r.lambda); });
    return rows.sort((a, b) => b.p - a.p);
  };


  /* ======================= v7.1: player cards with fouls and matchups ======================= */
  FHE.FOUL_PRIOR = { G: { fc: 0.1, fd: 0.2 }, D: { fc: 1.0, fd: 0.8 }, M: { fc: 1.2, fd: 1.2 }, F: { fc: 1.1, fd: 1.4 }, U: { fc: 1.1, fd: 1.1 } };
  // Split an XI into formation lines. Team sheets list GK first, then each line from right to left.
  FHE.formationLines = function (xi, formation) {
    let nums = String(formation || '').split('-').map(Number).filter(n => n > 0);
    if (!nums.length || nums.reduce((a, b) => a + b, 0) !== xi.length - 1) nums = xi.length === 11 ? [4, 3, 3] : [];
    if (!nums.length) return null;
    const lines = [[xi[0]]]; let i = 1; nums.forEach(n => { lines.push(xi.slice(i, i + n)); i += n; });
    const out = [];
    lines.forEach((ln, L) => ln.forEach((name, j) => out.push({ name, line: L, x: ln.length === 1 ? 0.5 : j / (ln.length - 1),
      role: L === 0 ? 'G' : L === 1 ? 'D' : L === lines.length - 1 ? 'F' : (L === lines.length - 2 && ln.length >= 3 && (j === 0 || j === ln.length - 1)) ? 'W' : 'M', lines: lines.length })));
    return out;
  };
  const per90 = (v, mins, prior, K) => ((v || 0) + K * prior) / ((mins || 0) / 90 + K);
  /* Weight per starter = card rate^0.7 × (fouls committed vs position)^0.3 × (fouls drawn by the opponent
   * lined up against them vs position)^0.5, scaled to 85% of the tested team-cards total.
   * Exponents are a starting point; the last-season test will tune or reject them. */
  FHE.matchupCards = function (q) {
    const K = 5;
    const build = (xi, formation, stats, fouls) => {
      const lines = FHE.formationLines(xi, formation) || xi.map((name, i) => ({ name, line: i === 0 ? 0 : 1, x: 0.5, role: i === 0 ? 'G' : 'U' }));
      return lines.map(p => {
        const s = FHE.matchPlayer(p.name, stats || []), f = FHE.matchPlayer(p.name, fouls || []);
        let pos = s && s.pos ? String(s.pos).toUpperCase()[0] : (p.role === 'W' ? 'M' : p.role); if (!FHE.CARD_PRIOR[pos]) pos = 'U';
        const mins = (s && s.minutes) || (f && f.minutes) || 0;
        const cards = s ? (s.yellow || 0) + (s.red || 0) : f ? (f.yellow || 0) + (f.red || 0) : 0;
        const fcRaw = f && f.fouls_committed != null ? f.fouls_committed : s && s.fouls != null ? s.fouls : null;
        const fdRaw = f && f.fouls_drawn != null ? f.fouls_drawn : null;
        const P = FHE.FOUL_PRIOR[pos] || FHE.FOUL_PRIOR.U;
        return Object.assign(p, { pos, stats: s || f, minutes: mins, cards, hasCards: !!(s || f),
          rate: per90(cards, mins, FHE.CARD_PRIOR[pos] || 0.17, K),
          fc90: fcRaw == null ? null : per90(fcRaw, mins, P.fc, K), fd90: fdRaw == null ? null : per90(fdRaw, mins, P.fd, K) });
      });
    };
    const H = build(q.homeXI, q.homeFormation, q.homeStats, q.homeFouls), A = build(q.awayXI, q.awayFormation, q.awayStats, q.awayFouls);
    const faced = (p, opp) => {
      if (p.role === 'G' || p.role === 'U') return null;
      const maxL = Math.max(...opp.map(o => o.line));
      const pool = p.role === 'D' ? opp.filter(o => o.line >= maxL - 1 && o.line > 0) : (p.role === 'F' || p.role === 'W') ? opp.filter(o => o.line === 1) : opp.filter(o => o.line > 1 && o.line < maxL);
      const target = 1 - p.x; let best = null, bd = 9; (pool.length ? pool : opp.filter(o => o.line > 0)).forEach(o => { const d = Math.abs(o.x - target); if (d < bd) { bd = d; best = o; } });
      return best;
    };
    const side = (xi, opp, lam) => {
      xi.forEach(p => {
        const P = FHE.FOUL_PRIOR[p.pos] || FHE.FOUL_PRIOR.U, o = faced(p, opp);
        const fcRel = p.fc90 == null ? 1 : Math.min(2, Math.max(0.5, p.fc90 / P.fc));
        const oP = o ? FHE.FOUL_PRIOR[o.pos] || FHE.FOUL_PRIOR.U : null;
        const fdRel = o && o.fd90 != null ? Math.min(2, Math.max(0.5, o.fd90 / oP.fd)) : 1;
        p.opp = o ? { name: o.name, fd90: o.fd90 } : null; p.fcRel = fcRel; p.fdRel = fdRel;
        p.w = Math.pow(p.rate, 0.7) * Math.pow(fcRel, 0.3) * Math.pow(fdRel, 0.5) * (p.role === 'G' ? 1 : 80 / 90);
      });
      const W = xi.reduce((t, p) => t + p.w, 0) || 1;
      xi.forEach(p => { p.lambda = lam * 0.85 * p.w / W; p.p = 1 - Math.exp(-p.lambda); });
      return xi.slice().sort((a, b) => b.p - a.p);
    };
    return { home: side(H, A, q.homeLambda), away: side(A, H, q.awayLambda), experimental: true };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FHE; else root.FHE = FHE;
})(typeof window !== 'undefined' ? window : globalThis);
