"""新增出成和多档余货流程，只在临时数据库运行。"""

import sys
import threading
import tempfile
import logging
from pathlib import Path
from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from book_fixture import temporary_app, PASSWORDS

logging.getLogger("werkzeug").setLevel(logging.ERROR)


def workflow(url):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe", headless=True
        )
        p = browser.new_page(viewport={"width": 1440, "height": 945}, locale="zh-CN")
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.set_default_timeout(5200)

        def see(query):
            p.locator(query).first.wait_for()

        def shot(label, width=1440):
            p.set_viewport_size(dict(width=width, height=940))
            p.wait_for_timeout(300)
            p.evaluate("window.scrollTo(0,0)")
            p.screenshot(path=f".work/residual-{label}-{width}.png", full_page=True)
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), label

        def fill(el, **fields):
            for k, v in fields.items():
                ctl = el.locator("[name=" + k + "]").first
                if ctl.evaluate("x=>x.tagName") == "SELECT":
                    ctl.select_option(str(v))
                else:
                    ctl.fill(str(v))

        try:
            p.goto(url + "/#home")
            fill(p.locator("#loginForm"), username="admin", password=PASSWORDS["admin"])
            p.click("#loginForm [type=submit]")
            fill(p.locator("#hpQuick"), qty=2000, cost=4)
            p.click("#hpGrades")
            see(".rvPart")
            assert p.input_value("#rvLots [name=qty]") == "2000"
            assert p.input_value("#rvLots [name=purchase]") == "4"
            p.click("[data-act=resetNut]")
            p.wait_for_function("document.querySelector('#rvLots [name=qty]')?.value === ''")
            shot("empty")
            f = p.locator("#nutSim")
            lot = p.locator(".rvLot").first
            parts = lot.locator(".rvPart")
            fill(
                f, realized=-100, future=100, target=400, weightUnit="吨", qty=1, purchase=8000, batchFee=100
            )
            fill(
                parts.nth(0),
                grade="一级",
                destination="食品厂",
                share=60,
                priceUnit="吨",
                price=12000,
                unitFee=200,
            )
            fill(parts.nth(1), grade="油料", share=35, priceUnit="公斤", price=6)
            see('.scenarioStrip:has-text("880.00")')
            assert "4.4316" in p.inner_text("#scenarioFacts")
            see('.rvLimit:has-text("44.827587%")')
            p.check("[name=stress]")
            fill(lot, points=5)
            see('.rvStressTotal:has-text("590.00")')
            p.click("[data-u=吨]")
            see('.scenarioStrip:has-text("8,863.16")')
            for w in [1440, 1280, 1024, 768, 390, 320]:
                shot("filled", w)
            p.set_viewport_size(dict(width=1440, height=900))
            fill(parts.first, share=66)
            see('#rvError:has-text("100%")')
            assert p.locator("[data-act=askNut]").is_disabled()
            assert not p.locator(".rvMixRow").count()
            fill(parts.first, share=60)
            fill(lot, mode="weight")
            see('.rvStressTotal:has-text("590.00")')
            assert float(parts.first.locator("[name=share]").input_value()) == 0.6
            fill(lot, weightUnit="公斤")
            fill(parts.first, priceUnit="斤")
            see('.rvStressTotal:has-text("590.00")')
            assert float(parts.first.locator("[name=share]").input_value()) == 600
            assert float(parts.first.locator("[name=price]").input_value()) == 6
            p.locator("[data-rv=addLot]").first.click()
            second = p.locator(".rvLot").nth(1)
            fill(second, qty=500, grade="油料", purchase=4, price=4)
            see('.rvMixRow:has-text("2 条")')
            assert p.locator(".rvMixRow").count() == 2
            second.locator("[data-rv=removeLot]").click()
            see('.rvStressTotal:has-text("590.00")')
            with p.expect_download() as download:
                p.click("[data-act=exportNutPlan]")
            assert "590.00" in download.value.path().read_text("utf-8-sig")
            p.click("[data-act=askNut]")
            see('#contextPreview:has-text("590.00")')
            p.click("#chatForm [type=submit]")
            see('#messages:has-text("4.4316")')
            p.go_back()
            see('.rvStressTotal:has-text("590.00")')
            assert p.evaluate("async()=> (await api('nuts')).docs.length") == 1
            p.evaluate(
                "()=>api('nuts/post',{day:S.today,token:nonce(),kind:'sort',inputs:[{lot:1,qty:50}],outputs:[{qty:30,grade:'一级',destination:'食品厂'},{qty:15,grade:'油料'}],waste:5})"
            )
            p.click('nav a[href="#nutProfit"]')
            see(".scenarioStrip")
            p.locator("[data-rv=history]").first.click()
            see('.rvHistory:has-text("90%")')
            p.click("[data-take]")
            see(".rvLot:first-child .rvSplit")
            assert float(parts.first.locator("[name=share]").input_value()) == 60
            assert parts.first.locator("[name=price]").input_value() == ""
            fill(parts.first, price="5")
            fill(parts.last, price="3")
            see('#rvSummary:has-text("原料")')
            shot("book")
            assert p.locator(".rvMixRow").count() == 2
            assert p.evaluate("async()=> (await api('nuts')).docs.length") == 2
            assert not errors, errors
            print("Yield mix, tons, grade shift, valuation, chat, CSV, history and book passed.")
        except Exception:
            print(errors, p.locator("body").inner_text()[-1000:])
            p.screenshot(path=".work/residual-failed.png", full_page=True)
            raise
        finally:
            browser.close()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        app = temporary_app(Path(tmp) / "test.sqlite")
        server = make_server("127.0.0.1", 0, app, threaded=True)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            workflow(f"http://127.0.0.1:{server.server_port}")
        finally:
            server.shutdown()
            server.server_close()
