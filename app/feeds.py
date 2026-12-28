"""官网查询适配器。只有完整的同规格公斤价可进入本地报价库。"""

import json
from collections import defaultdict
from datetime import datetime, date, timedelta
from urllib.parse import urlencode
from .common import CN, D, day, fixed, money, now, number, text, today
from .connections import fetch
from .ledger import rows

MARKET = {
    "api": "https://wap.api.banglail.com:62021/api-entrance/productcategory/officialWebsite",
    "url": "https://www.wbncp.com/?a=index&c=Lists&m=home&tid=69",
}

MOA = "https://ncpscxx.moa.gov.cn/product/"
VARIETIES = {
    "花生仁": "AB01001001",
    "花生": "AB01001",
    "西红柿": "AE04001",
    "土豆": "AE02003",
    "黄瓜": "AE04005",
    "苹果": "AF01001",
    "大米": "AA01006",
    "大白菜": "AE01001",
    "香蕉": "AF06001",
    "鸡蛋": "AL05001",
}
CATEGORIES = ["蔬菜类", "果品类", "粮油"]
FIELDS = "day,name,origin,spec,unit,basis,low,avg,high".split(",")


def get_moa(channel, variety):
    if channel == "index":
        result = fetch(MOA + "common-price-index/getIndexByLevel", post=True)
        return [
            dict(
                name=text(v["indexName"], "指数名称"),
                day=day(v["publishDate"][:10]),
                price=fixed(number(v["indexValue"], "指数", 4)),
                previous=fixed(number(v["nextRecordValue"], "上期指数", 4)),
            )
            for group in result["data"]
            for v in group
        ]
    if channel == "region":
        if variety not in VARIETIES:
            raise ValueError("暂不支持该品种")
        result = fetch(
            MOA + "common-price-avg/getWideMarketVarietyData?varietyCode=" + VARIETIES[variety]
        )
        records = []
        for v in result["data"]["list"]:
            if v.get("meteringUnit") != "元/公斤" or not v.get("todayPrice"):
                continue
            records.append(
                dict(
                    name=text(v["marketName"], "市场", 120),
                    province=text(v.get("provinceName"), "省市", 40, True),
                    day=day(v["reportTime"][:10]),
                    price=fixed(number(v["todayPrice"], "报价", 6, "0.000001"), 4),
                    previous=fixed(number(v["lastPrice"], "前价", 6), 4) if v.get("lastPrice") else None,
                )
            )
        return sorted(records, key=lambda r: D(r["price"]))
    if channel != "deals":
        raise ValueError("请选择有效来源")
    result = fetch(MOA + "piMarketPrice/getMarketDatas?marketCode=3202014")
    groups = defaultdict(list)
    seen = set()
    for r in result["data"]:
        if r["marketCode"] != "3202014" or r["id"] in seen:
            continue
        try:
            price, qty = [number(r[k], k, 8, "0.00000001") for k in ("businessPrice", "businessVolume")]
            stamp = datetime.strptime(r["businessDate"], "%Y-%m-%d %H:%M:%S").isoformat(" ")
            groups[day(stamp[:10]), text(r["productName"], "品种")].append((price, qty, stamp))
            seen.add(r["id"])
        except ValueError:
            continue
    records = []
    for (dt, name), items in groups.items():
        volume = sum(q for _, q, _ in items)
        records.append(
            dict(
                name=name,
                day=dt,
                price=fixed(sum(p * q for p, q, _ in items) / volume, 4),
                volume=fixed(volume, 3),
                count=len(items),
                last=max(t for _, _, t in items)[11:],
            )
        )
    return sorted(records, key=lambda r: (r["day"], r["count"]), reverse=True)


def fetch_quotes(channel, category, start, end, config=None):
    start, end = day(start), day(end)
    if not 0 <= (date.fromisoformat(end) - date.fromisoformat(start)).days <= 6:
        raise ValueError("请选择连续的 1 至 7 天，开始日期不能晚于结束日期")
    if channel == "wb":
        if category not in CATEGORIES:
            raise ValueError("请选择支持的万邦分类")

        def midnight(dt):
            return int(datetime.fromisoformat(dt).replace(tzinfo=CN).timestamp() * 1000)

        raw = []
        for page in range(1, 5):
            data = fetch(
                MARKET["api"],
                dict(
                    page=page,
                    limit=1000,
                    categoryName=category,
                    startTime=midnight(start),
                    endTime=midnight(end) + 86399999,
                ),
            )["data"]
            raw.extend(data["list"])
            if not data["hasNext"]:
                break
        else:
            raise ValueError("数据量过大，请缩小日期范围")

        def mapped(r):
            if r["categoryName"] != category:
                raise ValueError
            return dict(
                day=datetime.fromtimestamp(int(r["recordDate"]) / 1000, CN).date().isoformat(),
                name=r["productName"],
                origin=r["productPlace"],
                spec=r["productSize"],
                unit=r["unit"],
                basis="毛重",
                low=r["priceMin"],
                avg=r["priceAvg"],
                high=r["priceMax"],
                source_id="wb:" + str(int(r["id"])),
                source="郑州万邦",
                url=MARKET["url"],
            )
    else:
        if not config:
            raise ValueError("请先在接口设置中连接自定义行情源")
        c = config
        auth = {
            "none": {},
            "bearer": {"Authorization": "Bearer " + c["secret"]},
            "key": {"X-API-Key": c["secret"]},
        }[c["auth"]]
        params = dict(start=start, end=end)
        raw = (
            fetch(c["url"] + "?" + urlencode(params), None, auth)
            if c["method"] == "GET"
            else fetch(c["url"], params, auth)
        )
        for k in c["path"].split(".") if c["path"] else []:
            if not isinstance(raw, dict) or k not in raw:
                raise ValueError("未找到报价列表，请核对 JSON 路径")
            raw = raw[k]
        if not isinstance(raw, list) or len(raw) > 4000:
            raise ValueError("接口应返回不超过 4000 行的列表")

        def mapped(r):
            item = {key: r[col] for key, col in zip(FIELDS, c["fields"].split(","), strict=True)}
            if c["secret"] and c["secret"] in json.dumps(item, ensure_ascii=False):
                raise ValueError
            return dict(**item, source=c["name"], url=c["url"], source_id="external")

    good = []
    for r in raw:
        try:
            v = mapped(r)
            v["day"] = day(v["day"])
            if (
                not start <= v["day"] <= end
                or v.pop("unit") not in ("公斤", "kg", "元/公斤", "元/kg")
                or v["basis"] not in ("毛重", "净重")
            ):
                continue
            for k in ("name", "origin", "spec"):
                v[k] = text(v[k], k, 40)
            for k in ("low", "avg", "high"):
                v[k] = money(v[k], k, "0.01")
            if v["low"] <= v["avg"] <= v["high"]:
                good.append(v)
        except (ValueError, TypeError, KeyError, OverflowError, OSError):
            continue
    return len(raw), good


def match(db, records):
    products = {
        (p["name"], p["origin"], p["spec"]): p["id"]
        for p in rows(db, "SELECT * FROM products WHERE active=1")
    }
    grouped = {}
    conflicts = set()
    for row in records:
        pid = products.get((row["name"], row["origin"], row["spec"]))
        if not pid:
            continue
        ident = (pid, row["day"], row["source"], row["basis"])
        quote = dict(row, product=pid)
        if ident in grouped and grouped[ident] != quote:
            conflicts.add(ident)
        grouped[ident] = quote
    result = []
    for ident, item in grouped.items():
        if ident in conflicts:
            continue
        old = db.execute(
            "SELECT low,avg,high FROM quotes WHERE product=? AND day=? AND source=? AND basis=?", ident
        ).fetchone()
        if old and tuple(old) != tuple(item[k] for k in ("low", "avg", "high")):
            conflicts.add(ident)
        else:
            result.append(dict(item, exists=bool(old)))
    return sorted(result, key=lambda r: r["day"], reverse=True), len(conflicts)


def insert_quotes(db, records):
    matched, conflicts = match(db, records)
    new = [q for q in matched if not q["exists"]]
    db.executemany(
        """INSERT INTO quotes(product,day,source,url,name,origin,spec,low,avg,high,basis,source_id)
    VALUES(:product,:day,:source,:url,:name,:origin,:spec,:low,:avg,:high,:basis,:source_id)""",
        new,
    )
    return dict(inserted=len(new), duplicate=len(matched) - len(new), conflict=conflicts)


def log(db, uid, name, status, detail):
    db.execute(
        "INSERT INTO feed_runs(ts,author,channel,status,detail) VALUES(?,?,?,?,?)",
        (now(), uid, name, status, detail),
    )


def last_week():
    return (date.fromisoformat(today()) - timedelta(days=6)).isoformat()
