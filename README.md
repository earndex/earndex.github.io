# Roblox game tracker

A free dashboard of Roblox games you can sort and filter by players, growth, age, genre and estimated earnings. GitHub collects new data about every 3 hours and publishes the page. No server, password or API key is needed.

## Turn it on

1. **Settings > Pages**: under Source, choose **GitHub Actions**.
2. **Actions > Track Roblox games > Run workflow**. The first run takes several minutes.
3. Open the link shown under **Settings > Pages**.

Growth over 1 day needs 2 days of data, and growth over 7 days needs 8 days. Past data cannot be collected.

## What is real and what is estimated

| Data | Source |
|---|---|
| Players, visits, favorites, likes, creation date | Roblox |
| Chart positions, including any earnings chart | Roblox |
| Robux a month | **Estimate.** Visits a day x 30 x Robux per visit |

The default Robux per visit is 0.15 (low), 0.45 (middle) and 1.3 (high). Independent trackers and developers have published figures from about 0.03 to over 2, so a real game can fall outside the range. A `~` means visits were guessed from players online because less than a day of data exists.

The creation date is when the game was first made on Roblox, which can be well before launch.

## Change settings

Edit `collector/config.json`: search terms, how many games to track, the Robux per visit figures and your monthly target.

## Run on your computer

Needs Python 3.10 or newer, nothing else.

    python3 -m unittest discover -s tests
    python3 collector/collect.py
    python3 collector/build.py
    python3 -m http.server -d dist

## If it stops

- **A run failed:** open it in the Actions tab. If Roblox was busy, run it again.
- **"No charts" every time:** Roblox probably changed its charts service, which is not officially documented. `fetch_charts` in `collector/collect.py` needs updating.
- **Runs paused:** GitHub can pause schedules on inactive public repositories. Re-enable the workflow in the Actions tab.

Not affiliated with Roblox.
