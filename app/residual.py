"""分级出成和余货估值。重量统一为斤，结算按每条销售明细取到分，不产生业务流水。"""

from collections import defaultdict
from decimal import ROUND_CEILING, ROUND_FLOOR, localcontext
from .common import D, fixed, money, number, rounded, text, key
from .ledger import rows
from . import grains

UNITS = {"斤": 1, "公斤": 2, "吨": 2000}


def unit(obj, field):
    u = obj.get(field, "斤")
    if not isinstance(u, str) or u not in UNITS:
        raise ValueError("重量和单价单位仅支持斤、公斤、吨")
    return u


def weight(value, u):
    q = number(value, "净重", {"斤": 3, "公斤": 4, "吨": 7}[u], 0, 100000000) * UNITS[u]
    if q <= 0 or q > 100000000 or q * 1000 != int(q * 1000):
        raise ValueError("重量须为 0.001 斤的正整数倍，单批至多一亿斤")
    return q


def per_jin(obj, field, label, default=None):
    u = unit(obj, "priceUnit")
    return number(obj.get(field, default), label, 4, 0, UNITS[u] * 10000) / UNITS[u]


def cost_limit(cents, q, ton=False):
    if cents < 0:
        return None
    return fixed(D(cents) * (2000 if ton else 1) / 100 / q, 2 if ton else 4, ROUND_FLOOR)


def threshold(cents, quantities, ton=False):
    """按斤报到万分之一元，按吨报到分。逐行结算有尾差时向上找能覆盖所需收入的首个价位。"""
    digits = 2 if ton else 4
    scale = 10 ** (digits - 2)
    quantities = [q / 2000 if ton else q for q in quantities if q]
    if not quantities:
        return None
    if cents <= 0:
        return fixed(0, digits)
    total = sum(quantities)
    low = int((D(cents) * scale / total).to_integral_value(rounding=ROUND_CEILING))

    def reaches(tick):
        return sum(rounded(tick * q / scale) for q in quantities) >= cents

    if reaches(low):
        return fixed(D(low) / 10**digits, digits)
    high = low + int((D(len(quantities)) * scale / 2 / total).to_integral_value(rounding=ROUND_CEILING)) + 1
    while high - low > 1:
        mid = (low + high) // 2
        if reaches(mid):
            high = mid
        else:
            low = mid
    return fixed(D(high) / 10**digits, digits)


def input_lots(db, d, plans):
    from .nuts import financial

    if d.get("source", "book") not in ("book", "manual"):
        raise ValueError("请核对试算来源")
    if d.get("source") == "manual":
        if not 1 <= len(plans) <= 50:
            raise ValueError("请填写 1 到 50 批货物")
        raw = str(d.get("realized", 0)).strip()
        profit = money(raw.removeprefix("-"), "已实现利润") * (-1 if raw.startswith("-") else 1)
        lots = []
        for k, p in plans.items():
            if not isinstance(p, dict) or str(key(k)) != k:
                raise ValueError("请核对试算批号与明细")
            u = unit(p, "weightUnit")
            q = weight(p.get("qty"), u)
            if p.get("costMode", "unit") == "unit":
                cost = rounded(
                    q * number(p.get("purchase"), "到仓单价", 6, 0, 10000 * UNITS[u]) / UNITS[u] * 100
                )
            elif p["costMode"] == "total":
                cost = money(p.get("purchase"), "该批总成本")
            else:
                raise ValueError("请核对到仓成本口径")
            lots.append(
                dict(
                    id=int(k),
                    commodity=grains.item(db, p.get("commodity"), output=True),
                    grade=text(p.get("grade"), "原料等级", 48, True) or "未填等级",
                    variety=text(p.get("variety"), "品种", 32, True),
                    destination="",
                    qty=int(q * 1000),
                    cost=cost,
                )
            )
        names = {x["commodity"] for x in lots}
        return (
            lots,
            dict(qty=sum(x["qty"] for x in lots), cost=sum(x["cost"] for x in lots), profit=profit),
            next(iter(names)) if len(names) == 1 else "",
        )
    commodity = grains.item(db, d["commodity"]) if d.get("commodity") else ""
    t = financial(db, commodity=commodity)
    lots = rows(
        db,
        "SELECT * FROM nut_stock WHERE qty>0 AND (?='' OR commodity=?) ORDER BY id",
        (commodity, commodity),
    )
    if not lots:
        raise ValueError("没有在库批次")
    if "profit" in d and d["profit"] != t["profit"]:
        raise ValueError("已实现利润有变化，请刷新后重新试算")
    if {str(x["id"]) for x in lots} != set(plans):
        raise ValueError("库存批次发生变化，请刷新重试")
    for x in lots:
        p = plans[str(x["id"])]
        if not isinstance(p, dict) or p.get("qty") != x["qty"] or p.get("cost") != x["cost"]:
            raise ValueError("库存已变化，请刷新后重新试算")
    return lots, t, commodity


def split(db, x, p):
    mode = p.get("mode", "direct")
    q = D(x["qty"]) / 1000
    if mode == "direct":
        if p.get("parts") or p.get("shift"):
            raise ValueError("直接销售不能同时分级计价")
        w = q * (1 - number(p.get("loss", 0), "预计损耗率", 2, 0, 100) / 100)
        yield p, w, x["commodity"], x["grade"], x["destination"]
        return
    if mode not in ("rate", "weight"):
        raise ValueError("请选择直接销售、按占比或按重量分级")
    if number(p.get("loss", 0), "另填损耗率"):
        raise ValueError("分级时余量已计作损耗，请勿再次扣损")
    from .nuts import group

    total = D(0)
    for item in group(p.get("parts")):
        if mode == "rate":
            w = q * number(item.get("share"), "占投入比例", 6, "0.000001", 100) / 100
        else:
            w = weight(item.get("share"), unit(p, "weightUnit"))
        total += w
        if total > q:
            raise ValueError("出成合计不能超过 100%，请核对各档重量或比例")
        product = grains.item(db, item["product"], output=True) if item.get("product") else x["commodity"]
        yield (
            item,
            w,
            product,
            text(item.get("grade"), "产出等级", 48),
            text(item.get("destination"), "用途", 36, True),
        )


def sell(w, price, fee):
    return rounded(w * price * 100), rounded(w * fee * 100)


def stress(shift, parts, q):
    if not isinstance(shift, dict):
        raise ValueError("请核对转级设置")
    i, j = (int(number(shift.get(k), "转级档位", 0, 0, len(parts) - 1)) for k in ("from", "to"))
    if i == j:
        raise ValueError("请选择两个不同的档位")
    pct = number(shift.get("points"), "转级百分点", 6, "0.000001", 100)
    delta = q * pct / 100
    if delta > parts[i]["q"]:
        raise ValueError("转出比例超过该档出成，请减少转级百分点")
    diff = 0
    for idx, step in [(i, -delta), (j, delta)]:
        line = parts[idx]
        rev, fee = sell(line["q"] + step, D(line["price"]), D(line["feePrice"]))
        diff += rev - fee - line["net"]
    return dict(src=i + 1, dst=j + 1, points=str(pct), qty=fixed(delta, 11), delta=diff)


def grade_limit(x, expected, target):
    """固定两档总重量，按扣除变费后的价差线性反推高净价档最低出成。"""
    lines = x["parts"]
    if len(lines) < 2:
        return None
    prices = [D(a["price"]) - D(a["feePrice"]) for a in lines]
    shift = x["shift"]
    pair = [shift["src"] - 1, shift["dst"] - 1] if shift else range(len(lines))
    hi = max(pair, key=prices.__getitem__)
    lo = min(pair, key=prices.__getitem__)
    gap = prices[hi] - prices[lo]
    if not gap:
        return None
    q = D(x["qty"]) / 1000
    both = lines[hi]["q"] + lines[lo]["q"]
    # 其余各档保留逐行结算后的数量和金额。本对档位使用未舍入的单位净价。
    remaining = D(expected - lines[hi]["net"] - lines[lo]["net"]) / 100 + both * prices[lo]

    def minimum(goal):
        value = max(0, D(goal) / 100 - remaining)
        return fixed(value * 100 / (q * gap), 6, ROUND_CEILING) if value <= both * gap else None

    return dict(
        high=hi + 1,
        low=lo + 1,
        rate=lines[hi]["rate"],
        base=minimum(0),
        goal=minimum(target),
        changePerPoint=fixed(q * gap / 100),
    )


def evaluate(db, d):
    with localcontext() as ctx:
        ctx.prec = 52
        return compute(db, d)


def compute(db, d):
    from .nuts import spec_name

    plans = d.get("plans")
    if not isinstance(plans, dict):
        raise ValueError("请填写分批明细")
    stock, t, commodity = input_lots(db, d, plans)
    manual = d.get("source") == "manual"
    extra = money(d.get("future", 0), "预计后续费用")
    target = money(d.get("target", 0), "目标累计利润")
    result = []
    groups = defaultdict(list)
    for x in stock:
        idx = x["id"]
        p = plans[str(idx)]
        q = D(x["qty"]) / 1000
        lines = []
        try:
            batch_fee = money(p.get("batchFee", 0), "本批追加费")
            for item, w, product, grade, dest in split(db, x, p):
                price = per_jin(item, "price", "试售价")
                fee = per_jin(item, "unitFee", "单位销售变费", 0)
                rev, charge = sell(w, price, fee)
                part = dict(
                    product=product,
                    grade=grade,
                    destination=dest,
                    variety=x["variety"],
                    q=w,
                    available=fixed(w, 11),
                    rate=fixed(w * 100 / q, 6),
                    price=fixed(price, 8),
                    feePrice=fixed(fee, 8),
                    priceUnit=unit(item, "priceUnit"),
                    revenue=rev,
                    fees=charge,
                    net=rev - charge,
                    perInput=fixed(D(rev - charge) / 100 / q, 8),
                )
                lines.append(part)
                groups[(product, x["variety"], grade, dest)].append(part)
            change = stress(p["shift"], lines, q) if "shift" in p else None
        except ValueError as err:
            raise ValueError(("试算批 " if manual else "B") + str(idx) + " · " + str(err)) from None
        available = sum(a["q"] for a in lines)
        rev = sum(a["revenue"] for a in lines)
        sales_fee = sum(a["fees"] for a in lines)
        net = rev - batch_fee - sales_fee
        result.append(
            dict(
                lot=idx,
                commodity=x["commodity"],
                grade=spec_name(x),
                variety=x["variety"],
                mode=p.get("mode", "direct"),
                qty=x["qty"],
                weightUnit=unit(p, "weightUnit"),
                cost=x["cost"],
                available=fixed(available, 11),
                waste=fixed(q - available, 11),
                rate=fixed(available * 100 / q, 6),
                revenue=rev,
                margin=rev - x["cost"],
                batchFee=batch_fee,
                salesFee=sales_fee,
                net=net,
                netUnit=fixed(D(net) / 100 / q, 6),
                contribution=net - x["cost"],
                parts=lines,
                shift=change,
            )
        )
    all_lines = [a for x in result for a in x["parts"]]
    weights = [a["q"] for a in all_lines]
    saleable = sum(weights)
    raw = D(t["qty"]) / 1000
    projected = sum(x["revenue"] for x in result)
    batch_fees = sum(x["batchFee"] for x in result)
    sales_fees = sum(x["salesFee"] for x in result)
    fees = extra + batch_fees + sales_fees
    net = projected - fees
    need = t["cost"] + fees - t["profit"]
    expected = projected - need
    if any(abs(n) > 2**53 - 1 for n in (t["cost"], projected, fees, expected, need + target)):
        raise ValueError("试算金额过大，请缩小核算范围")

    def reverse(item, lines):
        amounts = [v["q"] for v in lines]
        rest = projected - item["revenue"]
        item["floor"] = threshold(need - rest, amounts)
        item["target"] = threshold(need + target - rest, amounts)
        item["floorTon"] = threshold(need - rest, amounts, True)
        item["targetTon"] = threshold(need + target - rest, amounts, True)

    for x in result:
        reverse(x, x["parts"])
        for v in x["parts"]:
            reverse(v, [v])
        # 仅变动这一批的到仓总成本，其他批次成交条件不变。
        q = D(x["qty"]) / 1000
        room = x["cost"] + expected
        x["ceiling"] = cost_limit(room, q)
        x["goalCeiling"] = cost_limit(room - target, q)
        x["ceilingTon"] = cost_limit(room, q, True)
        x["goalCeilingTon"] = cost_limit(room - target, q, True)
        x["limit"] = grade_limit(x, expected, target)
    grades = []
    for (name, variety, grade, dest), lines in groups.items():
        w = sum(v["q"] for v in lines)
        rev = sum(v["revenue"] for v in lines)
        g = dict(
            product=name,
            variety=variety,
            grade=grade,
            destination=dest,
            available=fixed(w, 11),
            rate=fixed(w * 100 / raw, 6),
            share=fixed(w * 100 / saleable, 4) if saleable else None,
            valueShare=fixed(D(rev) * 100 / projected, 4) if projected else None,
            avg=fixed(D(rev) / 100 / w, 10) if w else None,
            revenue=rev,
            net=sum(v["net"] for v in lines),
            count=len(lines),
        )
        reverse(g, lines)
        grades.append(g)
    for v in all_lines:
        del v["q"]
    delta = sum(x["shift"]["delta"] for x in result if x["shift"])
    return dict(
        **t,
        source="manual" if manual else "book",
        commodity=commodity,
        available=fixed(saleable, 11),
        waste=fixed(raw - saleable, 11),
        yieldRate=fixed(saleable * 100 / raw, 6),
        projected=projected,
        net=net,
        netUnit=fixed(D(net) / 100 / raw, 10),
        average=fixed(D(projected) / 100 / saleable, 10) if saleable else None,
        expected=expected,
        need=max(0, need),
        base=threshold(need, weights),
        goal=threshold(need + target, weights),
        baseTon=threshold(need, weights, True),
        goalTon=threshold(need + target, weights, True),
        incrementTon=threshold(t["cost"] + fees, weights, True),
        increment=threshold(t["cost"] + fees, weights),
        gap=max(0, target - expected),
        shortfall=max(0, -expected),
        fees=fees,
        batchFees=batch_fees,
        salesFees=sales_fees,
        extra=extra,
        targetProfit=target,
        shiftDelta=delta,
        shiftProfit=expected + delta,
        grades=grades,
        lots=result,
    )


def history(db, commodity):
    """只从未冲销的同品类、同品种、同原料等级加工单提取历史投入加权出成。"""
    commodity = grains.item(db, commodity)
    data = rows(
        db,
        """SELECT d.id,d.day,json_extract(d.data,'$.process') process,x.qty,l.commodity,l.variety,l.grade,l.destination
      FROM nut_docs d JOIN nut_lines x ON x.doc=d.id JOIN nut_lots l ON l.id=x.lot
      WHERE d.kind='sort' AND d.reversed IS NULL AND d.id IN (SELECT i.doc FROM nut_lines i JOIN nut_lots s ON s.id=i.lot WHERE i.qty<0 AND s.commodity=?)
      ORDER BY d.day DESC,d.id DESC,x.id""",
        (commodity,),
    )
    docs = defaultdict(list)
    for r in data:
        docs[r["id"]].append(r)
    profiles = {}
    for lines in docs.values():
        sources = {(x["commodity"], x["variety"], x["grade"]) for x in lines if x["qty"] < 0}
        if len(sources) != 1:
            continue
        _, variety, grade = next(iter(sources))
        head = lines[0]
        process = head["process"] or "分级"
        group = profiles.setdefault(
            (variety, grade, process),
            dict(
                variety=variety,
                grade=grade,
                process=process,
                last=head["day"],
                first=head["day"],
                count=0,
                input=0,
                outputs=defaultdict(int),
            ),
        )
        group["count"] += 1
        group["first"] = head["day"]
        for x in lines:
            if x["qty"] < 0:
                group["input"] -= x["qty"]
            else:
                group["outputs"][(x["commodity"], x["grade"], x["destination"])] += x["qty"]
    result = []
    for g in profiles.values():
        parts = []
        total = 0
        prior = D(0)
        for (name, grade, dest), q in g.pop("outputs").items():
            total += q
            # 从累计占比取差，避免多档独立舍入将出成之和推到 100% 以上。
            end = D(fixed(D(total) * 100 / g["input"], 6))
            parts.append(
                dict(product=name, grade=grade, destination=dest, qty=q, share=fixed(end - prior, 6))
            )
            prior = end
        result.append(
            dict(
                **g,
                parts=parts,
                rate=fixed(prior, 6),
                waste=g["input"] - total,
                usable=len(parts) <= 50 and all(D(x["share"]) > 0 for x in parts),
            )
        )
    return result


def currency(cents):
    return fixed(D(cents) / 100)


def summary(r):
    name = r["commodity"] or "粮油"
    scope = "独立试算，未读取账面余额" if r["source"] == "manual" else "按实际在库结存"
    out = [
        f"{name}余货试算（{scope}），已实现利润 {currency(r['profit'])} 元，投入成本 {currency(r['cost'])} 元，后续费用 {currency(r['fees'])} 元，目标累计利润 {currency(r['targetProfit'])} 元。",
        f"投入 {D(r['qty']) / 1000} 斤，出成 {r['yieldRate']}%，预计可售 {r['available']} 斤，累计保本均价 {r['base'] or '不可售'} 元/斤，预计总收入 {currency(r['projected'])} 元，扣后续费用后净回收 {currency(r['net'])} 元，预计售完累计利润 {currency(r['expected'])} 元。",
        "各档保本价仅在其余档位价格固定时成立。出成比例以原料投入量为基数。",
    ]
    for x in r["grades"][:20]:
        out.append(
            f"{x['product']} {x['variety']} {x['grade']} {x['destination']}，占总投入 {x['rate']}%，可售 {x['available']} 斤，均价 {x['avg'] or '不可售'} 元/斤，收入 {currency(x['revenue'])} 元，单独反推保本价 {x['floor'] or '不可售'} 元/斤。"
        )
    if len(r["grades"]) > 20:
        out.append("仅列前 20 档，合计包含全部等级。")
    for x in r["lots"][:10]:
        limit = x["limit"]
        out.append(
            f"批次 {x['lot']} 的到仓成本上限（元/斤），保本 {x['ceiling'] or '不可达'}，达标 {x['goalCeiling'] or '不可达'}。"
        )
        if limit:
            high, low = (x["parts"][limit[k] - 1]["grade"] for k in ("high", "low"))
            base = limit["base"] + "%" if limit["base"] is not None else "不可达"
            out.append(
                f"仅在{high}与{low}间转级，{high}占本批原料的理论保本下限为{base}，每转入一个百分点，利润约增加 {limit['changePerPoint']} 元。"
            )
    if any(x["shift"] for x in r["lots"]):
        out.append(
            f"按所填转级方案，累计利润变化 {currency(r['shiftDelta'])} 元，转级后累计利润 {currency(r['shiftProfit'])} 元。"
        )
    return "\n".join(out)


def export(r):
    from .common import now

    source = "独立试算" if r["source"] == "manual" else "账面余货"
    table = [
        ["粮油余货试算", r["commodity"] or "全部品类", source, now()],
        [
            "投入斤",
            "投入吨",
            "出成率%",
            "可售斤",
            "损耗斤",
            "已实现利润元",
            "成本元",
            "本批追加费合计元",
            "销售变费元",
            "公共后续费元",
            "目标累计利润元",
        ],
        [
            D(r["qty"]) / 1000,
            D(r["qty"]) / 2000000,
            r["yieldRate"],
            r["available"],
            r["waste"],
            *(currency(r[k]) for k in ("profit", "cost", "batchFees", "salesFees", "extra", "targetProfit")),
        ],
        [
            "累计保本均价元/斤",
            "余货自身保本均价元/斤",
            "目标均价元/斤",
            "加权售价元/斤",
            "预计收入元",
            "净回收元",
            "每投入斤净回收元",
            "售完累计利润元",
            "保本缺口元",
            "目标缺口元",
            "累计保本均价元/吨",
            "余货自身保本均价元/吨",
            "目标均价元/吨",
        ],
        [
            r["base"],
            r["increment"],
            r["goal"],
            r["average"],
            currency(r["projected"]),
            currency(r["net"]),
            r["netUnit"],
            currency(r["expected"]),
            currency(r["shortfall"]),
            currency(r["gap"]),
            r["baseTon"],
            r["incrementTon"],
            r["goalTon"],
        ],
        [],
        [
            "分品级估值",
            "品种",
            "等级",
            "用途",
            "可售斤",
            "可售吨",
            "占总投入%",
            "占可售%",
            "收入占比%",
            "加权售价元/斤",
            "预计收入元",
            "扣销售变费后元",
            "本档保本元/斤",
            "本档目标元/斤",
            "本档保本元/吨",
            "本档目标元/吨",
        ],
    ]
    for x in r["grades"]:
        table.append(
            [
                x["product"],
                x["variety"],
                x["grade"],
                x["destination"],
                x["available"],
                D(x["available"]) / 2000,
                x["rate"],
                x["share"],
                x["valueShare"],
                x["avg"],
                currency(x["revenue"]),
                currency(x["net"]),
                x["floor"],
                x["target"],
                x["floorTon"],
                x["targetTon"],
            ]
        )
    table.extend(
        [
            [],
            [
                "批号",
                "品类",
                "原料规格",
                "投入斤",
                "投入吨",
                "成本元",
                "出成率%",
                "损耗斤",
                "可售斤",
                "预计收入元",
                "销售变费元",
                "批次追加费元",
                "批次贡献元（未扣公共费用）",
                "本批保本元/斤",
                "本批目标元/斤",
                "保本原料成本上限元/斤",
                "达标原料成本上限元/斤",
                "本批保本元/吨",
                "本批目标元/吨",
                "保本原料成本上限元/吨",
                "达标原料成本上限元/吨",
            ],
        ]
    )
    for x in r["lots"]:
        table.append(
            [
                x["lot"],
                x["commodity"],
                x["grade"],
                D(x["qty"]) / 1000,
                D(x["qty"]) / 2000000,
                currency(x["cost"]),
                x["rate"],
                x["waste"],
                x["available"],
                *(currency(x[k]) for k in ("revenue", "salesFee", "batchFee", "contribution")),
                x["floor"],
                x["target"],
                x["ceiling"],
                x["goalCeiling"],
                x["floorTon"],
                x["targetTon"],
                x["ceilingTon"],
                x["goalCeilingTon"],
            ]
        )
    table.extend(
        [
            [],
            [
                "批号",
                "档位",
                "产出品类",
                "品种",
                "等级",
                "用途",
                "占本批投入%",
                "重量斤",
                "重量吨",
                "原报价单位",
                "原报价",
                "售价元/斤",
                "销售变费元/斤",
                "预计收入元",
                "销售变费元",
                "保本元/斤",
                "达标元/斤",
                "保本元/吨",
                "达标元/吨",
                "扣变费后每投入斤贡献元",
            ],
        ]
    )
    for x in r["lots"]:
        for i, v in enumerate(x["parts"], 1):
            table.append(
                [
                    x["lot"],
                    i,
                    v["product"],
                    v["variety"],
                    v["grade"],
                    v["destination"],
                    v["rate"],
                    v["available"],
                    D(v["available"]) / 2000,
                    "元/" + v["priceUnit"],
                    fixed(D(v["price"]) * UNITS[v["priceUnit"]], 4),
                    v["price"],
                    v["feePrice"],
                    currency(v["revenue"]),
                    currency(v["fees"]),
                    v["floor"],
                    v["target"],
                    v["floorTon"],
                    v["targetTon"],
                    v["perInput"],
                ]
            )
    if any(x["limit"] for x in r["lots"]):
        table.extend(
            [
                [],
                [
                    "批号",
                    "高净价档序号",
                    "低净价档序号",
                    "高净价档占投入%",
                    "理论保本最低出成%",
                    "理论达标最低出成%",
                    "每转入一个百分点约增利元",
                ],
            ]
        )
        for x in r["lots"]:
            v = x["limit"]
            if v:
                table.append(
                    [
                        x["lot"],
                        v["high"],
                        v["low"],
                        v["rate"],
                        v["base"] or "不可达",
                        v["goal"] or "不可达",
                        v["changePerPoint"],
                    ]
                )
    if any(x["shift"] for x in r["lots"]):
        table.extend([[], ["批号", "转出档位", "转入档位", "转级百分点", "转级斤数", "利润变化元"]])
        for x in r["lots"]:
            v = x["shift"]
            if v:
                table.append([x["lot"], v["src"], v["dst"], v["points"], v["qty"], currency(v["delta"])])
        table.append(["转级后累计利润元", currency(r["shiftProfit"])])
    table.append(["各档反推价只在其余价格固定时成立，分级未列出的重量计损耗。试算不入账。"])
    return table
