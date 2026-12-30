"""正式账套的创建、校验及每日首笔写入前的本地快照。"""

import os
import sqlite3
import time
from threading import Lock
from collections import deque
from werkzeug.security import generate_password_hash
from .common import text, today
from .ledger import ROOT, audit, transaction


def create_owner(db, display, password):
    if db.execute("SELECT 1 FROM users").fetchone():
        raise ValueError("已设置管理员，请直接登录")
    display = text(display, "管理员称呼", 20)
    if not isinstance(password, str) or not 12 <= len(password.strip()) <= 100 or len(password) > 100:
        raise ValueError("密码须为 12 至 100 位，首尾空格不计入最小长度")
    uid = db.execute(
        "INSERT INTO users(username,display,role,password) VALUES('admin',?,'admin',?)",
        (display, generate_password_hash(password)),
    ).lastrowid
    audit(db, uid, "开通正式账套")
    return uid


def initialize(db, password=None):
    tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if tables:
        required = {
            "users",
            "documents",
            "products",
            "quotes",
            "stock",
            "events",
            "audit",
            "nut_docs",
            "nut_people",
            "nut_lines",
            "nut_lots",
            "plans",
            "parties",
            "feed_runs",
            "market_cache",
        }
        if not required.issubset(tables):
            raise ValueError("账套结构不完整，请核对数据库路径和备份")
        for t in ("documents", "nut_docs"):
            if db.execute(f"SELECT 1 FROM {t} WHERE simulated<>0 LIMIT 1").fetchone():
                raise ValueError("该文件含非正式单据，不能作为正式账套打开")
        if db.execute("SELECT 1 FROM quotes WHERE source_id GLOB '[0-9]*' LIMIT 1").fetchone():
            raise ValueError("检测到旧版随附报价，请单独核对旧账套")
        if (
            db.execute("PRAGMA quick_check").fetchone()[0] != "ok"
            or db.execute("PRAGMA foreign_key_check").fetchone()
        ):
            raise ValueError("数据库校验失败，请保留文件并核对备份")
        if not db.execute("SELECT 1 FROM users").fetchone() and any(
            db.execute(f"SELECT 1 FROM {t} LIMIT 1").fetchone() for t in required
        ):
            raise ValueError("账套中已有数据但缺少账号，请检查备份")
    db.executescript((ROOT / "app/schema.sql").read_text(encoding="utf-8"))
    with transaction(db):
        if "variety" not in {r[1] for r in db.execute("PRAGMA table_info(nut_lots)")}:
            db.execute("ALTER TABLE nut_lots ADD COLUMN variety TEXT NOT NULL DEFAULT ''")
        if "commodity" not in {r[1] for r in db.execute("PRAGMA table_info(nut_lots)")}:
            db.execute("ALTER TABLE nut_lots ADD COLUMN commodity TEXT NOT NULL DEFAULT '花生米'")
            db.execute(
                """INSERT INTO grain_slices SELECT d.id,'花生米',COALESCE(sum(x.qty),0),COALESCE(sum(x.cost),0),d.revenue,d.cogs,d.expense,d.outlay,coalesce(json_extract(d.data,'$.fees'),'{}') FROM nut_docs d LEFT JOIN nut_lines x ON x.doc=d.id GROUP BY d.id"""
            )
        if db.execute(
            "SELECT 1 FROM nut_docs d WHERE NOT EXISTS (SELECT 1 FROM grain_slices g WHERE g.doc=d.id) LIMIT 1"
        ).fetchone():
            raise ValueError("品类分摊记录缺失，请核对备份")
        if password and not db.execute("SELECT 1 FROM users").fetchone():
            create_owner(db, "管理员", password)
        if (
            db.execute("SELECT 1 FROM users").fetchone()
            and not db.execute("SELECT 1 FROM users WHERE role='admin' AND enabled=1").fetchone()
        ):
            raise ValueError("账套缺少可用管理员，请核对备份")


class DailyBackup:
    def __init__(self, path):
        self.folder = path.parent / "backups" / path.stem
        self.lock = Lock()

    def save(self, db):
        dest = self.folder / (today() + ".sqlite")
        if dest.exists():
            return
        with self.lock:
            if dest.exists():
                return
            self.folder.mkdir(exist_ok=True, parents=True)
            temp = dest.with_suffix(".part")
            target = sqlite3.connect(temp)
            try:
                db.backup(target)
                if (
                    target.execute("PRAGMA integrity_check").fetchone()[0] != "ok"
                    or target.execute("PRAGMA foreign_key_check").fetchone()
                ):
                    raise ValueError("本地快照校验失败，请检查磁盘及账套")
            finally:
                target.close()
            os.replace(temp, dest)


class LoginLimit:
    """仅限制连续失败的来源，成功登录后重置。"""

    def __init__(self):
        self.lock = Lock()
        self.history = {}

    def admit(self, address):
        with self.lock:
            now = time.monotonic()
            if len(self.history) > 1024:
                self.history = {k: q for k, q in self.history.items() if q and q[-1] > now - 60}
            q = self.history.setdefault(address, deque())
            while q and q[0] <= now - 60:
                q.popleft()
            if len(q) >= 8:
                return False
            q.append(now)
            return True

    def clear(self, address):
        with self.lock:
            self.history.pop(address, None)
