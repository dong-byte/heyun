"""郑商所文件的字段、合计、交易日和授权测试，仅使用独立临时账套。"""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from app import czce_daily, futures
from book_fixture import PASSWORDS, temporary_app

DT = "2026-12-28"
# 从单日官方文件抽取三行，只对抽取范围核对合计。
SAMPLE = """郑州商品交易所期货每日行情表(2026-12-28)
合约代码|昨结算|今开盘|最高价|最低价|今收盘|今结算|涨跌1|涨跌2|成交量(手)|持仓量|增减量|成交额(万元)|交割结算价
PK703|7,394.00|7,420.00|7,426.00|7,386.00|7,408.00|7,406.00|14.00|12.00|97,940|304,935|-5,424|362,606.17|
SO705|9539|9520|9567|9505|9531|9532|-8|-7|1343|8343|40|25604.20|
CJ701|4700|4690|4800|4595|4625|4675|-75|-25|4401|13565|-1769|10285.22|
总计|||||||||103684|326843|||"""


class DailyRead(unittest.TestCase):
    def test_data_and_fail_closed(self):
        pk, so, cj = czce_daily.parse(DT, SAMPLE, futures.normalize)
        self.assertEqual(
            (pk["contract"], pk["settle"], pk["interestChange"], pk["turnover"]),
            ("PK2703", 740600, -5424, 36260617),
        )
        self.assertEqual((so["label"], so["mapped"], cj["mapped"]), ("葵花籽油", True, False))
        for body in (
            SAMPLE.rsplit("\n", 1)[0],
            SAMPLE.replace("103684", "103683"),
            SAMPLE.replace("326843", "326844"),
            SAMPLE.replace("7,406.00", "74,0,6"),
            SAMPLE.replace("SO705", "PK703"),
            SAMPLE.replace("今结算", "旧字段"),
            SAMPLE.replace(DT, "2026-12-27"),
        ):
            with self.assertRaises(ValueError):
                czce_daily.parse(DT, body, futures.normalize)

    def test_public_file_date_and_cache(self):
        reader = czce_daily.DailyFiles()
        with (
            patch("app.czce_daily.today", return_value="2026-12-28"),
            patch(
                "app.futures.fetch",
                side_effect=[ValueError("接口返回 HTTP 404，文件未发布"), SAMPLE.replace(DT, "2026-12-25")],
            ) as get,
        ):
            for mode in ("latest", "range"):
                r = reader.query(dict(mode=mode, start="2026-12-25", end=DT), get, futures.normalize)
                self.assertEqual(r["files"][0]["day"], "2026-12-25")
                self.assertEqual(r["missing"], ["2026-12-28"])
            self.assertEqual(get.call_count, 2)
            self.assertEqual(
                get.call_args.args,
                ("https://www.czce.com.cn/cn/DFSStaticFiles/Future/2026/20261225/FutureDataDaily.txt",),
            )
            self.assertIs(get.call_args.kwargs["plain"], True)

    def test_service_error_does_not_fall_back(self):
        with patch("app.futures.fetch", side_effect=ValueError("接口返回 HTTP 403")) as get:
            with self.assertRaisesRegex(ValueError, "403"):
                czce_daily.DailyFiles().query(
                    dict(mode="range", start="2026-12-22", end=DT), get, futures.normalize
                )
            self.assertEqual(get.call_count, 1)


class DailyApi(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.app = temporary_app(Path(folder.name) / "czce.sqlite")

    def request_as(self, role):
        self.client = self.app.test_client()
        self.token = self.client.get("/api/me").json["csrf"]
        self.assertEqual(self.post("login", username=role, password=PASSWORDS[role]).status_code, 200)
        self.token = self.client.get("/api/me").json["csrf"]

    def post(self, path, **data):
        return self.client.post("/api/" + path, json=data, headers={"X-CSRF-Token": self.token})

    def test_roles_dates(self):
        for role in ["staff", "viewer"]:
            self.request_as(role)
            self.assertEqual(self.client.get("/api/futures/czce").status_code, 403)
            self.assertEqual(self.post("futures/preview", channel="czce_board").status_code, 403)
        self.request_as("admin")
        for q in [
            "mode=range&start=2026-12-01&end=2026-12-15",
            "mode=day&day=invalid",
            "mode=xx",
            "mode=day&day=2099-01-01",
        ]:
            self.assertEqual(self.client.get("/api/futures/czce?" + q).status_code, 400)

    def test_preview_filter_no_arbitrary_insert(self):
        self.request_as("admin")

        def preview():
            return self.post("futures/preview", channel="czce_board", mode="day", day=DT).json["code"]

        def saved():
            return [
                r
                for r in self.client.get("/api/futures?commodity=花生米").json["futures"]
                if r["source"] == futures.OFFICIAL
            ]

        with patch("app.futures.fetch", return_value=SAMPLE) as get:
            r = self.client.get("/api/futures/czce?mode=day&day=" + DT).json
            self.assertEqual(r["total"], 3)
            self.assertNotIn("code", r)
            self.assertEqual(self.post("futures/apply", code=preview(), symbol="CJ").status_code, 400)
            code = preview()
            self.assertFalse(saved())
            self.assertEqual(self.post("futures/apply", code=code, symbol="PK", settle=1).json["inserted"], 1)
            self.assertEqual(saved()[0]["settle"], 740600)
            self.assertEqual(self.post("futures/apply", code=code).status_code, 400)
            self.assertEqual(self.post("futures/apply", code=preview()).json, dict(inserted=1, duplicate=1))
            self.assertEqual({x["symbol"] for x in saved()}, {"PK", "SO"})
            self.assertEqual(get.call_count, 1)
