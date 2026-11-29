# FirstHalf Edge — v5.0 (value signals, automatic daily data, iPad-ready)

> ⚠ **Experimental and uncalibrated model.** This is for education and research. It is not betting advice.

## v5.1 — match cards signals and after-lineup odds
- Daily Scanner market selector: 1st-half goals over 0.5, or total match cards over 2.5 / 3.5 / 4.5 / 5.5.
- Cards model: team venue card rates × cards drawn by the opponent, shrunk toward league means; negative-binomial spread. Referee left out because it made forecasts worse in testing. Walk-forward on 2,300 real matches: +2.9% (over 3.5) and +2.1% (over 4.5) Brier skill vs league average.
- "Update after lineups": type the current over/under 2.5 prices so the goals estimate reflects confirmed teams.
- Pending paper bets settle automatically when the morning data refresh brings in results.

## v5.0 — market-informed model and value signals
- Model: first-half expected goals = 0.75 × market (average over/under 2.5 price, converted to a first-half figure using the league's first-half share) + 0.25 × team first-half model (blended on log scale). P(no 1H goal) is recalibrated on the league's previous 380 matches. Everything uses only data from before kick-off.
- Real-data walk-forward test (1,088 held-out matches, Feb–Nov 2026): Brier 0.2071 vs 0.2104 for the league average (+1.6%), calibrated within about 2 points.
- Daily Scanner: fair odds per game, a box for the bookmaker's first-half over 0.5 price, value % and a **VALUE** signal (≥ 5% value, adequate sample, market odds present). "Log paper bet" records it in Performance, which shows a separate signal P/L and ROI.
- Still experimental: there is no record yet of beating real first-half prices. Paper-trade a few hundred signals first.

v4 kept everything from v3.0 and added two things:
- **Automatic data.** Every morning a free GitHub job downloads Football-Data.co.uk results (current season + 2 previous) and the upcoming fixtures for the **Premier League, La Liga, Bundesliga, Serie A and Ligue 1**. The app loads them by itself, and the Daily Scanner shows **today's and tomorrow's games already scored**. You don't import anything.
- **iPad layout.** It's tuned for iPad portrait and landscape (including mini and Pro), with 44 px touch targets, no zooming into form fields, and a scrollable tab bar. You can **Add to Home Screen** to open it full-screen with its own icon.

## One-time setup (about 10 minutes, free)
1. Create a free account at **github.com** if you don't have one.
2. Click **New repository**, name it `firsthalf-edge`, and choose **Public**. Free GitHub Pages needs a public repo; the data is public football results.
3. Upload every file and folder from this zip, including the hidden `.github` folder. On the repo page choose **Add file → Upload files**, drag the contents in, and click **Commit**. (If the `.github` folder doesn't upload from an iPad, create the file `.github/workflows/update-data.yml` with **Add file → Create new file** and paste its contents.)
4. Go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
5. Go to **Actions → "Daily data refresh and publish" → Run workflow**. The first run takes about 1–2 minutes.
6. Open **https://YOUR-USERNAME.github.io/firsthalf-edge/** on your iPad. In Safari, tap **Share → Add to Home Screen**.

After that it runs by itself every day at 05:17 UTC (05:17 in winter, 06:17 in summer). The badge at the top shows when the data was last refreshed. It turns amber if the data is more than 36 hours old.

## How it works
| Part | File |
|---|---|
| Daily download job (GitHub Actions) | `.github/workflows/update-data.yml` |
| Downloader (Python, standard library) | `scripts/update_data.py` → writes `data/results/*.csv`, `data/fixtures.csv`, `data/manifest.json` |
| App start-up | Reads `data/manifest.json`. When it changes, it reloads the CSVs and replaces previously auto-loaded rows. CSVs you imported by hand are kept. |
| Leakage guard | Unchanged. Every estimate uses only matches dated before its kick-off. |

If one league's download fails, the job keeps yesterday's copy and lists a warning in **Data & Imports → Automatic daily data**.

To change the leagues or the number of past seasons, edit `LEAGUES` / `FHE_SEASONS_BACK` in `scripts/update_data.py`. The codes follow Football-Data: E1 = Championship, SC0 = Scottish Premiership, N1 = Eredivisie, and so on.

## Team news
Team news (injuries, suspensions, manager situations, disputes reported in the press) comes from the separate **daily brief**. Use the "Team-news brief ↗" button on the Daily Scanner. It isn't fed into the numbers.

## Tests
```
node tests/test_engine.js ./engine.js ./sample-data
```
- 34 model tests pass.
- 47 browser checks pass with no JS errors.
- The refresh script was tested against a mock Football-Data server, including a missing file and filtering fixtures to the top 5 leagues.
- iPad layouts were checked at 744, 820, 1024 and 1180 px, plus phone, with no horizontal overflow.
