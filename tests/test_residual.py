"""分级余货、成本上限、历史出成。仅使用内存或独立临时库。"""

from decimal import Decimal as D
import tempfile
import unittest
from pathlib import Path
from uuid import uuid4
from app import nuts, residual, modules
from app.common import today
from app.ledger import ROOT, connect, transaction
from book_fixture import temporary_app, PASSWORDS


def sample():
    return dict(
        source="manual",
        realized=-100,
        future=100,
        target=400,
        plans={
            "1": dict(
                commodity="花生米",
                grade="统货",
                qty=1,
                weightUnit="吨",
                purchase=8000,
                batchFee=100,
                mode="rate",
                parts=[
                    dict(
                        grade="一级", destination="食品厂", share=60, price=12000, priceUnit="吨", unitFee=200
                    ),
                    dict(grade="油料", share=35, price=6, priceUnit="公斤"),
                ],
                shift={"from": 0, "to": 1, "points": 5},
            )
        },
    )


class ResidualTests(unittest.TestCase):
    def setUp(self):
        self.db = connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript((ROOT / "app/schema.sql").read_text(encoding="utf8"))
        self.db.execute(
            "INSERT INTO users(username,display,role,password) VALUES('admin','验收','admin','test')"
        )
        nuts.person(self.db, 1, dict(name="验收", role="卖粮户"))

    def post(self, kind, **d):
        with transaction(self.db):
            return nuts.post_nut(self.db, 1, dict(kind=kind, day=today(), token=uuid4().hex, **d))

    def test_manual_and_shift(self):
        # 1200*6 + 700*3 = 9300，销售变费 120，批费 100，公共费 100，前期亏损 100。
        d = sample()
        r = nuts.scenario(self.db, d)
        self.assertEqual(
            [r[k] for k in ["qty", "cost", "projected", "fees", "net", "expected", "gap"]],
            [2000000, 800000, 930000, 32000, 898000, 88000, 0],
        )
        self.assertEqual(
            (r["base"], r["goal"], r["increment"], r["baseTon"]), ("4.4316", "4.6422", "4.3790", "8863.16")
        )
        limit = r["lots"][0]["limit"]
        self.assertEqual(
            (limit["base"], limit["goal"], limit["changePerPoint"]), ("44.827587", "51.724138", "58.00")
        )
        self.assertEqual((r["shiftDelta"], r["shiftProfit"]), (-29000, 59000))
        self.assertEqual((r["lots"][0]["ceiling"], r["lots"][0]["goalCeilingTon"]), ("4.4400", "8480.00"))
        self.assertEqual((r["grades"][0]["floor"], r["grades"][1]["floor"]), ("5.2667", "1.7429"))
        self.assertEqual((D(r["waste"]), D(r["available"]), D(r["yieldRate"])), (100, 1900, 95))
        self.assertEqual(nuts.nut_state(self.db)["docs"], [])
        self.assertIn("转级后累计利润 590.00 元", modules.facts(self.db, "pricing", d))

    def test_quantities_and_units(self):
        a = sample()
        b = sample()
        p = b["plans"]["1"]
        p.update(weightUnit="公斤", qty=1000, purchase=8, mode="weight")
        p["parts"][0].update(share=600, price=6, priceUnit="斤", unitFee="0.1")
        p["parts"][1]["share"] = 350
        orig = nuts.scenario(self.db, a)
        r = nuts.scenario(self.db, b)
        for k in (
            "grades",
            "base",
            "goal",
            "expected",
            "net",
            "shiftDelta",
            "shiftProfit",
            "waste",
            "cost",
            "available",
        ):
            self.assertEqual(r[k], orig[k], k)
        p.update(weightUnit="吨", qty=1, costMode="total", purchase=8000)
        p["parts"][0]["share"] = "0.6"
        p["parts"][1]["share"] = "0.35"
        self.assertEqual(nuts.scenario(self.db, b)["grades"], orig["grades"])

    def test_grouping_and_independent_floors(self):
        d = sample()
        d["plans"]["2"] = dict(commodity="花生米", qty=500, purchase=4, grade="油料", price=4)
        r = nuts.scenario(self.db, d)
        self.assertEqual(len(r["grades"]), 2)
        g = r["grades"][1]
        self.assertEqual(
            (g["count"], D(g["available"]), g["avg"], g["floor"]), (2, 1200, "3.4166666667", "2.6834")
        )
        d["plans"]["2"]["variety"] = "不同品种"
        self.assertEqual(len(nuts.scenario(self.db, d)["grades"]), 3)
        d["plans"]["2"].update(variety="", commodity="芝麻")
        self.assertEqual(len(nuts.scenario(self.db, d)["grades"]), 3)

    def test_balance_and_invalid_shift(self):
        for bad in [
            dict(loss=1),
            dict(mode="direct"),
            dict(parts=[]),
            dict(shift={"from": 0, "to": 0, "points": 2}),
            dict(shift={"from": 0, "to": 1, "points": 61}),
            dict(mode="bad"),
        ]:
            d = sample()
            d["plans"]["1"].update(bad)
            with self.assertRaises(ValueError):
                nuts.scenario(self.db, d)
        for bad in [
            dict(share=66),
            dict(share=-1),
            dict(grade=""),
            dict(price=-1),
            dict(priceUnit="升"),
            dict(unitFee=-1),
            dict(price=""),
        ]:
            d = sample()
            d["plans"]["1"]["parts"][0].update(bad)
            with self.assertRaises(ValueError):
                nuts.scenario(self.db, d)

    def test_zero_and_rounded_floor(self):
        d = sample()
        d["plans"]["1"] = dict(commodity="花生米", qty=100, price=0, loss=100, purchase=3)
        r = nuts.scenario(self.db, d)
        self.assertIsNone(r["base"])
        self.assertIsNone(r["grades"][0]["floor"])
        self.assertIsNone(r["lots"][0]["ceiling"])
        self.assertEqual(r["expected"], -50000)
        d.update(realized=600)
        d["plans"]["1"]["loss"] = 0
        r = nuts.scenario(self.db, d)
        self.assertEqual(r["base"], "0.0000")
        self.assertIsNone(r["grades"][0]["valueShare"])
        self.assertEqual(residual.threshold(1, [D(1)] * 3), "0.0050")
        self.assertEqual(residual.threshold(1, [D(2000)] * 3, True), "0.01")

    def test_book_returns_and_stale(self):
        self.post("buy", person=1, gross=1000, tare=0, grade="统货", price=4)
        self.post("sell", person=1, inputs=[dict(lot=1, qty=400, price=5)])
        self.post("back", ref=2, qty=100, note="退回", fees=[dict(name="运费", value=50)])
        d = sample()
        p = d["plans"]["1"]
        p.update(qty=700000, cost=280000)
        d.update(source="book", profit=25000)
        r = nuts.scenario(self.db, d)
        self.assertEqual((r["profit"], r["expected"], r["cost"]), (25000, 46300, 280000))
        self.post("fee", fees=[dict(name="人工", value=10)])
        with self.assertRaisesRegex(ValueError, "利润"):
            nuts.scenario(self.db, d)
        d["profit"] = 24000
        p["qty"] += 1
        with self.assertRaisesRegex(ValueError, "库存已变化"):
            nuts.scenario(self.db, d)

    def test_history_weighting_and_undo(self):
        self.post("buy", person=1, gross=1000, tare=0, grade="统货", price=4, variety="白沙")
        self.post("buy", person=1, gross=100, tare=0, grade="混米", price=4)

        def sort(q, out):
            return self.post(
                "sort",
                inputs=[dict(lot=1, qty=q)],
                outputs=[dict(qty=out, grade="大粒"), dict(qty=q - out - 10, grade="油料")],
                waste=10,
            )

        sort(100, 50)
        sort(300, 90)
        self.post(
            "sort", inputs=[dict(lot=1, qty=50), dict(lot=2, qty=50)], outputs=[dict(qty=100, grade="混料")]
        )
        k = sort(100, 10)
        nuts.undo(self.db, 1, dict(id=k, reason="验收"))
        (g,) = residual.history(self.db, "花生米")
        self.assertEqual((g["input"], g["waste"], g["count"], g["rate"]), (400000, 20000, 2, "95.000000"))
        self.assertEqual([p["share"] for p in g["parts"]], ["35.000000", "60.000000"])

    def test_viewer_and_exports(self):
        with tempfile.TemporaryDirectory() as tmp:
            client = temporary_app(Path(tmp) / "book.sqlite").test_client()
            token = client.get("/api/me").json["csrf"]
            client.post(
                "/api/login",
                headers={"X-CSRF-Token": token},
                json={"username": "viewer", "password": PASSWORDS["viewer"]},
            )
            headers = {"X-CSRF-Token": client.get("/api/me").json["csrf"]}
            self.assertEqual(client.get("/api/nuts/yields?commodity=花生米").json, [])
            d = sample()
            r = client.post("/api/nuts/scenario", headers=headers, json=d)
            self.assertEqual(r.json["expected"], 88000)
            d["plans"]["1"]["parts"][0]["grade"] = "=A1"
            csv = client.post(
                "/api/nuts/scenario", headers=headers, json=dict(**d, download=True)
            ).data.decode("utf-8-sig")
            for value in ["独立试算", "转级后累计利润元", "'=A1", "4.4316", "0.600", "12000.0000"]:
                self.assertIn(value, csv)
            self.assertEqual(len(client.get("/api/nuts").json["docs"]), 1)
