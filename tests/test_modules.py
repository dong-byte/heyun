"""金额与重量守恒、权限、数据源和会话测试，无需公网或真实密钥。"""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4
from app import connections, feeds, nuts
from book_fixture import temporary_app, PASSWORDS
from app.common import today
from app.ledger import ROOT, connect, transaction


class PeanutBooks(unittest.TestCase):
    def setUp(self):
        self.db = connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript((ROOT / "app/schema.sql").read_text(encoding="utf8"))
        self.db.execute(
            "INSERT INTO users(username,display,role,password) VALUES('admin','负责人','admin','test')"
        )
        nuts.person(
            self.db, 1, dict(name="老李", role="卖粮户", extra=[dict(name="村组", value="六组")])
        )
        self.buy = dict(
            person=1,
            gross=605,
            tare=100,
            weightUnit="公斤",
            bags=20,
            per="0.5",
            grade="原料",
            price="4.25",
            fees=[dict(name="到仓", value=50)],
        )

    def post(self, kind, **d):
        with transaction(self.db):
            return nuts.post_nut(self.db, 1, dict(kind=kind, day=today(), token=uuid4().hex, **d))

    def state(self):
        return nuts.nut_state(self.db)

    def test_deductions(self):
        self.post("buy", **self.buy)
        d = self.state()["docs"][0]
        self.assertEqual(
            (d["data"]["net"], d["lines"][0]["amount"], d["outlay"]), (1000000, 425000, 430000)
        )
        self.assertEqual(self.state()["totals"]["profit"], 0)
        for change in [{"bags": 0}, {"gross": 100}, {"per": 100}, {"bags": 1.2}]:
            with self.assertRaises(ValueError):
                self.post("buy", **{**self.buy, **change})
        self.assertEqual(len(self.state()["docs"]), 1)

    def test_two_prices_on_one_vehicle(self):
        self.post("buy", **self.buy, splits=[dict(grade="小粒", weight=200, unitPrice="3.5")])
        self.assertEqual([s["cost"] for s in self.state()["stock"]], [344000, 71000])
        with self.assertRaises(ValueError):
            self.post("buy", **self.buy, splits=[dict(grade="小粒", weight=1000, unitPrice="3.5")])
        self.assertEqual(len(self.state()["docs"]), 1)

    def test_combined_grade_sale_and_returns(self):
        self.post("buy", **self.buy)
        self.post("buy", **self.buy)
        self.post(
            "sort",
            inputs=[dict(lot=1, qty=500), dict(lot=2, qty=500)],
            outputs=[dict(grade="大粒", qty=600, price=6), dict(grade="小粒", qty=300, price=4)],
            method="value",
            waste=100,
            fees=[dict(name="人工", value=100)],
        )
        self.assertEqual([x["cost"] for x in self.state()["stock"]], [215000, 215000, 330000, 110000])
        self.post(
            "sell",
            person=1,
            inputs=[dict(lot=3, qty=500, price=6), dict(lot=4, qty=300, price=4)],
            fees=[dict(name="运费", value=50)],
        )
        self.assertEqual(self.state()["totals"]["profit"], 30000)
        self.post("back", ref=7, qty=100, note="退货", fees=[dict(name="退运费", value=20)])
        self.assertEqual(self.state()["totals"]["profit"], 23000)
        self.post("fee", fees=[dict(name="电费", value=100), dict(name="工具", value=10)])
        self.assertEqual(self.state()["totals"]["profit"], 12000)
        self.post("back", ref=7, qty=400, note="余量退回")
        with self.assertRaises(ValueError):
            self.post("back", ref=7, qty=1, note="超退")
        self.assertEqual(self.state()["stock"][-1]["cost"], 330000)
        self.assertEqual(self.state()["totals"]["profit"], -8000)
        with self.assertRaises(ValueError):
            nuts.undo(self.db, 1, dict(id=3, reason="先撤销加工"))

    def test_purchase_return_and_undo(self):
        self.post("buy", **self.buy)
        self.post("reject", ref=1, qty=200, note="水分", fees=[dict(name="运费", value=10)])
        self.assertEqual(self.state()["totals"]["profit"], -2000)
        self.assertEqual(self.state()["totals"]["cost"], 344000)
        nuts.undo(self.db, 1, dict(id=2, reason="撤销"))
        self.assertEqual(self.state()["totals"]["cost"], 430000)
        self.post("loss", inputs=[dict(lot=1, qty=750)], note="受潮")
        with self.assertRaises(ValueError):
            self.post("reject", ref=1, qty=300, note="库存不足")
        self.assertEqual(self.state()["totals"]["profit"], -322500)

    def test_weight_and_atomicity(self):
        self.post("buy", **self.buy)
        with self.assertRaises(ValueError):
            self.post(
                "sell", person=1, inputs=[dict(lot=1, qty=800, price=5), dict(lot=1, qty=201, price=6)]
            )
        with self.assertRaises(ValueError):
            self.post(
                "sort", inputs=[dict(lot=1, qty=1000)], outputs=[dict(grade="大", qty=980)], waste=10
            )
        self.assertEqual(len(self.state()["docs"]), 1)
        self.post(
            "sort",
            inputs=[dict(lot=1, qty=1000)],
            outputs=[dict(grade="甲", qty=333), dict(grade="乙", qty=333), dict(grade="丙", qty=333)],
            waste=1,
        )
        self.assertEqual(sum(x["cost"] for x in self.state()["stock"]), 430000)
        self.post("sell", person=1, inputs=[dict(lot=i, qty=333, price=5) for i in [2, 3, 4]])
        self.assertEqual(self.state()["stock"], [])
        self.assertEqual(self.state()["totals"]["profit"], 69500)

    def test_residual_price_after_resupply(self):
        self.post("buy", **self.buy)
        self.post("sell", person=1, inputs=[dict(lot=1, qty=500, price=5)])
        self.post("buy", **self.buy)
        p = {
            "1": dict(qty=500000, cost=215000, loss=0, price=5),
            "2": dict(qty=1000000, cost=430000, loss=10, price=4),
        }
        r = nuts.scenario(self.db, dict(plans=p, target=800, future=100))
        self.assertEqual(
            (r["base"], r["goal"], r["increment"], r["expected"]), ("4.4286", "5.0000", "4.6786", -10000)
        )
        self.assertEqual(r["lots"][0]["floor"], "5.2000")
        p["1"]["loss"] = p["2"]["loss"] = 100
        self.assertIsNone(nuts.scenario(self.db, dict(plans=p))["base"])
        p["1"]["qty"] = 45
        with self.assertRaises(ValueError):
            nuts.scenario(self.db, dict(plans=p))


class Integration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.app = temporary_app(Path(folder.name) / "test.sqlite")

    def setUp(self):
        self.login()

    def login(self, name="admin", pw=None):
        self.c = self.app.test_client()
        self.csrf = self.c.get("/api/me").json["csrf"]
        self.assertEqual(
            self.post("login", username=name, password=pw or PASSWORDS[name]).status_code, 200
        )
        self.csrf = self.c.get("/api/me").json["csrf"]

    def post(self, route, **kw):
        return self.c.post("/api/" + route, json=kw, headers={"X-CSRF-Token": self.csrf})

    def test_role_and_redaction(self):
        self.login("viewer")
        s = self.c.get("/api/nuts").json
        self.assertEqual(s["people"], [])
        self.assertTrue(all(not x["plate"] and not x["data"]["extra"] for x in s["docs"]))
        for path in [
            "nuts/people",
            "nuts/post",
            "nuts/undo",
            "feeds/apply",
            "connections/model",
            "model/test",
        ]:
            self.assertEqual(self.post(path).status_code, 403)
        self.assertEqual(self.post("feeds/query", channel="peanut").status_code, 403)
        self.assertEqual(self.c.get("/api/connections").status_code, 403)
        self.assertIn("累计保本", self.post("chat", scope="nuts", question="怎样保本").json["answer"])

    def test_model_isolation_and_memory(self):
        secret = "session-only-test-string"
        self.assertTrue(
            self.post("connections/model", provider="deepseek", model="testing", secret=secret).json[
                "ok"
            ]
        )
        self.assertNotIn(secret, self.c.get("/api/connections").text)
        self.assertNotIn(secret, self.c.get_cookie("heheng_business").value)
        with patch(
            "app.connections.fetch", return_value={"choices": [{"message": {"content": "答复"}}]}
        ) as fake:
            self.assertTrue(self.post("model/test").json["ok"])
            for q in ["问题一", "问题二"]:
                self.assertEqual(
                    self.post("chat", scope="nuts", mode="model", question=q).json["answer"], "答复"
                )
            payload = fake.call_args.args[1]
            self.assertEqual(len(payload["messages"]), 4)
            for s in ["138****", "王师傅", "豫Q", secret]:
                self.assertNotIn(s, str(payload))
            self.post("chat", clear=True)
            self.post("chat", scope="none", mode="model", question="新会话")
            self.assertEqual(len(fake.call_args.args[1]["messages"]), 2)
        self.assertNotIn(secret.encode(), self.post("backup").data)
        sid = self.csrf
        self.post("logout")
        self.assertNotIn(sid, self.app.extensions["connections"].data)
        self.login()
        self.assertIsNone(self.c.get("/api/connections").json["model"])

    def test_reject_private_and_plaintext(self):
        for url in [
            "http://a.com",
            "https://a.com?secret=x",
            "https://abc@abc.com",
            "https://localhost",
        ]:
            with self.assertRaises(ValueError):
                connections.endpoint(url)
        with self.assertRaises(ValueError):
            connections._public_socket(("127.0.0.1", 443), 1)

    def test_custom_preview_and_dedup(self):
        r = self.post(
            "connections/feed",
            name="集贸测试",
            url="https://example.com/api",
            method="GET",
            auth="key",
            secret="test-key-only",
            path="result.items",
            fields="date,product,place,size,unit,weight,lo,mean,hi",
        )
        self.assertEqual(r.status_code, 200)
        q = dict(
            date=today(),
            product="西红柿",
            place="云南",
            size="普通",
            unit="公斤",
            weight="净重",
            lo=2,
            mean=3,
            hi=4,
        )
        data = dict(
            result=dict(
                items=[q, {**q, "weight": "未知"}, {**q, "unit": "箱"}, {**q, "place": "另一产地"}]
            )
        )
        with patch("app.feeds.fetch", return_value=data) as fake:
            for i in [1, 0]:
                r = self.post("feeds/query", channel="custom", start=today(), end=today()).json
                self.assertEqual((r["total"], r["valid"], len(r["matches"])), (4, 2, 1))
                self.assertEqual(fake.call_args.args[2], {"X-API-Key": "test-key-only"})
                self.assertEqual(self.post("feeds/apply", code=r["code"]).json["inserted"], i)
                self.assertEqual(self.post("feeds/apply", code=r["code"]).status_code, 400)
            q["mean"] = 3.5
            self.assertEqual(
                self.post("feeds/query", channel="custom", start=today(), end=today()).json["conflicts"],
                1,
            )
        self.assertEqual(len(self.c.get("/api/cases").json), 0)

    def test_weighted_public_reference(self):
        v = dict(marketCode="3202014", productName="花生", businessDate=today() + " 09:12:03")
        a = dict(v, id="a", businessPrice=8, businessVolume=100)
        b = dict(v, id="b", businessPrice=10, businessVolume=300)
        with patch("app.feeds.fetch", return_value=dict(data=[a, a, b])):
            self.assertEqual(feeds.get_moa("deals", "")[0]["price"], "9.5000")

    def test_scenario_and_exports(self):
        state = self.c.get("/api/nuts").json
        self.assertEqual(state["totals"]["profit"], 0)
        plans = {str(x["id"]): dict(qty=x["qty"], cost=x["cost"], price=5) for x in state["stock"]}
        self.assertIn(
            "售完累计利润",
            self.post("nuts/scenario", plans=plans, download=True).data.decode("utf-8-sig"),
        )
        self.assertIn("每包扣重", self.post("nuts/export").data.decode("utf-8-sig"))
        self.assertIn(
            "两账合计",
            self.post("export/report?start=2000-01-01&end=" + today()).data.decode("utf-8-sig"),
        )
