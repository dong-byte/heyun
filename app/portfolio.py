"""粮油多品类的库存变动、费用分摊与经营汇总。按单据保存整数分，尾差归最后一项。"""

from collections import defaultdict
import json
from datetime import date, timedelta
from .common import D, fixed, rounded
from .ledger import rows

FIELDS = ("qty", "cost", "revenue", "cogs", "expense", "outlay")


def allocate(value, weights):
    left = sum(weights.values())
    for name, q in weights.items():
        share = value if q == left else rounded(D(value) * q / left)
        yield name, share
        value -= share
        left -= q


def record(db, did, kind, commodity, info, totals):
    lines = rows(
        db,
        "SELECT x.*,l.commodity FROM nut_lines x JOIN nut_lots l ON l.id=x.lot WHERE x.doc=? ORDER BY x.id",
        (did,),
    )
    data = defaultdict(lambda: {**dict.fromkeys(FIELDS, 0), "fees": {}})
    weights = defaultdict(int)
    for x in lines:
        name = x["commodity"]
        v = data[name]
        q = x["qty"]
        c = x["cost"]
        v["qty"] += q
        v["cost"] += c
        if kind != "sort" or q > 0:
            weights[name] += abs(q) * (D(x["price"]) if kind == "sort" and info["method"] == "value" else 1)
        if kind == "buy":
            v["outlay"] += c
        if kind in ("sell", "back"):
            v["revenue"] += x["amount"] * (1 if kind == "sell" else -1)
            v["cogs"] -= c
        elif kind == "reject":
            v["outlay"] -= x["amount"]
            v["expense"] -= c + x["amount"]
        elif kind == "loss":
            v["expense"] -= c
    if not weights:
        weights[commodity] = 1
    if kind == "buy":
        # 优先按原单逐行入库的实际分摊额归集各品类费用，避免重复四舍五入。
        remaining = defaultdict(int)
        for x in lines:
            remaining[x["commodity"]] += x["cost"] - x["amount"]
    for k, value in info["fees"].items():
        split = remaining if kind == "buy" and value else weights
        for name, amt in allocate(value, split):
            v = data[name]
            v["fees"][k] = amt
            if kind == "buy":
                remaining[name] -= amt
            elif kind == "sort":
                v["outlay"] += amt
            else:
                v["expense"] += amt
    if any(sum(x[k] for x in data.values()) != v for k, v in totals.items()):
        raise ValueError("分品类金额核对失败，本次未入账")
    db.executemany(
        "INSERT INTO grain_slices(doc,commodity,qty,cost,revenue,cogs,expense,outlay,fees) VALUES(?,?,?,?,?,?,?,?,?)",
        [
            (did, name, *(v[k] for k in FIELDS), json.dumps(v["fees"], ensure_ascii=False))
            for name, v in data.items()
        ],
    )


def overview(db, start, end, commodity=""):
    daily = defaultdict(lambda: dict(revenue=0, profit=0, inbound=0, netSold=0))
    # 同一批有效流水同时还原期初存货与上一个等长区间，避免重复扫描或跨快照比较。
    first = date.fromisoformat(start)
    previous_start = first - (date.fromisoformat(end) - first) - timedelta(days=1)
    previous = dict(
        start=previous_start.isoformat(),
        end=(first - timedelta(days=1)).isoformat(),
        revenue=0,
        profit=0,
        expense=0,
        cost=0,
        active=False,
    )

    items = defaultdict(
        lambda: {
            **dict.fromkeys(FIELDS, 0),
            "netSold": 0,
            "inbound": 0,
            "returned": 0,
            "processing": 0,
            "yieldQty": 0,
            "count": 0,
            "lots": 0,
            "oldest": 0,
        }
    )
    fees = defaultdict(int)
    counts = set()
    grades = defaultdict(lambda: [0, 0])
    expiry = []
    ages = [0, 0, 0, 0]
    for x in db.execute(
        """SELECT s.*, d.day,d.kind FROM grain_slices s JOIN nut_docs d ON s.doc=d.id WHERE d.reversed IS NULL AND d.day<=? AND (?='' OR s.commodity=?) ORDER BY d.day,d.id""",
        (end, commodity, commodity),
    ):
        v = items[x["commodity"]]
        v["qty"] += x["qty"]
        v["cost"] += x["cost"]
        profit = x["revenue"] - x["cogs"] - x["expense"]
        if x["day"] < start:
            previous["cost"] += x["cost"]
            if x["day"] >= previous["start"]:
                previous["active"] = True
                previous["revenue"] += x["revenue"]
                previous["profit"] += profit
                previous["expense"] += x["expense"]
            continue
        k = x["kind"]
        counts.add(x["doc"])
        v["count"] += 1
        for field in FIELDS[2:]:
            v[field] += x[field]
        r = daily[x["day"]]
        if k in ("sell", "back"):
            r["netSold"] -= x["qty"]
            v["netSold"] -= x["qty"]
        if k == "back":
            v["returned"] += x["qty"]
        if k in ("buy", "reject"):
            v["inbound"] += x["qty"]
            r["inbound"] += x["qty"]
        r["revenue"] += x["revenue"]
        r["profit"] += profit
        for name, amount in json.loads(x["fees"]).items():
            fees[("入库 · " if k in ("buy", "sort") else "当期 · ") + name] += amount
    for x in db.execute(
        """SELECT l.id,l.commodity,case when l.variety='' then l.grade else l.variety||' · '||l.grade end grade,src.day,src.kind,json_extract(src.data,'$.expiry') expiry,sum(x.qty) qty,sum(x.cost) cost,
            sum(CASE WHEN d.day>=? AND d.kind='sort' AND x.qty<0 THEN -x.qty ELSE 0 END) inputs,
            sum(CASE WHEN d.day>=? AND d.kind='sort' AND x.qty>0 THEN x.qty ELSE 0 END) outputs
            FROM nut_lines x JOIN nut_lots l ON l.id=x.lot JOIN nut_docs d ON d.id=x.doc JOIN nut_docs src ON src.id=l.doc
            WHERE d.day<=? AND d.reversed IS NULL AND src.reversed IS NULL AND (?='' OR l.commodity=?) GROUP BY l.id""",
        (start, start, end, commodity, commodity),
    ):
        v = items[x["commodity"]]
        v["processing"] += x["inputs"]
        v["yieldQty"] += x["outputs"]
        if x["qty"] <= 0:
            continue
        age = (date.fromisoformat(end) - date.fromisoformat(x["day"])).days
        if x["expiry"]:
            left = (date.fromisoformat(x["expiry"]) - date.fromisoformat(end)).days
            if left <= 30:
                expiry.append(
                    dict(
                        lot=x["id"],
                        name=x["commodity"],
                        grade=x["grade"],
                        day=x["expiry"],
                        left=left,
                        qty=x["qty"],
                    )
                )
        v["lots"] += 1
        v["oldest"] = max(age, v["oldest"])
        ages[0 if age <= 7 else 1 if age <= 30 else 2 if age <= 90 else 3] += x["cost"]
        g = grades[x["commodity"], x["grade"]]
        g[0] += x["qty"]
        g[1] += x["cost"]
    result = []
    for name, v in items.items():
        if not (v["count"] or v["qty"]):
            continue
        profit = v["revenue"] - v["cogs"] - v["expense"]
        result.append(
            dict(
                name=name,
                **v,
                profit=profit,
                unit=fixed(D(v["cost"]) * 10 / v["qty"], 4) if v["qty"] else None,
                margin=fixed(D(profit) * 100 / v["revenue"]) if v["revenue"] > 0 else None,
            )
        )
    result.sort(key=lambda x: x["cost"], reverse=True)
    return dict(
        previous=previous if previous_start.year >= 2000 else None,
        items=result,
        days=[dict(day=k, **v) for k, v in daily.items()],
        fees=sorted(fees.items(), key=lambda x: -x[1]),
        ages=ages,
        expiry=sorted(expiry, key=lambda x: x["day"]),
        count=len(counts),
        grades=[
            dict(name=n, grade=g, qty=q, cost=c)
            for (n, g), (q, c) in sorted(grades.items(), key=lambda x: -x[1][1])
        ],
        totals={
            k: sum(x[k] for x in result)
            for k in (*FIELDS, "profit", "inbound", "netSold", "returned", "processing", "yieldQty", "lots")
        },
    )
