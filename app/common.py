"""业务输入、精度与日期。金额用分，数量用克，分析模块使用原始十进制。"""

import re
from datetime import date, datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, ROUND_FLOOR, ROUND_CEILING
from fractions import Fraction
from decimal import Decimal as D

CN = timezone(timedelta(hours=8))


def now():
    return datetime.now(CN).strftime("%Y-%m-%d %H:%M:%S")


def today():
    return now()[:10]


def day(value):
    try:
        result = date.fromisoformat(str(value)).isoformat()
        if result > today() or result < "2000-01-01":
            raise ValueError
        return result
    except ValueError:
        raise ValueError("日期须在 2000 年至今天之间") from None


def text(value, label, size=60, optional=False):
    s = value.strip() if isinstance(value, str) else ""
    if not s and not optional:
        raise ValueError(f"请填写{label}")
    if len(s) > size:
        raise ValueError(f"{label}最多 {size} 个字")
    return s


def number(value, label, places=2, minimum=0, maximum=10000000):
    s = str(value).strip()
    if len(s) > 28 or not re.fullmatch(r"[0-9]+(?:\.[0-9]+)?", s):
        raise ValueError(f"{label}须为非负数字")
    n = D(s)
    if -n.as_tuple().exponent > places:
        raise ValueError(f"{label}最多保留 {places} 位小数")
    if not D(str(minimum)) <= n <= D(str(maximum)):
        raise ValueError(f"{label}须在 {minimum} 至 {maximum} 之间")
    return n


def key(value):
    return int(number(value, "记录编号", 0, 1, 2**53))


def token(value):
    if not re.fullmatch(r"[\w-]{16,80}", str(value)):
        raise ValueError("提交凭证已失效，请刷新页面")
    return value


def rounded(n):
    return int(n.to_integral_value(rounding=ROUND_HALF_UP))


def money(value, label, minimum=0):
    return int(number(value, label, 2, minimum) * 100)


def grams(value, minimum=0):
    return int(number(value, "净重（公斤）", 3, minimum, 1000000) * 1000)


def fixed(n, digits=2, rounding=ROUND_HALF_UP):
    if n is None:
        return None
    if isinstance(n, Fraction):
        # 逐步折重、按批分摊和账期费率可能产生循环小数。精确判断末位，避免临界价多进一档。
        magnitude, remainder = divmod(abs(n.numerator) * 10**digits, n.denominator)
        if rounding == ROUND_HALF_UP:
            increment = remainder * 2 >= n.denominator
        elif rounding in (ROUND_CEILING, ROUND_FLOOR):
            increment = bool(remainder) and ((rounding == ROUND_CEILING) == (n > 0))
        else:
            raise ValueError("未支持的分数舍入方式")
        units = (magnitude + int(increment)) * (-1 if n < 0 else 1)
        return format(D(f"{units}e-{digits}"), "f")
    v = D(n).quantize(D(1).scaleb(-digits), rounding=rounding)
    return format(abs(v) if not v else v, "f")
