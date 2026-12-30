"""粮油与接口端到端检查。默认离线，--live 额外验证官网。"""

import sys
from secrets import token_urlsafe
import threading
import tempfile
import logging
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
        p = b.new_page(viewport={"width": 1440, "height": 940}, locale="zh-CN", timezone_id="Asia/Shanghai")
        p.set_default_timeout(5000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))

        def see(s):
            p.locator(s).first.wait_for()

        def click(s):
            p.locator(s).first.click()

        def act(s):
            click("[data-act=" + s + "]")

        def nav(s):
            click('nav a[href="#' + s + '"]')
            p.wait_for_timeout(180)

        def fill(k, v):
            p.locator("dialog [name=" + k + "]").first.fill(str(v))

        def shot(s):
            p.locator("#notice.show").wait_for(state="hidden", timeout=6000)
            p.wait_for_timeout(250)
            p.screenshot(path=".work/" + s + ".png")

        def submit():
            click("dialog [type=submit]")
            see(".ticket")
            act("close")
            p.wait_for_timeout(100)

        try:
            p.goto(url)
            see("#loginForm [name=display]")
            shot("first-use")
            password = token_urlsafe(18)
            p.fill("#loginForm [name=display]", "负责人")
            p.fill("#loginForm [name=password]", password)
            p.fill("#loginForm [name=confirm]", password)
            click("#loginForm [type=submit]")
            see(".startGrid")
            shot("first-home")
            assert (
                p.evaluate(
                    "S.products.length + S.docs.length + S.parties.length + S.quotes.length + S.nutCount"
                )
                == 0
            )
            for tab in [
                "market",
                "master",
                "plans",
                "cases",
                "assistant",
                "ledger",
                "reports",
                "stock",
                "customers",
                "nutProfit",
                "peanutStock",
                "pricing",
                "connections",
                "system",
                "home",
            ]:
                nav(tab)
                assert p.locator("#main").inner_text() and not errors, (tab, errors)
            click(".profile summary")
            act("logout")
            see("#loginForm [name=username]")
            p.fill("#loginForm [name=username]", "admin")
            p.fill("#loginForm [name=password]", password)
            click("#loginForm [type=submit]")
            see(".startGrid")
            nav("nuts")
            see("#nutTable")
            shot("peanuts")
            click('[data-id="buy:"]')
            fill("new_name", "供货方")
            fill("new_phone", "123456")
            fill("plate", "本地校验")
            fill("gross", 11000)
            fill("tare", 5950)
            fill("bags", 100)
            fill("per", "0.5")
            fill("grade", "白沙 · 混米")
            fill("price", "4.25")
            click('dialog [data-id="fees"]')
            fill("name", "进货运费")
            fill("value", 100)
            see('#nutPreview:has-text("5,000.000")')
            shot("weighing")
            submit()
            nav("home")
            p.wait_for_selector('#hpQuick [name=source] option[value="1"]', state="attached")
            p.select_option("#hpQuick [name=source]", "1")
            assert p.input_value("#hpQuick [name=qty]") == "5000"
            assert p.input_value("#hpQuick [name=cost]") == "4.270000"
            assert p.locator("#hpQuick [name=cost]").is_editable() is False
            p.fill("#hpQuick [name=price]", "5")
            click("#hpQuick [type=submit]")
            see('#hpResult:has-text("4.2700")')
            click("#hpMore")
            see('#cResults:has-text("4.2700")')
            assert p.input_value("#cTrial [name=mode]") == "stock"
            nav("peanutStock")
            see("#nutLots")
            click('[data-id="sort:1"]')
            fill("qty", 900)
            fill("waste", 10)
            for i, v in enumerate([500, 300, 90]):
                if i:
                    click("dialog [data-id=outputs]")
                p.locator("#nl-outputs [name=grade]").nth(i).fill("等级" + str(i + 1))
                p.locator("#nl-outputs [name=qty]").nth(i).fill(str(v))
            see('#nutPreview:has-text("重量相符")')
            submit()
            click('[data-id="sell:2"]')
            p.select_option("dialog [name=person]", "new")
            fill("new_name", "购货方")
            fill("qty", 100)
            fill("price", "5.3")
            submit()
            nav("nuts")
            click('#nutTable [data-id="3"]')
            click('dialog [data-id="back:3"]')
            fill("qty", 10)
            fill("note", "收货数量调整")
            submit()
            click('[data-id="fee:"]')
            fill("name", "包装费")
            fill("value", "10.25")
            submit()
            assert p.evaluate("N.totals.qty") == 4900000
            nav("nutProfit")
            see(".scenarioStrip")
            p.fill("#nutSim [name=future]", "120")
            p.fill("#nutSim [name=target]", "2600")
            p.wait_for_timeout(620)
            see(".scenarioStrip")
            shot("residual")
            with p.expect_download() as download:
                act("exportNutPlan")
            assert "scenario" in download.value.suggested_filename
            act("askNut")
            see('#contextPreview:has-text("花生米余货试算")')
            see('#contextPreview:has-text("累计保本均价 4.2864 元/斤")')
            nav("customers")
            act("nutPerson")
            fill("name", "往来客户测试")
            click("dialog [data-id=extra]")
            p.locator("#nl-extra [name=attrName]").fill("偏好")
            fill("value", "分批")
            click("dialog [type=submit]")
            see('#peopleTable:has-text("往来客户测试")')
            click('#peopleTable tr:has-text("往来客户测试") [data-act=personDocs]')
            see('dialog:has-text("分批")')
            act("close")
            nav("nuts")
            click('[data-id="buy:"]')
            p.select_option("dialog [name=person]", "new")
            fill("new_name", "同车测试客户")
            fill("grade", "大粒")
            fill("gross", 1100)
            fill("tare", 100)
            fill("price", "4.25")
            click("dialog [data-id=splits]")
            fill("otherGrade", "油料")
            fill("weight", 200)
            fill("unitPrice", "3.50")
            see('#nutPreview:has-text("4,100.00")')
            click("dialog [type=submit]")
            see('.ticket:has-text("4,100.00")')
            see('.ticket:has-text("同车测试客户")')
            act("close")
            nav("peanutStock")
            act("opening")
            fill("reference", "库存盘点行号")
            fill("grade", "等级一")
            fill("qty", 10)
            fill("totalCost", 41)
            submit()
            see('#nutLots:has-text("库存盘点行号")')
            nav("market")
            click("[data-id=peanut]")
            see("#feedResults .empty")
            if "--live" in sys.argv:
                for key in ["region", "index", "deals", "peanut"]:
                    click("[data-act=feedTab][data-id=" + key + "]")
                    see("[data-act=fetchReference][data-id=" + key + "]")
                    with p.expect_response("**/api/feeds/query", timeout=30000) as req:
                        act("fetchReference")
                    assert req.value.ok, req.value.text()
                    see("#feedResults table")
                    print("Verified official feed", key)
                act("fetchQuotes")
                click("dialog [type=submit]")
                p.locator('dialog:has-text("核对报价")').wait_for(timeout=30000)
                act("close")
            nav("connections")
            see("#modelForm")
            shot("connections")
            p.select_option("#modelForm [name=provider]", "ollama")
            click("#modelForm [type=submit]")
            see("[data-act=testModel]")
            act("disconnect")
            p.locator("[data-act=testModel]").wait_for(state="hidden")
            nav("assistant")
            act("prompt")
            click("#chatForm [type=submit]")
            see('.bubble:has-text("累计净销售额")')
            shot("assistant")
            nav("master")
            act("editMaster")
            for key, v in dict(name="待测商品", origin="产地", spec="规格", category="分类").items():
                fill(key, v)
            click("dialog [type=submit]")
            see('#main:has-text("待测商品")')
            nav("pricing")
            see("#calc")
            for key, v in dict(qty="1800", cost="4.2", price="5.3").items():
                assert not p.locator("#calc [name=" + key + "]").input_value()
                p.fill("#calc [name=" + key + "]", v)
            see("#experiment")
            act("savePlan")
            click("dialog [type=submit]")
            see('table:has-text("待测商品")')
            nav("cases")
            see('table:has-text("待测商品")')
            nav("plans")
            click('a[href="#plans/1"]')
            act("reuse")
            see("#experiment")
            act("askTrial")
            see('#contextPreview:has-text("试算")')
            p.set_viewport_size({"width": 390, "height": 844})
            for name in [
                "home",
                "nuts",
                "nutProfit",
                "peanutStock",
                "customers",
                "connections",
                "assistant",
                "market/peanut",
            ]:
                p.goto(url + "/#" + name)
                p.wait_for_timeout(420)
                assert p.evaluate("document.documentElement.scrollWidth") <= 390, (
                    name,
                    p.evaluate("document.documentElement.scrollWidth"),
                )
            assert not errors, errors
            print(
                "Verified empty setup, login, all pages, buy, sort, sale, return, expense, scenario, customer, saved pricing, mobile layouts."
            )
        except Exception:
            print(errors, p.locator("body").inner_text()[-850:])
            p.screenshot(path=".work/v2/failure.png")
            raise
        finally:
            b.close()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        app = create_app({"DATABASE": Path(folder) / "testing.sqlite", "TESTING": True, "MODEL": ""})
        httpd = make_server("127.0.0.1", 0, app, threaded=True)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        try:
            workflow(f"http://127.0.0.1:{httpd.server_port}")
        finally:
            httpd.shutdown()
            httpd.server_close()
