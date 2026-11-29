/* FirstHalf Edge — simple two-tab app (Goals, Cards). Model code lives in engine.js. */
'use strict';
{
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = x => Math.round(x * 100) + '%';
  const S = { fouls: {}, tab: 'goals', day: null, sort: 'time', open: null, matches: [], fixtures: [], md: {}, lu: {}, squads: {}, updated: null };
  const OPTS = Object.assign({}, FHE.V3_DEFAULTS, { priorStrength: 30, sims: 0 });
  const today = () => FHE.todayISO(), tomorrow = () => new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const nowHM = () => new Date().toTimeString().slice(0, 5);
  const started = f => f.date < today() || (f.date === today() && f.time && f.time <= nowHM());

  async function get(path, type) { const r = await fetch(path + (path.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error(path + ' ' + r.status); return type === 'text' ? r.text() : r.json(); }
  async function load() {
    if (location.protocol === 'file:') { $('main').innerHTML = '<div class="empty">Open the app from its web address: dancoach.github.io/Football</div>'; return; }
    try {
      const man = await get('data/manifest.json');
      const all = [], fx = [];
      await Promise.all(man.files.filter(f => f.path).map(async f => { try { const p = FHE.parseCSV(await get('data/' + f.path, 'text')); const r = FHE.importRows(p, FHE.autoMap(p.headers)); all.push(...r.matches); fx.push(...r.fixtures); } catch (e) { } }));
      S.matches = FHE.mergeById([], all).merged;
      const played = new Set(S.matches.map(m => m.id));
      S.fixtures = FHE.mergeById([], fx).merged.filter(f => !played.has(f.id) && ['E0', 'SP1', 'D1', 'I1', 'F1'].includes(f.div));
      S.updated = man.updated;
    } catch (e) { $('main').innerHTML = '<div class="empty">Could not load data. Pull down to refresh, or try again shortly.</div>'; return; }
    const opt = async p => { try { return await get(p); } catch (e) { return null; } };
    const [md, lu, sq, fo, model] = await Promise.all([opt('data/matchday.json'), opt('data/lineups_web.json'), opt('data/squad_stats.json'), opt('data/squad_fouls.json'), opt('data/model.json')]);
    S.model = model; S.idx = FHE.buildIndex(S.matches); S.cache = {};
    const ex = await opt('data/squad_stats_extra.json');
    S.md = (md && md.fixtures) || {}; S.lu = lu || {}; S.squads = Object.assign({}, (sq && sq.teams) || {}); S.fouls = (fo && fo.teams) || {};
    if (ex && ex.teams) Object.entries(ex.teams).forEach(([t, v]) => { const cur = S.squads[t]; const hasFd = p => (p.players || []).some(x => x.fouls_drawn != null); if (!cur || !hasFd(cur) || (v.updated || '') > (cur.updated || '')) S.squads[t] = v; });
    $('upd').textContent = 'Data ' + new Date(S.updated).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    if (!S.day) S.day = S.fixtures.some(f => f.date === today() && !started(f)) ? today() : tomorrow();
    render();
  }

  function dayGames() { return S.fixtures.filter(f => f.date === S.day).sort((a, b) => (a.time || '') < (b.time || '') ? -1 : 1); }
  function dayBar(extra) {
    const t = S.fixtures.filter(f => f.date === today()).length, m = S.fixtures.filter(f => f.date === tomorrow()).length;
    return `<div class="bar"><div class="chips"><button class="${S.day === today() ? 'on' : ''}" onclick="FH.day('${today()}')">Today (${t})</button><button class="${S.day === tomorrow() ? 'on' : ''}" onclick="FH.day('${tomorrow()}')">Tomorrow (${m})</button></div>${extra || ''}</div>`;
  }
  const league = d => FHE.DIV_NAMES[d] || d;

  function goals() {
    let rows = dayGames().map(f => ({ f, e: goalEst(f) }));
    if (S.sort === 'p') rows.sort((a, b) => (b.e.ok ? b.e.p : -1) - (a.e.ok ? a.e.p : -1));
    const sortBtn = `<button class="sort" onclick="FH.sort()">Sort: ${S.sort === 'p' ? 'highest %' : 'kick-off'}</button>`;
    return dayBar(sortBtn) + (rows.length ? `<div class="list">${rows.map(({ f, e }) => `<div class="game ${started(f) ? 'started' : ''}">
      <div class="ko">${esc(f.time || '')}<small>${started(f) ? 'Started' : ''}</small></div>
      <div><div class="teams">${esc(f.home)} v ${esc(f.away)}</div><div class="meta">${esc(league(f.div))}${e.ok && e.tier !== 'adequate' ? ' <span class="tag a">small sample</span>' : ''}</div>${e.ok ? `<div class="meter"><span style="width:${(e.p * 100).toFixed(0)}%"></span></div>` : ''}</div>
      <div class="pct">${e.ok ? `<b>${pct(e.p)}</b><small>fair ${e.fair.toFixed(2)}</small>` : '<small>no estimate</small>'}</div>${e.parts ? `<details class="why"><summary>What moved this number</summary>${whyHTML(e.parts, 'goals')}</details>` : ''}</div>`).join('')}</div>` : '<div class="empty">No top-5 league games on this day.</div>')
      + `<p class="note">Chance of at least one goal in the first half. Uses every factor available — bookmaker goal and match odds, each team’s first-half record home and away, shots, shots on target, corners, recent form, rest days, league position, early season, head-to-head and league — with weights fitted on ${S.model ? S.model.trainedOn.goals.toLocaleString() : 'past'} real matches, using only matches before each kick-off. Fair odds = 1 ÷ chance. Experimental: on held-out matches it beat the league average by ${S.model ? (100 * (1 - S.model.validation.goals.full.brier / S.model.validation.goals.leagueRate.brier)).toFixed(1) : '?'}% but is not yet proven against first-half prices.</p>`;
  }

  function teamSheet(f) {
    const L = S.lu[f.id], M = S.md[f.id];
    const confirmed = L && (L.status === 'confirmed' || L.status === 'single-source') && L.home && L.home.xi && L.home.xi.length && L.away && L.away.xi && L.away.xi.length;
    if (confirmed) return { kind: 'confirmed', home: L.home.xi, away: L.away.xi, hf: L.home.formation, af: L.away.formation, src: L.sources || [] };
    if (M && M.home && M.home.xi && M.home.xi.length && M.away && M.away.xi && M.away.xi.length) return { kind: 'expected', home: M.home.xi, away: M.away.xi, hf: M.home.formation, af: M.away.formation, src: M.sources || [] };
    return { kind: 'none' };
  }
  const teamCards = f => {
    const k = 'c|' + f.id; if (S.cache[k]) return S.cache[k];
    const c = FHE.cardsMarket(S.matches, { home: f.home, away: f.away, div: f.div, kickoff: `${f.date}T${f.time || '15:00'}` });
    if (c.ok && S.model && S.model.cards) {
      const ref = (S.md[f.id] || {}).referee, rs = ref && ref.cardsPerGame ? { games: +ref.games || 5, cardsPerGame: +ref.cardsPerGame } : null;
      const x = FHE.cardFeatures(S.idx, f, c, rs);
      if (x) { const pr = FHE.glmPredict(S.model.cards, x), share = c.lambdaHome / c.lambda;
        Object.assign(c, { lambda: pr.value, lambdaHome: pr.value * share, lambdaAway: pr.value * (1 - share), parts: pr.parts, full: true }); }
    }
    return (S.cache[k] = c);
  };
  function goalEst(f) {
    const k = 'g|' + f.id; if (S.cache[k]) return S.cache[k];
    const q = { home: f.home, away: f.away, kickoff: `${f.date}T${f.time || '15:00'}`, div: f.div, o25: f.o25, u25: f.u25, options: OPTS };
    let e = FHE.marketEstimate(S.matches, q);
    if (e.ok && S.model && S.model.goals) { const x = FHE.goalFeatures(S.idx, f, e.team); if (x) { const pr = FHE.glmPredict(S.model.goals, x); e = Object.assign({}, e, { p: pr.value, fair: 1 / pr.value, parts: pr.parts, full: true }); } }
    return (S.cache[k] = e);
  }
  function whyHTML(parts, kind) {
    const lgNames = ['SP1', 'D1', 'I1', 'F1'], lgEff = parts.filter(p => lgNames.includes(p.name)).reduce((t, p) => t + p.effect, 0);
    parts = parts.filter(p => !lgNames.includes(p.name)).concat([{ name: '__league', effect: lgEff }]);
    const L = Object.assign({ __league: 'League' }, FHE.FEATURE_LABELS[kind]), top = parts.slice().sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect)).filter(p => Math.abs(p.effect) >= 0.01).slice(0, 6);
    if (!top.length) return '<div class="s">Close to average on every factor.</div>';
    return top.map(p => `<div class="why-row"><span>${esc(L[p.name] || p.name)}</span><b class="${p.effect > 0 ? 'up' : 'down'}">${p.effect > 0 ? '▲ raises' : '▼ lowers'}</b></div>`).join('');
  }
  const sheetTag = k => k === 'confirmed' ? '<span class="tag g">Confirmed XI</span>' : k === 'expected' ? '<span class="tag">Expected XI</span>' : '<span class="tag a">Team sheet pending</span>';

  function cardsList() {
    const rows = dayGames();
    return dayBar() + (rows.length ? `<div class="list">${rows.map(f => { const c = teamCards(f), ts = teamSheet(f), ref = (S.md[f.id] || {}).referee;
      return `<button class="game ${started(f) ? 'started' : ''}" data-id="${esc(f.id)}" onclick="FH.open(this.dataset.id)">
      <div class="ko">${esc(f.time || '')}<small>${started(f) ? 'Started' : ''}</small></div>
      <div><div class="teams">${esc(f.home)} v ${esc(f.away)}</div><div class="meta">${esc(league(f.div))} ${sheetTag(ts.kind)}${ref && ref.name ? ` · Ref ${esc(ref.name)}` : ''}</div></div>
      <div class="pct">${c.ok ? `<b>${c.lambda.toFixed(1)}</b><small>cards expected</small>` : '<small>—</small>'}</div></button>`; }).join('')}</div>` : '<div class="empty">No top-5 league games on this day.</div>')
      + '<p class="note">Tap a game to see every player’s chance of a card.</p>';
  }

  function absentHTML(M) {
    const a = t => (M && M[t] && M[t].absent) || [];
    const fmt = arr => arr.map(x => `${esc(x.name)}${x.status === 'doubt' ? ' (doubt)' : ''}`).join(', ');
    return a('home').length || a('away').length ? `<br><b>Out/doubtful</b> — home: ${fmt(a('home')) || 'none reported'} · away: ${fmt(a('away')) || 'none reported'}` : '';
  }
  function cardsDetail(f) {
    const c = teamCards(f), ts = teamSheet(f), M = S.md[f.id] || {}, ref = M.referee;
    const sq = t => (S.squads[t] || {}).players || [], fo = t => (S.fouls[t] || {}).players || [];
    const mc = c.ok && ts.home && ts.away ? FHE.matchupCards({ homeXI: ts.home, homeFormation: ts.hf, homeStats: sq(f.home), homeFouls: fo(f.home), awayXI: ts.away, awayFormation: ts.af, awayStats: sq(f.away), awayFouls: fo(f.away), homeLambda: c.lambdaHome, awayLambda: c.lambdaAway }) : null;
    const side = (team, rows, lam) => {
      if (!rows) return `<div class="team"><h3>${esc(team)}</h3><div class="empty" style="padding:18px">Team sheet not available yet</div></div>`;
      const have = sq(team).length || fo(team).length;
      return `<div class="team"><h3>${esc(team)}</h3><div class="meta">${lam.toFixed(2)} cards expected${have ? '' : ' · <span class="tag a">player stats pending</span>'}</div>${rows.map(r => {
        const bits = [];
        if (r.hasCards) bits.push(`${r.cards} card${r.cards === 1 ? '' : 's'} in ${r.minutes} mins`);
        if (r.fc90 != null) bits.push(`commits ${r.fc90.toFixed(1)} fouls/90${r.fcRel >= 1.2 ? ' ⚠' : ''}`);
        if (r.opp) bits.push(`vs ${esc(r.opp.name)}${r.opp.fd90 != null ? ` (draws ${r.opp.fd90.toFixed(1)}/90${r.fdRel >= 1.2 ? ' ⚠' : ''})` : ''}`);
        return `<div class="pl"><div><div class="n">${esc(r.name)}</div><div class="s">${bits.join(' · ') || 'position average'}</div><div class="meter"><span style="width:${Math.min(100, r.p * 250).toFixed(0)}%"></span></div></div><div class="p">${pct(r.p)}</div></div>`; }).join('')}</div>`;
    };
    return `<button class="back" onclick="FH.open(null)">← All games</button><div class="detail">
      <h2>${esc(f.home)} v ${esc(f.away)}</h2><div class="meta">${esc(f.time || '')} · ${esc(league(f.div))} ${sheetTag(ts.kind)}</div>
      <div class="meta">Referee: ${ref && ref.name ? `<b>${esc(ref.name)}</b>${ref.cardsPerGame ? ` · ${(+ref.cardsPerGame).toFixed(1)} cards/game this season` : ''}` : 'not announced yet'}${c.ok ? ` · Match total ${c.lambda.toFixed(1)} cards expected · over 3.5: ${pct(FHE.nbOver(c.lambda, (S.model && S.model.cards.phi) || 1.1, 3.5))} · over 4.5: ${pct(FHE.nbOver(c.lambda, (S.model && S.model.cards.phi) || 1.1, 4.5))}` : ''}</div>
      ${c.parts ? `<details class="why" open><summary>What moved the match total</summary>${whyHTML(c.parts, 'cards')}</details>` : ''}
      ${ts.kind === 'none' ? `<div class="warn">No predicted XI found for this game yet — the confirmed XI appears about 25–55 minutes before kick-off.${absentHTML(M)}</div>` : (absentHTML(M) ? `<div class="note">${absentHTML(M)}</div>` : '')}
      ${c.ok ? `<div class="cols">${side(f.home, mc && mc.home, c.lambdaHome)}${side(f.away, mc && mc.away, c.lambdaAway)}</div>` : `<div class="warn">${esc(c.reason || 'Not enough card history for these teams.')}</div>`}
      ${ts.src && ts.src.length ? `<p class="note">Team sheet sources: ${ts.src.map(esc).join(', ')}</p>` : ''}
      <p class="note">Chance of at least one card (yellow or red) for each starter. Combines the player’s cards per 90 this season, how often they commit fouls, and how often the opponent lined up against them draws fouls (⚠ = well above average), sharing the team’s expected cards from the tested team model. Matchups come from the formation order on the team sheet. Player-level accuracy is not yet proven — a test on last season is running.</p></div>`;
  }

  function render() {
    $('tGoals').classList.toggle('on', S.tab === 'goals'); $('tCards').classList.toggle('on', S.tab === 'cards');
    if (S.tab === 'goals') $('main').innerHTML = goals();
    else { const f = S.open && S.fixtures.find(x => x.id === S.open); $('main').innerHTML = f ? cardsDetail(f) : cardsList(); }
  }
  window.FH = {
    day: d => { S.day = d; S.open = null; render(); },
    sort: () => { S.sort = S.sort === 'p' ? 'time' : 'p'; render(); },
    open: id => { S.open = id; render(); window.scrollTo(0, 0); }
  };
  window.setTab = t => { S.tab = t; S.open = null; render(); window.scrollTo(0, 0); };
  load();
  setInterval(load, 10 * 60 * 1000);                       // pick up lineups and data refreshes
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
}
