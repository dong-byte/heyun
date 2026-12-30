"""按交易日和实际月份合约保存期货日行情，逐日对齐同品类、同规格现货。"""

import re
import json
from datetime import date
from urllib.parse import urlencode
from .common import D, day, number, text, now, rounded
from .connections import fetch
from . import czce_daily
from .grains import item, SYMBOLS
from .ledger import rows, audit

OFFICIAL = czce_daily.SOURCE
COLUMNS = "day,contract,settle,close,prev,volume,interest,unit"


def normalize(raw, dt):
    name = text(raw, "合约代码", 12).upper()
    match = re.fullmatch(r"([A-Z]+)(\d{1,2})(0[1-9]|1[0-2])", name)
    if not match or match[1] not in SYMBOLS:
        raise ValueError("请填写实际期货月份合约，暂不接收主连和期权")
    symbol, y, month = match.groups()
    year = int(dt[:4])
    m = int(dt[5:7])
    n = 10 ** len(y)
    if n == 10 and SYMBOLS[symbol][0] != "郑商所":
        raise ValueError("大商所合约请使用四位年月")
    expiry = year + ((int(y) - year) % n)
    if not 0 <= (expiry - year) * 12 + int(month) - m <= 36:
        raise ValueError("合约年月与行情日期不符")
    return symbol, symbol + str(expiry)[-2:] + month


def quote(d, source, url):
    dt = day(d.get("day"))
    symbol, contract = normalize(d.get("contract"), dt)
    if d.get("unit") not in ("元/吨", "CNY/t", "元/公吨"):
        raise ValueError("只接收明确按人民币元/吨发布的日行情")

    def price(k):
        if k != "settle" and d.get(k) in ("", None):
            return None
        v = number(d.get(k), "期货价格", 2, 0 if k != "settle" else "0.01", 1000000)
        return int(v * 100) or None

    def count(k):
        return None if d.get(k) in (None, "") else int(number(d[k], "手数", 0, 0, 10**10))

    return dict(
        day=dt,
        symbol=symbol,
        contract=contract,
        source=source,
        url=url,
        settle=price("settle"),
        close=price("close"),
        prev=price("prev"),
        volume=count("volume"),
        interest=count("interest"),
    )


def czce(dt):
    """兼容原有单日查询，保持只返回可用于期现分析的合约。"""
    result = czce_daily.DailyFiles().query(dict(mode="day", day=dt), fetch, normalize)
    return [x for x in result["records"] if x["mapped"] and x["settle"]]


def external(conf, start, end):
    if not conf:
        raise ValueError("请先在接口设置中保存期货连接")
    if (date.fromisoformat(end) - date.fromisoformat(start)).days not in range(93):
        raise ValueError("查询区间须为 1 到 93 天")
    headers = {
        "none": {},
        "bearer": {"Authorization": "Bearer " + conf["secret"]},
        "key": {"X-API-Key": conf["secret"]},
    }[conf["auth"]]
    params = dict(start=start, end=end)
    post = conf["method"] == "POST"
    data = fetch(
        conf["url"] if post else conf["url"] + "?" + urlencode(params), params if post else None, headers
    )
    for k in conf["path"].split(".") if conf["path"] else []:
        if not isinstance(data, dict) or k not in data:
            raise ValueError("未找到期货行情数组，请检查列表路径")
        data = data[k]
    if not isinstance(data, list) or len(data) > 4000:
        raise ValueError("期货接口应返回不超过 4000 行的数组")
    results = []
    for idx, r in enumerate(data, 1):
        if not isinstance(r, dict):
            raise ValueError(f"第 {idx} 行不是行情对象")
        rec = {k: r.get(f) for k, f in zip(COLUMNS.split(","), conf["fields"].split(","), strict=True)}
        if conf["secret"] and conf["secret"] in json.dumps(rec, ensure_ascii=False):
            raise ValueError("接口返回包含凭据，已拒绝")
        try:
            entry = quote(rec, conf["name"], conf["url"])
        except ValueError as e:
            raise ValueError(f"第 {idx} 行格式有误，{e}") from None
        if not start <= entry["day"] <= end:
            raise ValueError("返回记录超出查询区间，请检查日期映射")
        results.append(entry)
    return results


def save(db, uid, records):
    if not records:
        raise ValueError("未查询到有效的粮油合约，原有记录未改动")
    count = 0
    for x in records:
        old = db.execute(
            "SELECT * FROM futures_prices WHERE day=? AND contract=? AND source=?",
            (x["day"], x["contract"], x["source"]),
        ).fetchone()
        if old:
            if any(x[k] != old[k] for k in ("settle", "prev", "volume", "close", "interest")):
                raise ValueError(f"{x['day']} {x['contract']} 与已有同来源行情冲突，本次未写入")
            continue
        db.execute(
            """INSERT INTO futures_prices(day,symbol,contract,source,url,settle,close,prev,volume,interest,ts,author) VALUES(:day,:symbol,:contract,:source,:url,:settle,:close,:prev,:volume,:interest,:ts,:author)""",
            dict(**x, ts=now(), author=uid),
        )
        count += 1
    audit(db, uid, "采集期货日行情", f"{records[0]['source']} · 新增 {count} 条")
    return dict(inserted=count, duplicate=len(records) - count)


def spot(db, uid, d):
    commodity = item(db, d.get("commodity"))
    dt = day(d.get("day"))
    grade = text(d.get("grade"), "现货规格", 88)
    factor = {"元/吨": 1, "元/公斤": 1000, "元/斤": 2000}.get(text(d.get("unit"), "单位", 10))
    if not factor:
        raise ValueError("请选择净重报价单位")
    price = rounded(number(d.get("price"), "现货单价", 4, "0.0001", 1000000) * factor * 100)
    if price < 1:
        raise ValueError("请核对现货价格和单位")
    source = text(d.get("source"), "采价地点或来源", 60)
    db.execute(
        "INSERT INTO spot_prices(day,commodity,grade,source,price,ts,author) VALUES(?,?,?,?,?,?,?)",
        (dt, commodity, grade, source, price, now(), uid),
    )
    audit(db, uid, "登记现货净价", f"{commodity} · {grade} · {dt}")


def market(db, commodity):
    commodity = item(db, commodity)
    futures = rows(
        db,
        """SELECT id,day,contract,symbol,source,url,settle,close,prev,volume,interest,ts FROM futures_prices ORDER BY day DESC,symbol,contract,id DESC""",
    )
    spots = rows(
        db,
        "SELECT id,day,grade,source,price FROM spot_prices WHERE commodity=? ORDER BY day DESC,id DESC",
        (commodity,),
    )
    for x in spots:
        x["kind"] = "核录"
    for x in rows(
        db,
        """SELECT d.day,case when l.variety='' then l.grade else l.variety||' · '||l.grade end grade,sum(x.amount) amount,-sum(x.qty) qty FROM nut_lines x JOIN nut_docs d ON d.id=x.doc JOIN nut_lots l ON l.id=x.lot WHERE d.kind='sell' AND d.reversed IS NULL AND l.commodity=? GROUP BY d.day,l.grade,l.variety""",
        (commodity,),
    ):
        spots.append(
            dict(
                day=x["day"],
                grade=x["grade"],
                kind="成交",
                source="本店出货加权价",
                price=rounded(D(x["amount"]) * 2000000 / x["qty"]),
            )
        )
    stock = rows(
        db,
        "SELECT case when variety='' then grade else variety||' · '||grade end grade,sum(qty) qty,sum(cost) cost FROM nut_stock WHERE commodity=? AND qty>0 GROUP BY nut_stock.grade,variety",
        (commodity,),
    )
    return dict(
        futures=futures,
        spots=sorted(spots, key=lambda r: r["day"], reverse=True),
        stock=stock,
        commodity=commodity,
    )
