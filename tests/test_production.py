"""正式账套的开通、安全检查与备份回读。所有文件只在临时目录创建。"""

import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from secrets import token_urlsafe
from unittest.mock import patch
from uuid import uuid4
from app import create_app
from restore import restore
from app.common import today
from app.ledger import connect


class Production(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        env = patch.dict("os.environ", HEHENG_PASSWORD="", HEHENG_DOMAIN="", HEHENG_MODE="demo")
        env.start()
        self.addCleanup(env.stop)
        self.path = Path(directory.name) / "business.sqlite"
        self.config = {"DATABASE": self.path, "TESTING": True}
        self.client = create_app(self.config).test_client()
        self.password = token_urlsafe(25)
        self.owner = dict(password=self.password, confirm=self.password, display="店主")

    def send(self, endpoint, data, client=None, ip="127.0.0.1"):
        client = client or self.client
        csrf = client.get("/api/me").json["csrf"]
        return client.post(
            "/api/" + endpoint,
            json=data,
            headers={"X-CSRF-Token": csrf},
            environ_overrides={"REMOTE_ADDR": ip},
        )

    def post(self, kind, **kw):
        return self.send("nuts/post", dict(kind=kind, day=today(), token=uuid4().hex, **kw))

    def test_empty_creation_and_once_only(self):
        with closing(connect(self.path)) as db:
            tables = [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")]
            self.assertTrue(all(not db.execute(f"SELECT 1 FROM {t} LIMIT 1").fetchone() for t in tables))
        self.assertTrue(self.client.get("/api/me").json["setup"])
        self.assertEqual(self.client.post("/api/setup", json=self.owner).status_code, 403)
        self.assertEqual(self.send("setup", self.owner, ip="192.0.2.1").status_code, 403)
        self.assertEqual(self.send("setup", {**self.owner, "confirm": "other"}).status_code, 400)
        self.assertEqual(
            self.send("setup", {**self.owner, "password": "weak", "confirm": "weak"}).status_code, 400
        )
        self.assertEqual(self.send("setup", self.owner).status_code, 200)
        self.assertEqual(self.send("setup", self.owner).status_code, 400)
        self.assertEqual(self.client.get("/api/feeds").json["cached"], {})
        self.assertEqual(self.client.get("/api/nuts").json["people"], [])
        self.assertEqual(self.client.get("/api/cases").json, [])
        self.assertEqual(self.client.get("/api/nuts").json["docs"], [])
        self.assertEqual(len(self.client.get("/api/admin").json["users"]), 1)
        self.assertFalse(self.client.get("/api/me").json["setup"])
        self.assertEqual(
            self.post("fee", simulated=True, fees=[dict(name="费用", value="1")]).status_code, 400
        )

    def test_logout_invalidates_the_session(self):
        self.send("setup", self.owner)
        session = self.client.get_cookie("heheng_business").value
        self.send("logout", {})
        self.client.set_cookie("heheng_business", session)
        self.assertEqual(self.client.get("/api/state").status_code, 401)

    def test_login_limit_and_public_lock(self):
        for _ in range(8):
            self.assertEqual(self.send("login", {}).status_code, 400)
        self.assertEqual(self.send("login", {}).status_code, 429)
        with patch.dict("os.environ", HEHENG_DOMAIN="market.invalid"):
            with self.assertRaisesRegex(ValueError, "控制台"):
                create_app(self.config)
        self.assertTrue(self.send("setup", self.owner).json["ok"])
        with patch.dict("os.environ", HEHENG_DOMAIN="market.invalid"):
            remote = create_app(self.config).test_client()
            self.assertEqual(remote.get("/api/me").status_code, 400)
            self.assertEqual(remote.get("/api/me", base_url="http://market.invalid").status_code, 400)
            url = "https://market.invalid"
            r = remote.get("/api/me", base_url=url)
            self.assertFalse(r.json["setup"])
            self.assertIn("Secure", r.headers["Set-Cookie"])
            self.assertEqual(
                remote.post(
                    "/api/setup", base_url=url, headers={"X-CSRF-Token": r.json["csrf"]}, json=self.owner
                ).status_code,
                403,
            )

    def test_opening_stock_and_backup(self):
        self.send("setup", self.owner)
        start = dict(reference="A", grade="原料", stage="raw", qty="60", totalCost="240.06")
        self.assertEqual(self.post("opening", **start).status_code, 200)
        self.assertEqual(self.post("opening", **start).status_code, 400)
        self.assertEqual(
            self.post(
                "opening", **{**start, "reference": "B", "stage": "finished", "grade": "成品"}
            ).status_code,
            200,
        )
        t = self.client.get("/api/nuts").json["totals"]
        self.assertEqual((t["profit"], t["outlay"], t["qty"], t["cost"]), (0, 0, 120000, 48012))
        backup = self.path.parent / "backups" / "business" / (today() + ".sqlite")
        self.assertTrue(backup.is_file())
        with closing(sqlite3.connect(backup)) as db:
            self.assertEqual(db.execute("PRAGMA integrity_check").fetchone()[0], "ok")
            self.assertEqual(db.execute("SELECT COUNT(*) FROM nut_docs").fetchone()[0], 0)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM users").fetchone()[0], 1)
        self.assertEqual(
            self.post(
                "sell",
                newPerson=dict(name="购买方", role="食品厂"),
                inputs=[dict(lot=2, qty="30", price="5")],
            ).status_code,
            200,
        )
        r = self.send("backup", {})
        self.assertNotIn(self.password.encode(), r.data)
        saved = self.path.parent / "saved.sqlite"
        saved.write_bytes(r.data)
        restored = self.path.parent / "restored" / "business.sqlite"
        restore(saved, restored)
        with self.assertRaisesRegex(ValueError, "已存在账套"):
            restore(saved, restored)
        for path in (restored, self.path):
            c = create_app({**self.config, "DATABASE": path}).test_client()
            self.assertTrue(
                self.send("login", dict(username="admin", password=self.password), client=c).json["ok"]
            )
            t = c.get("/api/state").json["peanuts"]
            self.assertEqual(
                (t["profit"], t["revenue"], t["qty"], t["cost"]), (2997, 15000, 90000, 36009)
            )
            self.assertIn("期初原批号", self.send("nuts/export", {}, client=c).data.decode("utf-8-sig"))

    def test_no_old_book_or_incorrect_permissions(self):
        with self.assertRaises(ValueError):
            create_app({**self.config, "DEMO": True})
        self.send("setup", self.owner)
        password = token_urlsafe(24)
        self.assertTrue(
            self.send(
                "users", dict(role="staff", username="operator", display="经办", password=password)
            ).json["ok"]
        )
        self.send("logout", {})
        self.assertTrue(self.send("login", dict(username="operator", password=password)).json["ok"])
        self.assertEqual(
            self.post(
                "opening", reference="A", grade="原料", stage="raw", qty="60", totalCost="240.06"
            ).status_code,
            400,
        )
        self.assertEqual(self.client.get("/api/nuts").json["docs"], [])
        self.assertTrue(self.post("fee", fees=[dict(name="费用", value="1")]).json["id"])
        with closing(connect(self.path)) as db:
            with self.assertRaises(sqlite3.IntegrityError):
                db.execute("UPDATE nut_docs SET simulated=1")
            db.execute("PRAGMA ignore_check_constraints=ON")
            db.execute("UPDATE nut_docs SET simulated=1")
        with self.assertRaisesRegex(ValueError, "非正式"):
            create_app(self.config)
