#!/usr/bin/env python3
"""FirstHalf Edge v4 — daily data refresh.

Downloads Football-Data.co.uk results for the top 5 leagues (current season + previous
seasons) and the upcoming fixtures file, then writes them into data/ with a manifest the
app reads on start-up. Runs on GitHub Actions every morning (see .github/workflows).

Standard library only. Set FHE_BASE_URL to point at a mirror/mock for testing.
"""
import csv, datetime as dt, io, json, os, sys, urllib.request

BASE = os.environ.get("FHE_BASE_URL", "https://www.football-data.co.uk").rstrip("/")
LEAGUES = {"E0": "Premier League", "SP1": "La Liga", "D1": "Bundesliga", "I1": "Serie A", "F1": "Ligue 1"}
SEASONS_BACK = int(os.environ.get("FHE_SEASONS_BACK", "2"))  # previous seasons to keep
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
UA = {"User-Agent": "FirstHalfEdge-data-refresh/4.0 (personal research app)"}


def season_codes(today):
    """Football-Data season folders: 2026/27 -> '2627'. Seasons switch in July."""
    start = today.year if today.month >= 7 else today.year - 1
    return [f"{(y % 100):02d}{((y + 1) % 100):02d}" for y in range(start, start - SEASONS_BACK - 1, -1)]


def fetch(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        raw = r.read()
    for enc in ("utf-8-sig", "latin-1"):  # older Football-Data files are latin-1
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    raise ValueError("undecodable file")


def rows_of(text):
    rows = [r for r in csv.reader(io.StringIO(text)) if any(c.strip() for c in r)]
    return (rows[0] if rows else []), rows[1:]


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(text)


def main():
    today = dt.date.today()
    seasons = season_codes(today)
    manifest = {"app": "FirstHalf Edge", "version": "4.0", "updated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                "source": BASE, "leagues": LEAGUES, "seasons": seasons, "files": [], "errors": []}
    ok = 0
    for season in seasons:
        for div in LEAGUES:
            rel = f"results/{div}_{season}.csv"
            path = os.path.join(ROOT, rel)
            try:
                text = fetch(f"{BASE}/mmz4281/{season}/{div}.csv")
                header, rows = rows_of(text)
                need = {"Date", "HomeTeam", "AwayTeam", "HTHG", "HTAG"}
                if not need.issubset(set(h.strip() for h in header)):
                    raise ValueError(f"missing columns {sorted(need - set(header))}")
                write(path, text)
                manifest["files"].append({"path": rel, "div": div, "season": season, "kind": "results", "rows": len(rows)})
                ok += 1
            except Exception as e:  # keep yesterday's copy if today's download fails
                msg = f"{div} {season}: {e}"
                manifest["errors"].append(msg)
                print("WARN", msg, file=sys.stderr)
                if os.path.exists(path):
                    _, rows = rows_of(open(path, encoding="utf-8").read())
                    manifest["files"].append({"path": rel, "div": div, "season": season, "kind": "results", "rows": len(rows), "stale": True})
    # Upcoming fixtures (all leagues in one file) -> keep only the top 5
    try:
        header, rows = rows_of(fetch(f"{BASE}/fixtures.csv"))
        hdr = [h.strip() for h in header]
        di = hdr.index("Div")
        keep = [r for r in rows if len(r) > di and r[di].strip() in LEAGUES]
        out = io.StringIO(); w = csv.writer(out, lineterminator="\n"); w.writerow(hdr); w.writerows(keep)
        write(os.path.join(ROOT, "fixtures.csv"), out.getvalue())
        manifest["files"].append({"path": "fixtures.csv", "kind": "fixtures", "rows": len(keep)})
        ok += 1
    except Exception as e:
        manifest["errors"].append(f"fixtures: {e}")
        print("WARN fixtures:", e, file=sys.stderr)
        if os.path.exists(os.path.join(ROOT, "fixtures.csv")):
            manifest["files"].append({"path": "fixtures.csv", "kind": "fixtures", "rows": None, "stale": True})
    write(os.path.join(ROOT, "manifest.json"), json.dumps(manifest, indent=2))
    print(f"downloaded {ok} files, {len(manifest['errors'])} errors")
    if ok == 0:
        sys.exit(1)  # make the GitHub run show as failed so you notice


if __name__ == "__main__":
    main()
