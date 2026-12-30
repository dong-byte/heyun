"""正式数据和凭据均不参与，覆盖产业链口径、权限及迁移。"""

from pathlib import Path
from decimal import Decimal as D
from secrets import token_urlsafe
import tempfile
import unittest
from uuid import uuid4
from app import chain, grains, futures, nuts, portfolio, production
from app.ledger import connect, transaction
from book_fixture import temporary_app, PASSWORDS
from recover_local import recover

DT = "2025-10-01"


class ChainTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "business.sqlite"
        self.app = temporary_app(self.path)
        self.client = self.app.test_client()
        self.db = connect(self.path)
        self.addCleanup(self.db.close)
        self.manual = dict(commodity="花生米", mode="buy", qty=1000, cost=3, price=4, reference="manual")

    def api(self, route, **kw):
        t = self.client.get("/api/me").json["csrf"]
        return self.client.post("/api/" + route, json=kw, headers={"X-CSRF-Token": t})

    def login(self, role="admin"):
        self.assertEqual(self.api("login", username=role, password=PASSWORDS[role]).status_code, 200)

    def post(self, kind, **kw):
        with transaction(self.db):
            nuts.post_nut(self.db, 1, dict(day=DT, kind=kind, token=uuid4().hex, **kw))

    def calc(self, **kw):
        return chain.analyze(self.db, dict(self.manual, **kw))

    def field(self):
        return dict(
            token=uuid4().hex,
            commodity="花生米",
            title="隔离",
            variety="甲",
            origin="田块",
            sow="2025-03-01",
            harvest="2025-08-01",
            area=3,
            raw=1200,
            output=800,
            inputs=[
                dict(label="种子", unit="包", qty=2, price=200),
                dict(label="肥料", unit="袋", qty=8, price=100),
            ],
            credit=200,
        )

    def test_catalog(self):
        self.assertEqual(len(grains.profiles(self.db)), 46)
        for name in grains.CATALOG:
            p = chain.profile(self.db, name)
            self.assertTrue(
                p.get("direct") or max(D(it[0]) for it in p["flows"]["2025"].values()) >= 50000, name
            )
            self.assertTrue(
                p["scope"] and p["process"] and p["production"]["2024"] and p["flows"]["2025"]["X"]
            )
            self.assertTrue(p["standards"])
            self.assertGreater(len(p["cycle"]), 3)
            self.assertEqual(self.calc(commodity=name)["base"], "3.0000")
        self.assertNotIn("M", chain.profile(self.db, "黄瓜")["flows"]["2025"])
        with self.assertRaises(ValueError):
            grains.item(self.db, "莲子")

    def test_guide_catalog_and_licenses(self):
        self.assertNotEqual(self.client.get("/api/academy").status_code, 200)
        self.login("viewer")
        data = self.client.get("/api/academy").get_json()
        self.assertEqual(set(data["products"]), set(grains.CATALOG))
        seen = set()
        for g in data["guides"]:
            self.assertGreaterEqual(len(g["steps"]), 6)
            self.assertGreaterEqual(len(g["photos"]), 3)
            self.assertEqual(sum(photo["cover"] for photo in g["photos"]), 1)
            self.assertTrue(g["refs"] and g["products"])
            for name in g["products"]:
                self.assertIn(g["crop"], data["products"][name]["routes"])
            for x in g["photos"]:
                self.assertTrue(1 <= x["stage"] <= len(g["steps"]))
                self.assertTrue(
                    x["caption"]
                    and x["artist"]
                    and x["url"].startswith("https://commons.wikimedia.org/wiki/File:")
                )
                self.assertTrue(
                    x["license"] == "Public domain" or x["rights"].startswith("https://creativecommons.org/")
                )
                self.assertNotIn(x["file"], seen)
                seen.add(x["file"])
                with self.client.get("/static/crops/" + x["file"]) as photo:
                    self.assertEqual(photo.data[8:12], b"WEBP")
        self.assertEqual(len(data["guides"]), 29)
        self.assertEqual(len(seen), 115)
        self.assertEqual(data["products"]["白砂糖"]["routes"], ["甘蔗", "甜菜"])
        self.assertNotEqual(data["products"]["橙子"]["routes"], data["products"]["橘子"]["routes"])

    def test_observations(self):
        self.login("staff")
        d = self.field()
        row = dict(stage="下针", day="2025-05-01", note="观察记录")
        for bad in [dict(row, stage="抽雄"), dict(row, day="2024-06-01"), dict(row, note="")]:
            self.assertEqual(self.api("chain/field", **d, observations=[bad]).status_code, 400)
        r = self.api("chain/field", **d, observations=[dict(row, stage="采挖与干燥", day="2025-08-03"), row])
        plan = self.calc(mode="field", fieldId=r.json["id"], qty=100)
        self.assertEqual(plan["farm"]["observations"][0], row)
        self.assertIn(["花生", "2025-05-01", "下针", "观察记录"], chain.plan_csv(plan))

    def test_moisture_mass_and_variable_fees(self):
        args = dict(
            wet=20,
            dry=10,
            dryFee=2,
            cleanLoss=10,
            loss=5,
            days=5,
            storage=4,
            cold=2,
            sorting=10,
            annual="3.65",
            delay=15,
        )
        r = self.calc(**args)
        self.assertEqual(
            r["flow"],
            dict(
                water="111.111",
                dried="888.889",
                discard="88.889",
                cleaned="800.000",
                other="40.000",
                total="240.000",
                loss="24.0000",
            ),
        )
        self.assertEqual(r["summary"]["s"], "760.000")
        self.assertEqual(r["pieces"]["烘干"], "10.00")
        self.assertEqual(r["pieces"]["资金占用"], "6.00")
        self.assertEqual(r["summary"]["total"], "3036.00")
        self.assertEqual(r["summary"]["profit"], "4.00")
        self.assertEqual(r["base"], "3.9948")
        self.assertEqual(r["ceiling"], "3.0039")
        self.assertTrue(any("脱水斤" in row for row in chain.plan_csv(r)))
        for item in r["changes"]:
            if item["factor"] in ("cost", "qty"):
                other = self.calc(**args, **{item["factor"]: item["value"].rstrip("0").rstrip(".")})
                self.assertEqual(other["summary"]["profit"], item["profit"])
        self.assertEqual(self.calc(wet=10, dry=10, dryFee=1)["base"], "3.0000")
        self.assertEqual(self.calc(commodity="苹果", cleanLoss=10, loss=10)["summary"]["s"], "810.000")
        for bad in [
            dict(wet=8),
            dict(dry=10),
            dict(dryFee=1),
            dict(wet=10, dry=11),
            dict(wet=100, dry=10),
            dict(wet=25, dry=12, commodity="豆油"),
            dict(cleanLoss=-1),
            dict(delay="1.2"),
            dict(cleanLoss=99, loss=99.99),
        ]:
            with self.assertRaises(ValueError):
                self.calc(**bad)

    def test_exact_price_boundaries(self):
        for moisture in range(11, 60):
            cost = D(100 - moisture) / 10
            plan = self.calc(wet=moisture, dry=10, cost=cost, price=9)
            self.assertEqual(plan["base"], "9.0000")
            self.assertEqual(plan["outcome"], "达到目标")
            self.assertEqual(plan["ceiling"], format(cost, ".4f"))
            self.assertEqual(plan["summary"]["profit"], "0.00")
            self.assertTrue(all(v["base"] == plan["base"] for v in plan["changes"] if v["baseline"]))
        self.assertEqual(self.calc(qty=1, cost=1, price=3)["summary"]["recovery"], "0.334")
        self.assertEqual(self.calc(qty=1, cost=1, price=3, fixed=4, unit="0.5")["summary"]["bq"], "2.667")

    def test_login_and_local_recovery(self):
        self.assertEqual(self.api("login", username="管理员", password=PASSWORDS["admin"]).status_code, 200)
        self.api("logout")
        self.db.execute("UPDATE users SET display='管理员' WHERE username='staff'")
        self.assertEqual(self.api("login", username="管理员", password=PASSWORDS["admin"]).status_code, 400)
        self.db.execute("UPDATE users SET display='viewer' WHERE username='staff'")
        self.db.execute("UPDATE users SET enabled=0 WHERE username='viewer'")
        self.assertEqual(self.api("login", username="viewer", password=PASSWORDS["staff"]).status_code, 400)
        self.assertEqual(self.api("login", username="ADMIN", password=PASSWORDS["admin"]).status_code, 200)
        with self.assertRaises(ValueError):
            recover(self.path, "short")
        fresh = token_urlsafe(19)
        recover(self.path, fresh)
        self.assertIsNone(self.client.get("/api/me").json["user"])
        self.assertEqual(self.api("login", username="admin", password=fresh).status_code, 200)
        self.assertEqual(len(list(self.path.parent.glob("backups/before-local-recovery*"))), 1)

    def test_investment(self):
        r = self.calc(
            qty=2000,
            days=10,
            storage=2,
            annual="3.65",
            pack="0.01",
            rate=5,
            loss=10,
            margin=10,
            energy=50,
            wear=20,
            shipping=100,
            returns=10,
            labor=200,
        )
        self.assertEqual(r["pieces"]["资金占用"], "6.00")
        self.assertEqual(r["pieces"]["仓储"], "20.00")
        self.assertEqual(r["summary"]["total"], "6424.00")
        self.assertEqual(r["summary"]["profit"], "416.00")
        self.assertEqual(len(r["changes"]), 35)
        self.assertGreaterEqual(D(r["base"]) * 1710, 6424)
        self.assertLess((D(r["base"]) - D("0.0001")) * 1710, 6424)
        self.assertGreaterEqual(1800 * (D("3.8") - D("0.01")) - 400 - 2000 * D(r["ceiling"]) * D("1.001"), 0)
        self.assertEqual(self.calc(margin=12, rate=2, price=1)["summary"]["bq"], None)
        for d in [dict(rate=91, margin=9), dict(loss=100), dict(price=0), dict(supply=2), dict(qty=-100)]:
            with self.assertRaises(ValueError):
                self.calc(**d)

    def test_fields_and_stock(self):
        self.login()
        field = self.field()
        res = self.api("chain/field", **field)
        self.assertEqual(res.status_code, 200, res.json)
        i = res.json["id"]
        self.assertEqual(self.api("chain/field", **field).status_code, 400)
        r = self.calc(mode="field", fieldId=i, qty=400, cost=100)
        self.assertEqual((r["farm"]["days"], r["base"]), (153, "1.2500"))
        for wrong in [
            dict(mode="field", fieldId=i, commodity="大豆"),
            dict(mode="field", fieldId=i, qty=801),
        ]:
            with self.assertRaises(ValueError):
                self.calc(**wrong)
        pid = nuts.person(self.db, 1, dict(name="临时甲", role="卖粮户"))
        self.post(
            "buy",
            commodity="花生米",
            price=3,
            person=pid,
            gross=150,
            tare=50,
            bags=0,
            per=0,
            grade="净粮",
            fieldId=i,
            variety="甲",
            origin="田块",
        )
        x = self.db.execute("SELECT * FROM nut_stock ORDER BY id DESC").fetchone()
        d = dict(mode="stock", lot=x["id"], qty=50, available=100000, book=30000, cost=99)
        self.assertEqual(self.calc(**d)["base"], "3.0000")
        self.assertEqual(self.calc(**d)["farm"]["id"], i)
        self.post("sell", person=pid, inputs=[dict(lot=x["id"], qty=10, price=4)])
        with self.assertRaises(ValueError):
            self.calc(**d)
        self.post(
            "sort",
            inputs=[dict(lot=x["id"], qty=20)],
            process="筛分",
            method="weight",
            outputs=[dict(commodity="花生米", qty=20, grade="大粒")],
            waste=0,
        )
        self.assertEqual(
            self.db.execute("SELECT variety FROM nut_stock ORDER BY id DESC").fetchone()[0], "甲"
        )
        self.assertIn("甲 · 大粒", [y["grade"] for y in portfolio.overview(self.db, DT, DT)["grades"]])
        self.assertEqual(
            self.calc(reference="deal", grade="净粮", variety="甲", dealDay=DT, dealPrice=800000)["price"],
            "4.000000",
        )
        self.assertEqual(chain.varieties(self.db, "花生米")[0]["sold"], 10000)
        self.assertEqual(futures.market(self.db, "花生米")["spots"][0]["grade"], "甲 · 净粮")

    def test_price_sources(self):
        futures.save(
            self.db, 1, [futures.quote(dict(contract="PK601", day=DT, settle=8000, unit="元/吨"), "测试", "")]
        )
        q = dict(reference="future", quote=1, basis=-200)
        self.assertEqual(self.calc(**q)["price"], "3.900000")
        with self.assertRaises(ValueError):
            self.calc(**q, commodity="芝麻")
        with self.assertRaises(ValueError):
            self.calc(**q, standard="郑商所〔2026〕171号")
        futures.spot(
            self.db,
            1,
            dict(commodity="花生米", grade="甲 · 净粮", price=4, unit="元/斤", source="验收", day=DT),
        )
        self.assertEqual(self.calc(reference="spot", spot=1, variety="甲", grade="净粮")["price"], "4.000000")
        with self.assertRaises(ValueError):
            self.calc(reference="spot", spot=1, grade="净粮", variety="乙")
        self.assertEqual(self.calc(reference="export", usd=1000, fx=7, route="测试")["exportFloor"], "857.15")
        self.db.execute("UPDATE quotes SET basis='净重' WHERE id=1")
        r = self.calc(reference="wholesale", commodity="西红柿", grade="普通", origin="云南", marketId=1)
        self.assertEqual(r["marketBand"]["interval"], "无可行区间")
        self.assertEqual(r["price"], "1.000000")

    def test_grades(self):
        x = dict(label="含油率%", lo=45, hi=46, strict=True, actual=46)
        self.assertEqual(self.calc(checks=[x])["status"], "偏离")
        self.assertEqual(self.calc(checks=[dict(x, actual=45)])["status"], "符合所填范围")
        self.assertEqual(self.calc(checks=[dict(x, actual="")])["status"], "待检测")
        a = self.calc(supply="-0.5", reason="情景")
        self.assertEqual(a["beforeSupply"], "1000.00")
        self.assertEqual(a["summary"]["profit"], "500.00")
        self.assertEqual(a["base"], "3.0000")

    def test_auth_and_snapshot(self):
        self.assertEqual(self.client.get("/api/chain").status_code, 401)
        self.login("viewer")
        self.assertEqual(self.api("chain/field", **self.field()).status_code, 403)
        self.assertEqual(self.api("chain/trial", **self.manual).status_code, 200)
        self.assertEqual(self.api("chain/plan", **self.manual).status_code, 403)
        self.api("logout")
        self.login("staff")
        r = self.api("chain/plan", **self.manual, title="=校验", token=uuid4().hex)
        self.assertEqual(r.status_code, 200)
        i = r.json["id"]
        snap = self.client.get("/api/chain/plan/" + str(i)).json
        self.assertEqual(snap["base"], "3.0000")
        self.assertIn("'=校验", self.api("chain/export", planId=i).data.decode("utf8"))

    def test_upgrade_without_variety(self):
        self.db.execute("ALTER TABLE nut_lots DROP COLUMN variety")
        production.initialize(self.db)
        production.initialize(self.db)
        self.assertTrue(all(r[0] == "" for r in self.db.execute("SELECT variety FROM nut_lots")))
