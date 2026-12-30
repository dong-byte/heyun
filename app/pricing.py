"""单品本量利分析。支持十进制与精确分数，不读写数据库。"""

from decimal import ROUND_CEILING, ROUND_FLOOR, localcontext
from decimal import Decimal as D
from fractions import Fraction

from .common import fixed, number

FACTORS = {
    "price": "试销售价",
    "loss": "预计损耗率",
    "cost": "投入单位成本",
    "rate": "收入费率",
    "fixed": "固定费用",
    "qty": "投入量",
    "margin": "目标销售利润率",
}


def parse(data):
    p = {
        "qty": number(data.get("qty"), "投入量", 3, "0.001", 1000000),
        "cost": number(data.get("cost"), "投入单位成本", 6, 0, 10000000),
        "unit": number(data.get("unit"), "单位销售变费", 4),
        "fixed": number(data.get("fixed"), "固定费用"),
        "price": number(data.get("price"), "试销售价", 2, "0.01"),
    }
    for k, label in [
        ("rate", "收入费率"),
        ("loss", "预计损耗率"),
        ("margin", "目标销售利润率"),
        ("pack", "包装占毛重比"),
    ]:
        p[k] = number(data.get(k, 0), label, 2, 0, "99.99")
    if p["margin"] + p["rate"] >= 100:
        raise ValueError("收入费率与目标销售利润率相加必须小于 100%")
    return p


def core(p):
    q, c, v, f, price = (p[k] for k in ("qty", "cost", "unit", "fixed", "price"))
    good, net, goal = 1 - p["loss"] / 100, 1 - p["rate"] / 100, p["margin"] / 100
    s = q * good
    # 按投入量和货值变动的费用随情景重新计算，不能视为固定费用。
    landed = c * (1 + p.get("capital", 0)) + p.get("inbound", 0)
    total = q * landed + s * v + f
    base = total / (s * net)
    target = total / (s * (net - goal))
    unit_net = price * net - v
    cm = unit_net - landed / good
    profit = price * s * net - total
    bq = f / cm if cm > 0 else None
    recovery = (q * landed + f) / unit_net if unit_net > 0 else None
    return dict(
        s=s,
        total=total,
        base=base,
        target=target,
        profit=profit,
        cm=cm,
        bq=bq,
        recovery=recovery,
        margin=profit * 100 / (price * s),
        revenue=s * price,
        sales=bq * price if bq is not None else None,
        safety=(s - bq) * 100 / s if bq is not None else None,
        delta=s - bq if bq is not None else None,
        goods=q * c,
        variable=s * v,
        commission=s * price * p["rate"] / 100,
    )


def market(p, r, quote):
    if not quote:
        return None
    good = 1 - p["loss"] / 100
    weight = 1 - p["pack"] / 100 if quote["basis"] == "毛重" else D(1)
    lo, avg, hi = [D(quote[k]) / (100 * weight) for k in ("low", "avg", "high")]
    net = 1 - p["rate"] / 100
    # 可行区间按分离散化，最低价上取整，最高价下取整。
    left = D(fixed(max(lo, r["base"]), 2, ROUND_CEILING))
    right = D(fixed(hi, 2, ROUND_FLOOR))
    feasible = left <= right
    reaches = feasible and r["target"] <= right

    def cap(price):
        return (price * net - p["unit"]) * good - p["fixed"] / p["qty"]

    return dict(
        low=fixed(lo, 4),
        avg=fixed(avg, 4),
        high=fixed(hi, 4),
        interval=f"{left} – {right}" if feasible else None,
        feasible=feasible,
        reaches=reaches,
        status="成本与行情冲突" if not feasible else "可保本，目标受限" if not reaches else "目标可达",
        profit=fixed(avg * r["s"] * net - r["total"]),
        cap=fixed(cap(avg), 2, ROUND_FLOOR),
        max_cap=fixed(cap(hi), 2, ROUND_FLOOR),
        goal_cap=fixed(cap(hi) - hi * good * p["margin"] / 100, 2, ROUND_FLOOR),
    )


def experiments(p):
    """7 个因素各 5 档。比例按百分点变化，边界处整体平移窗口。"""
    results = []
    for k, label in FACTORS.items():
        x = p[k]
        exact = isinstance(x, Fraction)
        value_type = Fraction if exact else D
        if k in ("rate", "loss", "margin"):
            other = p["margin"] if k == "rate" else p["rate"] if k == "margin" else 0
            top = value_type("99.99") - other
            # 另一费率已到 99.99% 时，两位小数输入只剩 0 这一点。
            # 试验细化至千分之二个百分点，仍严格保留正分母。
            if top == 0:
                top = value_type("0.008")
            step = min(value_type(1), top / 4)
            start = max(0, min(top - 4 * step, x - 2 * step))
            values = [start + i * step for i in range(5)]
            if x not in values:
                values[min(range(5), key=lambda i: abs(values[i] - x))] = x
        else:
            values = [x * n / 100 if x else value_type(i) for i, n in enumerate((80, 90, 100, 110, 120))]
        for x1 in values:
            r = core({**p, k: x1})
            results.append(
                dict(
                    factor=k,
                    label=label,
                    value=fixed(x1, 10) if exact else format(x1, "f"),
                    baseline=x1 == x,
                    base=fixed(r["base"], 4, ROUND_CEILING) if exact else fixed(r["base"], 4),
                    target=fixed(r["target"], 4, ROUND_CEILING) if exact else fixed(r["target"], 4),
                    profit=fixed(r["profit"]),
                    bq=fixed(r["bq"], 3, ROUND_CEILING) if exact else fixed(r["bq"], 3),
                )
            )
    return results


def analyze(data, quote=None, stock_cost=None):
    with localcontext() as ctx:
        ctx.prec = 48
        p = parse(data)
        if stock_cost is not None:
            amount, qty = stock_cost
            if not qty:
                raise ValueError("当前没有库存，请切换为自定义成本")
            p["cost"] = D(amount) * 10 / qty
        if quote and quote["basis"] == "净重":
            p["pack"] = D(0)
        r = core(p)
        summary = {
            k: fixed(
                v,
                4 if k in ("base", "target", "cm") else 3 if k in ("bq", "s", "recovery", "delta") else 2,
            )
            for k, v in r.items()
        }
        for k in ("base", "target"):
            summary[k + "_cent"] = fixed(r[k], 2, ROUND_CEILING)
        m = market(p, r, quote)
        notes = []
        if r["cm"] <= 0:
            notes.append("单位边际贡献非正，扩大销量无法增加利润，常规保本销量不适用。")
        elif r["bq"] > r["s"]:
            notes.append("按当前试售价，保本销量超过预计可售量。请检查销售费用或采购成本。")
        if r["recovery"] is None or r["recovery"] > r["s"]:
            notes.append("整批已购入时，即使全部售出也无法按试售价回收整批成本与固定费用。")
        if m and not m["feasible"]:
            notes.append(
                f"市场区间内没有可按分报价的保本点。按市场高价折算，投入成本上限为 {m['max_cap']} 元/公斤。"
            )
        elif m and not m["reaches"]:
            notes.append(
                f"市场高价不能支持目标利润率。若保持目标，含采购附加费的单位成本应不高于 {m['goal_cap']} 元。"
            )
        elif m:
            notes.append(
                f"保本可行区间为 {m['interval']} 元/净公斤。目标可以在参考区间内实现，成交数量仍需单独验证。"
            )
        else:
            notes.append("没有选用同规格行情，结果仅反映输入条件下的成本与利润关系。")
        if r["s"] < D("0.001"):
            notes.append("预计可售量不足 1 克，数量显示有舍入，建议扩大试算规模。")
        return dict(
            params={k: fixed(v, 6) if k == "cost" else format(v, "f") for k, v in p.items()},
            summary=summary,
            market=m,
            notes=notes,
            experiments=experiments(p),
        )
