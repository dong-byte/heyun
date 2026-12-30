"""从已下载的 UN Comtrade 中国年度预览与 FAOSTAT 两个标准化 ZIP 提取公开统计。"""

import csv
import json
import sys
import zipfile
import runpy
from pathlib import Path
from decimal import Decimal
from pprint import pformat

ROOT = Path(__file__).resolve().parents[1]
items = runpy.run_path(str(ROOT / "app/chainspec.py"))["CATALOG"].values()


def build(folder):
    codes = {r["hs"] for r in items}
    trade = {k: {} for k in sorted(codes)}
    for f in sorted(folder.glob("trade20??_*")):
        if f.suffix:
            continue
        for r in json.loads(f.read_bytes())["data"]:
            k = r["cmdCode"]
            if k not in codes:
                continue
            if (
                r["reporterCode"],
                r["partnerCode"],
                r["partner2Code"],
                r["customsCode"],
                r["motCode"],
                r["freqCode"],
                r["classificationCode"],
            ) != (156, 0, 0, "C00", 0, "A", "H6"):
                raise ValueError(f"统计口径不符 {f}")
            series = trade[k].setdefault(r["period"], {})
            v = r["netWgt"]
            if v is not None and v > 0:
                series[r["flowCode"]] = [
                    str((Decimal(str(v)) / 1000).quantize(Decimal(".000001"))).rstrip("0").rstrip("."),
                    bool(r["isNetWgtEstimated"]),
                ]
    for k, s in trade.items():
        if not all(s.get(y, {}).get("X") for y in ["2024", "2025"]):
            raise ValueError(f"缺少出口净重 {k}")
    prod = {}
    ids = {r["fao"] for r in items}
    for dataset in ["QCL", "SCL"]:
        with (
            zipfile.ZipFile(folder / (dataset + ".zip")) as z,
            z.open(next(n for n in z.namelist() if n.endswith("(Normalized).csv"))) as src,
        ):
            for row in csv.reader(
                i.decode("utf-8", errors="replace")
                for i in src
                if i.startswith(b'"41",') and b'"Production"' in i
            ):
                if (
                    row[2] != "China, mainland"
                    or row[3] not in ids
                    or row[9] not in ["2023", "2024"]
                    or row[10] != "t"
                    or not row[11]
                ):
                    continue
                prod.setdefault(row[3], {}).setdefault(
                    row[9],
                    [
                        row[11].rstrip("0").rstrip(".") if "." in row[11] else row[11],
                        row[12],
                        dataset,
                        row[5],
                    ],
                )
    if set(prod) != ids:
        raise ValueError(ids - set(prod))
    return trade, prod


if __name__ == "__main__":
    t, p = build(Path(sys.argv[1]))
    (ROOT / "app/market_stats.py").write_text(
        '"""UN Comtrade 中国对世界、FAOSTAT 中国大陆，单位吨。生成方式见 tools/build_statistics.py。"""\nTRADE = '
        + pformat(t, width=112)
        + "\nPRODUCTION = "
        + pformat(p, width=112)
        + "\n",
        encoding="utf-8",
    )
    print(len(t), len(p))
