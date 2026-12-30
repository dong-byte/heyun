"""产业链在隔离账套内的桌面及窄屏验收。"""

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


def run(url):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe", headless=True
        )
        page = browser.new_page(
            viewport={"width": 1440, "height": 1040}, locale="zh-CN", timezone_id="Asia/Shanghai"
        )
        page.set_default_timeout(4500)
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)

        def see(q):
            page.locator(q).first.wait_for()

        def click(k):
            page.locator("[data-act=" + k + "]").first.click()

        def form(selector, **fields):
            for k, v in fields.items():
                item = page.locator(selector + " [name=" + k + "]").first
                if item.evaluate("x=>x.tagName") == "SELECT":
                    item.select_option(str(v))
                else:
                    item.fill(str(v))

        def shot(k):
            page.wait_for_timeout(220)
            page.screenshot(path=".work/c-" + k + ".png", full_page=True)

        try:
            passwd = secrets.token_urlsafe(17)
            page.goto(url + "/#chain")
            form("#loginForm", display="店主甲", password=passwd, confirm=passwd)
            page.click("#loginForm [type=submit]")
            see("#cTrial")
            page.context.clear_cookies()
            page.reload()
            see("#loginForm")
            page.context.clear_cookies()
            form("#loginForm", username="店主甲", password=passwd)
            page.click("#loginForm [type=submit]")
            see("#cTrial")
            shot("trial")
            form("#cTrial", qty=1000, cost=4, grade="统货", variety="临时品种", price=5, loss=3, margin=8)
            page.click("#cQuality summary")
            click("applyPK")
            form("#cTrial", v0=10)
            page.click("#cTrial [type=submit]")
            see('.cAnswer:has-text("先复检")')
            shot("result")
            click("saveChain")
            form("dialog", title="临时定价方案")
            page.click("dialog [type=submit]")
            page.locator("dialog").wait_for(state="hidden")
            page.click("#cTabs [data-id=history]")
            see('#cSaved tr:has-text("临时定价方案")')
            click("openChain")
            see("dialog .cAnswer")
            with page.expect_download() as dl:
                page.click("dialog [data-act=chainExport]")
            assert "临时定价方案" in Path(dl.value.path()).read_text(encoding="utf8")
            click("close")
            page.click("#cTabs [data-id=farm]")
            shot("farm")
            click("newFarm")
            form(
                "dialog",
                title="本季",
                origin="本地",
                variety="临时品种",
                sow="2025-04-01",
                harvest="2025-09-01",
                area=1,
                raw=500,
                output=350,
            )
            page.click(".aObsWrap summary")
            click("aAddObs")
            form(".aObs", obsDay="2025-06-01", obsStage="下针", obsNote="核对果针")
            for row in page.locator(".cFarmLine").all():
                for k, v in {"unit": "袋", "price": "100", "qty": "3"}.items():
                    row.locator("[name=" + k + "]").fill(v)
            page.click("dialog [type=submit]")
            see("[data-act=useFarm]")
            click("openFarm")
            see('dialog:has-text("核对果针")')
            click("close")
            click("useFarm")
            assert page.input_value("#cTrial [name=qty]") == "350"
            page.click("#cTrial [type=submit]")
            see(".cAnswer")
            page.click("#cTabs [data-id=data]")
            shot("market")
            page.goto(url + "/#peanutStock")
            click("opening")
            form(
                "dialog",
                commodity="花生米",
                fieldId=2,
                reference="原始单",
                grade="统货",
                qty=80,
                totalCost=240,
            )
            assert page.input_value("dialog [name=variety]") == "临时品种"
            page.click("dialog [type=submit]")
            see(".ticket")
            click("close")
            page.click('#nutLots a[href^="#chain/"]')
            see("#cTrial")
            assert page.input_value("#cTrial [name=qty]") == "80"
            form("#cTrial", qty=20, price=4)
            page.click("#cTrial [type=submit]")
            see('.cAnswer:has-text("3.0000")')
            see('#cResults:has-text("主批关联生产档案")')
            page.select_option("#chainSelect", "芝麻")
            see('.grainBanner:has-text("120740")')
            assert not page.locator("option[value=future]").count()
            form("#cTrial", qty=500, cost=3, reference="export", usd=1300, fx=7, route="合同校验")
            page.click("#cTrial [type=submit]")
            see('.cAnswer:has-text("美元")')
            page.set_viewport_size({"width": 390, "height": 844})
            for tab in ["price", "farm", "data", "history"]:
                page.click(f"#cTabs [data-id={tab}]")
                shot("mobile-" + tab)
                assert page.evaluate("document.documentElement.scrollWidth") <= 390, tab
            assert not errs, errs
            print(
                "Passed sign in after cookie expiry, chain cost, quality, snapshot, CSV, field, USD, statistics and mobile."
            )
        except Exception:
            print(errs, page.locator("body").inner_text()[-600:])
            shot("failed")
            raise
        finally:
            browser.close()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        app = create_app({"DATABASE": Path(folder) / "test.sqlite", "TESTING": True, "MODEL": ""})
        httpd = make_server("127.0.0.1", 0, app, threaded=True)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        try:
            run(f"http://127.0.0.1:{httpd.server_port}")
        finally:
            httpd.shutdown()
            httpd.server_close()
