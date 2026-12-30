"""临时账套测试，核对多品类汇总、加工、接口及升级。"""

import unittest
import tempfile
from uuid import uuid4
from pathlib import Path
from unittest.mock import patch
from app import grains, portfolio, nuts, futures, processing, production, connections
from app.common import today
from app.ledger import ROOT, connect, transaction
from book_fixture import temporary_app, PASSWORDS

DT = "2024-09-05"


def quote(**kw):
    return futures.quote(
        dict(dict(contract="PK501", day=DT, settle=8000, unit="元/吨", volume=0), **kw), "校验", ""
    )


class GrainLedger(unittest.TestCase):
    def setUp(self):
        self.db = connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript((ROOT / "app/schema.sql").read_text(encoding="utf8"))
        self.db.execute(
            "INSERT INTO users(username,display,role,password) VALUES('admin','临时','admin','test')"
        )
        nuts.person(self.db, 1, dict(name="临时", role="卖粮户"))

    def post(self, kind, dt=DT, **kw):
        with transaction(self.db):
            return nuts.post_nut(self.db, 1, dict(kind=kind, day=dt, token=uuid4().hex, **kw))

    def buy(self, name="黄豆", **extra):
        return self.post(
            "buy",
            person=1,
            commodity=name,
            gross=130,
            tare=28,
            per="0.5",
            bags=4,
            price=3,
            grade="净粮",
            **extra,
        )

    def state(self):
        return nuts.nut_state(self.db)

    def check(self):
        ov = portfolio.overview(self.db, "2000-01-01", today())
        for k, v in self.state()["totals"].items():
            self.assertEqual(ov["totals"][k], v, k)
        for r in ov["items"]:
            for k, v in nuts.financial(self.db, commodity=r["name"]).items():
                self.assertEqual(r[k], v, k)
            self.assertEqual(
                r["cost"], sum(x["cost"] for x in self.state()["stock"] if x["commodity"] == r["name"])
            )
        return ov

    def test_board_previous_period_and_daily_returns(self):
        self.buy()
        self.post(
            "sell",
            dt="2024-09-06",
            person=1,
            inputs=[dict(lot=1, qty=30, price=4)],
            fees=[dict(name="运费", value=5)],
        )
        line = self.state()["docs"][0]["lines"][0]["id"]
        self.post("back", dt="2024-09-07", ref=line, qty=10, note="退回")
        self.post("reject", dt="2024-09-07", ref=1, qty=5, note="退回")
        self.post("fee", dt="2024-09-08", commodity=grains.SHARED, fees=[dict(name="水电", value=40)])
        b = portfolio.overview(self.db, "2024-09-07", "2024-09-07", "黄豆")
        self.assertEqual(
            b["previous"],
            dict(
                start="2024-09-06",
                end="2024-09-06",
                active=True,
                revenue=12000,
                profit=2500,
                cost=21000,
                expense=500,
            ),
        )
        self.assertEqual(
            b["days"], [dict(day="2024-09-07", revenue=-4000, profit=-1000, inbound=-5000, netSold=-10000)]
        )
        self.assertEqual(b["totals"]["cost"], 22500)
        self.assertFalse(
            portfolio.overview(self.db, "2024-09-07", "2024-09-07", "芝麻")["previous"]["active"]
        )
        interval = portfolio.overview(self.db, "2024-09-07", "2024-09-08")
        self.assertEqual(interval["previous"]["start"], "2024-09-05")
        self.assertEqual(interval["totals"]["profit"], -5000)
        self.assertIsNone(portfolio.overview(self.db, "2000-01-01", "2000-01-01")["previous"])
        for key in ("inbound", "netSold", "profit", "revenue"):
            self.assertEqual(sum(x[key] for x in interval["days"]), interval["totals"][key])

    def test_quality_and_catalog(self):
        self.assertEqual(set(grains.profiles(self.db)), set(grains.CATALOG))
        self.assertEqual(len(set(x["family"] for x in grains.profiles(self.db).values())), 10)
        grains.add(self.db, 1, dict(name="专用豆", template="黄豆"))
        self.assertFalse(grains.profiles(self.db)["专用豆"]["direct"])
        self.buy("专用豆", quality={"蛋白质%": 40}, origin="产地", expiry="2024-09-06")
        self.assertEqual(self.check()["expiry"][0]["lot"], 1)
        for args in [dict(quality={"蛋白质%": 101}), dict(quality={"纯度%": 20}), dict(expiry="2024-09-01")]:
            with self.assertRaises(ValueError):
                self.buy(**args)
        self.assertEqual(len(self.state()["docs"]), 1)

    def test_split_mixed_sale_packed_return(self):
        self.buy(
            splits=[dict(commodity="芝麻", grade="净粮", weight=25, unitPrice=5)],
            fees=[dict(name="运费", value="10.01"), dict(name="工资", value="2.04")],
        )
        self.check()
        self.post(
            "buy",
            person=1,
            commodity="豆油",
            packed=True,
            grade="桶装",
            count=12,
            netEach="9.2",
            eachPrice="32.05",
        )
        self.post(
            "sell",
            person=1,
            inputs=[
                dict(lot=3, count=3, netEach="9.2", eachPrice="42.05"),
                dict(lot=1, qty=10, price=4),
                dict(lot=2, qty=10, price=6),
            ],
            fees=[dict(name="发货", value="12.02")],
        )
        sale = self.state()["docs"][0]
        self.assertEqual(sale["revenue"], 22615)
        self.assertEqual(sum(x["expense"] for x in sale["slices"]), 1202)
        self.assertEqual(self.check()["totals"]["netSold"], 47600)
        self.post(
            "back", ref=sale["lines"][0]["id"], qty="9.2", note="退运", fees=[dict(name="退运费", value=1)]
        )
        self.assertEqual(nuts.financial(self.db, commodity="豆油")["profit"], 2000 - 100 - 697)
        self.post("reject", ref=1, qty=15, note="退回")
        self.post("fee", commodity=grains.SHARED, fees=[dict(name="水电", value=40)])
        self.post("loss", inputs=[dict(lot=1, qty=1), dict(lot=2, qty=1)], note="损耗")
        self.check()
        self.assertEqual(nuts.financial(self.db, commodity=grains.SHARED)["profit"], -4000)

    def test_crush_and_time_window(self):
        self.buy()
        self.post(
            "sort",
            dt="2024-09-06",
            person=1,
            process="压榨",
            method="value",
            inputs=[dict(lot=1, qty=100)],
            outputs=[
                dict(commodity="豆油", qty=20, price=5, grade="散装"),
                dict(commodity="豆粕", qty=75, price=2, grade="散装"),
            ],
            waste=5,
            fees=[dict(name="加工", value=10)],
        )
        self.assertEqual([x["cost"] for x in self.state()["stock"]], [12400, 18600])
        self.check()
        self.assertEqual(portfolio.overview(self.db, DT, DT)["totals"]["cost"], 30000)
        r = portfolio.overview(self.db, "2024-09-06", "2024-09-06")
        self.assertEqual((r["totals"]["processing"], r["totals"]["yieldQty"]), (100000, 95000))
        nuts.undo(self.db, 1, dict(id=2, reason="复核"))
        self.assertEqual(self.check()["totals"]["cost"], 30000)

    def test_multi_input_requires_products(self):
        self.buy()
        self.buy("芝麻")
        with self.assertRaises(ValueError):
            self.post(
                "sort",
                inputs=[dict(lot=1, qty=20), dict(lot=2, qty=20)],
                outputs=[dict(qty=40, grade="成品")],
            )
        self.assertEqual(self.check()["totals"]["qty"], 200000)

    def test_scoped_residual(self):
        self.buy()
        self.buy("芝麻")
        self.post("fee", commodity=grains.SHARED, fees=[dict(name="水电", value=80)])
        plan = dict(commodity="芝麻", plans={"2": dict(qty=100000, cost=30000, price=4)})
        result = nuts.scenario(self.db, plan)
        self.assertEqual((result["base"], result["expected"]), ("3.0000", 10000))
        with self.assertRaises(ValueError):
            nuts.scenario(self.db, dict(plan, commodity="黄豆"))

    def test_legacy_migration(self):
        self.buy("花生米", fees=[dict(name="运费", value=2)])
        self.post("sell", person=1, inputs=[dict(lot=1, qty=50, price=4)])
        self.post("fee", commodity="花生米", fees=[dict(name="电费", value=10)])
        before = self.state()["totals"]
        self.db.executescript("DROP TABLE grain_slices; ALTER TABLE nut_lots DROP COLUMN commodity;")
        production.initialize(self.db)
        production.initialize(self.db)
        self.assertEqual(self.check()["items"][0]["name"], "花生米")
        self.assertEqual(nuts.financial(self.db, commodity="花生米"), before)

    def test_futures_rates_and_transaction(self):
        r = quote()
        self.assertEqual(r["contract"], "PK2501")
        self.assertEqual(r["settle"], 800000)
        self.assertEqual(r["volume"], 0)
        for kw in [
            dict(unit="元/斤"),
            dict(contract="A501"),
            dict(contract="PK主连"),
            dict(contract="PK413"),
            dict(contract="PK2301"),
            dict(settle="0"),
        ]:
            with self.assertRaises(ValueError):
                quote(**kw)
        futures.save(self.db, 1, [r])
        self.assertEqual(futures.save(self.db, 1, [r])["duplicate"], 1)
        with self.assertRaises(ValueError), transaction(self.db):
            futures.save(self.db, 1, [quote(contract="A2501"), quote(settle=8100)])
        futures.spot(
            self.db,
            1,
            dict(day=DT, commodity="花生米", grade="净粮", unit="元/斤", price="4.12", source="核录"),
        )
        data = futures.market(self.db, "花生米")
        self.assertEqual(len(data["futures"]), 1)
        self.assertEqual(data["spots"][0]["price"], 824000)

    def test_actual_spot_by_grade(self):
        self.buy()
        self.buy()
        self.post("sell", person=1, inputs=[dict(lot=1, qty=20, price=4), dict(lot=2, qty=30, price=5)])
        self.assertEqual(futures.market(self.db, "黄豆")["spots"][0]["price"], 920000)
        nuts.undo(self.db, 1, dict(id=3, reason="复核"))
        self.assertFalse(futures.market(self.db, "黄豆")["spots"])

    def test_processing_limits_and_quote(self):
        self.buy()
        futures.save(self.db, 1, [quote(contract="Y2501", settle=8800)])
        plan = dict(
            commodity="黄豆",
            qty=100,
            lot=1,
            available=100000,
            cost=30000,
            goal=10,
            processFee=5,
            outputs=[
                dict(commodity="豆油", quote=1, basis=-200, qty=20),
                dict(commodity="豆粕", price=3, qty=75),
            ],
        )
        r = processing.trial(self.db, plan)
        self.assertEqual(
            (r["cost"], r["waste"], r["profit"], r["floor"], r["target"], r["ceiling"]),
            (30000, 5000, 600, "4.0000", "4.5000", "2.9600"),
        )
        plan["outputs"][0]["commodity"] = "芝麻"
        with self.assertRaises(ValueError):
            processing.trial(self.db, plan)
        self.assertEqual(self.state()["totals"]["cost"], 30000)

    def test_day_file_headers(self):
        with patch(
            "app.futures.fetch",
            return_value="郑州商品交易所 2024-09-05\n合约代码|今收盘|今结算|昨结算|成交量(手)|持仓量\nPK501|0|8,100|8,110|0|50\n小计|0|0|0|0|0",
        ):
            r = futures.czce(DT)
            self.assertEqual(len(r), 1)
            self.assertIsNone(r[0]["close"])
            with self.assertRaises(ValueError):
                futures.czce("2024-09-06")


class MarketSession(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.app = temporary_app(Path(folder.name) / "temp.sqlite")

    def post(self, route, **kw):
        return self.client.post("/api/" + route, json=kw, headers={"X-CSRF-Token": self.token})

    def login(self, username):
        self.client = self.app.test_client()
        self.token = self.client.get("/api/me").json["csrf"]
        self.assertEqual(self.post("login", username=username, password=PASSWORDS[username]).status_code, 200)
        self.token = self.client.get("/api/me").json["csrf"]

    def test_external_preview_then_apply(self):
        self.login("admin")
        secret = uuid4().hex
        data = dict(
            name="接入校验",
            url="https://example.org/daily",
            auth="key",
            secret=secret,
            method="GET",
            fields="dt,id,price,c,p,v,i,u",
            path="data.rows",
        )
        self.assertEqual(self.post("connections/futures", **data).status_code, 200)
        self.assertNotIn(secret, self.client.get("/api/connections").text)
        with patch(
            "app.futures.fetch",
            return_value={"data": {"rows": [dict(dt=DT, id="A2501", price=4500, u="元/吨")]}},
        ) as fetch:
            preview = self.post("futures/preview", channel="custom", start=DT, end=DT).json
            self.assertEqual(fetch.call_args.args[2]["X-API-Key"], secret)
        self.assertFalse(self.client.get("/api/futures?commodity=黄豆").json["futures"])
        self.assertEqual(self.post("futures/apply", code=preview["code"]).json["inserted"], 1)
        self.assertEqual(self.post("futures/apply", code=preview["code"]).status_code, 400)
        self.assertEqual(self.post("connections/futures", clear=True).status_code, 200)
        self.assertFalse(self.client.get("/api/connections").json["futures"])
        with self.assertRaises(ValueError):
            connections.configure("futures", dict(data, fields="a,b,c,d"))

    def test_board_and_permissions(self):
        self.login("viewer")
        for path in [
            "grains",
            "futures/spot",
            "futures/preview",
            "futures/apply",
            "futures/manual",
            "futures/remove",
            "connections/futures",
        ]:
            self.assertEqual(self.post(path).status_code, 403)
        self.assertEqual(self.client.get("/api/board?start=2020-01-01&end=2024-01-01").status_code, 400)
        r = self.client.get("/api/board", query_string=dict(start=today(), end=today())).json
        self.assertGreater(r["totals"]["qty"], 0)
        self.assertIn("general", r)
        self.assertEqual({x["name"] for x in r["benchmarks"]}, set(grains.CATALOG))
        self.assertEqual(len({x["hs"] for x in r["benchmarks"]}), 38)
        self.assertEqual(len({x["fao"] for x in r["benchmarks"]}), 37)
        self.assertNotIn("M", next(x for x in r["benchmarks"] if x["name"] == "黄瓜")["flows"]["2025"])
        self.assertNotIn(
            "general",
            self.client.get(
                "/api/board", query_string=dict(start=today(), end=today(), commodity="花生米")
            ).json,
        )
