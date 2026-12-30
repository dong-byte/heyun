"""禾衡 HTTP 接口。写入统一执行身份、权限与 CSRF 检查。"""

import csv
import io
import json
import os
import secrets
import sqlite3
import tempfile
import urllib.request
from datetime import timedelta
from functools import wraps
from pathlib import Path

from flask import Flask, g, jsonify, render_template, request, send_file, session
from werkzeug.security import check_password_hash, generate_password_hash

from .common import D, day, fixed, key, today
from .ledger import (
    KINDS,
    ROOT,
    audit,
    catalog,
    connect,
    documents,
    one,
    post,
    reverse,
    rows,
    serial,
    transaction,
)
from .production import initialize, create_owner, DailyBackup, LoginLimit
from . import nuts, modules, grains
from .services import (
    calculate,
    case_table,
    compare_cases,
    maintain,
    manage_user,
    quote_add,
    report,
    save_plan,
    toggle,
)


def create_app(config=None):
    app = Flask(__name__)
    domain = os.getenv("HEHENG_DOMAIN", "").strip().lower()
    app.config.update(
        PUBLIC_DOMAIN=domain,
        SESSION_COOKIE_SECURE=bool(domain),
        DATABASE=ROOT / "instance" / "business.sqlite",
        SECRET_KEY=secrets.token_hex(32),
        MAX_CONTENT_LENGTH=65536,
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Strict",
        PERMANENT_SESSION_LIFETIME=timedelta(hours=8),
        MODEL=os.environ.get("HEHENG_OLLAMA", "").strip(),
        TRUSTED_HOSTS=[domain] if domain else ["localhost", "127.0.0.1"],
        SESSION_COOKIE_NAME="heheng_business",
    )
    app.config.update(config or {})
    app.json.ensure_ascii = False
    path = Path(app.config["DATABASE"])
    path.parent.mkdir(parents=True, exist_ok=True)
    if app.config.get("DEMO") or path.name.lower() == "demo.sqlite":
        raise ValueError("正式版只接受独立业务账套")
    if (not path.exists() or path.stat().st_size == 0) and (path.parent / "backups" / path.stem).exists():
        raise ValueError("发现历史备份但主账套缺失或为空。请检查文件路径并恢复账套。")
    db = connect(path)
    try:
        initialize(db, os.environ.get("HEHENG_PASSWORD"))
        if domain and not db.execute("SELECT 1 FROM users").fetchone():
            raise ValueError("公网模式需先在服务器控制台创建管理员")
    finally:
        db.close()
    backups = DailyBackup(path)
    attempts = LoginLimit()

    def local_setup():
        return (
            not app.config["PUBLIC_DOMAIN"]
            and request.remote_addr in ("127.0.0.1", "::1")
            and not any(
                k in request.headers
                for k in (
                    "Forwarded",
                    "X-Forwarded-For",
                    "X-Real-IP",
                    "X-Forwarded-Host",
                    "X-Forwarded-Proto",
                )
            )
        )

    @app.before_request
    def security():
        if request.routing_exception is not None:
            return
        if domain and not request.is_secure:
            return jsonify(error="服务器账套仅允许通过 HTTPS 访问"), 400
        if not request.path.startswith("/api/"):
            return
        if "csrf" not in session:
            session["csrf"] = secrets.token_urlsafe(24)
        if request.method == "POST":
            if not secrets.compare_digest(request.headers.get("X-CSRF-Token", ""), session["csrf"]):
                return jsonify(error="页面已过期，请刷新重试"), 403
            g.data = request.get_json(silent=True)
            if not isinstance(g.data, dict):
                raise ValueError("请求格式有误")
            if g.data.get("simulated") or g.data.get("demo"):
                raise ValueError("正式账套只允许登记实际业务")
        g.db = connect(path)
        g.user = None
        if session.get("uid") and app.extensions["connections"].active():
            row = g.db.execute(
                """SELECT id,username,display,role FROM users
                               WHERE id=? AND enabled=1 AND version=?""",
                (session["uid"], session.get("version")),
            ).fetchone()
            if row:
                g.user = dict(row)
        if not g.user and request.endpoint not in ("login", "me", "setup"):
            return jsonify(error="请重新登录"), 401

        if (
            g.user
            and request.method == "POST"
            and request.endpoint
            in (
                "new_doc",
                "undo",
                "change",
                "switch",
                "add_quote",
                "save",
                "account",
                "password",
                "people_write",
                "nuts_post",
                "nuts_undo",
                "feed_apply",
                "feed_query",
                "add_grain",
                "future_apply",
                "future_manual",
                "spot_manual",
                "market_remove",
                "chain_field",
                "chain_plan",
            )
        ):
            try:
                backups.save(g.db)
            except (OSError, sqlite3.Error) as e:
                app.logger.error("每日快照创建失败 %s", e)
                return jsonify(error="每日快照创建失败，请检查存储空间或目录权限，本次尚未写入"), 503

    @app.teardown_request
    def teardown(_):
        if "db" in g:
            g.db.close()

    @app.after_request
    def headers(response):
        response.headers["X-Heheng"] = "business"
        response.headers["Cache-Control"] = "no-store" if request.path.startswith("/api/") else "no-cache"
        response.headers.update(
            {
                "X-Content-Type-Options": "nosniff",
                "X-Frame-Options": "DENY",
                "Referrer-Policy": "no-referrer",
                "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
            }
        )
        return response

    @app.errorhandler(ValueError)
    def invalid(error):
        return jsonify(error=str(error)), 400

    @app.errorhandler(sqlite3.IntegrityError)
    def conflict(_):
        return jsonify(error="记录重复或数据约束冲突，请检查后重新提交"), 409

    @app.errorhandler(sqlite3.OperationalError)
    def unavailable(error):
        app.logger.warning("数据库操作失败 %s", error)
        return jsonify(error="数据库暂时不可用，请稍后重试"), 503

    def write(*roles):
        def decorator(fn):
            @wraps(fn)
            def wrapped(**kw):
                with transaction(g.db):
                    user = one(
                        g.db,
                        "SELECT id,role FROM users WHERE id=? AND enabled=1 AND version=?",
                        (g.user["id"], session["version"]),
                        "权限已经变更，请重新登录",
                    )
                    if user["role"] not in roles:
                        return jsonify(error="当前角色没有此操作权限"), 403
                    return fn(g.db, user["id"], g.data, **kw) or jsonify(ok=True)

            return wrapped

        return decorator

    @app.get("/")
    def home():
        return render_template("index.html")

    @app.get("/api/me")
    def me():
        return jsonify(
            user=g.user,
            csrf=session["csrf"],
            setup=local_setup() and not g.db.execute("SELECT 1 FROM users").fetchone(),
            remote=bool(domain),
            today=today(),
            model=bool(app.config["MODEL"]),
        )

    @app.post("/api/setup")
    def setup():
        if not local_setup():
            return jsonify(error="仅允许在服务器本机开通管理员"), 403
        with transaction(g.db):
            if g.data.get("password") != g.data.get("confirm"):
                raise ValueError("两次密码输入不一致")
            uid = create_owner(g.db, g.data.get("display"), g.data.get("password"))
        session.clear()
        session.update(uid=uid, version=1, csrf=secrets.token_urlsafe(24))
        session.permanent = True
        app.extensions["connections"].current()
        return jsonify(ok=True)

    @app.post("/api/login")
    def login():
        if not attempts.admit(request.remote_addr):
            return jsonify(error="登录尝试过多，请在一分钟后重试"), 429
        login_name = str(g.data.get("username", "")).strip()
        # 账号优先。即便账号已停用也不能回退到别人的同名称呼。
        u = g.db.execute("SELECT * FROM users WHERE username=? COLLATE NOCASE", (login_name,)).fetchone()
        if u is None and login_name:
            by_display = g.db.execute(
                "SELECT * FROM users WHERE display=? COLLATE NOCASE LIMIT 2", (login_name,)
            ).fetchall()
            if len(by_display) == 1:
                u = by_display[0]
        if (
            not u
            or not u["enabled"]
            or not check_password_hash(u["password"], str(g.data.get("password", "")))
        ):
            return jsonify(
                error="账号或密码有误，或账号已停用。称呼重名时请使用账号，首位管理员账号是 admin。"
            ), 400
        attempts.clear(request.remote_addr)
        app.extensions["connections"].forget()
        session.clear()
        session.update(uid=u["id"], version=u["version"], csrf=secrets.token_urlsafe(24))
        session.permanent = True
        app.extensions["connections"].current()
        audit(g.db, u["id"], "登录")
        return jsonify(ok=True)

    @app.post("/api/logout")
    def logout():
        audit(g.db, g.user["id"], "退出")
        app.extensions["connections"].forget()
        session.clear()
        return jsonify(ok=True)

    @app.post("/api/password")
    @write("admin", "staff", "viewer")
    def password(db, uid, data):
        u = one(db, "SELECT * FROM users WHERE id=?", (uid,))
        if not check_password_hash(u["password"], str(data.get("old", ""))):
            raise ValueError("原密码不正确")
        pw = data.get("password")
        if not isinstance(pw, str) or not 12 <= len(pw.strip()) <= 100 or len(pw) > 100:
            raise ValueError("密码须为 12 至 100 位")
        db.execute(
            "UPDATE users SET password=?,version=version+1 WHERE id=?", (generate_password_hash(pw), uid)
        )
        session["version"] += 1
        audit(db, uid, "修改密码")

    @app.get("/api/state")
    def state():
        db = g.db
        with transaction(db, False):
            return jsonify(
                farmLinks=rows(
                    db,
                    "SELECT id,title,variety,commodity,json_extract(payload,'$.origin') origin FROM chain_records WHERE kind='field' ORDER BY id DESC",
                )
                if g.user["role"] != "viewer"
                else [],
                profiles=grains.profiles(db),
                outputs=sorted(grains.SECONDARY),
                symbols=grains.SYMBOLS,
                peanuts=nuts.financial(db),
                nutCount=db.execute("SELECT COUNT(*) FROM nut_docs WHERE reversed IS NULL").fetchone()[0],
                products=catalog(db),
                parties=rows(
                    db,
                    "SELECT id, name, kind, active, '' contact FROM parties ORDER BY id"
                    if g.user["role"] == "viewer"
                    else "SELECT * FROM parties ORDER BY id",
                ),
                quotes=rows(db, "SELECT * FROM quotes ORDER BY day DESC,id DESC"),
                docs=documents(db),
                today=today(),
            )

    @app.post("/api/docs")
    @write("staff", "admin")
    def new_doc(db, uid, data):
        did = post(db, data, uid)
        return jsonify(id=did, serial=serial({"id": did, "kind": data["kind"]}))

    @app.post("/api/reverse/<int:did>")
    @write("admin")
    def undo(db, uid, data, did):
        reverse(db, did, uid, data.get("reason"))

    @app.post("/api/maintain/<area>")
    @write("staff", "admin")
    def change(db, uid, data, area):
        maintain(db, uid, area, data)

    @app.post("/api/toggle/<area>/<int:pk>")
    @write("admin")
    def switch(db, uid, data, area, pk):
        toggle(db, uid, area, pk)

    @app.post("/api/quotes")
    @write("staff", "admin")
    def add_quote(db, uid, data):
        quote_add(db, uid, data)

    @app.get("/api/events/<int:pid>")
    def events(pid):
        return jsonify(
            rows(
                g.db,
                """SELECT e.*,d.kind,d.day,d.note,d.reason FROM events e
                       JOIN documents d ON d.id=e.document WHERE e.product=? ORDER BY e.id DESC""",
                (pid,),
            )
        )

    def period():
        start = day(request.args.get("start"))
        end = day(request.args.get("end"))
        if start > end:
            raise ValueError("开始日期不能晚于结束日期")
        return start, end

    @app.get("/api/report")
    def period_report():
        with transaction(g.db, False):
            dates = period()
            return jsonify(**report(documents(g.db, *dates)), peanuts=nuts.financial(g.db, *dates))

    @app.post("/api/analyze")
    def analysis():
        with transaction(g.db, False):
            return jsonify(calculate(g.db, g.data))

    @app.get("/api/cases")
    def cases():
        with transaction(g.db, False):
            return jsonify(compare_cases(g.db))

    @app.post("/api/plans")
    @write("staff", "admin")
    def save(db, uid, data):
        save_plan(db, uid, data, calculate(db, data))

    @app.get("/api/plans")
    def plans():
        result = rows(
            g.db,
            """SELECT p.id,p.title,p.ts,p.snapshot,u.display FROM plans p
                       JOIN users u ON u.id=p.author ORDER BY p.id DESC""",
        )
        for row in result:
            snap = json.loads(row.pop("snapshot"))
            row.update(label=snap["label"], summary=snap["summary"], mode=snap["mode"])
        return jsonify(result)

    @app.get("/api/plans/<int:pk>")
    def snapshot(pk):
        item = one(g.db, "SELECT title,snapshot FROM plans WHERE id=?", (pk,))
        return jsonify(title=item["title"], **json.loads(item["snapshot"]))

    @app.get("/api/admin")
    def admin():
        if g.user["role"] != "admin":
            return jsonify(error="仅管理员可见"), 403
        return jsonify(
            users=rows(g.db, "SELECT id,username,display,role,enabled FROM users"),
            log=rows(
                g.db,
                """SELECT a.*,u.display FROM audit a LEFT JOIN users u ON u.id=a.author
                               ORDER BY a.id DESC LIMIT 500""",
            ),
        )

    @app.post("/api/users")
    @write("admin")
    def account(db, uid, data):
        manage_user(db, uid, data)
        if data.get("id") and key(data["id"]) == uid:
            session["version"] += 1

    @app.post("/api/backup")
    def backup():
        if g.user["role"] != "admin":
            return jsonify(error="仅管理员可备份"), 403
        audit(g.db, g.user["id"], "数据库备份")
        with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
            file = Path(tmp) / "backup.sqlite"
            target = sqlite3.connect(file)
            try:
                g.db.backup(target)
                if target.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                    raise ValueError("备份完整性检查失败")
            finally:
                target.close()
            return attachment(file.read_bytes(), f"heheng-{today()}.sqlite")

    @app.post("/api/export/<area>")
    def export(area):
        data = g.data
        table = []
        if area == "docs":
            table.append(
                [
                    "单号",
                    "日期",
                    "业务",
                    "商品",
                    "往来单位",
                    "净重kg",
                    "单价",
                    "货款或期间费",
                    "附加费",
                    "库存成本",
                    "说明",
                    "状态",
                    "来源",
                    "操作员",
                    "冲销原因",
                ]
            )
            for d in documents(g.db):
                if data.get("ids") is not None and d["id"] not in data["ids"]:
                    continue
                table.append(
                    [
                        d["serial"],
                        d["day"],
                        KINDS[d["kind"]],
                        d["product_label"],
                        d["party_label"],
                        fixed(D(d["qty"]) / 1000, 3),
                        *(fixed(D(d[k]) / 100) for k in ("price", "amount", "fee", "cost")),
                        d["note"],
                        "已冲销" if d["reversed_at"] else "已过账",
                        "手录",
                        d["operator"],
                        d["reason"],
                    ]
                )
        elif area == "stock":
            table.append(["商品", "产地", "规格", "净重kg", "库存金额", "均价", "预警线kg", "核对"])
            for p in catalog(g.db):
                table.append(
                    [
                        p["name"],
                        p["origin"],
                        p["spec"],
                        fixed(D(p["qty"]) / 1000, 3),
                        fixed(D(p["amount"]) / 100),
                        p["cost"],
                        fixed(D(p["threshold"]) / 1000, 3),
                        "相符" if p["consistent"] else "异常",
                    ]
                )
        elif area == "report":
            start, end = period()
            r = report(documents(g.db, start, end))
            table = [
                ["期间", start, end],
                ["项目", "采购含费", "销售收入", "销售成本", "销售费", "实际损耗", "期间费用", "利润"],
            ]
            for label, row in [*r["products"].items(), ("合计", r["totals"])]:
                table.append(
                    [
                        label,
                        *(
                            fixed(D(row[k]) / 100)
                            for k in ("purchase", "revenue", "cost", "fees", "loss", "expense", "profit")
                        ),
                    ]
                )
            t = nuts.financial(g.db, start, end)
            table.extend(
                [
                    [],
                    ["业务", "销售净额", "已售成本", "费用与报损", "经营利润"],
                    [
                        "粮油业务",
                        *(fixed(D(t[k]) / 100) for k in ("revenue", "cogs", "expense", "profit")),
                    ],
                    ["两账合计利润", fixed(D(t["profit"] + r["totals"]["profit"]) / 100)],
                ]
            )
        elif area == "cases":
            with transaction(g.db, False):
                table = case_table(compare_cases(g.db))
        elif area == "analysis":
            r = (
                json.loads(one(g.db, "SELECT snapshot FROM plans WHERE id=?", (key(data["id"]),))["snapshot"])
                if data.get("id")
                else calculate(g.db, data)
            )
            table = [
                ["试算方案", r["label"], r["ts"], r["model"]],
                ["分摊依据", r["allocation"]],
                [
                    "投入量",
                    "投入成本",
                    "损耗%",
                    "单位变费",
                    "收入费率%",
                    "固定分摊",
                    "目标利润率%",
                    "包装%",
                    "试售价",
                ],
                [
                    r["params"][k]
                    for k in ("qty", "cost", "loss", "unit", "rate", "fixed", "margin", "pack", "price")
                ],
                ["保本报价", "目标报价", "利润", "保本销量", "保本销售额", "回收销量", "安全边际率%"],
                [
                    r["summary"][k]
                    for k in ("base_cent", "target_cent", "profit", "bq", "sales", "recovery", "safety")
                ],
            ]
            if r["quote"]:
                q, m = r["quote"], r["market"]
                table.extend(
                    [
                        ["行情来源", q["source"], q["day"], q["basis"], q["url"]],
                        ["折净低价", "折净均价", "折净高价", "均价利润", "成本上限", "可行性"],
                        [m[k] for k in ("low", "avg", "high", "profit", "cap", "status")],
                    ]
                )
            table.append(["因素", "值", "是否基准", "保本价", "目标价", "利润", "保本销量"])
            table.extend(
                [
                    [
                        v["label"],
                        v["value"],
                        "是" if v["baseline"] else "否",
                        v["base"],
                        v["target"],
                        v["profit"],
                        v["bq"],
                    ]
                    for v in r["experiments"]
                ]
            )
        else:
            raise ValueError("导出类型无效")
        audit(g.db, g.user["id"], "CSV 导出", area)
        return attachment(csv_bytes(table), f"{area}-{today()}.csv")

    @app.post("/api/explain")
    def explain():
        model = app.config["MODEL"]
        if not model:
            raise ValueError("本地模型未启用，可直接阅读下方公式诊断")
        r = calculate(g.db, g.data)
        facts = {k: r[k] for k in ("params", "summary", "market", "notes")}
        payload = dict(
            model=model,
            stream=False,
            options=dict(temperature=0.1, num_predict=480),
            messages=[
                dict(
                    role="system",
                    content="用简体中文解释试算定价结果，限180字。只引用提供的数值，区分毛净重、利润目标和实际风险，不预测市场，冲突时不给建议售价。",
                ),
                dict(role="user", content=json.dumps(facts, ensure_ascii=False)),
            ],
        )
        req = urllib.request.Request(
            "http://127.0.0.1:11434/api/chat",
            json.dumps(payload).encode(),
            {"Content-Type": "application/json"},
        )
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req, timeout=60) as res:
                answer = json.load(res)["message"]["content"]
        except (OSError, KeyError, ValueError, TypeError):
            raise ValueError("本地模型暂不可用，请检查 Ollama 服务和模型名。公式计算仍可使用。") from None
        return jsonify(answer=answer)

    modules.register(app, write, attachment, csv_bytes)
    return app


def csv_bytes(table):
    def clean(value):
        s = "" if value is None else str(value)
        if s.lstrip().startswith(("=", "+", "-", "@")):
            try:
                D(s)
            except ArithmeticError:
                return "'" + s
        return s

    out = io.StringIO(newline="")
    writer = csv.writer(out)
    for row in table:
        writer.writerow([clean(v) for v in row])
    return out.getvalue().encode("utf-8-sig")


def attachment(content, name):
    return send_file(
        io.BytesIO(content), download_name=name, as_attachment=True, mimetype="application/octet-stream"
    )
