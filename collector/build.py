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
    rpv, out = cfg["robux_per_visit"], []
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
            "rev": [round(vpd * 30 * rpv[k]) for k in ("low", "mid", "high")],
            "charts": ranks.get(gid, {}), "history": [[int(t.timestamp() // 60), p, v] for t, p, v in pts if t >= now - timedelta(days=90)],
        })
    out.sort(key=lambda g: -g["playing"])
    first = min((p[0][0] for p in points.values()), default=now)
    return {"time": latest["time"], "since": first.strftime("%Y-%m-%d"), "target": cfg["target_robux_per_month"],
            "rpv": rpv, "cut": cfg["roblox_cut"], "usd": cfg["devex_usd_per_robux"], "vpp": cfg["visits_per_day_per_player_online"], "charts": list(latest["charts"]), "games": out}


def build(data=ROOT / "data", dist=ROOT / "dist"):
    cfg = json.loads((ROOT / "collector" / "config.json").read_text("utf-8"))
    shutil.rmtree(dist, ignore_errors=True)
    shutil.copytree(ROOT / "site", dist)
    # A version on each file name makes browsers load new code straight after an update.
    page = dist / "index.html"
    html = page.read_text("utf-8")
    for name in ("app.js", "style.css", "icon.png"):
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
