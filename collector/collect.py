"""Collect one snapshot of public Roblox game data. Standard library only."""
import csv, json, sys, time, uuid
import urllib.error, urllib.parse, urllib.request
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FIELDS = ["id", "playing", "visits", "favorites", "up", "down"]


def log(text):
    print(f"{datetime.now(timezone.utc):%H:%M:%S} {text}", flush=True)


def get(url, tries=6):
    """GET JSON. Waits and retries when Roblox is busy; raises on a real error."""
    for attempt in range(tries):
        wait = 2 ** attempt * 2
        try:
            req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "roblox-game-tracker"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504) or attempt == tries - 1:
                raise
            asked = e.headers.get("Retry-After") if e.headers else None
            wait = min(int(asked), 90) if asked and asked.isdigit() else wait
            log(f"  Roblox is busy (HTTP {e.code}), waiting {wait} s: {url.split('?')[0]}")
        except (urllib.error.URLError, TimeoutError):
            if attempt == tries - 1:
                raise
        time.sleep(wait)


def q(base, **params):
    return base + "?" + urllib.parse.urlencode({k: v for k, v in params.items() if v not in (None, "")})


def organic(games):
    """Game ids in order, leaving out paid placements."""
    return list(dict.fromkeys(g["universeId"] for g in games or [] if g.get("universeId") and not g.get("isSponsored")))


def fetch_charts(cfg):
    """Every chart on Roblox's Charts page -> {chart name: [game ids in rank order]}."""
    session, charts, token = str(uuid.uuid4()), {}, None
    api = "https://apis.roblox.com/explore-api/v1/"
    for _ in range(10):
        page = get(q(api + "get-sorts", sessionId=session, device="computer", country=cfg["country"], sortsPageToken=token))
        for s in page.get("sorts") or []:
            games = organic(s.get("games"))
            if not games:
                continue
            name = s.get("sortDisplayName") or s.get("sortId")
            charts[name] = games
        token = page.get("nextSortsPageToken")
        if not token:
            break
    try:  # The charts page shows about 100 earners; the full list has nearly 500, across every device and country.
        ranked, name, token = [], "Top Earning", None
        for _ in range(12):
            page = get(q(api + "get-sort-content", sessionId=session, sortId="top-earning", device="all", country="all", pageToken=token))
            ranked += organic(page.get("games"))
            name, token = page.get("sortDisplayName") or name, page.get("nextPageToken")
            if not token:
                break
            time.sleep(1)
        if ranked:
            charts = {k: v for k, v in charts.items() if "earning" not in k.lower()}
            charts[name] = list(dict.fromkeys(ranked))
    except Exception as e:
        log(f"  full earnings list missing: {e}")
    return charts


def refresh_countries(data, cfg, now, hours=6, pages=2):
    """The top earning games among players in each country (about 200 each), read again every few hours."""
    path = data / "countries.json"
    saved = load(path, {})
    if saved and now - datetime.fromisoformat(saved["time"]) < timedelta(hours=hours):
        return saved["lists"]
    lists = {c: ids for c, ids in saved.get("lists", {}).items() if c in cfg["earning_countries"]}
    for code in cfg["earning_countries"]:
        try:
            ids, token, session = [], None, str(uuid.uuid4())
            for _ in range(pages):
                page = get(q("https://apis.roblox.com/explore-api/v1/get-sort-content", sessionId=session, sortId="top-earning", device="all", country=code, pageToken=token), tries=4)
                if f"country={code}" not in (page.get("appliedFilters") or ""):
                    raise ValueError("the country filter was ignored")
                ids += organic(page.get("games"))
                token = page.get("nextPageToken")
                if not token:
                    break
                time.sleep(1)
            if ids:
                lists[code] = list(dict.fromkeys(ids))
        except Exception as e:
            log(f"  {code} earning list kept from last time: {e}")
        time.sleep(1)
    path.write_text("{\n" + f'"time":{json.dumps(now.isoformat(timespec="minutes"))},\n"lists":{{\n' + ",\n".join(f"{json.dumps(c)}:{json.dumps(i, separators=(',', ':'))}" for c, i in lists.items()) + "\n}}\n", "utf-8")
    return lists


def fetch_search(terms):
    """Search finds smaller games that no chart lists yet. Failures here are not fatal."""
    found = set()
    for term in terms:
        try:
            page = get(q("https://apis.roblox.com/search-api/omni-search", searchQuery=term, sessionId=str(uuid.uuid4()), pageType="all"))
            for group in page.get("searchResults") or []:
                for item in group.get("contents") or []:
                    if item.get("universeId"):
                        found.add(item["universeId"])
        except Exception as e:
            log(f"  search '{term}' skipped: {e}")
        time.sleep(20)  # Roblox allows only a few searches a minute
    return found


def turn(terms, now, per_run):
    """A different few search terms each run, so all of them get used over a day or two."""
    start = int(now.timestamp() // (3 * 3600)) * per_run % len(terms) if terms else 0
    return [terms[(start + i) % len(terms)] for i in range(min(per_run, len(terms)))]


def batched(ids, url, size=50):
    """Call an endpoint in batches. If Roblox rejects a batch, split it to isolate bad ids."""
    out, queue = [], [ids[i:i + size] for i in range(0, len(ids), size)]
    while queue:
        batch = queue.pop(0)
        try:
            out += get(url(",".join(map(str, batch)))).get("data") or []
        except urllib.error.HTTPError as e:
            if e.code == 400 and len(batch) > 1:
                half = len(batch) // 2
                queue[:0] = [batch[:half], batch[half:]]
            else:
                log(f"  {len(batch)} game(s) skipped: HTTP {e.code}")
        time.sleep(0.3)
    return out


def load(path, default):
    return json.loads(path.read_text("utf-8")) if path.exists() else default


def save_lines(path, table):
    """One game per line, so git stores only what changed."""
    rows = [f"{json.dumps(k)}:{json.dumps(v, ensure_ascii=False, separators=(',', ':'))}" for k, v in sorted(table.items(), key=lambda x: int(x[0]))]
    path.write_text("{\n" + ",\n".join(rows) + "\n}\n", "utf-8")


def refresh_shots(data, ids, now):
    """Screenshots change rarely: fetch them for new games every run, and for every game once a week."""
    path = data / "shots.json"
    shots = load(path, {})
    week = f"{now:%G-%V}"
    want = [i for i in ids if shots.get(str(i), {}).get("week") != week]
    # Spread the weekly refresh out: games without pictures first, then up to 400 a run.
    want.sort(key=lambda i: str(i) in shots)
    missing = sum(str(i) not in shots for i in want)
    try:
        for row in batched(want[:max(missing, 400)], lambda s: q("https://thumbnails.roblox.com/v1/games/multiget/thumbnails", universeIds=s, countPerUniverse=3, defaults="true", size="768x432", format="Png", isCircular="false")):
            shots[str(row["universeId"])] = {"week": week, "urls": [t["imageUrl"] for t in row.get("thumbnails") or [] if t.get("state") == "Completed" and t.get("imageUrl")]}
    except Exception as e:
        log(f"  screenshots skipped: {e}")
    save_lines(path, shots)


def rollup(data, now, keep_days):
    """Shrink raw snapshots older than keep_days into one file per day."""
    days, cutoff = defaultdict(list), (now - timedelta(days=keep_days)).strftime("%Y-%m-%d")
    for f in sorted((data / "snapshots").glob("*.csv")):
        if f.name[:10] < cutoff:
            days[f.name[:10]].append(f)
    for day, files in days.items():
        acc = defaultdict(list)
        for f in files:
            with f.open(newline="") as fh:
                for r in csv.DictReader(fh):
                    acc[r["id"]].append(r)
        out = data / "daily" / f"{day}.csv"
        out.parent.mkdir(exist_ok=True)
        with out.open("w", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["id", "avg", "peak", "visits"])
            for gid, rs in sorted(acc.items(), key=lambda x: int(x[0])):
                p = [int(r["playing"]) for r in rs]
                w.writerow([gid, round(sum(p) / len(p)), max(p), rs[-1]["visits"]])
        for f in files:
            f.unlink()


def run(data=ROOT / "data", now=None):
    now = now or datetime.now(timezone.utc)
    cfg = load(ROOT / "collector" / "config.json", {})
    (data / "snapshots").mkdir(parents=True, exist_ok=True)
    known, latest = load(data / "games.json", {}), load(data / "latest.json", {})

    charts = fetch_charts(cfg)
    if not charts:
        sys.exit("Roblox returned no charts. Nothing was saved.")
    # If the full earning list could not be read this time, keep the last one rather than drop most ranks.
    size = lambda c: max((len(v) for k, v in c.items() if "earning" in k.lower()), default=0)
    if size(charts) < size(latest.get("charts", {})) / 2:
        charts = {k: v for k, v in charts.items() if "earning" not in k.lower()} | {k: v for k, v in latest["charts"].items() if "earning" in k.lower()}
    log("Charts: " + ", ".join(f"{k} ({len(v)})" for k, v in charts.items()))
    log("Reading earning lists by country")
    countries = refresh_countries(data, cfg, now)
    listed = {g for ids in [*charts.values(), *countries.values()] for g in ids} | set(cfg.get("always_track", []))
    found = fetch_search(turn(cfg["search_terms"], now, 3))
    old = sorted((int(i) for i in known), key=lambda i: -latest.get("playing", {}).get(str(i), 0))
    ids = list(dict.fromkeys([*sorted(listed), *old, *sorted(found)]))
    # Leave room for new discoveries even when the list is full.
    if len(ids) > cfg["max_games"]:
        fresh = [i for i in sorted(found) if str(i) not in known and i not in listed][:200]
        ids = list(dict.fromkeys([*sorted(listed), *fresh, *old]))[:cfg["max_games"]]

    log(f"Reading {len(ids)} games")
    details = batched(ids, lambda s: q("https://games.roblox.com/v1/games", universeIds=s))
    if not details:
        sys.exit("Roblox returned no game details. Nothing was saved.")
    log("Reading likes and icons")
    votes = {v["id"]: v for v in batched(ids, lambda s: q("https://games.roblox.com/v1/games/votes", universeIds=s))}
    icons = {i["targetId"]: i.get("imageUrl") for i in batched(ids, lambda s: q("https://thumbnails.roblox.com/v1/games/icons", universeIds=s, size="150x150", format="Png", returnPolicy="PlaceHolder"))}

    rows, playing, updated = [], {}, {}
    about = load(data / "about.json", {})
    for g in details:
        gid = str(g["id"])
        v = votes.get(g["id"], {})
        rows.append([gid, g.get("playing") or 0, g.get("visits") or 0, g.get("favoritedCount") or 0, v.get("upVotes") or 0, v.get("downVotes") or 0])
        playing[gid], updated[gid] = g.get("playing") or 0, (g.get("updated") or "")[:10]
        about[gid] = (g.get("description") or "")[:700]
        known[gid] = {
            "name": g.get("name") or "Untitled", "place": g.get("rootPlaceId"),
            "creator": (g.get("creator") or {}).get("name"), "created": (g.get("created") or "")[:10],
            "genre": g.get("genre_l1") or "Not set", "subgenre": g.get("genre_l2") or "",
            "first_seen": known.get(gid, {}).get("first_seen") or now.strftime("%Y-%m-%d"),
        }
    rows.sort(key=lambda r: int(r[0]))
    with (data / "snapshots" / f"{now:%Y-%m-%dT%H%M}.csv").open("w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(FIELDS)
        w.writerows(rows)
    save_lines(data / "games.json", known)
    save_lines(data / "about.json", about)
    (data / "latest.json").write_text(json.dumps({
        "time": now.isoformat(timespec="minutes"), "charts": charts, "playing": playing, "updated": updated,
        "icons": {str(k): v for k, v in icons.items() if v}}, separators=(",", ":")), "utf-8")
    log("Reading screenshots")
    refresh_shots(data, [g["id"] for g in details], now)
    rollup(data, now, cfg["keep_raw_days"])
    log(f"Saved {len(rows)} games.")


if __name__ == "__main__":
    run()
