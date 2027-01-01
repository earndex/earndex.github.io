# Earndex

A free dashboard of Roblox games you can sort and filter by players, growth, age, genre and estimated earnings. GitHub collects new data about every hour and publishes the page. No server, password or API key is needed.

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
| Robux a month | **Estimate.** From the real earning rank and the creator payouts Roblox publishes |
| Average session | **Estimate.** Players online divided by new visits a minute |

Roblox said its top 10 creators were paid $65.7 million each on average in the 12 months to 30 June 2026, the top 100 $10.8 million and the top 1,000 $1.4 million. A smooth curve that matches all three gives an amount for each place in Roblox's Top Earning list, which ranks nearly 500 games by Robux spent in the last 7 days. It is then scaled to the latest quarter, when Roblox paid creators $403 million (July to September 2026).

The country filter uses the same Roblox list for players in one country. It shows rank only: Roblox publishes no payouts by country, so dollar figures stay worldwide.

A game outside that list must earn less than its last place. Its visits decide how much less, starting from about 0.45 Robux a visit for small games, which is the middle of the figures developers have shared. If it is growing fast, that limit is raised by how much busier it is now than over the last 7 days, because the list looks back a week.

Limits: the payouts are per creator, and some creators own several games; they cover the past year, not this month; and rank tells the order, not the gap between neighbours. So a ranked game is shown as half to double the figure.

Robux figures are what the creator receives after Roblox's 30% cut. Dollars are those Robux at the standard DevEx rate of $0.0038, before tax. Cashing out needs at least 30,000 Earned Robux, and some US sales to verified adults pay a higher rate. If Roblox changes its rates, edit `roblox_cut` and `devex_usd_per_robux` in the settings.

The creation date is when the game was first made on Roblox, which can be well before launch.

## Look up any game

Type a name or paste a Roblox link in the search box. Games outside the tracked list are looked up live through [RoTunnel](https://devforum.roblox.com/t/3809046) or [RoProxy](https://devforum.roblox.com/t/1508367), free public relays run by volunteers, because browsers cannot ask Roblox directly. If one is busy, the other is tried. If both are down, only live lookup stops.

To track a game permanently, add its universe ID to `always_track` in the settings.

The DevEx calculator converts between Robux and dollars at the rates above.

## Notes and sync

Plain notes, on their own in the Notes tab or for one game from the button in its row. Notes and saved games are stored in the visitor's own browser.

Sync is optional. Each visitor can connect their own private GitHub project with an access key limited to that project (Contents: read and write). The browser then keeps `Earndex sync/data.json` there up to date. The key stays in that browser and is sent only to GitHub. Public projects are refused. `site/sync.js` holds all of this.

## Change settings

Edit `collector/config.json`: search terms, how many games to track and the published creator payouts. Update the payouts when Roblox announces new ones.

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
