import json
import re
from urllib.parse import urlsplit

from werkzeug.security import generate_password_hash

from .common import D, day, grams, key, money, now, text, token
from .ledger import ROLES, audit, one, rows
from .pricing import analyze


def maintain(db, uid, area, data):
    pk = key(data["id"]) if data.get("id") else None
    if area == "products":
        identity = tuple(
            text(data.get(k), label, 40)
            for k, label in [("name", "品名"), ("origin", "产地"), ("spec", "规格")]
        )
        cat = text(data.get("category"), "分类", 20)
        alert = grams(data.get("threshold", 0))
        if pk:
            old = one(db, "SELECT * FROM products WHERE id=?", (pk,))
            if identity != (old["name"], old["origin"], old["spec"]):
                used = any(
                    db.execute(f"SELECT 1 FROM {t} WHERE product=?", (pk,)).fetchone()
                    for t in ("quotes", "documents", "plans")
                )
                if used:
                    raise ValueError("该商品已关联历史资料，改变品名、产地或规格请新建商品")
            db.execute(
                "UPDATE products SET name=?,origin=?,spec=?,category=?,threshold=? WHERE id=?",
                (*identity, cat, alert, pk),
            )
        else:
            defaults = dict(
                qty="",
                cost="",
                price="",
                pack=0,
                unit=0,
                loss=0,
                rate=0,
                margin=0,
                fixed=0,
                why="新建商品，请按实际采购、包装及费用条件设定。",
            )
            pk = db.execute(
                "INSERT INTO products(name,origin,spec,category,threshold,defaults) VALUES(?,?,?,?,?,?)",
                (*identity, cat, alert, json.dumps(defaults)),
            ).lastrowid
            db.execute("INSERT INTO stock(product) VALUES(?)", (pk,))
        audit(db, uid, "商品维护", f"#{pk} {' · '.join(identity)}，预警 {alert} 克")
    elif area == "parties":
        name, kind = text(data.get("name"), "单位名称"), data.get("kind")
        contact = text(data.get("contact"), "联系方式", 60, True)
        if kind not in ("customer", "supplier"):
            raise ValueError("请选择单位类型")
        if pk:
            old = one(db, "SELECT * FROM parties WHERE id=?", (pk,))
            if kind != old["kind"]:
                raise ValueError("不能修改往来类型")
            db.execute("UPDATE parties SET name=?,contact=? WHERE id=?", (name, contact, pk))
        else:
            pk = db.execute(
                "INSERT INTO parties(kind,name,contact) VALUES(?,?,?)", (kind, name, contact)
            ).lastrowid
        audit(db, uid, "往来维护", f"#{pk} {name}")
    else:
        raise ValueError("维护类型无效")


def toggle(db, uid, area, pk):
    if area not in ("parties", "products"):
        raise ValueError("维护类型无效")
    obj = one(db, f"SELECT name,active FROM {area} WHERE id=?", (pk,))
    if (
        obj["active"]
        and area == "products"
        and one(db, "SELECT qty FROM stock WHERE product=?", (pk,))["qty"]
    ):
        raise ValueError("仍有结存的商品不能停用")
    db.execute(f"UPDATE {area} SET active=1-active WHERE id=?", (pk,))
    audit(db, uid, "停用" if obj["active"] else "启用", obj["name"])


def quote_add(db, uid, data):
    p = one(db, "SELECT * FROM products WHERE id=? AND active=1", (key(data.get("product")),))
    source = text(data.get("source"), "批发市场来源", 60)
    url = text(data.get("url"), "来源网址", 500)
    if urlsplit(url).scheme != "https" or not urlsplit(url).hostname:
        raise ValueError("请填写可核查的 HTTPS 来源网址")
    if data.get("basis") not in ("毛重", "净重") or data.get("unit") != "公斤":
        raise ValueError("只接收明确毛重或净重的每公斤批发报价")
    if any(data.get(k) != p[k] for k in ("name", "origin", "spec")):
        raise ValueError("品名、产地、规格必须与商品档案一致")
    low, avg, high = [money(data.get(k), "报价", "0.01") for k in ("low", "avg", "high")]
    if not low <= avg <= high:
        raise ValueError("报价须符合低价 ≤ 均价 ≤ 高价")
    when = day(data.get("day"))
    db.execute(
        """INSERT INTO quotes(product,day,source,url,name,origin,spec,low,avg,high,basis)
                VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
        (p["id"], when, source, url, p["name"], p["origin"], p["spec"], low, avg, high, data["basis"]),
    )
    audit(db, uid, "添加手录报价", f"{when} {source} {p['name']}")


def calculate(db, data):
    p = one(
        db,
        """SELECT p.*,s.qty,s.amount FROM products p JOIN stock s ON s.product=p.id
                  WHERE p.id=? AND active=1""",
        (key(data.get("product")),),
    )
    q = None
    if data.get("quote"):
        q = one(
            db,
            """SELECT * FROM quotes WHERE id=? AND product=? AND name=? AND origin=? AND spec=?""",
            (key(data["quote"]), p["id"], p["name"], p["origin"], p["spec"]),
            "报价与商品或规格不符",
        )
    basis = text(data.get("allocation"), "分摊依据", 120, True)
    stock = data.get("mode") == "stock"
    if stock and data.get("balance") != [p["qty"], p["amount"]]:
        raise ValueError("库存已发生变化，请刷新后重新读取成本")
    result = analyze(data, q, (p["amount"], p["qty"]) if stock else None)
    if D(result["params"]["fixed"]) and not basis:
        raise ValueError("请说明固定费用分摊依据，避免重复归集")
    if stock and grams(result["params"]["qty"]) > p["qty"]:
        result["notes"].append("计划投入超过现有库存，仅用于未来配货试算。")
    result.update(
        product=p["id"],
        label=f"{p['name']} · {p['origin']} · {p['spec']}",
        quote=q,
        allocation=basis,
        mode="stock" if stock else "custom",
        balance=[p["qty"], p["amount"]],
        ts=now(),
        model="CVP-1.0",
    )
    return result


def save_plan(db, uid, data, result):
    title = text(data.get("title"), "方案名称")
    db.execute(
        """INSERT INTO plans(title,product,snapshot,author,ts,token) VALUES(?,?,?,?,?,?)""",
        (
            title,
            result["product"],
            json.dumps(result, ensure_ascii=False),
            uid,
            result["ts"],
            token(data.get("token")),
        ),
    )
    audit(db, uid, "保存分析", title)


def compare_cases(db):
    result = []
    for row in rows(db, "SELECT id,title,snapshot FROM plans ORDER BY id DESC"):
        snap = json.loads(row.pop("snapshot"))
        row.update({k: snap[k] for k in ("label", "mode", "ts", "params", "summary", "quote", "market")})
        result.append(row)
    return result


def case_table(results):
    table = [
        [
            "方案名称",
            "保存时间",
            "商品",
            "成本来源",
            "投入量 kg",
            "单位成本",
            "损耗率 %",
            "单位变费",
            "分摊固定费",
            "收入费率 %",
            "目标利润率 %",
            "包装占比 %",
            "试售单价",
            "保本价",
            "目标价",
            "预计利润",
            "报价来源",
            "行情日期",
            "折净均价",
            "目标可行性",
            "来源网址",
        ]
    ]
    for row in results:
        p, s, q, m = row["params"], row["summary"], row["quote"] or {}, row["market"] or {}
        table.append(
            [
                row["title"],
                row["ts"],
                row["label"],
                "库存均价" if row["mode"] == "stock" else "自填成本",
                *(
                    p[k]
                    for k in ("qty", "cost", "loss", "unit", "fixed", "rate", "margin", "pack", "price")
                ),
                s["base_cent"],
                s["target_cent"],
                s["profit"],
                q.get("source"),
                q.get("day"),
                m.get("avg"),
                m.get("status"),
                q.get("url"),
            ]
        )
    return table


def manage_user(db, uid, data):
    pk = key(data["id"]) if data.get("id") else None
    name = text(data.get("display"), "显示名", 20)
    role = data.get("role")
    enabled = int(bool(data.get("enabled", True)))
    if role not in ROLES:
        raise ValueError("请选择角色")
    if pk == uid and (role != "admin" or not enabled):
        raise ValueError("不能停用或降级自己的管理员账号")
    pw = data.get("password")
    if (not pk or pw) and (not isinstance(pw, str) or not 12 <= len(pw.strip()) <= 100 or len(pw) > 100):
        raise ValueError("密码须为 12 至 100 个字符")
    if pk:
        old = one(db, "SELECT * FROM users WHERE id=?", (pk,))
        digest = generate_password_hash(pw) if pw else old["password"]
        db.execute(
            "UPDATE users SET display=?,role=?,enabled=?,password=?,version=version+1 WHERE id=?",
            (name, role, enabled, digest, pk),
        )
    else:
        login = text(data.get("username"), "账号", 32)
        if not re.fullmatch(r"[a-zA-Z0-9_]{3,32}", login):
            raise ValueError("账号仅支持 3 至 32 位字母、数字和下划线")
        db.execute(
            "INSERT INTO users(username,display,role,password) VALUES(?,?,?,?)",
            (login, name, role, generate_password_hash(pw)),
        )
    audit(db, uid, "账号维护", f"{name} · {ROLES[role]} · {'启用' if enabled else '停用'}")


def report(docs):
    totals = dict(revenue=0, cost=0, purchase=0, fees=0, loss=0, expense=0, profit=0, qty=0)
    products = {}
    for d in docs:
        if d["reversed_at"]:
            continue
        if d["kind"] == "expense":
            totals["expense"] += d["amount"]
            continue
        p = products.setdefault(d["product_label"], dict.fromkeys(totals, 0))
        if d["kind"] == "purchase":
            p["purchase"] += d["cost"]
        elif d["kind"] == "sale":
            p["revenue"] += d["amount"]
            p["qty"] += d["qty"]
            p["cost"] += d["cost"]
            p["fees"] += d["fee"]
        else:
            p["loss"] += d["cost"]
    for p in products.values():
        p["profit"] = p["revenue"] - p["cost"] - p["fees"] - p["loss"]
        for k, value in p.items():
            totals[k] += value
    totals["profit"] -= totals["expense"]
    return dict(totals=totals, products=products)
