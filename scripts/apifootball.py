#!/usr/bin/env python3
"""FirstHalf Edge v6 — API-Football collector (lineups, injuries, referees, player card stats).

Modes:
  probe    check the key: plan, quota, and whether the current season is accessible
  daily    today+tomorrow fixtures, injuries, referee table, previous lineups (expected XI),
           player season stats for teams playing (cached, refreshed weekly)
  lineups  confirmed lineups for fixtures kicking off within the next 75 minutes

Key comes from env APIFOOTBALL_KEY (a GitHub secret). Without it the script exits quietly.
Writes only to data/api/. Never prints the key. Standard library only.
"""
import datetime as dt, glob, json, os, sys, time, urllib.error, urllib.parse, urllib.request

KEY = os.environ.get("APIFOOTBALL_KEY", "").strip()
BASE = os.environ.get("APIFOOTBALL_BASE", "https://v3.football.api-sports.io").rstrip("/")
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "api")
LEAGUES = {"E0": 39, "SP1": 140, "D1": 78, "I1": 135, "F1": 61}
RESERVE_DAILY = int(os.environ.get("FHE_API_RESERVE", "35"))  # calls kept back for lineup checks
PLAYER_MAX_AGE_DAYS = 7
state = {"calls": 0, "remaining": None, "errors": []}


def season_for(d):
    return d.year if d.month >= 7 else d.year - 1


def load(name, default):
    p = os.path.join(ROOT, name)
    try:
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def save(name, obj):
    p = os.path.join(ROOT, name)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def api(path, **params):
    if state["remaining"] is not None and state["remaining"] <= 1:
        raise RuntimeError("daily quota exhausted")
    url = f"{BASE}/{path}?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"x-apisports-key": KEY})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                body = json.loads(r.read().decode("utf-8"))
                rem = r.headers.get("x-ratelimit-requests-remaining")
            break
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 2:
                time.sleep(65)  # per-minute limit: wait for the next minute
                continue
            raise
    state["calls"] += 1
    if rem is not None:
        try:
            state["remaining"] = int(rem)
        except ValueError:
            pass
    errs = body.get("errors")
    if errs and (isinstance(errs, dict) and errs or isinstance(errs, list) and errs):
        raise RuntimeError(f"{path}: {errs}")
    time.sleep(float(os.environ.get("FHE_API_GAP", "6.5")))  # free plan allows about 10 requests a minute
    return body


def budget_ok(reserve):
    return state["remaining"] is None or state["remaining"] > reserve


def slim_fixture(x, div):
    f, t = x["fixture"], x["teams"]
    return {"id": f["id"], "div": div, "kickoff": f["date"], "referee": f.get("referee"), "status": f["status"]["short"],
            "home": {"id": t["home"]["id"], "name": t["home"]["name"]}, "away": {"id": t["away"]["id"], "name": t["away"]["name"]}}


def slim_lineup(lu):
    def pl(p):
        p = p["player"]
        return {"id": p["id"], "name": p["name"], "pos": p.get("pos"), "grid": p.get("grid"), "number": p.get("number")}
    return {"teamId": lu["team"]["id"], "formation": lu.get("formation"), "coach": (lu.get("coach") or {}).get("name"),
            "startXI": [pl(p) for p in lu.get("startXI", [])], "subs": [pl(p) for p in lu.get("substitutes", [])]}


def fetch_full(ids):
    """GET /fixtures?ids=a-b-c (max 20) — includes lineups, events and player stats in one call."""
    out = {}
    for i in range(0, len(ids), 20):
        chunk = ids[i:i + 20]
        if not budget_ok(1):
            break
        for x in api("fixtures", ids="-".join(str(c) for c in chunk))["response"]:
            out[x["fixture"]["id"]] = x
    return out


def probe():
    st = api("status")["response"]
    sub = st.get("subscription", {}) if isinstance(st, dict) else {}
    req = st.get("requests", {}) if isinstance(st, dict) else {}
    today = dt.date.today()
    season = season_for(today)
    result = {"checked": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "plan": sub.get("plan"), "active": sub.get("active"),
              "requestsToday": req.get("current"), "limitDay": req.get("limit_day"), "season": season}
    try:
        r = api("fixtures", league=39, season=season, date=today.isoformat())
        result["currentSeasonAccess"] = True
        result["premierLeagueFixturesToday"] = len(r["response"])
    except Exception as e:
        result["currentSeasonAccess"] = False
        result["seasonError"] = str(e)[:300]
    save("probe.json", result)
    print(json.dumps(result, indent=2))


def daily():
    pr = load("probe.json", {})
    if pr.get("currentSeasonAccess") is False and os.environ.get("FHE_FORCE") != "1":
        state["errors"].append("skipped: this API plan has no access to the current season (see probe.json)")
        return
    today = dt.date.today()
    season = season_for(today)
    tomorrow = today + dt.timedelta(days=1)
    fixtures = []
    for div, lid in LEAGUES.items():
        try:
            r = api("fixtures", league=lid, season=season, **{"from": today.isoformat(), "to": tomorrow.isoformat()}, timezone="Europe/London")
            fixtures += [slim_fixture(x, div) for x in r["response"]]
        except Exception as e:
            state["errors"].append(f"fixtures {div}: {e}")
    save("fixtures.json", {"updated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "season": season, "fixtures": fixtures})

    # Injuries / suspensions reported for today's and tomorrow's fixtures
    inj = {}
    for div, lid in LEAGUES.items():
        for d in (today, tomorrow):
            if not budget_ok(RESERVE_DAILY):
                break
            try:
                for x in api("injuries", league=lid, season=season, date=d.isoformat())["response"]:
                    inj.setdefault(str(x["fixture"]["id"]), []).append({"playerId": x["player"]["id"], "name": x["player"]["name"], "teamId": x["team"]["id"],
                                                                         "type": x["player"].get("type"), "reason": x["player"].get("reason")})
            except Exception as e:
                state["errors"].append(f"injuries {div} {d}: {e}")
    save("injuries.json", inj)

    # Season fixture lists (referee per match + each team's previous fixture). Refreshed on Mondays or if missing.
    seasonfx = load("season_fixtures.json", {})
    if today.weekday() == 0 or not seasonfx:
        for div, lid in LEAGUES.items():
            if not budget_ok(RESERVE_DAILY):
                break
            try:
                seasonfx[div] = [slim_fixture(x, div) for x in api("fixtures", league=lid, season=season)["response"]]
            except Exception as e:
                state["errors"].append(f"season fixtures {div}: {e}")
        save("season_fixtures.json", seasonfx)

    # Expected XI = each team's most recent starting XI (previous finished league fixture)
    prev_ids, team_prev = [], {}
    allfx = [f for lst in seasonfx.values() for f in lst]
    for fx in fixtures:
        for side in ("home", "away"):
            tid = fx[side]["id"]
            done = [f for f in allfx if f["status"] in ("FT", "AET", "PEN") and f["kickoff"] < fx["kickoff"] and tid in (f["home"]["id"], f["away"]["id"])]
            if done:
                last = max(done, key=lambda f: f["kickoff"])
                team_prev[str(tid)] = last["id"]
                prev_ids.append(last["id"])
    prevl = load("previous_lineups.json", {})
    need = sorted({i for i in prev_ids if str(i) not in prevl})
    if need and budget_ok(RESERVE_DAILY):
        try:
            for fid, x in fetch_full(need).items():
                prevl[str(fid)] = {"kickoff": x["fixture"]["date"], "lineups": [slim_lineup(l) for l in x.get("lineups", [])]}
        except Exception as e:
            state["errors"].append(f"previous lineups: {e}")
    save("previous_lineups.json", prevl)
    save("team_previous_fixture.json", team_prev)

    # Player season stats (cards, fouls committed/drawn, minutes) for teams playing — cached weekly
    os.makedirs(os.path.join(ROOT, "players"), exist_ok=True)
    teams = sorted({fx[s]["id"] for fx in fixtures for s in ("home", "away")})
    for tid in teams:
        path = f"players/{tid}.json"
        cached = load(path, None)
        if cached and (dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(cached["updated"])).days < PLAYER_MAX_AGE_DAYS:
            continue
        if not budget_ok(RESERVE_DAILY):
            state["errors"].append("player stats: stopped to keep quota for lineups")
            break
        players, page, total = [], 1, 1
        try:
            while page <= total and budget_ok(RESERVE_DAILY):
                r = api("players", team=tid, season=season, page=page)
                total = r.get("paging", {}).get("total", 1)
                for x in r["response"]:
                    p = x["player"]
                    st = [s for s in x.get("statistics", []) if s.get("league", {}).get("id") in LEAGUES.values()] or x.get("statistics", [])[:1]
                    agg = {"minutes": 0, "apps": 0, "starts": 0, "yellow": 0, "red": 0, "foulsCommitted": 0, "foulsDrawn": 0, "position": None}
                    for s in st:
                        g, c, fo = s.get("games", {}), s.get("cards", {}), s.get("fouls", {})
                        agg["minutes"] += g.get("minutes") or 0
                        agg["apps"] += g.get("appearences") or 0
                        agg["starts"] += g.get("lineups") or 0
                        agg["yellow"] += (c.get("yellow") or 0)
                        agg["red"] += (c.get("red") or 0) + (c.get("yellowred") or 0)
                        agg["foulsCommitted"] += fo.get("committed") or 0
                        agg["foulsDrawn"] += fo.get("drawn") or 0
                        agg["position"] = agg["position"] or g.get("position")
                    players.append({"id": p["id"], "name": p["name"], **agg})
                page += 1
            save(path, {"updated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "teamId": tid, "season": season, "players": players})
        except Exception as e:
            state["errors"].append(f"players team {tid}: {e}")


def lineups():
    if load("probe.json", {}).get("currentSeasonAccess") is False:
        print("current season not available on this plan — skipping (0 API calls)")
        return
    data = load("fixtures.json", {"fixtures": []})
    now = dt.datetime.now(dt.timezone.utc)
    got = load("lineups.json", {})
    due = []
    for fx in data.get("fixtures", []):
        ko = dt.datetime.fromisoformat(fx["kickoff"])
        mins = (ko - now).total_seconds() / 60
        have = got.get(str(fx["id"]), {})
        if -20 <= mins <= 75 and len(have.get("lineups", [])) < 2:
            due.append(fx["id"])
    if not due:
        print("no fixtures need lineups right now (0 API calls)")
        return
    for fid, x in fetch_full(due).items():
        lus = [slim_lineup(l) for l in x.get("lineups", [])]
        got[str(fid)] = {"fetched": now.isoformat(timespec="seconds"), "referee": x["fixture"].get("referee"), "lineups": lus}
    save("lineups.json", got)


def history():
    """Collect a past season (free plan: 2022-2024, one fixture per request) for the player-cards backtest.
    Stage 1: /fixtures/players (minutes, cards, fouls per player). Stage 2: /fixtures/lineups (grid positions).
    Resumable; runs nightly within the free quota until complete."""
    season = int(os.environ.get("FHE_HIST_SEASON", "2024"))
    divs = os.environ.get("FHE_HIST_LEAGUES", "E0").split(",")
    idx = load(f"hist/{season}/index.json", {})
    for div in divs:
        if div not in idx and budget_ok(2):
            try:
                r = api("fixtures", league=LEAGUES[div], season=season)
                idx[div] = [{"id": x["fixture"]["id"], "date": x["fixture"]["date"][:10], "referee": x["fixture"].get("referee"),
                             "home": x["teams"]["home"]["name"], "away": x["teams"]["away"]["name"], "homeId": x["teams"]["home"]["id"]}
                            for x in r["response"] if x["fixture"]["status"]["short"] in ("FT", "AET", "PEN")]
                idx[div].sort(key=lambda f: f["date"])
                save(f"hist/{season}/index.json", idx)
            except Exception as e:
                state["errors"].append(f"history index {div}: {e}")
    for div in divs:
        fx = idx.get(div, [])
        pl = load(f"hist/{season}/{div}_players.json", {})
        lu = load(f"hist/{season}/{div}_lineups.json", {})
        stop = False
        for stage, store, endpoint in (("players", pl, "fixtures/players"), ("lineups", lu, "fixtures/lineups")):
            for f in fx:
                if str(f["id"]) in store:
                    continue
                if not budget_ok(2):
                    stop = True
                    break
                try:
                    resp = api(endpoint, fixture=f["id"])["response"]
                except Exception as e:
                    state["errors"].append(f"history {div} {stage} {f['id']}: {e}")
                    stop = True
                    break
                if stage == "players":
                    teams = []
                    for t in resp:
                        rows = []
                        for p in t.get("players", []):
                            st = (p.get("statistics") or [{}])[0]
                            g, c, fo = st.get("games", {}), st.get("cards", {}), st.get("fouls", {})
                            if not g.get("minutes"):
                                continue
                            rows.append([p["player"]["id"], p["player"]["name"], g.get("position"), g.get("minutes"), 0 if g.get("substitute") else 1,
                                         c.get("yellow") or 0, c.get("red") or 0, fo.get("committed") or 0, fo.get("drawn") or 0])
                        teams.append({"teamId": t["team"]["id"], "name": t["team"]["name"], "players": rows})
                    store[str(f["id"])] = teams
                else:
                    store[str(f["id"])] = [{"teamId": l["team"]["id"], "formation": l.get("formation"),
                                            "xi": [[p["player"]["id"], p["player"].get("pos"), p["player"].get("grid")] for p in l.get("startXI", [])]} for l in resp]
            save(f"hist/{season}/{div}_{stage}.json", store)
            if stop:
                break
        if stop:
            break
    prog = {d: {"fixtures": len(idx.get(d, [])), "players": len(load(f"hist/{season}/{d}_players.json", {})), "lineups": len(load(f"hist/{season}/{d}_lineups.json", {}))} for d in divs}
    save(f"hist/{season}/progress.json", prog)
    print("history progress:", prog)


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "daily"
    if not KEY:
        print("APIFOOTBALL_KEY not set — skipping API-Football step")
        return
    try:
        {"probe": probe, "daily": daily, "lineups": lineups, "history": history}[mode]()
    except Exception as e:
        state["errors"].append(f"{mode}: {e}")
    meta = load("meta.json", {})
    meta[mode] = {"ran": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "calls": state["calls"], "remaining": state["remaining"], "errors": state["errors"][:20]}
    save("meta.json", meta)
    print(f"{mode}: {state['calls']} calls, remaining {state['remaining']}, errors {len(state['errors'])}")
    for e in state["errors"][:10]:
        print("  -", e[:200])


if __name__ == "__main__":
    main()
