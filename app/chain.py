"""以市斤和人民币为单位的产地核算、交收约束和批次情景分析。"""

import json
from datetime import date
from decimal import localcontext, ROUND_CEILING, ROUND_FLOOR
from fractions import Fraction
from flask import g, request, jsonify
from . import grains, pricing, futures, nuts, standards, academy
from .chainspec import CATALOG
from .market_stats import PRODUCTION, TRADE
from .common import D, day, number, text, fixed, key, now, token
from .ledger import audit, one, rows, transaction


GRAIN_DRYING = frozenset(
    "花生米 芝麻 油菜籽 葵花籽 亚麻籽 黄豆 大豆 进口大豆 豌豆 绿豆 芸豆 小麦 强筋小麦 玉米 黄玉米 燕麦 高粱 荞麦 粳稻 早籼稻 晚籼稻".split()
)


def profile(db, name):
    name = grains.item(db, name)
    p = grains.profiles(db)[name]
    base = p.get("template", name)
    if base not in CATALOG:
        raise ValueError("历史品类仍可使用余货保本")
    spec = dict(CATALOG[base])
    stages = academy.stage_names(base)
    if len(stages) == 1:
        spec["crop"], spec["cycle"] = next(iter(stages.items()))
    return dict(
        **p,
        **spec,
        canDry=base in GRAIN_DRYING,
        stages=stages,
        standards=standards.for_item(base),
        production=PRODUCTION[spec["fao"]],
        flows=TRADE[spec["hs"]],
    )


def decimal_field(d, k, label, places=2, low=0, high=100000000):
    value = d.get(k)
    if value in ("", None) and low == 0:
        return D(0)
    return number(value, label, places, low, high)


def signed(d, k, label):
    s = str(d.get(k, "")).strip() or "0"
    return number(s.removeprefix("-"), label, 4, 0, 1000000) * (-1 if s.startswith("-") else 1)


def checked_list(d, k, max_size=60):
    a = d.get(k, [])
    if not isinstance(a, list) or len(a) > max_size or any(not isinstance(x, dict) for x in a):
        raise ValueError("请核对明细行数和格式")
    return a


def field_cost(d):
    start, finish = day(d.get("sow")), day(d.get("harvest"))
    days = (date.fromisoformat(finish) - date.fromisoformat(start)).days
    if days <= 0:
        raise ValueError("采收日须晚于播种或当季开始日")
    area = decimal_field(d, "area", "种植面积", 3, "0.001")
    raw = decimal_field(d, "raw", "实收原料重量", 3, "0.001")
    output = decimal_field(d, "output", "主品产量", 3, "0.001")
    if output > raw:
        raise ValueError("主品净重不能大于原料投入重量")
    lines = []
    total = D(0)
    for r in checked_list(d, "inputs"):
        qty = decimal_field(r, "qty", "用量", 4, "0.0001")
        price = decimal_field(r, "price", "单价", 4)
        if r.get("price") in (None, ""):
            raise ValueError("请填写投入单价")
        amount = D(fixed(qty * price))
        total += amount
        lines.append(
            dict(
                label=text(r.get("label"), "投入项目", 48),
                unit=text(r.get("unit"), "计量单位", 10),
                qty=str(qty),
                price=str(price),
                amount=fixed(amount),
            )
        )
    credit = decimal_field(d, "credit", "副产品净收入")
    if total <= credit:
        raise ValueError("请登记种植投入，净成本须大于零")
    return dict(
        days=days,
        area=str(area),
        sow=start,
        harvest=finish,
        raw=str(raw),
        output=str(output),
        variety=text(d.get("variety"), "品种", 32),
        origin=text(d.get("origin"), "产地地块", 60),
        note=text(d.get("note"), "种源及备注", 240, True),
        lines=lines,
        total=fixed(total),
        credit=fixed(credit),
        net=fixed(total - credit),
        unit=fixed((total - credit) / output, 6),
        perMu=fixed(total / area),
        yieldMu=fixed(raw / area, 3),
        yieldRate=fixed(output * 100 / raw, 2),
    )


def record(db, i, kind):
    r = one(
        db,
        "SELECT id,commodity,title,variety,ts,payload FROM chain_records WHERE id=? AND kind=?",
        (key(i), kind),
        "找不到对应的档案或方案",
    )
    r.update(json.loads(r.pop("payload")))
    return r


def save(db, uid, d, kind, payload):
    title = text(d.get("title"), "档案或方案名称", 60)
    name = d["commodity"]
    nonce = token(d.get("token"))
    if db.execute("SELECT 1 FROM chain_records WHERE token=?", (nonce,)).fetchone():
        raise ValueError("已保存，请刷新查看")
    i = db.execute(
        "INSERT INTO chain_records(kind,commodity,variety,title,payload,ts,author,token) VALUES(?,?,?,?,?,?,?,?)",
        (kind, name, payload["variety"], title, json.dumps(payload, ensure_ascii=False), now(), uid, nonce),
    ).lastrowid
    audit(db, uid, "登记生产档案" if kind == "field" else "保存产业链定价", f"{name} · {title}")
    return jsonify(id=i)


def inspect_quality(d, p):
    checks = []
    seen = set()
    status = "未设验收条件"
    for x in checked_list(d, "checks"):
        label = text(x.get("label"), "检验项目", 48)
        if label in seen:
            raise ValueError("质检项目重复")
        seen.add(label)

        def read(k):
            return (
                number(x[k], label, 4, 0, 100 if label.endswith("%") else 1000000)
                if x.get(k) not in ("", None)
                else None
            )

        lo, hi, actual = read("lo"), read("hi"), read("actual")
        excl = x.get("strict") is True
        if lo is not None and hi is not None and (lo > hi or (lo == hi and excl)):
            raise ValueError(label + " 的上下限不合理")
        if hi is lo is actual is None:
            continue
        result = "仅记录"
        if lo is not None or hi is not None:
            if actual is None:
                result = "待检测"
            elif (lo is not None and actual < lo) or (
                hi is not None and (actual > hi or (excl and actual == hi))
            ):
                result = "偏离"
            else:
                result = "符合所填范围"
        checks.append(
            dict(
                label=label,
                lo=fixed(lo, 4),
                hi=fixed(hi, 4),
                strict=excl,
                actual=fixed(actual, 4),
                result=result,
            )
        )
    for flag in ["符合所填范围", "待检测", "偏离"]:
        if any(x["result"] == flag for x in checks):
            status = flag
    return checks, status


def analyze(db, d):
    with localcontext() as ctx:
        ctx.prec = 48
        return calculation(db, d)


def conditioning(d, q, can_dry):
    """湿基守恒后依次扣除筛下废弃物和其他不可回收损失，重量中途不舍入。"""
    moist = [d.get(k) not in (None, "") for k in ("wet", "dry")]
    fee = decimal_field(d, "dryFee", "烘干单价", 4)
    if (any(moist) or fee) and not can_dry:
        raise ValueError("仅原粮、原豆和油料籽可进行降水折重")
    if (any(moist) or fee) and not all(moist):
        raise ValueError("请同时填写实测水分和目标水分")
    wet = decimal_field(d, "wet", "实测水分", 2, 0, "99.99")
    dry = decimal_field(d, "dry", "目标水分", 2, 0, "99.99")
    if wet < dry:
        raise ValueError("目标水分不能高于实测水分，不能按补水增加可售量")
    discard = decimal_field(d, "cleanLoss", "分选剔除率", 2, 0, "99.99")
    other = decimal_field(d, "loss", "其他损耗率", 2, 0, "99.99")
    q = Fraction(q)
    dried = q * Fraction(100 - wet) / Fraction(100 - dry)
    cleaned = dried * Fraction(1 - discard / 100)
    sold = cleaned * Fraction(1 - other / 100)
    loss = 100 - sold * 100 / q
    if loss > D("99.99") or sold < D("0.001"):
        raise ValueError("可售量不足 0.001 斤或综合减重超过 99.99%，请核实水分和损耗")
    flow = dict(
        dried=fixed(dried, 3),
        cleaned=fixed(cleaned, 3),
        water=fixed(q - dried, 3),
        discard=fixed(dried - cleaned, 3),
        other=fixed(cleaned - sold, 3),
        total=fixed(q - sold, 3),
        loss=fixed(loss, 4),
    )
    return loss, flow, fee * (wet - dry) / 2000


def calculation(db, d):
    p = profile(db, d.get("commodity"))
    name = p["name"]
    mode = d.get("mode")
    origin = text(d.get("origin"), "产地", 60, True)
    variety = text(d.get("variety"), "品种", 32, True)
    grade = text(d.get("grade"), "等级", 48, True)
    farm = None
    lot = None
    use = text(d.get("use"), "用途", 48, True)
    if mode == "stock":
        lot = one(
            db,
            """SELECT s.id,s.qty,s.cost,s.grade,s.variety,s.destination,s.day,json_extract(d.data,'$.origin') origin, CASE WHEN s.id=(SELECT min(l.id) FROM nut_lots l WHERE l.doc=s.doc) THEN json_extract(d.data,'$.fieldId') END fieldId FROM nut_stock s JOIN nut_docs d ON d.id=s.doc WHERE s.id=? AND s.commodity=? AND s.qty>0""",
            (key(d.get("lot")), name),
            "该批次已售完或品类不符",
        )
        if d.get("available") != lot["qty"] or d.get("book") != lot["cost"]:
            raise ValueError("库存已变化，请刷新并重新选择批次")
        variety = lot["variety"]
        grade = lot["grade"]
        origin = lot["origin"] or ""
        if lot.get("fieldId"):
            farm = record(db, lot["fieldId"], "field")
        use = use or lot["destination"]
        q = decimal_field(d, "qty", "计划销售前重量", 3, "0.001", D(lot["qty"]) / 1000)
        goods = Fraction(lot["cost"] * 10, lot["qty"]) * Fraction(q)
    elif mode == "field":
        farm = record(db, d.get("fieldId"), "field")
        if farm["commodity"] != name:
            raise ValueError("生产档案与品类不匹配")
        variety = farm["variety"]
        origin = farm["origin"]
        q = decimal_field(d, "qty", "投入数量", 3, "0.001", D(farm["output"]))
        goods = Fraction(farm["net"]) * Fraction(q) / Fraction(farm["output"])
    elif mode == "buy":
        q = decimal_field(d, "qty", "净收购量", 3, "0.001")
        goods = Fraction(q * decimal_field(d, "cost", "到仓单价", 6, "0.000001"))
    else:
        raise ValueError("请选择成本来源")
    preferred = (farm or {}).get("crop") or text(d.get("crop"), "原料路线", 32, True)
    if preferred:
        if preferred not in p["stages"]:
            raise ValueError("原料作物与商品不匹配")
        p.update(crop=preferred, cycle=p["stages"][preferred])
    loss, flow, drying = conditioning(d, q, p["canDry"])
    rate = decimal_field(d, "rate", "销售费率", 2, 0, "99.99")
    margin = decimal_field(d, "margin", "目标销售利润率", 2, 0, "99.99")
    if rate + margin >= 100:
        raise ValueError("销售费率与目标销售利润率合计须低于 100%")
    variable = decimal_field(d, "pack", "包装费", 4) + decimal_field(d, "unit", "按销量费用", 4)
    days = decimal_field(d, "days", "在库天数", 0, 0, 36500)
    delay = decimal_field(d, "delay", "销售后回款天数", 0, 0, 36500)
    storage = days * decimal_field(d, "storage", "仓储费", 4) / 2000
    cooling = days * decimal_field(d, "cold", "冷藏附加费", 4) / 2000
    sorting = decimal_field(d, "sorting", "分选单价", 4) / 2000
    inbound = storage + cooling + drying + sorting
    capital = Fraction(decimal_field(d, "annual", "年资金费率", 4, 0, 100) * (days + delay)) / 36500
    interest = goods * capital
    costs = {k: decimal_field(d, k, v) for k, v in FEES.items()}
    fixed_cost = sum(costs.values())
    checks, status = inspect_quality(d, p)
    reference = d.get("reference")
    basis = D(0)
    fx = None
    contract = ""
    quote_day = ""
    route = ""
    source = text(d.get("source"), "报价依据", 100, True)
    price_range = None
    if reference == "deal":
        quote_day = day(d.get("dealDay"))
        match = one(
            db,
            """SELECT SUM(x.amount) amount,-SUM(x.qty) qty FROM nut_lines x JOIN nut_docs t ON x.doc=t.id JOIN nut_lots l ON x.lot=l.id WHERE t.reversed IS NULL AND t.kind='sell' AND l.commodity=? AND l.grade=? AND l.variety=? AND t.day=?""",
            (name, grade, variety, quote_day),
        )
        if not match["qty"]:
            raise ValueError("所选成交日没有同品种同等级的出货记录")
        initial = Fraction(match["amount"] * 10, match["qty"])
        source = "本店当日原始出货加权价 · 未抵扣日后退货"
        if d.get("dealPrice") != int(D(fixed(initial * 200000, 0))):
            raise ValueError("成交记录已变化，请重选同品种、同等级的出货价")
    elif reference == "wholesale":
        r = one(
            db,
            "SELECT * FROM quotes WHERE id=? AND name=? AND basis='净重'",
            (key(d.get("marketId")), name),
            "请选择同品名净重行情",
        )
        if r["spec"] != nuts.spec_name(dict(variety=variety, grade=grade)) or r["origin"] != origin:
            raise ValueError("市场报价须与产地、品种和等级一致，请核对后试算")
        quote_day = r["day"]
        source = r["source"] + " · " + origin + " · " + r["spec"]
        initial = D(r["avg"]) / 200
        price_range = (D(r["low"]) / 200, D(r["high"]) / 200)
    elif reference == "future":
        r = one(
            db,
            "SELECT * FROM futures_prices WHERE id=? AND symbol=?",
            (key(d.get("quote")), p.get("direct")),
            "须选用该品类直接对应的月份合约",
        )
        if d.get("basis") in (None, ""):
            raise ValueError("请确认基差，平水填 0")
        basis = signed(d, "basis", "基差")
        initial = (D(r["settle"]) / 100 + basis) / 2000
        contract = r["contract"]
        quote_day = r["day"]
        if (
            "〔2026〕171号" in str(d.get("standard"))
            and contract.startswith("PK")
            and int(contract[2:]) < 2711
        ):
            raise ValueError("该版花生基准仅适用于 PK2711 及后续合约，请改用对应月份的交割标准")
        source = f"{contract} · {r['source']} · 结算 {fixed(D(r['settle']) / 100)} 元/吨，基差 {basis} 元/吨"
    elif reference == "spot":
        r = one(
            db,
            "SELECT * FROM spot_prices WHERE id=? AND commodity=?",
            (key(d.get("spot")), name),
            "请选择本品类现货",
        )
        if r["grade"] != nuts.spec_name(dict(variety=variety, grade=grade)):
            raise ValueError("现货品种和等级需与本批一致，请检查规格")
        initial = D(r["price"]) / 200000
        quote_day = r["day"]
        source = r["source"] + " · " + r["grade"]
    elif reference == "export":
        fx = decimal_field(d, "fx", "人民币汇率", 6, "0.000001")
        route = text(d.get("route"), "目的地和贸易条款", 100)
        initial = decimal_field(d, "usd", "出口报价", 4, "0.0001") * fx / 2000
        source = route + " · " + source
    elif reference == "manual":
        initial = decimal_field(d, "price", "试售报价", 4, "0.0001")
    else:
        raise ValueError("请选择报价来源")
    if reference in ("manual", "export") and d.get("quoteDay"):
        quote_day = day(d["quoteDay"])
    plus = signed(d, "premium", "品种升贴")
    quality = signed(d, "qualityAdj", "质量升贴")
    supply = signed(d, "supply", "供需情景调价")
    reason = text(d.get("reason"), "调价依据", 200, not (supply or plus or quality))
    if plus and not variety:
        raise ValueError("品种调价须注明品种")
    if reference in ("spot", "wholesale", "deal") and plus:
        raise ValueError("同品种现货已反映品种差异，请去掉重复品种调价")
    price = Fraction(initial) + Fraction(plus + quality + supply)
    if initial <= 0 or price <= 0:
        raise ValueError("折算基价和调整后售价应为正数")
    args = dict(
        qty=Fraction(q),
        cost=goods / Fraction(q),
        loss=loss,
        rate=Fraction(rate),
        margin=Fraction(margin),
        unit=Fraction(variable),
        fixed=Fraction(fixed_cost),
        inbound=Fraction(inbound),
        capital=capital,
        price=price,
    )
    r = pricing.core(args)
    ceiling = (
        (price * (1 - args["rate"] / 100) - args["unit"]) * r["s"]
        - args["fixed"]
        - args["qty"] * args["inbound"]
    ) / (args["qty"] * (1 + capital))
    base = fixed(r["base"], 4, ROUND_CEILING)
    target = fixed(r["target"], 4, ROUND_CEILING)
    outcome = "低于保本" if price < r["base"] else "仅能保本或部分达标" if price < r["target"] else "达到目标"
    if status in ("偏离", "待检测"):
        outcome = "先复检或议价"
    pieces = {
        "投入货值": goods,
        "仓储": storage * q,
        "烘干": drying * q,
        "分选": sorting * q,
        "冷藏附加": cooling * q,
        "资金占用": interest,
        **{FEES[k]: v for k, v in costs.items()},
        "随销量费用": r["variable"],
        "销售扣费": r["commission"],
    }
    output = dict(
        commodity=name,
        mode=mode,
        origin=origin,
        variety=variety,
        grade=grade,
        use=use,
        lot=lot,
        farm=farm,
        standard=text(d.get("standard"), "交收标准和版本", 150, True),
        checks=checks,
        status=status,
        source=source or "手工试售价",
        quoteDay=quote_day,
        contract=contract,
        reason=reason,
        reference=reference,
        initial=fixed(initial, 6),
        premium=str(plus),
        qualityAdj=str(quality),
        supply=str(supply),
        price=fixed(price, 6),
        base=base,
        target=target,
        ceiling=fixed(ceiling, 4, ROUND_FLOOR),
        outcome=outcome,
        exportFloor=fixed(r["base"] * 2000 / Fraction(fx), 2, ROUND_CEILING) if fx else None,
        summary={
            k: fixed(v, 3 if k in ("s", "delta") else 4 if k == "cm" else 2)
            for k, v in r.items()
            if k not in ("base", "target", "bq", "recovery")
        }
        | dict(
            base=base,
            target=target,
            bq=fixed(r["bq"], 3, ROUND_CEILING),
            recovery=fixed(r["recovery"], 3, ROUND_CEILING),
        ),
        args={k: fixed(v, 12).rstrip("0").rstrip(".") for k, v in args.items()},
        flow=flow,
        priceBuffer=fixed((price - r["base"]) * 100 / price, 4),
        pieces={k: fixed(v) for k, v in pieces.items()},
        beforeSupply=fixed(r["profit"] - Fraction(supply) * r["s"] * (1 - args["rate"] / 100)),
        changes=pricing.experiments(args),
        spec=p,
    )
    for line in output["changes"]:
        if line["factor"] == "loss":
            line["label"] = "综合减重率%"
    if price_range:
        low, high = [n + quality + supply for n in price_range]
        if low <= 0:
            raise ValueError("调价后最低市场价必须大于零")
        left = fixed(max(r["base"], low), 4, ROUND_CEILING)
        right = fixed(high, 4, ROUND_FLOOR)
        output["marketBand"] = dict(
            low=fixed(low, 4),
            high=right,
            interval=left + " – " + right if D(left) <= D(right) else "无可行区间",
            goal=r["target"] <= high,
        )
    output["details"] = {
        k: str(d[k])[:120] for k in DETAIL if d.get(k) not in (None, "") and (k not in ["fx", "usd"] or fx)
    }
    return output


FEES = {
    "labor": "人工",
    "energy": "水电",
    "wear": "工具损耗",
    "shipping": "运输装卸",
    "rework": "整改及复检",
    "returns": "退货净费用",
    "customs": "出口费用",
    "fixed": "其他分摊",
}
DETAIL = {
    **FEES,
    "wet": "实测水分%",
    "dry": "目标水分%",
    "dryFee": "烘干元/投入吨·百分点",
    "cleanLoss": "分选剔除率%",
    "loss": "其他损耗率%",
    "sorting": "分选元/投入吨",
    "cold": "冷藏附加元/投入吨·天",
    "delay": "销售后回款天数",
    "days": "在库天数",
    "storage": "仓储元/吨·天",
    "annual": "年资金费率%",
    "pack": "包装元/斤",
    "unit": "其他变费元/斤",
    "fx": "人民币/美元",
    "usd": "出口美元/吨",
}


def plan_csv(r):
    spec = r["spec"]
    out = [
        ["产业链定价", r.get("title", "试算"), r.get("ts", now())],
        ["品类", "品种", "产地", "等级", "用途", "成本来源"],
        [
            r["commodity"],
            r["variety"],
            r["origin"],
            r["grade"],
            r["use"],
            {"field": "生产档案", "stock": "库存", "buy": "外购"}[r["mode"]],
        ],
        ["生长周期", *spec["cycle"]],
        ["处理", spec["process"]],
        ["报价日期", r["quoteDay"], r["source"]],
        ["基价", "品种调整", "质量调整", "供需调整", "依据"],
        [r[k] for k in ("initial", "premium", "qualityAdj", "supply", "reason")],
        ["试售元/斤", "保本元/斤", "目标元/斤", "利润元", "可售斤", "回本销量斤", "保本成本上限元/斤"],
        [
            r["price"],
            r["base"],
            r["target"],
            r["summary"]["profit"],
            r["summary"]["s"],
            r["summary"]["recovery"],
            r["ceiling"],
        ],
        ["交收条件", r["standard"], r["status"], r["outcome"]],
    ]
    if "priceBuffer" in r:
        out.append(["原料作物", spec["crop"], "整批售价安全边际%", r["priceBuffer"]])
    if "marketBand" in r:
        b = r["marketBand"]
        out.extend(
            [
                ["调整后市场低价", "高价", "可保本区间", "目标可达"],
                [b["low"], b["high"], b["interval"], "是" if b["goal"] else "否"],
            ]
        )
    out.append(["指标", "下限", "上限", "不含上限", "实测", "结果"])
    out.extend(
        [x["label"], x["lo"], x["hi"], "是" if x["strict"] else "否", x["actual"], x["result"]]
        for x in r["checks"]
    )
    out.extend(
        [
            [k, r["args"][v]]
            for k, v in [
                ("投入斤", "qty"),
                ("成本元/斤", "cost"),
                ("综合减重%" if "flow" in r else "损耗%", "loss"),
                ("销售费率%", "rate"),
                ("目标利润率%", "margin"),
            ]
        ]
    )
    out.extend([[DETAIL[k], v] for k, v in r["details"].items()])
    if "flow" in r:
        out.append(["脱水斤", "降水后斤", "剔除斤", "分选后斤", "其他减重斤", "合计减重斤"])
        out.append([r["flow"][k] for k in ("water", "dried", "discard", "cleaned", "other", "total")])
    out.append(["费用构成", "元"])
    out.extend(r["pieces"].items())
    if r["lot"]:
        out.append(
            [
                "库存批次",
                r["lot"]["id"],
                "账面分",
                r["lot"]["cost"],
                "余量斤",
                fixed(D(r["lot"]["qty"]) / 1000, 3),
            ]
        )
    if r["farm"]:
        f = r["farm"]
        out.extend(
            [
                ["档案", f["title"], f["origin"], f["note"]],
                [f["sow"], f["harvest"], f["days"], "天"],
                ["面积亩", "原料斤", "成品斤", "抵扣元", "净成本元"],
                [f[k] for k in ("area", "raw", "output", "credit", "net")],
                ["投入", "单位", "数量", "单价", "金额"],
            ]
        )
        out.extend([[x[k] for k in ("label", "unit", "qty", "price", "amount")] for x in f["lines"]])
        if f.get("crop"):
            out.append(["原料路线", f["crop"]])
        if f.get("observations"):
            out.append(["作物", "观察日期", "生长或采后阶段", "实测记录"])
            out.extend([f["crop"], x["day"], x["stage"], x["note"]] for x in f["observations"])
    out.append(["查阅标准号", "名称", "实施日期", "题录"])
    out.extend(
        [v["no"], v["title"], v["start"], "https://openstd.samr.gov.cn/bzgk/std/newGbInfo?hcno=" + v["hcno"]]
        for v in spec["standards"]
    )
    out.append(["FAOSTAT 中国大陆", spec["scope"], "吨", "标志", "数据集"])
    out.extend([[spec["fao"], k, *v] for k, v in spec["production"].items()])
    out.append(["UN Comtrade 中国对世界", spec["trade"], "进出口", "吨", "估算"])
    out.extend(
        [
            ["HS " + spec["hs"], year, k, v[0], "是" if v[1] else "否"]
            for year, series in spec["flows"].items()
            for k, v in series.items()
        ]
    )
    out.append(["单因素敏感性", "取值", "基准", "保本元/斤", "目标元/斤", "利润元", "保本量斤"])
    out.extend(
        [
            [
                x["label"],
                x["value"],
                "是" if x["baseline"] else "否",
                x["base"],
                x["target"],
                x["profit"],
                x["bq"],
            ]
            for x in r["changes"]
        ]
    )
    return out


def varieties(db, name):
    # 退货按原批次冲减，不把副产品的分摊额当购货价。口径不含运杂费。
    return rows(
        db,
        """SELECT l.variety,l.grade,sum(x.qty) balance,
    sum(CASE WHEN d.kind IN ('buy','reject') THEN x.qty ELSE 0 END) purchase,
    sum(CASE d.kind WHEN 'buy' THEN x.amount WHEN 'reject' THEN -x.amount ELSE 0 END) paid,
    sum(CASE WHEN d.kind IN ('sell','back') THEN -x.qty ELSE 0 END) sold,
    sum(CASE d.kind WHEN 'sell' THEN x.amount WHEN 'back' THEN -x.amount ELSE 0 END) income
    FROM nut_lines x JOIN nut_docs d ON d.id=x.doc JOIN nut_lots l ON l.id=x.lot
    WHERE l.commodity=? AND d.reversed IS NULL GROUP BY l.variety,l.grade ORDER BY sold DESC,balance DESC""",
        (name,),
    )


def register(app, write, attachment, csv_bytes):
    @app.get("/api/academy")
    def academy_index():
        return jsonify(guides=list(academy.GUIDES.values()), products=academy.PRODUCTS)

    @app.get("/api/chain")
    def chain_home():
        with transaction(g.db, False):
            p = profile(g.db, request.args.get("commodity", "花生米"))
            name = p["name"]
            stock = rows(
                g.db,
                """SELECT s.id,s.day,s.qty,s.cost,s.variety,s.grade,s.destination,json_extract(d.data,'$.origin') origin,CASE WHEN d.kind IN ('opening','buy') AND s.id=(SELECT min(l.id) FROM nut_lots l WHERE l.doc=s.doc) THEN json_extract(d.data,'$.quality') END quality FROM nut_stock s JOIN nut_docs d ON d.id=s.doc WHERE s.qty>0 AND s.commodity=? ORDER BY s.id DESC""",
                (name,),
            )
            for lot in stock:
                lot["quality"] = json.loads(lot["quality"] or "{}")
            quotes = rows(
                g.db,
                "SELECT id,contract,day,settle,source FROM futures_prices WHERE symbol=? ORDER BY day DESC,id DESC LIMIT 180",
                (p.get("direct"),),
            )
            market = futures.market(g.db, name)["spots"][:150]
            wholesale = rows(
                g.db,
                "SELECT id,day,origin,spec,source,low,avg,high FROM quotes WHERE name=? AND basis='净重' ORDER BY day DESC,id DESC LIMIT 150",
                (name,),
            )
            fields = rows(
                g.db,
                "SELECT id,title,variety,ts,json_extract(payload,'$.origin') origin,json_extract(payload,'$.unit') unit,json_extract(payload,'$.output') output FROM chain_records WHERE commodity=? AND kind='field' ORDER BY id DESC",
                (name,),
            )
            plans = rows(
                g.db,
                "SELECT id,title,variety,ts,json_extract(payload,'$.grade') grade,json_extract(payload,'$.base') base,json_extract(payload,'$.price') price,json_extract(payload,'$.summary.profit') profit FROM chain_records WHERE commodity=? AND kind='plan' ORDER BY id DESC",
                (name,),
            )
            return jsonify(
                profile=p,
                varieties=varieties(g.db, name),
                stock=stock,
                fields=fields,
                plans=plans,
                quotes=quotes,
                market=market,
                fees=FEES,
                wholesale=wholesale,
            )

    @app.get("/api/chain/<kind>/<int:i>")
    def chain_read(kind, i):
        if kind not in ("field", "plan"):
            raise ValueError("请选择档案或方案")
        return jsonify(record(g.db, i, kind))

    @app.post("/api/chain/field")
    @write("admin", "staff")
    def chain_field(db, uid, d):
        p = profile(db, d.get("commodity"))
        d["commodity"] = p["name"]
        field = field_cost(d)
        observations = checked_list(d, "observations", 60)
        crop = text(d.get("crop"), "作物路线", 32, True)
        if not crop and len(p["stages"]) == 1:
            crop = next(iter(p["stages"]))
        if (crop or observations) and crop not in p["stages"]:
            raise ValueError("请确认该商品的原料作物路线")
        field.update(crop=crop, observations=[])
        for item in observations:
            stage = text(item.get("stage"), "观察阶段", 32)
            when = day(item.get("day"))
            if stage not in p["stages"][crop]:
                raise ValueError("观察阶段和原料作物不匹配")
            if when < field["sow"]:
                raise ValueError("观察日不能早于本季开始日")
            note = text(item.get("note"), "观察记录", 180)
            field["observations"].append(dict(stage=stage, day=when, note=note))
        field["observations"].sort(key=lambda x: x["day"])
        return save(db, uid, d, "field", field)

    @app.post("/api/chain/trial")
    def chain_trial():
        with transaction(g.db, False):
            return jsonify(analyze(g.db, g.data))

    @app.post("/api/chain/plan")
    @write("admin", "staff")
    def chain_plan(db, uid, d):
        payload = analyze(db, d)
        d["commodity"] = payload["commodity"]
        return save(db, uid, d, "plan", payload)

    @app.post("/api/chain/export")
    def chain_export():
        with transaction(g.db, False):
            r = record(g.db, g.data["planId"], "plan") if g.data.get("planId") else analyze(g.db, g.data)
            return attachment(csv_bytes(plan_csv(r)), "chain-analysis.csv")
