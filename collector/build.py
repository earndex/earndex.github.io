"""Turn the saved snapshots into dist/, the finished dashboard."""
import csv, hashlib, json, shutil
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def parse_time(name):
    return datetime.strptime(name, "%Y-%m-%dT%H%M").replace(tzinfo=timezone.utc)


def mean(xs):
    return sum(xs) / len(xs) if xs else None


def window(points, end, hours):
    return [p[1] for p in points if end - timedelta(hours=hours) < p[0] <= end]


def change(points, now, days):
    """Average players in the last 24 h against the same 24 h window some days earlier."""
    a, b = window(points, now, 24), window(points, now - timedelta(days=days), 24)
    a, b = mean(a), mean(b)
    return round((a / b - 1) * 100, 1) if a is not None and b and b >= 10 else None


def visits_per_day(points, now):
    """(visits a day, hours measured) from the visit counter over up to 7 days, or None before a second snapshot."""
    pts = [p for p in points if p[0] >= now - timedelta(days=7)]
    if len(pts) < 2:
        return None
    hours = (pts[-1][0] - pts[0][0]).total_seconds() / 3600
    return (max(0, pts[-1][2] - pts[0][2]) / hours * 24, hours) if hours >= 0.15 else None


def earnings_model(payouts, ranked, visits, small_visit_usd=0):
    """What a game at each earning rank makes in a month, in dollars.

    Roblox publishes the average yearly payout of its top 10, 100 and 1,000 creators. Ranks 1 to 100 follow
    top * r ** -slope and later ranks fall by a second slope (tail), solved so the curve pays exactly what those
    three groups were paid, then scaled to the latest quarter's total. A game outside the ranking must earn less than its
    last place (cap); visits decide how much less, with half set so these games make what is left of the top 1,000.
    """
    paid = payouts["average_usd_per_year"]
    now = payouts["latest_quarter_total_usd"] / 3 / (payouts["total_usd_that_year"] / 12)
    ten, ninety, rest = (x / 12 * now for x in (paid["top_10"] * 10, paid["top_100"] * 100 - paid["top_10"] * 10, paid["top_1000"] * 1000 - paid["top_100"] * 100))

    def solve(too_low, lo, hi):
        for _ in range(80):
            mid = (lo * hi) ** 0.5
            lo, hi = (mid, hi) if too_low(mid) else (lo, mid)
        return mid
    share = lambda a, lo, hi: sum(r ** -a for r in range(lo, hi + 1))
    slope = solve(lambda a: share(a, 1, 10) / share(a, 11, 100) < ten / ninety, 0.1, 5)
    top = ten / share(slope, 1, 10)
    hundredth = top * 100 ** -slope
    tail = solve(lambda b: hundredth * sum((r / 100) ** -b for r in range(101, 1001)) > rest, 0.1, 5)
    m = {"top": top, "slope": slope, "tail": tail, "ranked": ranked}
    m["cap"] = at_rank(m, ranked + 1)
    left = sum(at_rank(m, r) for r in range(ranked + 1, 1001))
    biggest = sorted(visits, reverse=True)[:max(1000 - ranked, 1)]
    m["half"] = solve(lambda h: sum(m["cap"] * v / (v + h) for v in biggest) > left, 1, 1e12)
    if small_visit_usd:  # a quiet game must not earn more per visit than real developers of small games report
        m["half"] = max(m["half"], m["cap"] / small_visit_usd)
    return m


def at_rank(m, r):
    return m["top"] * r ** -m["slope"] if r <= 100 else m["top"] * 100 ** -m["slope"] * (r / 100) ** -m["tail"]


def estimate(m, rank, visits, pace=1):
    """(low, middle, high) dollars a month. A ranked game can be half to double; an unranked one can never pass the cap."""
    if rank:
        mid = at_rank(m, rank)
        return mid / 2, mid, mid * 2
    mid = m["cap"] * visits / (visits + m["half"])
    return mid / 4 * pace, mid * pace, min(mid * 4, m["cap"]) * pace


def week_and_pace(points, per_day, total, now):
    """(visits in the last 7 days, how many times faster the game runs now than over those 7 days).

    Roblox ranks games by the last 7 days. A game that took off yesterday is judged on its slow days too, so its
    ceiling is raised by its pace. Before a week of tracking, a game cannot have had more visits this week than ever.
    """
    old = [p for p in points if now - timedelta(days=8) <= p[0] <= now - timedelta(days=6.5)]
    week = points[-1][2] - old[-1][2] if old else min(per_day * 7, total)
    return max(week, 1), max(1, min(7, per_day * 7 / max(week, 1)))


def summarise(data, cfg):
    games = json.loads((data / "games.json").read_text("utf-8"))
    latest = json.loads((data / "latest.json").read_text("utf-8"))
    now = datetime.fromisoformat(latest["time"])
    points, last = defaultdict(list), {}
    for f in sorted((data / "daily").glob("*.csv")):
        late = parse_time(f.stem + "T2100")  # the saved visit count is from the last snapshot of that day
        with f.open(newline="") as fh:
            for r in csv.DictReader(fh):
                points[r["id"]].append((late, int(r["avg"]), int(r["visits"])))
    for f in sorted((data / "snapshots").glob("*.csv")):
        t = parse_time(f.stem)
        with f.open(newline="") as fh:
            for r in csv.DictReader(fh):
                points[r["id"]].append((t, int(r["playing"]), int(r["visits"])))
                last[r["id"]] = r
    ranks = defaultdict(dict)
    for chart, ids in latest["charts"].items():
        for i, gid in enumerate(ids, 1):
            ranks[str(gid)][chart] = i
    usd, out = cfg["devex_usd_per_robux"], []
    board = next((ids for name, ids in latest["charts"].items() if "earning" in name.lower()), [])
    place = {str(g): i for i, g in enumerate(board, 1)}
    for gid in latest["playing"]:
        g, r, pts = games[gid], last[gid], points[gid]
        measured = visits_per_day(pts, now)
        vpd, hours = measured or (int(r["playing"]) * cfg["visits_per_day_per_player_online"], 0)
        up, down = int(r["up"]), int(r["down"])
        out.append({
            "id": gid, "name": g["name"], "place": g["place"], "creator": g["creator"], "genre": g["genre"], "sub": g["subgenre"],
            "created": g["created"], "updated": latest["updated"].get(gid), "first": g["first_seen"], "icon": latest["icons"].get(gid),
            "playing": int(r["playing"]), "visits": int(r["visits"]), "fav": int(r["favorites"]),
            "likes": round(up / (up + down) * 100) if up + down >= 20 else None,
            "d1": change(pts, now, 1), "d7": change(pts, now, 7),
            "vpd": round(vpd), "measured": hours >= 20, "hours": round(hours, 1),
            "charts": ranks.get(gid, {}), "week": week_and_pace(pts, vpd, int(r["visits"]), now), "rank": place.get(gid), "history": [[int(t.timestamp() // 60), p, v] for t, p, v in pts if t >= now - timedelta(days=90)],
        })
    out.sort(key=lambda g: -g["playing"])
    model = earnings_model(cfg["creator_payouts"], len(board), [g["week"][0] * 30 / 7 for g in out if not g["rank"]], cfg["small_game_robux_per_visit"] * usd)
    for g in out:
        week, pace = g.pop("week")
        g["rev"] = [round(x / usd) for x in estimate(model, g["rank"], week * 30 / 7, pace)]
        g["pace"] = round(pace, 2)
    path = data / "countries.json"
    lists = json.loads(path.read_text("utf-8"))["lists"] if path.exists() else {}
    countries = {c: {"name": name, "ids": lists[c]} for c, name in sorted(cfg["earning_countries"].items(), key=lambda x: x[1]) if lists.get(c)}
    first = min((p[0][0] for p in points.values()), default=now)
    return {"time": latest["time"], "since": first.strftime("%Y-%m-%d"), "target": cfg["target_robux_per_month"],
            "model": model, "countries": countries, "payouts": cfg["creator_payouts"]["period"], "cut": cfg["roblox_cut"], "usd": cfg["devex_usd_per_robux"], "vpp": cfg["visits_per_day_per_player_online"], "charts": list(latest["charts"]), "games": out}


def build(data=ROOT / "data", dist=ROOT / "dist"):
    cfg = json.loads((ROOT / "collector" / "config.json").read_text("utf-8"))
    shutil.rmtree(dist, ignore_errors=True)
    shutil.copytree(ROOT / "site", dist)
    # A version on each file name makes browsers load new code straight after an update.
    page = dist / "index.html"
    html = page.read_text("utf-8")
    for name in ("app.js", "notes.js", "sync.js", "style.css", "icon.png"):
        html = html.replace(f'"{name}"', f'"{name}?v={hashlib.sha256((dist / name).read_bytes()).hexdigest()[:8]}"')
    page.write_text(html, "utf-8")
    if (data / "latest.json").exists():
        view = summarise(data, cfg)
        # One small file per game (time in minutes, players, visits), so the main list stays quick to load.
        (dist / "history").mkdir()
        for g in view["games"]:
            (dist / "history" / f"{g['id']}.json").write_text(json.dumps(g.pop("history"), separators=(",", ":")), "utf-8")
        (dist / "data.json").write_text(json.dumps(view, ensure_ascii=False, separators=(",", ":")), "utf-8")
    if (data / "shots.json").exists():
        shots = json.loads((data / "shots.json").read_text("utf-8"))
        (dist / "shots.json").write_text(json.dumps({k: v["urls"] for k, v in shots.items()}, separators=(",", ":")), "utf-8")
    if (data / "about.json").exists():
        shutil.copy(data / "about.json", dist / "about.json")
    print("Built", dist)


if __name__ == "__main__":
    build()
