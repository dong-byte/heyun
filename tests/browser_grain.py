"""在独立临时目录中验证粮油品类、加工、看板及日行情操作。"""

import logging
import sys
import tempfile
import threading
import secrets
from pathlib import Path
from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import create_app

logging.getLogger("werkzeug").setLevel(logging.ERROR)


def workflow(url):
    with sync_playwright() as pw:
        b = pw.chromium.launch(
            executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe", headless=True
        )
        p = b.new_page(viewport=dict(width=1440, height=940), locale="zh-CN", timezone_id="Asia/Shanghai")
        p.set_default_timeout(6200)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

        def see(q):
            p.locator(q).first.wait_for()

        def nav(page):
            p.click('nav a[href="#' + page + '"]')
            p.wait_for_timeout(220)

        def act(key):
            p.locator('[data-act="' + key + '"]').first.click()

        def form(**d):
            for key, val in d.items():
                x = p.locator('dialog [name="' + key + '"]').first
                if x.evaluate("el=>el.tagName") == "SELECT":
                    x.select_option(str(val))
                else:
                    x.fill(str(val))

        def shot(name):
            p.wait_for_timeout(350)
            p.screenshot(path=".work/g-" + name + ".png", full_page=True)

        def save(ticket=False):
            p.click("dialog [type=submit]")
            if ticket:
                see(".ticket")
                act("close")
            p.locator("dialog").wait_for(state="hidden")
            p.wait_for_timeout(130)

        try:
            p.goto(url)
            pw0 = secrets.token_urlsafe(16)
            for k, v in {"display": "验收", "password": pw0, "confirm": pw0}.items():
                p.fill("#loginForm [name=" + k + "]", v)
            p.click("#loginForm [type=submit]")
            see(".startGrid")
            nav("board")
            see("#gRows")
            shot("empty")
            see(".bdBars")
            assert p.locator("[data-bar]").count() == 5
            assert p.locator(".bdMissing").count() == 1
            assert p.locator(".bdList button").count() == 5
            p.hover('[data-bar="0"]')
            see('.bdPopup:has-text("估算")')
            p.click('[data-bar="0"]')
            see('dialog:has-text("UN Comtrade")')
            act("close")
            p.click(".bdList button:first-child")
            see('dialog:has-text("FAOSTAT")')
            act("close")
            act("boardFocus")
            see("#boardRoot.bdFocus")
            assert not p.locator("aside").is_visible()
            p.keyboard.press("Escape")
            see("aside")
            for size in (1920, 1280, 1120, 1024, 912, 768, 390, 320):
                p.set_viewport_size(dict(width=size, height=915))
                p.wait_for_timeout(220)
                assert p.evaluate("document.documentElement.scrollWidth <= innerWidth"), size
                if size in (1280, 390):
                    shot("annual-" + str(size))
            p.set_viewport_size(dict(width=1440, height=940))
            for section in p.locator("[name=marketGroup] option").all_text_contents():
                p.select_option("[name=marketGroup]", section)
                for metric in ("X", "P", "M"):
                    p.click("[data-act=bdMetric][data-id=" + metric + "]")
                    see("[data-bar]")
                    body = p.inner_text("#bdCharts")
                    assert not any(v in body for v in ("NaN", "undefined", "Infinity")), body
                    if metric == "P":
                        see(".bdGrowth")
                        if section == "豆类":
                            assert p.locator("[data-growth]").count() == 3
                        if section == "水果":
                            shot("production")
                    if section == "蔬菜" and metric == "M":
                        assert p.locator(".bdList button").count() == 1
            p.select_option("[name=marketGroup]", "豆类")
            assert p.locator("[data-bar]").count() == 4
            p.click("[data-act=bdView][data-id=business]")
            see('#bdCharts:has-text("区间内暂无粮油单据")')
            act("boardRules")
            see('dialog:has-text("上期对比")')
            act("close")
            p.click('[data-act=boardQuick][data-id="7"]')
            see('#bdContext:has-text("7 天")')
            act("boardDates")
            form(start="2000-01-01")
            p.click("dialog [type=submit]")
            see('dialog .formerror:has-text("366")')
            form(start=p.evaluate("S.today"))
            save()
            see('#bdContext:has-text("1 天")')
            p.click('[data-act=boardQuick][data-id="30"]')
            see('#bdContext:has-text("30 天")')
            nav("system")
            see(".roleSummary")
            assert p.locator(".roleSummary .badge").all_text_contents() == [
                "1 人启用",
                "0 人启用",
                "0 人启用",
            ]
            act("editUser")
            assert p.locator("dialog [name=role] option").count() == 3
            act("close")
            nav("varieties")
            see(".libCard")
            assert p.locator(".libCard").count() == 46
            shot("library")
            p.fill("#gSearch", "黄豆")
            p.click('.libCard[data-id="黄豆"]')
            see('dialog:has-text("蛋白质")')
            p.click("dialog [data-id=nuts]")
            see("#grainQuality")
            assert p.input_value("dialog [name=commodity]") == "黄豆"
            p.click('summary:has-text("质检")')
            day = p.evaluate("S.today")
            form(
                new_name="收购",
                grade="净粮",
                qc2=35,
                origin="产地",
                gross=200,
                tare=100,
                price=3,
                expiry=day,
                lotCode="XX",
            )
            save(True)
            p.click('[data-id="buy:"]')
            form(commodity="花生油", buyMode="packed", grade="瓶装", count=12, netEach=2, eachPrice=28)
            see('#nutPreview:has-text("336.00")')
            save(True)
            p.click('[data-id="sell:"]')
            form(qty=10, price=4)
            p.click("dialog [data-id=inputs]")
            row = p.locator("#nl-inputs .nline").last
            row.locator("[name=lot]").select_option("2")
            row.locator("[name=sellMode]").select_option("packed")
            for k, v in {"count": "4", "netEach": "2", "eachPrice": "32"}.items():
                row.locator("[name=" + k + "]").fill(v)
            see('#nutPreview:has-text("168.00")')
            save(True)
            nav("peanutStock")
            p.click('[data-id="lot:1"]')
            form(method="压榨", qty=50)
            p.locator("[data-act=dropProduct]").last.click()
            for i, (q, price) in enumerate([(10, 7), (38, 3)]):
                row = p.locator(".pLine").nth(i)
                row.locator("[name=yieldQty]").fill(str(q))
                row.locator("[name=outPrice]").fill(str(price))
            p.click("dialog [type=submit]")
            see('#pResult:has-text("34.00")')
            form(outputMode="rate")
            for i, share in enumerate([20, 76]):
                p.locator(".pLine").nth(i).locator("[name=yieldShare]").fill(str(share))
            p.click("dialog [type=submit]")
            see('#pResult:has-text("34.00")')
            see('#pResult:has-text("96% / 2 斤")')
            shot("process")
            act("close")
            p.click('[data-id="sort:1"]')
            form(process="压榨", qty=50, waste=2, method="value")
            p.click("dialog [data-id=outputs]")
            for i, (n, q, price) in enumerate([("豆油", 10, 7), ("豆粕", 38, 3)]):
                row = p.locator("#nl-outputs .nline").nth(i)
                row.locator("[name=outCommodity]").select_option(n)
                for k, v in dict(grade="成品", qty=q, price=price).items():
                    row.locator("[name=" + k + "]").fill(str(v))
            save(True)
            nav("board")
            see("#gRows")
            p.select_option("#boardRange [name=commodity]", "")
            see('#gRows:has-text("豆粕")')
            shot("board")
            board_sales = p.locator(".bdStats strong").first.inner_text()
            p.goto(url + "/#screen/business")
            see("#hhLine svg")
            assert p.locator(".hhTile strong").first.inner_text() == board_sales == "168.00"
            see('.hh-tape:has-text("今日到期")')
            see('.hh-bars:has-text("豆粕")')
            p.click("[data-do=trend][data-v=weight]")
            p.hover("#hhLine")
            see('#hhLine .tip:has-text("斤")')
            p.mouse.move(0, 0)
            shot("business-screen")
            p.click('.hhRank button:has-text("黄豆")')
            see('#hhFoot:has-text("单品未分摊公共费用")')
            assert p.locator(".hhTile strong").first.inner_text() == "40.00"
            p.click('.hhNav a[href="#board"]')
            see("#gRows")
            see("#grainTrend svg")
            p.click("[data-act=bdTrend][data-id=weight]")
            see('.bdLegend:has-text("净进货")')
            p.hover("#grainTrend")
            see('#grainTrend .tip:has-text("斤")')
            p.click("[data-act=bdTrend][data-id=total]")
            see('.bdFoot:has-text("累计")')
            p.click('.bdList button:has-text("黄豆")')
            see('#gRows .bdMatch:has-text("黄豆")')
            p.click("[data-act=bdSplit][data-id=age]")
            p.click(".bdList button:first-child")
            see("[data-detail=age]")
            p.click(".bdWarn")
            see('#bdExpiry:has-text("当日到期")')
            p.click("[data-act=bdSplit][data-id=fees]")
            for detail in ["process", "grades", "items"]:
                p.click(".bdTabs [data-id=" + detail + "]")
                see("[data-detail=" + detail + "]")
            with p.expect_download() as dl:
                act("boardCsv")
            assert "board-" in dl.value.suggested_filename
            csv = dl.value.path().read_text("utf-8-sig")
            assert "有业务的日期" in csv and "期末到期提醒" in csv and "期末库龄" in csv
            p.click('[data-act=boardProfit][data-id="黄豆"]')
            see(".scenarioStrip")
            assert p.locator("#nutSim tbody tr").count() == 1
            nav("futures")
            see("#marketFilters")
            assert p.input_value("#marketFilters [name=symbol]") == "A"
            act("futureManual")
            contract = "A" + day[2:4] + day[5:7]
            form(day=day, contract=contract, settle=7100, prev=7030, volume=0, source="手工校验")
            save()
            see('#basisTable:has-text("6,000.00")')
            see('.grainBanner:has-text("900.00")')
            shot("market")
            act("spotManual")
            form(grade="净粮", price="3.6", source="现场")
            save()
            see('.grainBanner:has-text("100.00")')
            prior = p.evaluate("shift(S.today,-1)")
            act("futureManual")
            form(day=prior, contract=contract, settle=7400, prev=7210, volume=17, source="手工校验")
            save()
            act("spotManual")
            form(day=prior, grade="净粮", price="3.5", source="现场")
            save()
            see("#basisHistory svg")
            see("#marketTrend svg")
            p.select_option("#marketFilters [name=commodity]", "芝麻")
            see('.marketExplanation:has-text("关联观察")')
            assert not p.locator("#basisTable").count()
            if "--live" in sys.argv:
                p.select_option("#marketFilters [name=commodity]", "花生米")
                see('.marketExplanation:has-text("同品类参考")')
                act("fetchFutures")
                form(day="2026-12-25")
                p.click("dialog [type=submit]")
                p.locator("#futurePreview").wait_for(timeout=25000)
                shot("preview")
                save()
                see('#futureRows:has-text("PK")')
                see("[data-act=termSelect]")
                act("termSelect")
                see('#futureRows:has-text("PK")')
                shot("official")
                nav("czce")
                p.locator("#czSymbol").wait_for(timeout=45000)
                shot("czce")
                assert p.locator("#czSymbol option").count() > 15
                p.select_option("#czSymbol", "CJ")
                assert p.locator("#czApply").inner_text() == "仅浏览"
                p.select_option("#czSymbol", "JR")
                see('#czRows:has-text("无成交")')
                p.click("[data-act=czMode][data-id=day]")
                p.fill("#czQuery [name=day]", "2026-12-25")
                p.click("#czGo")
                see("#czSymbol")
                p.click("[data-act=czMode][data-id=range]")
                p.fill("#czQuery [name=start]", "2026-12-25")
                p.fill("#czQuery [name=end]", "2026-12-28")
                p.click("#czGo")
                p.locator("#czSymbol").wait_for(timeout=30000)
                see('#czReport:has-text("2 个交易日")')
                p.click("[data-act=czKind][data-id=PK]")
                see('#czApply:has-text("14 条")')
                p.select_option("#czSort", "month")
                p.click('[data-act=czInspect]:has-text("PK703") >> nth=0')
                see("#czTrend svg")
                see('dialog:has-text("7,406.00")')
                shot("czce-detail")
                act("close")
                for size in (1050, 390, 320):
                    p.set_viewport_size(dict(width=size, height=850))
                    p.wait_for_timeout(260)
                    if size == 390:
                        shot("czce-mobile")
                    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"), size
                p.set_viewport_size(dict(width=1440, height=940))
                p.select_option("#czSymbol", "SO")
                act("czSave")
                see('dialog:has-text("8 条")')
                save()
                see('#futureRows:has-text("SO2705")')
                see("#marketTrend svg")
                assert p.input_value("#marketFilters [name=commodity]") == "葵花籽油"
                print(
                    "Official daily quotes, all products, detail, date ranges, partial import and mobile passed"
                )
            p.goto(url + "/#screen/local")
            see("[data-field=savedSource]")
            p.select_option("[data-field=savedSource]", label="核录 · 手工校验")
            see("#hhLine svg")
            assert p.locator("[data-field=contract]").input_value() == contract
            assert p.locator("#hhLine").get_attribute("aria-valuemax") == "2"
            assert p.locator(".hhTile strong").first.inner_text() == "7,100"
            p.click('.hhNav a[href="#board"]')
            see("#boardRoot")
            nav("connections")
            see("#futureForm")
            p.fill("#futureForm [name=name]", "验收接口")
            p.fill("#futureForm [name=url]", "https://example.org/quotes")
            p.select_option("#futureForm [name=auth]", "key")
            p.fill("#futureForm [name=secret]", secrets.token_urlsafe(16))
            p.click("#futureForm [type=submit]")
            see("#futureForm [data-act=disconnect]")
            assert p.input_value("#futureForm [name=secret]") == ""
            nav("varieties")
            act("grainAdd")
            form(name="专用原料", template="芝麻")
            save()
            see('.libCard:has-text("专用原料")')
            p.set_viewport_size(dict(width=390, height=844))
            for page in ("board", "varieties", "futures", "connections", "nuts"):
                p.goto(url + "/#" + page)
                p.wait_for_timeout(360)
                shot("mobile-" + page)
                assert p.evaluate("document.documentElement.scrollWidth") <= 390, page
            assert not errors, errors
            print(
                "Passed category library, quality, cross-grade processing, packed stock, mixed sales, filtered calculations, board/export, futures/spot/basis, configuration and mobile."
            )
        except Exception:
            print(errors, p.locator("body").inner_text()[-800:])
            shot("failed")
            raise
        finally:
            b.close()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        app = create_app({"DATABASE": Path(folder) / "isolated.sqlite", "TESTING": True, "MODEL": ""})
        httpd = make_server("127.0.0.1", 0, app, threaded=True)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        try:
            workflow(f"http://127.0.0.1:{httpd.server_port}")
        finally:
            httpd.shutdown()
            httpd.server_close()
