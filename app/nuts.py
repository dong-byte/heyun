"""粮油分批核算。单据与有符号的库存流水同事务入账，冲销保留原记录。"""

import json
from .common import D, day, fixed, key, money, now, number, rounded, text, today, token
from .ledger import audit, one, rows
from . import grains, portfolio

KINDS = {
    "opening": "期初库存",
    "buy": "过磅收购",
    "sort": "分级加工",
    "sell": "销售出库",
    "back": "销售退回",
    "reject": "采购退回",
    "loss": "报损",
    "fee": "经营费用",
}
ROLES = [
    "卖粮户",
    "收购商",
    "食品厂",
    "油厂",
    "粮站",
    "面粉厂",
    "米厂",
    "饲料厂",
    "经销商",
    "零售客户",
    "其他",
]


def pairs(raw):
    if not isinstance(raw, list) or len(raw) > 20:
        raise ValueError("自定义项目最多 20 项")
    out = {}
    for item in raw:
        if not isinstance(item, dict):
            raise ValueError("请检查自定义项目")
        if not item.get("name") and not item.get("value"):
            continue
        name = text(item.get("name"), "项目名", 24)
        if name in out:
            raise ValueError("项目名不能重复")
        value = item.get("value")
        out[name] = text(str(value) if type(value) in (int, float) else value, "项目内容", 120)
    return out


def person(db, uid, d):
    role = d.get("role")
    if role not in ROLES:
        raise ValueError("请选择客户类型")
    args = (
        text(d.get("name"), "客户称呼", 40),
        role,
        text(d.get("phone"), "电话", 32, True),
        text(d.get("place"), "产地或加工地点", 80, True),
        text(d.get("plate"), "车牌", 24, True),
        json.dumps(pairs(d.get("extra", [])), ensure_ascii=False),
    )
    if d.get("id"):
        pid = key(d["id"])
        one(db, "SELECT id FROM nut_people WHERE id=?", (pid,))
        db.execute(
            "UPDATE nut_people SET name=?,role=?,phone=?,place=?,plate=?,extra=? WHERE id=?",
            (*args, pid),
        )
    else:
        pid = db.execute(
            "INSERT INTO nut_people(name,role,phone,place,plate,extra) VALUES(?,?,?,?,?,?)", args
        ).lastrowid
    audit(db, uid, "粮油客户维护", f"档案 #{pid}")
    return pid


def qty(v, minimum="0.001"):
    return int(number(v, "重量（斤）", 3, minimum, 1000000) * 1000)


def price(v):
    return number(v, "单价（元/斤）", 4, "0.0001", 10000)


def amount(q, p):
    value = rounded(D(q) * p / 10)
    if value < 1:
        raise ValueError("货款不足一分")
    return value


def part(total, q, remaining):
    if not 0 < q <= remaining:
        raise ValueError(f"数量超出可用余额 {fixed(D(remaining) / 1000, 3)} 斤")
    return total if q == remaining else rounded(D(total) * q / remaining)


def group(value):
    if (
        not isinstance(value, list)
        or not 1 <= len(value) <= 50
        or not all(isinstance(i, dict) for i in value)
    ):
        raise ValueError("请填写 1 到 50 条明细")
    return value


def weigh(d):
    if d.get("weightUnit", "斤") not in ("斤", "公斤"):
        raise ValueError("称重单位应为斤或公斤")
    multiplier = 2 if d.get("weightUnit") == "公斤" else 1
    gross = qty(d.get("gross")) * multiplier
    tare = qty(d.get("tare"), 0) * multiplier
    bags = int(number(d.get("bags", 0), "包数", 0, 0, 100000))
    per = qty(d.get("per", 0), 0)
    if per and not bags:
        raise ValueError("有每包扣重时需填写包数")
    net = gross - tare - bags * per
    if net <= 0:
        raise ValueError("扣除车皮和包装后净重必须大于零")
    return dict(
        gross=gross,
        tare=tare,
        bags=bags,
        per=per,
        net=net,
        weightUnit="公斤" if multiplier == 2 else "斤",
    )


def post_nut(db, uid, d):
    kind = text(d.get("kind"), "业务类型")
    if kind not in KINDS:
        raise ValueError("粮油业务类型无效")
    commodity = grains.item(db, d.get("commodity", grains.LEGACY), kind == "fee")
    when = day(d.get("day"))
    opening = db.execute(
        "SELECT day FROM nut_docs WHERE kind='opening' AND reversed IS NULL LIMIT 1"
    ).fetchone()
    if opening and when < opening["day"]:
        raise ValueError(f"业务日期不能早于期初盘点日 {opening['day']}")
    nonce = token(d.get("token"))
    if db.execute("SELECT 1 FROM nut_docs WHERE token=?", (nonce,)).fetchone():
        raise ValueError("单据已提交")
    note = text(d.get("note"), "备注或原因", 200, kind not in ("back", "reject", "loss"))
    plate = text(d.get("plate"), "车牌号", 24, True)
    pid = None
    name = ""
    info = {"extra": pairs(d.get("extra", []))}
    if kind in ("buy", "opening"):
        info["quality"] = grains.quality(db, commodity, d)
        info["origin"] = text(d.get("origin"), "原产地", 60, True)
        if d.get("fieldId"):
            field = one(
                db,
                "SELECT id,title,variety,json_extract(payload,'$.origin') origin,json_extract(payload,'$.harvest') harvest FROM chain_records WHERE id=? AND kind='field' AND commodity=?",
                (key(d["fieldId"]), commodity),
                "生产档案与主品类不一致",
            )
            if (
                when < field["harvest"]
                or field["variety"] != d.get("variety")
                or field["origin"] != info["origin"]
            ):
                raise ValueError("请核对档案品种、产地和采收日")
            info.update(fieldId=field["id"], fieldTitle=field["title"])
        info["lotCode"] = text(d.get("lotCode"), "供应批号", 60, True)
        info["expiry"] = text(d.get("expiry"), "到期日", 10, True)
        if info["expiry"]:
            from datetime import date

            if date.fromisoformat(info["expiry"]).isoformat() != info["expiry"] or info["expiry"] < when:
                raise ValueError("到期日不能早于入账日")
    if kind == "fee":
        info["commodity"] = commodity
    if kind in ("buy", "sell"):
        pid = (
            person(db, uid, d["newPerson"]) if isinstance(d.get("newPerson"), dict) else key(d.get("person"))
        )
        customer = one(db, "SELECT * FROM nut_people WHERE id=?", (pid,))
        name = customer["name"]
        info["place"] = text(d.get("place", customer["place"]), "产地或加工地点", 80, True)
    if kind in ("back", "reject"):
        ref = key(d.get("ref"))
        source = one(
            db,
            """SELECT x.*,d.kind,d.day,d.person,d.partner FROM nut_lines x JOIN nut_docs d ON d.id=x.doc WHERE x.id=? AND d.reversed IS NULL AND d.kind=?""",
            (ref, "sell" if kind == "back" else "buy"),
            "请选有效的原单明细",
        )
        pid, name = source["person"], source["partner"]
        info["original"] = source["doc"]
    fees = pairs(d.get("fees", []))
    info["fees"] = {k: money(v, "费用") for k, v in fees.items()}
    fee = sum(info["fees"].values())
    did = db.execute(
        """INSERT INTO nut_docs(token,kind,day,person,partner,plate,data,note,author,ts,simulated) VALUES(?,?,?,?,?,?,'{}',?,?,?,?)""",
        (nonce, kind, when, pid, name, plate, note, uid, now(), 0),
    ).lastrowid

    def line(lot, q, c, p="", a=0, ref=None):
        db.execute(
            "INSERT INTO nut_lines(doc,lot,qty,cost,price,amount,ref) VALUES(?,?,?,?,?,?,?)",
            (did, lot, q, c, str(p), a, ref),
        )

    source_varieties = set()

    def new_lot(v, raw):
        variety = text(v.get("variety"), "品种", 32, True)
        if kind == "sort":
            variety = (next(iter(source_varieties)) if len(source_varieties) == 1 else "混合批次") or variety
        elif kind == "buy" and not variety and (v.get("commodity") or commodity) == commodity:
            variety = text(d.get("variety"), "品种", 32, True)
        return db.execute(
            "INSERT INTO nut_lots(doc,grade,destination,raw,commodity,variety) VALUES(?,?,?,?,?,?)",
            (
                did,
                text(v.get("grade"), "品种或等级", 48),
                text(v.get("destination"), "目标用途", 36, True),
                int(raw),
                grains.item(db, v.get("commodity") or commodity, output=kind == "sort"),
                variety,
            ),
        ).lastrowid

    def check_time(lot):
        last = one(
            db,
            "SELECT MAX(day) last FROM nut_lines x JOIN nut_docs d ON x.doc=d.id WHERE x.lot=? AND d.reversed IS NULL",
            (lot,),
        )["last"]
        if last and last > when:
            raise ValueError(f"该批已有 {last} 的库存业务，请按批次日期顺序录入")

    def take(lot, q):
        check_time(lot)
        st = one(db, "SELECT * FROM nut_stock WHERE id=?", (lot,), "批次无效")
        return part(st["cost"], q, st["qty"])

    revenue = cogs = outlay = 0
    expense = fee
    if kind == "opening":
        one(
            db,
            "SELECT id FROM users WHERE id=? AND enabled=1 AND role='admin'",
            (uid,),
            "仅管理员可登记期初库存",
        )
        if fees or d.get("stage") not in ("raw", "finished"):
            raise ValueError("请确认库存类型，费用应已包含在期初结存成本中")
        if opening and opening["day"] != when:
            raise ValueError(f"期初库存须使用同一个盘点日 {opening['day']}")
        if db.execute("SELECT 1 FROM nut_docs WHERE day<? AND reversed IS NULL LIMIT 1", (when,)).fetchone():
            raise ValueError("期初盘点日不能晚于已有业务，请核对日期")
        ref = text(d.get("reference"), "原批号或盘点单行号", 60)
        if db.execute(
            "SELECT 1 FROM nut_docs WHERE kind='opening' AND reversed IS NULL AND json_extract(data,'$.reference')=? COLLATE NOCASE",
            (ref,),
        ).fetchone():
            raise ValueError("此期初批号已入库，请核对盘点记录")
        info.update(stage=d["stage"], reference=ref)
        line(
            new_lot(d, d["stage"] == "raw"),
            qty(d.get("qty")),
            money(d.get("totalCost"), "期初结存成本", "0.01"),
        )
    elif kind == "buy":
        if d.get("packed"):
            units = int(number(d.get("count"), "实收件数", 0, 1, 1000000))
            per = qty(d.get("netEach"))
            if units * per > 1000000000 or d.get("splits"):
                raise ValueError("整件进货请按品类分单登记且重量不超过一百万斤")
            each = money(d.get("eachPrice"), "每件进价", "0.01")
            cost = each * units
            if cost > 9000000000000000:
                raise ValueError("货款过大")
            info.update(count=units, netEach=per, eachPrice=each, net=units * per)
            line(new_lot(d, False), units * per, cost + fee, fixed(D(each) * 10 / per, 4), cost)
            outlay = cost + fee
            expense = 0
        else:
            info.update(weigh(d))
            extras = d.get("splits", [])
            parts = (
                [(x, qty(x.get("weight")), price(x.get("unitPrice"))) for x in group(extras)]
                if extras != []
                else []
            )
            rest = info["net"] - sum(q for _, q, _ in parts)
            if rest <= 0:
                raise ValueError("另计价部分须小于本车净重，请为主品种留出重量")
            left = info["net"]
            residual_fee = fee
            outlay = fee
            expense = 0
            for item, q, p in [(d, rest, price(d.get("price"))), *parts]:
                a = amount(q, p)
                assigned = part(residual_fee, q, left)
                line(new_lot(item, True), q, a + assigned, p, a)
                residual_fee -= assigned
                left -= q
                outlay += a
    elif kind in ("sort", "sell", "loss"):
        inputs = group(d.get("inputs"))
        weight = cost = 0
        sources = set()
        for x in inputs:
            lot = key(x.get("lot"))
            source_lot = one(db, "SELECT commodity,variety FROM nut_lots WHERE id=?", (lot,))
            sources.add(source_lot["commodity"])
            source_varieties.add(source_lot["variety"])
            if kind == "sell" and x.get("count") not in ("", None):
                count = int(number(x["count"], "出货件数", 0, 1, 1000000))
                per = qty(x.get("netEach"))
                q = count * per
                each = money(x.get("eachPrice"), "每件售价", "0.01")
            else:
                q = qty(x.get("qty"))
            c = take(lot, q)
            weight += q
            cost += c
            if kind == "sell":
                if x.get("count") not in ("", None):
                    p = fixed(D(each) * 10 / per, 4)
                    a = each * count
                    if a > 9000000000000000:
                        raise ValueError("货款过大")
                    info.setdefault("packages", []).append(
                        dict(lot=lot, count=count, netEach=per, eachPrice=each)
                    )
                else:
                    p = price(x.get("price"))
                    a = amount(q, p)
                line(lot, -q, -c, p, a)
                revenue += a
            else:
                line(lot, -q, -c)
        if kind == "sell":
            cogs = cost
        elif kind == "loss":
            expense += cost
        else:
            outputs = group(d.get("outputs"))
            if len(sources) > 1 and not all(x.get("commodity") for x in outputs):
                raise ValueError("跨品类加工请明确指定每项产出品类")
            if len(sources) == 1:
                commodity = next(iter(sources))
            info["process"] = text(d.get("process"), "加工工序", 30, True) or "分级"
            info["inputQty"] = weight
            info["method"] = "value" if d.get("method") == "value" else "weight"
            splits = []
            for v in outputs:
                q = qty(v.get("qty"))
                p = price(v.get("price")) if info["method"] == "value" else D(1)
                splits.append((v, q, p, q * p))
            waste = weight - sum(x[1] for x in splits)
            if waste < 0:
                raise ValueError("分级产出不能超过投入重量")
            if qty(d.get("waste", 0), 0) != waste:
                raise ValueError("产出重量加筛选损耗须等于投入重量")
            info["waste"] = waste
            expense = 0
            cost += fee
            outlay = fee
            left = sum(x[-1] for x in splits)
            for v, q, p, share in splits:
                c = part(cost, share, left)
                line(new_lot(v, False), q, c, p if info["method"] == "value" else "")
                left -= share
                cost -= c
    elif kind in ("back", "reject"):
        q = qty(d.get("qty"))
        lot = source["lot"]
        check_time(lot)
        prior = one(
            db,
            """SELECT COALESCE(SUM(ABS(qty)),0) qty, COALESCE(SUM(ABS(cost)),0) cost, COALESCE(SUM(amount),0) amount FROM nut_lines x JOIN nut_docs d ON d.id=x.doc WHERE x.ref=? AND d.reversed IS NULL""",
            (ref,),
        )
        left = abs(source["qty"]) - prior["qty"]
        refund = part(source["amount"] - prior["amount"], q, left)
        if kind == "back":
            cost = part(-source["cost"] - prior["cost"], q, left)
            revenue, cogs = -refund, -cost
            line(lot, q, cost, source["price"], refund, ref)
        else:
            cost = take(lot, q)
            outlay = -refund
            expense += cost - refund
            line(lot, -q, -cost, source["price"], refund, ref)
    elif fee <= 0:
        raise ValueError("请至少录入一项正数费用")
    db.execute(
        "UPDATE nut_docs SET data=?,revenue=?,cogs=?,expense=?,outlay=? WHERE id=?",
        (json.dumps(info, ensure_ascii=False), revenue, cogs, expense, outlay, did),
    )
    portfolio.record(
        db, did, kind, commodity, info, dict(revenue=revenue, cogs=cogs, expense=expense, outlay=outlay)
    )
    audit(db, uid, "粮油" + KINDS[kind], f"HS{did:06d}")
    return did


def undo(db, uid, d):
    did = key(d.get("id"))
    reason = text(d.get("reason"), "冲销原因", 120)
    one(db, "SELECT id FROM nut_docs WHERE id=? AND reversed IS NULL", (did,))
    if db.execute(
        """SELECT 1 FROM nut_lines a JOIN nut_lines b ON a.lot=b.lot JOIN nut_docs m ON m.id=b.doc WHERE a.doc=? AND b.doc>? AND m.reversed IS NULL""",
        (did, did),
    ).fetchone():
        raise ValueError("涉及的批次已有后续业务，请先倒序冲销")
    db.execute("UPDATE nut_docs SET reversed=?,reason=?,reverser=? WHERE id=?", (now(), reason, uid, did))
    audit(db, uid, "粮油冲销", f"HS{did:06d} {reason}")


def financial(db, start="2000-01-01", end=None, commodity=""):
    end = end or today()
    if commodity:
        t = one(
            db,
            """SELECT coalesce(sum(qty),0) qty,coalesce(sum(cost),0) cost,coalesce(sum(s.revenue),0) revenue,coalesce(sum(s.cogs),0) cogs,coalesce(sum(s.expense),0) expense,coalesce(sum(s.outlay),0) outlay FROM grain_slices s JOIN nut_docs d ON s.doc=d.id WHERE d.reversed IS NULL AND d.day<=? AND s.commodity=?""",
            (end, commodity),
        )
        if start != "2000-01-01":
            t.update(
                one(
                    db,
                    """SELECT coalesce(sum(s.revenue),0) revenue,coalesce(sum(s.cogs),0) cogs,coalesce(sum(s.expense),0) expense,coalesce(sum(s.outlay),0) outlay FROM grain_slices s JOIN nut_docs d ON s.doc=d.id WHERE d.reversed IS NULL AND d.day BETWEEN ? AND ? AND s.commodity=?""",
                    (start, end, commodity),
                )
            )
        return dict(**t, profit=t["revenue"] - t["cogs"] - t["expense"])
    t = one(
        db,
        """SELECT COALESCE(sum(revenue),0) revenue, COALESCE(sum(cogs),0) cogs, COALESCE(sum(expense),0) expense, COALESCE(sum(outlay),0) outlay FROM nut_docs WHERE reversed IS NULL AND day BETWEEN ? AND ?""",
        (start, end),
    )
    t["profit"] = t["revenue"] - t["cogs"] - t["expense"]
    st = one(
        db,
        """SELECT COALESCE(sum(x.qty),0) qty, COALESCE(sum(x.cost),0) cost FROM nut_lines x JOIN nut_docs d ON d.id=x.doc WHERE d.reversed IS NULL AND d.day<=?""",
        (end,),
    )
    return dict(**t, **st)


def scenario(db, d):
    from .residual import evaluate

    return evaluate(db, d)


def nut_state(db, viewer=False):
    docs = rows(
        db,
        """SELECT d.*,u.display operator FROM nut_docs d JOIN users u ON d.author=u.id ORDER BY d.day DESC,d.id DESC""",
    )
    index = {}
    for d in docs:
        d.pop("token")
        d["data"] = json.loads(d["data"])
        d.update(lines=[], slices=[], profit=d["revenue"] - d["cogs"] - d["expense"])
        if viewer:
            d.update(plate="", note="", reason="")
            d["data"].update(extra={}, place="")
        index[d["id"]] = d
    for r in rows(db, "SELECT * FROM grain_slices ORDER BY doc,commodity"):
        r["fees"] = json.loads(r["fees"])
        index[r["doc"]]["slices"].append(r)
    by_id = {}
    for x in rows(
        db,
        """SELECT x.*,l.grade,l.variety,l.destination,l.commodity FROM nut_lines x JOIN nut_lots l ON x.lot=l.id ORDER BY x.id""",
    ):
        x["spec"], x["grade"] = x["grade"], spec_name(x)
        doc = index[x["doc"]]
        doc["lines"].append(x)
        by_id[x["id"]] = x
        x["left"] = abs(x["qty"])
        if x["ref"] and not doc["reversed"]:
            by_id[x["ref"]]["left"] -= abs(x["qty"])
    stock = rows(db, "SELECT * FROM nut_stock WHERE qty>0 ORDER BY id")
    for s in stock:
        if viewer:
            s["plate"] = ""
        s["spec"], s["grade"] = s["grade"], spec_name(s)
        s["unit"] = fixed(D(s["cost"]) * 10 / s["qty"], 4)
    people = rows(db, "SELECT * FROM nut_people ORDER BY id DESC") if not viewer else []
    for p in people:
        p["extra"] = json.loads(p["extra"])
    return dict(docs=docs, stock=stock, people=people, totals=financial(db), kinds=KINDS, roles=ROLES)


def spec_name(row):
    return (row["variety"] + " · " if row["variety"] else "") + row["grade"]
