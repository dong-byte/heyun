"""不写账的加工决策计算。货款按行四舍五入到分，采购上限向下取，保本售价向上取。"""

from decimal import ROUND_CEILING, ROUND_FLOOR
from .common import D, fixed, key, money, number, text, rounded
from .ledger import rows, one
from . import grains, nuts


def references(db):
    return rows(
        db,
        """SELECT id,symbol,contract,day,settle,volume,source FROM (
        SELECT *,row_number() OVER(PARTITION BY contract,source ORDER BY day DESC) position
        FROM futures_prices) WHERE position=1 ORDER BY day DESC,contract""",
    )


def trial(db, d):
    name = grains.item(db, d.get("commodity"))
    weight = nuts.qty(d.get("qty"))
    if d.get("lot"):
        st = one(
            db,
            "SELECT * FROM nut_stock WHERE id=? AND commodity=? AND qty>0",
            (key(d["lot"]), name),
            "原料批次已变化，请刷新库存",
        )
        if st["qty"] != d.get("available") or st["cost"] != d.get("cost"):
            raise ValueError("批次余量或成本发生变化，请重新选择")
        cost = nuts.part(st["cost"], weight, st["qty"])
    else:
        cost = nuts.amount(weight, nuts.price(d.get("price")))
    fees = sum(money(d.get(k, 0), "费用") for k in ("processFee", "freight", "other"))
    goal = money(d.get("goal", 0), "目标利润")
    profiles = grains.profiles(db)
    output_mode = d.get("outputMode", "weight")
    if output_mode not in ("weight", "rate"):
        raise ValueError("请核对产出计量方式")
    qty = revenue = 0
    outputs = []
    for x in nuts.group(d.get("outputs")):
        product = grains.item(db, x.get("commodity"), output=True)
        grade = text(x.get("grade"), "产出规格", 48, True)
        if output_mode == "rate":
            # 按出成试算时保留理论产出的小数，真实加工入账仍按实称重量。
            q = weight * number(x.get("share"), "出成比例", 6, "0.000001", 100) / 100
        else:
            q = nuts.qty(x.get("qty"))
        qty += q
        if qty > weight:
            raise ValueError("各项产出之和超过原料投入，请核对重量")
        reference = ""
        if x.get("quote"):
            ref = one(db, "SELECT * FROM futures_prices WHERE id=?", (key(x["quote"]),), "该期货记录已失效")
            if ref["symbol"] != profiles.get(product, {}).get("direct"):
                raise ValueError("期货合约与产出品类不对应")
            raw = str(x.get("basis", "")).strip()
            basis = number(raw.removeprefix("-"), "假设基差", 2, 0, 1000000) * (
                -1 if raw.startswith("-") else 1
            )
            price = (D(ref["settle"]) / 100 + basis) / 2000
            if price < 0:
                raise ValueError("假设基差与结算价合计不能为负")
            reference = f"{ref['day']} {ref['contract']} · {ref['source']} · 结算 {fixed(D(ref['settle']) / 100)} 元/吨 · 基差 {fixed(basis)} 元/吨"
        else:
            price = number(x.get("price"), "预估售价", 4, 0, 10000)
        value = rounded(D(q) * price / 10)
        revenue += value
        outputs.append(
            dict(
                name=product,
                grade=grade,
                qty=q,
                rate=fixed(D(q) * 100 / weight, 6 if output_mode == "rate" else 2),
                price=fixed(price, 7),
                value=value,
                reference=reference,
            )
        )
    main = outputs[0]
    others = revenue - main["value"]
    need = cost + fees - others
    ceiling = revenue - fees - goal
    return dict(
        commodity=name,
        qty=weight,
        cost=cost,
        fees=fees,
        goal=goal,
        outputs=outputs,
        waste=weight - qty,
        rate=fixed(D(qty) * 100 / weight, 6 if output_mode == "rate" else 2),
        revenue=revenue,
        profit=revenue - cost - fees,
        others=others,
        floor=fixed(D(max(need, 0)) * 10 / main["qty"], 4, ROUND_CEILING),
        target=fixed(D(max(need + goal, 0)) * 10 / main["qty"], 4, ROUND_CEILING),
        ceiling=fixed(D(ceiling) * 10 / weight, 4, ROUND_FLOOR) if ceiling >= 0 else None,
    )
