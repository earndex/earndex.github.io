"""Runs the whole pipeline against a pretend Roblox. No network needed."""
import json, sys, tempfile, unittest, urllib.error, urllib.parse
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "collector"))
import build, collect

NOW = datetime(2026, 12, 31, 6, 0, tzinfo=timezone.utc)


class FakeRoblox:
    def __init__(self):
        self.t = NOW

    def __call__(self, url, tries=5):
        u = urllib.parse.urlparse(url)
        p = dict(urllib.parse.parse_qsl(u.query))
        game = lambda i: {"universeId": i}
        if u.path.endswith("get-sorts"):
            if p.get("sortsPageToken"):
                return {"sorts": []}
            return {"sorts": [{"sortId": "filters", "contentType": "Filters"}, {"sortId": "top", "sortDisplayName": "Top Playing Now", "games": [game(1), game(2)]}], "nextSortsPageToken": "x"}
        if u.path.endswith("get-sort-content") and p["country"] != "all":
            self.country_calls = getattr(self, "country_calls", 0) + 1
            if p["country"] == "de":
                raise urllib.error.HTTPError(url, 500, "busy", {}, None)
            return {"appliedFilters": "device=all,age=all,country=" + p["country"], "games": [game(3), game(4 if p["country"] == "jp" else 1)]}
        if u.path.endswith("get-sort-content"):
            return {"sortDisplayName": "Top Earning", "games": [game(2), game(1)]}
        if u.path.endswith("omni-search"):
            return {"searchResults": [{"contents": [game(3)]}, {"contents": None}]}
        ids = [int(i) for i in p["universeIds"].split(",")]
        if 99 in ids:
            raise urllib.error.HTTPError(url, 400, "bad id", {}, None)
        hours = (self.t - NOW).total_seconds() / 3600
        if u.path.endswith("/votes"):
            return {"data": [{"id": i, "upVotes": 90, "downVotes": 10} for i in ids]}
        if u.path.endswith("/multiget/thumbnails"):
            self.shot_calls = getattr(self, "shot_calls", 0) + 1
            return {"data": [{"universeId": i, "thumbnails": [{"state": "Completed", "imageUrl": f"https://x/s{i}.png"}, {"state": "Blocked", "imageUrl": None}]} for i in ids]}
        if u.path.endswith("/icons"):
            return {"data": [{"targetId": i, "imageUrl": f"https://x/{i}.png"} for i in ids]}
        return {"data": [{"id": i, "rootPlaceId": i * 10, "name": f"Game {i}", "description": "Grow a garden. " * 100, "creator": {"name": "Dev"}, "playing": int(1000 * i * (1 + (hours >= 264))),
                          "visits": int(100_000_000 + hours * 1000 * i), "favoritedCount": 5, "created": "2026-12-01T00:00:00Z", "updated": "2026-12-30T00:00:00Z",
                          "genre_l1": "Simulation", "genre_l2": None} for i in ids]}


class Tracker(unittest.TestCase):
    def setUp(self):
        self.fake = FakeRoblox()
        for m in (mock.patch.object(collect, "get", self.fake), mock.patch.object(collect.time, "sleep")):
            m.start(); self.addCleanup(m.stop)
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)

    def go(self, hours):
        self.fake.t = NOW + timedelta(hours=hours)
        collect.run(self.dir, self.fake.t)
        return self.view()

    def view(self):
        return {g["id"]: g for g in build.summarise(self.dir, collect.load(build.ROOT / "collector" / "config.json", {}))["games"]}

    def test_first_run_has_no_invented_trends(self):
        g = self.go(0)
        self.assertEqual(set(g), {"1", "2", "3", "4"})
        self.assertIsNone(g["1"]["d1"]); self.assertIsNone(g["1"]["d7"])
        self.assertFalse(g["1"]["measured"])
        self.assertEqual((g["1"]["vpd"], g["1"]["hours"]), (100000, 0))
        self.assertEqual(g["2"]["charts"], {"Top Playing Now": 2, "Top Earning": 1})
        self.assertEqual(g["1"]["likes"], 90)

    def test_trends_visits_and_rollup(self):
        for h in range(0, 24 * 17 + 1, 3):
            g = self.go(h)
        self.assertTrue(g["1"]["measured"])
        self.assertAlmostEqual(g["1"]["vpd"], 24000, delta=5)
        self.assertEqual(g["1"]["d7"], 100.0)
        self.assertEqual(g["1"]["d1"], 0.0)
        self.assertEqual(len(list((self.dir / "daily").glob("*.csv"))), 3)
        self.assertEqual(len({p[0] // 1440 for p in g["1"]["history"]}), 18)
        self.assertEqual(g["1"]["history"], sorted(g["1"]["history"]))

    def test_second_snapshot_uses_real_visits(self):
        self.go(0)
        g = self.go(3)
        self.assertEqual((g["2"]["vpd"], g["2"]["hours"], g["2"]["measured"]), (48000, 3.0, False))

    def test_screenshots_are_kept_and_not_refetched_every_run(self):
        self.go(0); self.go(3)
        self.assertEqual(json.loads((self.dir / "shots.json").read_text())["1"]["urls"], ["https://x/s1.png"])
        self.assertEqual(self.fake.shot_calls, 1)

    def test_descriptions_are_saved_and_kept_short(self):
        self.go(0)
        about = json.loads((self.dir / "about.json").read_text())
        self.assertTrue(about["1"].startswith("Grow a garden."))
        self.assertEqual(len(about["1"]), 700)

    def test_estimates_follow_the_real_earning_ranks(self):
        pay = collect.load(build.ROOT / "collector" / "config.json", {})["creator_payouts"]
        now = pay["latest_quarter_total_usd"] * 4 / pay["total_usd_that_year"]
        for ranked in (98, 486):
            m = build.earnings_model(pay, ranked, [1e6 * i for i in range(1, 1200)])
            by_rank = [build.at_rank(m, r) for r in range(1, 1001)]
            for n, average in ((10, 65.7e6), (100, 10.8e6), (1000, 1.4e6)):
                self.assertAlmostEqual(sum(by_rank[:n]) * 12 / (n * average * now), 1, places=3)
            self.assertEqual(by_rank, sorted(by_rank, reverse=True))
            low, mid, high = build.estimate(m, None, 5e9)  # hugely busy but unranked
            self.assertLess(mid, by_rank[ranked - 1]); self.assertLessEqual(high, m["cap"])
            self.assertLess(build.estimate(m, None, 1e6)[1], build.estimate(m, None, 2e6)[1])

    def test_small_games_earn_what_small_developers_report(self):
        cfg = collect.load(build.ROOT / "collector" / "config.json", {})
        m = build.earnings_model(cfg["creator_payouts"], 486, [1e6], cfg["small_game_robux_per_visit"] * 0.0038)
        self.assertAlmostEqual(build.estimate(m, None, 10_000)[1] / 0.0038 / 10_000, 0.45, delta=0.01)

    def test_country_lists(self):
        self.go(0); calls = self.fake.country_calls
        self.go(3)
        self.assertEqual(self.fake.country_calls, calls)  # not asked again within 6 hours
        page = build.summarise(self.dir, collect.load(build.ROOT / "collector" / "config.json", {}))["countries"]
        self.assertEqual(page["jp"], {"name": "Japan", "ids": [3, 4]})
        self.assertNotIn("de", page)  # one country failing leaves the others alone
        self.assertEqual(page["us"]["ids"], [3, 1])

    def test_a_sudden_hit_is_not_held_to_its_slow_week(self):
        t = lambda h: NOW - timedelta(hours=h)
        self.assertEqual(build.week_and_pace([(t(1), 9, 14e6), (NOW, 9, 14e6)], 8e6, 14e6, NOW), (14e6, 4))  # new: 4 times its own week
        self.assertEqual(build.week_and_pace([(t(1), 9, 9e9), (NOW, 9, 9e9)], 1e6, 9e9, NOW), (7e6, 1))  # steady old game
        self.assertEqual(build.week_and_pace([(t(168), 9, 0), (NOW, 9, 7e6)], 2e6, 9e9, NOW), (7e6, 2))  # measured week

    def test_the_whole_earning_list_is_read(self):
        def pages(url, tries=5):
            if "get-sort-content" not in url:
                return {"sorts": [{"sortDisplayName": "Top Earning", "games": [{"universeId": 7}]}]}
            more = "pageToken=b" in url
            return {"sortDisplayName": "Top Earning", "games": [{"universeId": 3 if more else i} for i in (1, 2)], "nextPageToken": "" if more else "b"}
        with mock.patch.object(collect, "get", pages):
            self.assertEqual(collect.fetch_charts({"country": "all"})["Top Earning"], [1, 2, 3])

    def test_ranks_reach_the_page(self):
        g = self.go(0)
        self.assertEqual((g["2"]["rank"], g["1"]["rank"], g["3"]["rank"]), (1, 2, None))
        self.assertGreater(g["2"]["rev"][1], g["1"]["rev"][1])
        self.assertGreater(g["1"]["rev"][1], g["3"]["rev"][1])

    def test_one_bad_id_does_not_lose_the_batch(self):
        got = collect.batched([1, 99, 2, 3], lambda s: "https://games.roblox.com/v1/games?universeIds=" + s)
        self.assertEqual({g["id"] for g in got}, {1, 2, 3})

    def test_paid_placements_do_not_affect_ranks(self):
        self.assertEqual(collect.organic([{"universeId": 5, "isSponsored": True}, {"universeId": 6}]), [6])

    def test_every_search_term_gets_a_turn(self):
        terms = list("abcdefghijklmn")
        used = {t for run in range(16) for t in collect.turn(terms, NOW + timedelta(hours=3 * run), 3)}
        self.assertEqual(used, set(terms))

    def test_nothing_saved_when_roblox_is_down(self):
        with mock.patch.object(collect, "get", lambda *a, **k: {}):
            with self.assertRaises(SystemExit):
                collect.run(self.dir, NOW)
        self.assertFalse((self.dir / "latest.json").exists())


if __name__ == "__main__":
    unittest.main()
