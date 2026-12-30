"""郑商所公开期货日文件。仅按交易所文件日期取数，价格内部以分表示。"""

import re
import time
from collections import OrderedDict
from datetime import date, timedelta
from threading import Lock
from .common import day, number, today
from .grains import SYMBOLS

SOURCE = "郑商所每日行情"
INDEX = "https://www.czce.com.cn/cn/jysj/mrhq/H077003001index_1.htm"
EXTRA = dict(
    CF="棉花",
    CJ="红枣",
    CY="棉纱",
    FG="玻璃",
    MA="甲醇",
    PF="短纤",
    PL="丙烯",
    PR="瓶片",
    PX="对二甲苯",
    SA="纯碱",
    SF="硅铁",
    SH="烧碱",
    SM="锰硅",
    TA="PTA",
    UR="尿素",
    ZC="动力煤",
)
REQUIRED = {"合约代码", "今结算", "今收盘", "昨结算", "成交量(手)", "持仓量"}
LIMIT = 14


def url(dt):
    dt = day(dt)
    return (
        f"https://www.czce.com.cn/cn/DFSStaticFiles/Future/{dt[:4]}/{dt.replace('-', '')}/FutureDataDaily.txt"
    )


def _read(cell, field, places=2, signed=False):
    if cell is None or cell.strip() in ("", "-", "--", "—"):
        return None
    raw = cell.strip()
    negative = raw.startswith("-")
    if (
        not re.fullmatch(r"[+-]?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]+)?", raw)
        or negative
        and not signed
    ):
        raise ValueError(f"{field}格式异常")
    n = number(raw.lstrip("+-").replace(",", ""), field, places, 0, 10**11)
    return int(n * (10**places)) * (-1 if negative else 1)


def parse(dt, body, normalize):
    origin = url(dt)
    lines = body.lstrip("\ufeff").strip().splitlines()
    if (
        len(lines) < 3
        or "郑州商品交易所" not in lines[0]
        or re.findall(r"\d{4}-\d{2}-\d{2}", lines[0]) != [dt]
        or "期权" in lines[0]
    ):
        raise ValueError("官网文件日期或表头不符，未写入")
    keys = [v.strip().replace("（", "(").replace("）", ")") for v in lines[1].split("|")]
    if not REQUIRED.issubset(keys) or len(set(keys)) != len(keys):
        raise ValueError("官网字段已变化，未写入")
    output = []
    seen = set()
    total = None
    for idx, line in enumerate(lines[2:], 3):
        if not line.strip():
            continue
        cells = [s.strip() for s in line.split("|")]
        row = dict(zip(keys, cells))
        raw = row.get("合约代码", "")
        if raw in ("小计", "合计", "总计"):
            if raw == "总计":
                total = row
            continue
        match = re.fullmatch(r"([A-Z]{1,5})(\d{1,2})(0[1-9]|1[0-2])", raw)
        if not match or len(cells) != len(keys) or total is not None:
            raise ValueError(f"郑商所文件第 {idx} 行结构异常，未写入")
        sym = match[1]
        eligible = sym in SYMBOLS and SYMBOLS[sym][0] == "郑商所"
        code = normalize(raw, dt)[1] if eligible else raw
        if code in seen:
            raise ValueError(f"官网文件中 {code} 重复，未写入")
        seen.add(code)

        def price(key):
            return _read(row.get(key), key) or None

        settle = price("今结算")
        if settle and settle > 100000000:
            raise ValueError("结算价超出支持范围")
        output.append(
            dict(
                day=dt,
                source=SOURCE,
                url=origin,
                original=raw,
                contract=code,
                symbol=sym,
                label=SYMBOLS[sym][1] if eligible else EXTRA.get(sym, sym),
                mapped=eligible,
                settle=settle,
                prev=price("昨结算"),
                open=price("今开盘"),
                close=price("今收盘"),
                high=price("最高价"),
                low=price("最低价"),
                delivery=price("交割结算价"),
                volume=_read(row.get("成交量(手)"), "成交量", 0),
                interest=_read(row.get("持仓量"), "持仓量", 0),
                interestChange=_read(row.get("增减量"), "增减量", 0, True),
                turnover=_read(row.get("成交额(万元)"), "成交额"),
                closeChange=_read(row.get("涨跌1"), "涨跌1", 2, True),
                settleChange=_read(row.get("涨跌2"), "涨跌2", 2, True),
            )
        )
    if not output or ("期货每日行情表" in lines[0] and total is None):
        raise ValueError("官网日行情文件缺少合约或总计，未写入")
    if total is not None:
        for field, key in [("成交量(手)", "volume"), ("持仓量", "interest")]:
            expected = _read(total.get(field), field, 0)
            if (
                expected is None
                or any(r[key] is None for r in output)
                or sum(r[key] for r in output) != expected
            ):
                raise ValueError(f"官网{field}合计不符，未写入")
    return output


class DailyFiles:
    """缓存公开日文件，不缓存账套、密钥或用户信息。仅 404 视为当日文件缺失。"""

    def __init__(self):
        self.cache = OrderedDict()
        self.lock = Lock()

    def load(self, dt, fetch, normalize):
        if not self.lock.acquire(timeout=10):
            raise ValueError("已有日行情查询正在读取文件，请稍后重试")
        try:
            if dt in self.cache and time.monotonic() < self.cache[dt][0]:
                return self.cache[dt][1]
            try:
                result = parse(dt, fetch(url(dt), plain=True, timeout=8), normalize)
            except ValueError as exc:
                if not str(exc).startswith("接口返回 HTTP 404"):
                    raise ValueError(f"{dt} · {exc}") from None
                result = None
            self.cache[dt] = (time.monotonic() + (300 if result else 60), result)
            self.cache.move_to_end(dt)
            if len(self.cache) > 36:
                self.cache.popitem(last=False)
            return result
        finally:
            self.lock.release()

    def query(self, params, fetch, normalize):
        mode = params.get("mode", "latest")
        if mode == "latest":
            end = date.fromisoformat(today())
            start = end - timedelta(days=LIMIT - 1)
        elif mode == "day":
            start = end = date.fromisoformat(day(params.get("day")))
        elif mode == "range":
            start = date.fromisoformat(day(params.get("start")))
            end = date.fromisoformat(day(params.get("end")))
            if not 0 <= (end - start).days < LIMIT:
                raise ValueError(f"请按先后顺序选择最多 {LIMIT} 个自然日")
        else:
            raise ValueError("请核对郑商所查询方式")
        records = []
        files = []
        missing = []
        deadline = time.monotonic() + 40
        for i in range((end - start).days + 1):
            current = end - timedelta(days=i)
            if mode != "day" and current.weekday() > 4:
                continue
            dt = current.isoformat()
            if time.monotonic() > deadline:
                raise ValueError("查询超时，请缩短日期范围重试")
            part = self.load(dt, fetch, normalize)
            if not part:
                missing.append(dt)
                continue
            files.append(dict(day=dt, url=url(dt), total=len(part)))
            records.extend(part)
            if mode == "latest":
                break
        if not records:
            raise ValueError("所选范围暂无已发布的郑商所日行情，可能休市或尚未发布，请改选交易日")
        return dict(records=records, files=files, missing=missing, index=INDEX, total=len(records))
