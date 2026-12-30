"""图鉴在隔离账套内的桌面及窄屏验收。"""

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
            page.screenshot(path=".work/a-" + k + ".png", full_page=True)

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
            page.click('a[href="#academy"]')
            see(".aCard")

            def fits():
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), page.url

            def snapshot(file):
                page.wait_for_timeout(330)
                fits()
                page.screenshot(path=".work/academy-" + file + ".png")

            def check_reading():
                assert (
                    page.locator('.aPage a[href^="http"], dialog a[href^="http"], .aAttribution').count() == 0
                )
                text = page.inner_text(".aPage")
                for word in ("Wikimedia", "CC BY", "许可", "署名", "普渡大学", "FAO ", "原图与许可"):
                    assert word not in text, (page.url, word)

            assert page.locator(".aCard").count() == 29
            check_reading()
            snapshot("index")
            page.fill("#aSearch", "下针")
            assert page.locator(".aCard").count() == 1
            page.click(".aCard > a")
            see("#aImage img")
            snapshot("detail")
            click("aNext")
            see('#aCaption:has-text("开花")')
            page.click("#aStep4 button")
            see('#aCaption:has-text("果针")')
            click("aLarge")
            see("dialog .aEnlarged img")
            check_reading()
            click("close")
            click("aPhotoInfo")
            see("#aInfoRows .aAttribution a")
            assert page.input_value("#aInfoCrop") == "花生"
            assert page.locator("#aInfoCrop option").count() == 29
            assert page.evaluate("""() => {
                let total = 0;
                for(const g of aCatalog.guides){
                    const select=document.querySelector('#aInfoCrop');
                    select.value=g.crop;
                    select.dispatchEvent(new Event('change'));
                    const rows=Array.from(document.querySelectorAll('#aInfoRows .aCreditRow'));
                    if (rows.length !== g.photos.length) return false;
                    for(const [i,photo] of g.photos.entries()){
                        const row=rows[i], links=Array.from(row.querySelectorAll('a'),a=>a.getAttribute('href'));
                        if (!row.textContent.includes(photo.artist) || !links.includes(photo.url) || (photo.rights && !links.includes(photo.rights))) return false;
                        if (!row.querySelector('img').src.endsWith('/'+photo.file)) return false;
                        total++;
                    }
                }
                return total === 115;
            }""")
            click("close")
            check_reading()
            page.click('.aToolbar a[href="#academy"]')
            page.fill("#aSearch", "")
            page.click('.aGroups [data-id="食用油"]')
            assert page.locator(".aCard").count() == 5
            page.click('.aChip:text-is("花生油")')
            see('.aPrice:has-text("榨油")')
            page.goto(url + "/#academy/白砂糖")
            page.click('.aChip:text-is("甜菜制糖")')
            see('.aHeading h1:has-text("甜菜")')
            page.click('.aToolbar a[href*="/farm-"]')
            see("[data-cpanel=farm]")
            click("newFarm")
            assert page.input_value("dialog [name=crop]") == "甜菜"
            click("close")
            page.goto(url + "/#academy/花生米")
            see("#aStep7")
            for width in [1080, 960, 768, 390, 320]:
                page.set_viewport_size(dict(width=width, height=900))
                page.wait_for_timeout(250)
                fits()
                if width == 390:
                    snapshot("mobile")
            page.click("#aStep3 button")
            see("dialog .aEnlarged img")
            check_reading()
            click("close")
            click("aPhotoInfo")
            see("#aInfoCrop")
            for name in page.locator("#aInfoCrop option").evaluate_all("options=>options.map(o=>o.value)"):
                page.select_option("#aInfoCrop", name)
                assert page.locator("dialog").evaluate("el=>el.scrollWidth<=el.clientWidth+1"), name
            click("close")
            page.click(".aToolbar .primary")
            see("#cTrial")
            fits()
            page.set_viewport_size(dict(width=1440, height=1040))
            assert page.locator('#cQuality a[href^="https://www.czce.com.cn/"]').count() == 1
            assert not page.locator('a[href*="purdue.edu"]').count()
            page.click("#cCondition summary")
            form("#cTrial", qty=1000, cost=3, price=4, wet=20, dry=10, dryFee=2, cleanLoss=10, loss=5)
            page.click("#cTrial [type=submit]")
            see('#cFlow:has-text("760.000")')
            snapshot("mass")
            page.goto(url + "/#academy")
            see("#aSearch")
            page.set_viewport_size(dict(width=390, height=844))
            snapshot("mobile-index")
            page.fill("#aSearch", "不存在的品类")
            click("aReset")
            see(".aCard")
            click("aPhotoInfo")
            assert page.input_value("#aInfoCrop") == "油菜"
            click("close")
            assert page.evaluate("""() => {
                for(const g of aCatalog.guides){
                    aArticle(aCatalog,g.products[0],g.crop);
                    if(document.querySelector('.aPage a[href^="http"]') || /Wikimedia|CC BY|许可|作者|普渡大学|FAO /.test(document.querySelector('.aPage').innerText)) return false;
                }
                return true;
            }""")
            page.goto(url + "/#czce")
            see('a[href^="https://www.czce.com.cn/cn/jysj/"]')
            assert not errs, errs
            print(
                "Passed catalog, search, filters, photos, 29 clean guides, 115 photo credits, exchange links, 2 sugar routes, mobile, production and drying."
            )
        except Exception:
            print(errs, page.locator("body").inner_text()[-600:])
            shot("failed")
            raise
        finally:
            browser.close()


if __name__ == "__main__":
    Path(".work").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        app = create_app({"DATABASE": Path(folder) / "test.sqlite", "TESTING": True, "MODEL": ""})
        httpd = make_server("127.0.0.1", 0, app, threaded=True)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        try:
            run(f"http://127.0.0.1:{httpd.server_port}")
        finally:
            httpd.shutdown()
            httpd.server_close()
