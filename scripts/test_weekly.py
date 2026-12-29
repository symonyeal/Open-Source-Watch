"""Weekly summary rules: distinct counts, per-day PIR status, missing days."""
from datetime import date
import unittest

import weekly


def day(links, strikes, pir, health, fetched):
    return {"fetched_at": fetched, "corridors": [
        {"code": "chokepoint22", "name": "Yucatan Channel",
         "weeks": [{"end": "2026-12-06", "value": 320.0}, {"end": "2026-12-13", "value": 331.0}]}],
        "regions": {"caribbean": {
            "news": [{"link": u, "title": u} for u in links],
            "strikes": [{"url": u, "title": u, "date": d, "source": "BBC"} for u, d in strikes],
            "conflicts": [], "telegram": {"posts": [{"url": "t/1"}]},
            "indicators": [{"pir": "CU-1", "question": "Strikes?", "status": "open",
                            "indicators": [{"status": s} for s in pir]}],
            "sources": [{"id": "rss:a", "health": h} for h in health]}}}


class Summary(unittest.TestCase):
    def setUp(self):
        self.s = weekly.summarize([
            ("2026-12-28", day(["a", "b"], [("s1", "2026-12-28")], ["inactive", "gap"], ["ok"], "t1")),
            ("2026-12-29", day(["b", "c", "d"], [("s1", "2026-12-28"), ("s2", "2026-12-29")],
                               ["watch", "observed"], ["failed"], "t2")),
        ], "2026-W53")
        self.r = self.s["regions"]["caribbean"]

    def test_distinct_counts(self):
        self.assertEqual((self.r["stories"], self.r["new_by_day"]), (4, [2, 2]))
        self.assertEqual((self.r["strikes"], self.r["telegram"]), (2, 1))

    def test_pir_by_day_and_worst(self):
        p = self.r["pirs"][0]
        self.assertEqual((p["by_day"], p["worst"]), (["inactive", "watch"], "watch"))

    def test_sources_and_crossings(self):
        self.assertEqual(self.r["sources"]["failed"], [{"id": "rss:a", "days": 1}])
        self.assertEqual(self.s["crossings"][0]["value"], 331.0)
        self.assertEqual(self.s["crossings"][0]["previous"], 320.0)

    def test_notable_newest_first(self):
        self.assertEqual([n["title"] for n in self.r["notable"]], ["s2", "s1"])

    def test_region_missing_one_day(self):
        d = day(["a"], [], [], [], "t1")
        empty = {"fetched_at": "t2", "corridors": [], "regions": {}}
        r = weekly.summarize([("2026-12-28", d), ("2026-12-29", empty)], "2026-W53")["regions"]["caribbean"]
        self.assertEqual(r["new_by_day"], [1, None])
        self.assertEqual(r["pirs"][0]["by_day"], ["gap", None])  # no indicators reads as a gap

    def test_render_escapes(self):
        self.r["notable"][0]["title"] = "<script>"
        self.assertNotIn("<script>", weekly.render(self.s, "../"))

    def test_iso_week(self):
        self.assertEqual(weekly.iso_week(date(2026, 12, 29)), "2026-W53")
        self.assertEqual(weekly.iso_week(date(2027, 1, 4)), "2027-W01")


if __name__ == "__main__":
    unittest.main()
