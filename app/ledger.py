"""按商品倒序冲销。所有写操作在外层 IMMEDIATE 事务中执行。"""

import json
import sqlite3
from contextlib import contextmanager
from decimal import Decimal as D
from pathlib import Path

from .common import day, fixed, grams, key, money, now, rounded, text, token

ROOT = Path(__file__).resolve().parents[1]
KINDS = {"purchase": "采购入库", "sale": "销售出库", "loss": "实际报损", "expense": "期间费用"}
ROLES = {"admin": "管理员", "staff": "业务员", "viewer": "只读用户"}


def connect(path):
    db = sqlite3.connect(path, timeout=10, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("PRAGMA synchronous=FULL")
    return db


@contextmanager
def transaction(db, write=True):
    db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
    try:
        yield
        db.commit()
    except BaseException:
        db.rollback()
        raise


def rows(db, sql, args=()):
    return [dict(row) for row in db.execute(sql, args)]


def one(db, sql, args=(), error="记录不存在或已停用"):
    row = db.execute(sql, args).fetchone()
    if row is None:
        raise ValueError(error)
    return dict(row)


def audit(db, uid, action, detail=""):
    db.execute(
        "INSERT INTO audit(ts,author,action,detail) VALUES (?,?,?,?)", (now(), uid, action, detail)
    )


def serial(doc):
    return {"purchase": "CG", "sale": "XS", "loss": "BS", "expense": "FY"}[
        doc["kind"]
    ] + f"{doc['id']:06d}"


def catalog(db):
    products = rows(
        db,
        """SELECT p.*, s.qty, s.amount, e.eq, e.ea FROM products p
        JOIN stock s ON s.product=p.id LEFT JOIN
        (SELECT product, SUM(delta_qty) eq, SUM(delta_amount) ea FROM events GROUP BY product) e
        ON e.product=p.id ORDER BY p.id""",
    )
    for p in products:
        p["consistent"] = (p.pop("eq") or 0, p.pop("ea") or 0) == (p["qty"], p["amount"])
        p["cost"] = fixed(D(p["amount"]) * 10 / p["qty"], 6) if p["qty"] else None
        p["defaults"] = json.loads(p["defaults"])
    return products


def movement(db, pid, did, reversal, ts, dq, da):
    db.execute("UPDATE stock SET qty=qty+?,amount=amount+? WHERE product=?", (dq, da, pid))
    db.execute(
        """INSERT INTO events(product,document,reversal,ts,delta_qty,delta_amount,after_qty,after_amount)
                SELECT product,?,?,?,?,?,qty,amount FROM stock WHERE product=?""",
        (did, reversal, ts, dq, da, pid),
    )


def post(db, data, uid):
    nonce = token(data.get("token"))
    if db.execute("SELECT 1 FROM documents WHERE token=?", (nonce,)).fetchone():
        raise ValueError("这张单据已过账，请勿重复提交")
    kind = data.get("kind")
    if kind not in KINDS:
        raise ValueError("请选择单据类型")
    when = day(data.get("day"))
    ts = now()
    note = text(data.get("note"), "用途或原因", 160, kind in ("purchase", "sale"))
    pid = party = None
    label = partner = ""
    qty = price = fee = cost = amount = 0
    if kind == "expense":
        amount = money(data.get("amount"), "费用金额", "0.01")
    else:
        pid = key(data.get("product"))
        p = one(
            db,
            """SELECT p.*,s.qty,s.amount FROM products p JOIN stock s ON s.product=p.id
                      WHERE p.id=? AND active=1""",
            (pid,),
        )
        label = f"{p['name']} · {p['origin']} · {p['spec']}"
        last = db.execute(
            "SELECT day FROM documents WHERE product=? AND reversed_at IS NULL ORDER BY id DESC LIMIT 1",
            (pid,),
        ).fetchone()
        if last and when < last["day"]:
            raise ValueError(f"该商品最近过账日为 {last['day']}，更早的业务请先倒序冲销后再补录")
        qty = grams(data.get("qty"), "0.001")
        if kind != "loss":
            party = key(data.get("party"))
            category = "supplier" if kind == "purchase" else "customer"
            partner = one(
                db,
                "SELECT name FROM parties WHERE id=? AND kind=? AND active=1",
                (party, category),
                "请选择有效的对应往来单位",
            )["name"]
            price = money(data.get("price"), "每公斤单价", "0.01")
            fee = money(data.get("fee", 0), "附加费用")
            amount = rounded(D(qty) * price / 1000)
            if amount < 1:
                raise ValueError("货款不足 0.01 元，无法按分入账")
        if kind == "purchase":
            cost = amount + fee
            if p["amount"] + cost > 9_000_000_000_000_000:
                raise ValueError("该商品库存金额超过上限")
        else:
            if qty > p["qty"]:
                raise ValueError(f"库存不足，当前可用 {fixed(D(p['qty']) / 1000, 3)} 公斤")
            # 部分出库按即时库存余额分配，最后一笔清完剩余分币。
            cost = p["amount"] if qty == p["qty"] else rounded(D(p["amount"]) * qty / p["qty"])
    did = db.execute(
        """INSERT INTO documents(token,day,kind,product,party,product_label,party_label,qty,
        price,amount,fee,cost,note,author,posted,simulated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (
            nonce,
            when,
            kind,
            pid,
            party,
            label,
            partner,
            qty,
            price,
            amount,
            fee,
            cost,
            note,
            uid,
            ts,
            0,
        ),
    ).lastrowid
    if pid:
        sign = 1 if kind == "purchase" else -1
        movement(db, pid, did, 0, ts, sign * qty, sign * cost)
    audit(db, uid, KINDS[kind], f"{serial({'id': did, 'kind': kind})} {label or note}")
    return did


def reverse(db, did, uid, reason):
    reason = text(reason, "冲销原因", 120)
    doc = one(db, "SELECT * FROM documents WHERE id=?", (did,))
    if doc["reversed_at"]:
        raise ValueError("该单据已冲销")
    ts = now()
    if doc["product"]:
        last = one(
            db,
            """SELECT id,kind FROM documents WHERE product=? AND reversed_at IS NULL
                       ORDER BY id DESC LIMIT 1""",
            (doc["product"],),
        )
        if last["id"] != did:
            raise ValueError(f"请按商品倒序冲销，先处理 {serial(last)}")
        event = one(db, "SELECT * FROM events WHERE document=? AND reversal=0", (did,))
        stock = one(db, "SELECT * FROM stock WHERE product=?", (doc["product"],))
        if stock["qty"] != event["after_qty"] or stock["amount"] != event["after_amount"]:
            raise ValueError("库存与事件快照不符，请核对后再冲销")
        movement(db, doc["product"], did, 1, ts, -event["delta_qty"], -event["delta_amount"])
    db.execute(
        "UPDATE documents SET reversed_at=?,reversed_by=?,reason=? WHERE id=?", (ts, uid, reason, did)
    )
    audit(db, uid, "单据冲销", f"{serial(doc)} {reason}")


def documents(db, start=None, end=None):
    sql = """SELECT d.*,u.display operator,r.display reverser FROM documents d
             JOIN users u ON u.id=d.author LEFT JOIN users r ON r.id=d.reversed_by"""
    args = ()
    if start:
        sql += " WHERE d.day BETWEEN ? AND ?"
        args = start, end
    result = rows(db, sql + " ORDER BY d.day DESC,d.id DESC", args)
    for item in result:
        item["serial"] = serial(item)
        item.pop("token")
    return result
