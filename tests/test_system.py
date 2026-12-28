"""Independent calculation checks, transaction and HTTP acceptance tests."""

import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal as D
from pathlib import Path
from threading import Barrier
from uuid import uuid4

from app import create_app, csv_bytes
from app.common import today
from app.ledger import catalog, connect, documents, post, reverse, transaction
from app.pricing import analyze
from app.production import initialize
from book_fixture import temporary_app, product, PASSWORDS
from app.services import report, toggle

BASE = dict(
    qty=100, cost="1.80", loss=10, unit="0.20", fixed=18, rate=4, margin=16, price="3.00", pack=5
)


class Calculation(unittest.TestCase):
    def test_independent_example(self):
        # 90 kg, revenue 270, costs 180 + 18 + 18, commission 10.8.
        s = analyze(BASE)["summary"]
        for k, v in dict(
            s="90.000",
            base_cent="2.50",
            target_cent="3.00",
            profit="43.20",
            margin="16.00",
            cm="0.6800",
            bq="26.471",
            sales="79.41",
            recovery="73.881",
            safety="70.59",
            delta="63.529",
        ).items():
            self.assertEqual(s[k], v, k)
        self.assertEqual(analyze({**BASE, "price": "2.50"})["summary"]["profit"], "0.00")

    def test_cent_ceiling(self):
        for pct in (0, 1, 8, 25, 45):
            output = analyze({**BASE, "loss": pct})["summary"]
            s = 100 - pct
            for k, net in [("base_cent", D(".96")), ("target_cent", D(".8"))]:
                px = D(output[k])
                need = 198 + D(".20") * s
                self.assertGreaterEqual(px * s * net, need)
                self.assertLess((px - D(".01")) * s * net, need)

    def test_no_positive_contribution(self):
        s = analyze({**BASE, "price": "0.10"})["summary"]
        self.assertIsNone(s["bq"])
        self.assertIsNone(s["recovery"])
        self.assertIsNone(s["safety"])
        self.assertEqual(analyze({**BASE, "fixed": 0})["summary"]["bq"], "0.000")

    def test_invalid_input(self):
        for bad in [
            dict(loss=100),
            dict(qty=0),
            dict(qty="1.0001"),
            dict(margin=96),
            dict(rate=-1),
            dict(cost="NaN"),
            dict(price="1e10"),
            dict(pack=100),
            dict(fixed="Infinity"),
        ]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                analyze({**BASE, **bad})

    def test_35_experiments(self):
        r = analyze(BASE)["experiments"]
        self.assertEqual(len(r), 35)
        self.assertEqual(sum(x["baseline"] for x in r), 7)
        for k in ["cost", "loss", "fixed", "rate"]:
            vals = [D(x["base"]) for x in r if x["factor"] == k]
            self.assertTrue(all(a < b for a, b in zip(vals, vals[1:])))
        self.assertEqual(len({v["base"] for v in r if v["factor"] == "margin"}), 1)
        self.assertEqual(
            sum(v["baseline"] for v in analyze({**BASE, "rate": "99.99", "margin": 0})["experiments"]), 7
        )

    def test_market_basis_and_conflict(self):
        q = dict(low=190, avg=285, high=380, basis="毛重")
        m = analyze(BASE, q)["market"]
        self.assertEqual(m["avg"], "3.0000")
        self.assertEqual(m["profit"], "43.20")
        self.assertEqual(m["interval"], "2.50 – 4.00")
        self.assertEqual(m["cap"], "2.23")
        self.assertEqual(analyze(BASE, {**q, "basis": "净重"})["market"]["avg"], "2.8500")
        m = analyze({**BASE, "cost": 5}, q)["market"]
        self.assertIsNone(m["interval"])
        self.assertFalse(m["reaches"])


class Ledger(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.path = Path(cls.temp.name) / "ledger.db"
        cls.db = connect(cls.path)
        initialize(cls.db, PASSWORDS["admin"])
        product(cls.db)
        cls.db.executemany(
            "INSERT INTO parties(name,kind) VALUES(?,?)", [("甲", "supplier"), ("乙", "customer")]
        )

    @classmethod
    def tearDownClass(cls):
        cls.db.close()
        cls.temp.cleanup()

    def setUp(self):
        for t in ("events", "documents", "audit"):
            self.db.execute(f"DELETE FROM {t}")
        self.db.execute("UPDATE stock SET qty=0,amount=0")

    def entry(self, kind="purchase", db=None, **params):
        db = db or self.db
        d = dict(
            day=today(),
            kind=kind,
            product=1,
            party=1 if kind == "purchase" else 2,
            qty=10,
            price=2,
            token=uuid4().hex,
            note="测试",
        )
        with transaction(db):
            return post(db, {**d, **params}, 1)

    def stock(self):
        return tuple(self.db.execute("SELECT qty,amount FROM stock WHERE product=1").fetchone())

    def test_average_and_finance(self):
        self.entry(fee=1)
        self.entry(price=3, fee=1)
        self.assertEqual(self.stock(), (20000, 5200))
        self.entry("sale", qty=5, price=4, fee=1)
        self.entry("loss", qty=1)
        self.entry("expense", amount=2)
        self.assertEqual(self.stock(), (14000, 3640))
        self.assertTrue(catalog(self.db)[0]["consistent"])
        self.assertEqual(report(documents(self.db))["totals"]["profit"], 140)

    def test_rounding_and_depletion(self):
        self.entry(qty=3, price="0.33", fee="0.01")
        self.entry("sale", qty=1)
        self.assertEqual(self.stock(), (2000, 67))
        self.entry("sale", qty=1)
        self.assertEqual(self.stock(), (1000, 33))
        self.entry("loss", qty=1)
        self.assertEqual(self.stock(), (0, 0))

    def test_duplicate_oversell_backdate(self):
        nonce = uuid4().hex
        self.entry(token=nonce)
        for kw in [
            dict(token=nonce),
            dict(kind="sale", qty="10.001"),
            dict(day="2001-01-01"),
            dict(party=2),
        ]:
            with self.assertRaises(ValueError):
                self.entry(**kw)
        self.assertEqual(len(documents(self.db)), 1)
        self.assertEqual(self.stock(), (10000, 2000))

    def test_reverse_requires_order_and_keeps_history(self):
        a = self.entry()
        b = self.entry("sale", qty="1.111")
        with self.assertRaises(ValueError), transaction(self.db):
            reverse(self.db, a, 1, "跳过")
        with transaction(self.db):
            reverse(self.db, b, 1, "撤销销售")
            reverse(self.db, a, 1, "撤销采购")
        with self.assertRaises(ValueError), transaction(self.db):
            reverse(self.db, a, 1, "重复")
        self.assertEqual(self.stock(), (0, 0))
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM events").fetchone()[0], 4)

    def test_failure_after_balance_update(self):
        self.db.execute(
            "CREATE TRIGGER fail BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT,'abort'); END"
        )
        try:
            with self.assertRaises(sqlite3.IntegrityError):
                self.entry()
        finally:
            self.db.execute("DROP TRIGGER fail")
        self.assertEqual(documents(self.db), [])
        self.assertEqual(self.stock(), (0, 0))

    def test_idle_product_can_return_after_reversal(self):
        self.entry()
        last = self.entry("sale")
        with transaction(self.db):
            toggle(self.db, 1, "products", 1)
            reverse(self.db, last, 1, "恢复已出库商品")
            toggle(self.db, 1, "products", 1)
        self.assertEqual(self.stock(), (10000, 2000))
        self.assertEqual(catalog(self.db)[0]["active"], 1)

    def test_concurrent_sale(self):
        self.entry(qty=10)
        barrier = Barrier(2)

        def sell():
            db = connect(self.path)
            try:
                barrier.wait(timeout=4)
                self.entry("sale", db, qty=7)
                return True
            except ValueError as e:
                self.assertIn("库存不足", str(e))
                return False
            finally:
                db.close()

        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(sorted(pool.map(lambda _: sell(), range(2))), [False, True])
        self.assertEqual(self.stock(), (3000, 600))


class Http(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.path = Path(cls.temp.name) / "isolated.sqlite"
        cls.app = temporary_app(cls.path)

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def setUp(self):
        self.c = self.app.test_client()

    def send(self, path, **body):
        csrf = self.c.get("/api/me").json["csrf"]
        return self.c.post("/api/" + path, headers={"X-CSRF-Token": csrf}, json=body)

    def login(self, user="admin"):
        r = self.send(
            "login",
            username=user,
            password=PASSWORDS[user],
        )
        self.assertEqual(r.status_code, 200)

    def test_session_roles_csrf(self):
        self.assertEqual(self.c.get("/api/state").status_code, 401)
        self.login("viewer")
        self.assertEqual(self.c.post("/api/docs", json={}).status_code, 403)
        for p in ("docs", "users", "plans", "quotes", "reverse/1", "backup", "maintain/products"):
            self.assertEqual(self.send(p).status_code, 403)
        self.login("staff")
        self.assertEqual(self.send("reverse/1", reason="test").status_code, 403)
        self.assertEqual(self.c.get("/api/admin").status_code, 403)
        self.assertEqual(self.send("backup").status_code, 403)

    def test_quote_and_snapshot(self):
        self.login()
        p = self.c.get("/api/state").json["products"][0]
        d = {
            **BASE,
            "product": 1,
            "quote": 1,
            "allocation": "按场地周转",
            "mode": "stock",
            "balance": [p["qty"], p["amount"]],
        }
        self.assertEqual(self.send("analyze", **{**d, "quote": 2}).status_code, 400)
        self.assertEqual(self.send("analyze", **{**d, "allocation": ""}).status_code, 400)
        r = self.send("analyze", **d).json
        self.assertEqual(len(r["experiments"]), 35)
        self.assertEqual(self.send("plans", **d, title="试验", token=uuid4().hex).status_code, 200)
        self.assertEqual(p, self.c.get("/api/state").json["products"][0])
        self.assertEqual(self.c.get("/api/cases").json[0]["summary"], r["summary"])
        self.send(
            "docs",
            day=today(),
            kind="purchase",
            product=1,
            party=1,
            qty=100,
            price=10,
            token=uuid4().hex,
        )
        self.assertEqual(self.send("analyze", **d).status_code, 400)
        self.assertEqual(self.c.get("/api/plans/1").json["summary"], r["summary"])

    def test_market_input(self):
        self.login()
        d = dict(
            product=1,
            day=today(),
            name="西红柿",
            origin="云南",
            spec="普通",
            source="测试批发市场",
            unit="公斤",
            basis="净重",
            url="https://www.wbncp.com/",
            low=2,
            avg=3,
            high=4,
        )
        for kw in [dict(spec="精品"), dict(unit="袋"), dict(avg=5), dict(url="javascript:alert(1)")]:
            self.assertEqual(self.send("quotes", **{**d, **kw}).status_code, 400)
        self.assertEqual(self.send("quotes", **d).status_code, 200)

    def test_reference_cases(self):
        self.login("viewer")
        cases = self.c.get("/api/cases").json
        self.assertEqual([r["id"] for r in cases], [r["id"] for r in self.c.get("/api/plans").json])
        self.assertEqual(
            len(self.send("export/cases").data.decode("utf-8-sig").splitlines()), 1 + len(cases)
        )
        self.assertEqual(self.send("explain").status_code, 400)

    def test_account_revocation(self):
        self.login()
        self.assertEqual(
            self.send(
                "users", username="sample", display="测试账号", role="staff", password=PASSWORDS["staff"]
            ).status_code,
            200,
        )
        other = self.app.test_client()
        csrf = other.get("/api/me").json["csrf"]
        login = other.post(
            "/api/login",
            headers={"X-CSRF-Token": csrf},
            json=dict(username="sample", password=PASSWORDS["staff"]),
        )
        self.assertEqual(login.status_code, 200)
        uid = other.get("/api/me").json["user"]["id"]
        self.assertEqual(
            self.send("users", id=uid, display="测试账号", role="staff", enabled=False).status_code, 200
        )
        self.assertEqual(other.get("/api/state").status_code, 401)
        self.assertEqual(
            self.send("users", id=1, display="管理员", role="viewer", enabled=True).status_code, 400
        )

    def test_no_demo_data_in_business_book(self):
        from unittest.mock import patch

        with patch.dict("os.environ", HEHENG_PASSWORD="Temporary_only_123"):
            app = create_app({"DEMO": False, "DATABASE": Path(self.temp.name) / "business.sqlite"})
        client = app.test_client()
        me = client.get("/api/me").json
        self.assertFalse(me["setup"])
        r = client.post(
            "/api/login",
            headers={"X-CSRF-Token": me["csrf"]},
            json={"username": "admin", "password": "Temporary_only_123"},
        )
        self.assertEqual(r.status_code, 200)
        state = client.get("/api/state").json
        self.assertEqual(state["docs"], [])
        self.assertEqual(state["parties"], [])
        self.assertEqual(state["quotes"], [])
        self.assertEqual(state["products"], [])

    def test_backup_and_export(self):
        self.login()
        r = self.send("backup")
        self.assertTrue(r.data.startswith(b"SQLite format 3"))
        dest = Path(self.temp.name) / "restore.db"
        dest.write_bytes(r.data)
        db = connect(dest)
        try:
            self.assertFalse(db.execute("PRAGMA foreign_key_check").fetchall())
            self.assertTrue(all(p["consistent"] for p in catalog(db)))
        finally:
            db.close()
        self.assertIn("单号", self.send("export/docs").data.decode("utf-8-sig"))
        self.assertIn(b"'=SUM", csv_bytes([["=SUM(1)"]]))


if __name__ == "__main__":
    unittest.main()
