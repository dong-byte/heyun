"""粮油大屏在隔离账套内的桌面及窄屏验收。"""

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
            viewport={"width": 1440, "height": 900}, locale="zh-CN", timezone_id="Asia/Shanghai"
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
            page.screenshot(path=".work/screen-" + k + ".png", full_page=True)

        try:
            passwd = secrets.token_urlsafe(17)
            live = "--live" in sys.argv
            if not live:
                page.route("**/api/futures/czce?*", lambda request: request.abort())
            page.goto(url + "/#board")
            form("#loginForm", display="大屏验收", password=passwd, confirm=passwd)
            page.click("#loginForm [type=submit]")
            see(".bdLaunch a")
            shot("entry")
            page.mouse.move(1, 1)
            click("enterScreen")
            see(".hhFigures")
            page.wait_for_function("!!document.fullscreenElement")
            assert not page.locator("header,aside").count()
            page.mouse.move(1, 1)
            shot("annual")
            if live:
                page.locator("#hhLine svg").wait_for(timeout=55000)
                assert page.locator(".hhTape button").count() > 0
                assert page.locator(".hhTile .spark").count() > 0
                assert page.locator("#hhFoot a").count() == 1
                print(page.inner_text("#hhFoot"))

            def fits(w, h):
                page.set_viewport_size({"width": w, "height": h})
                page.wait_for_timeout(190)
                layout = page.evaluate(
                    """()=>[document.documentElement.scrollWidth,document.documentElement.scrollHeight,innerWidth,innerHeight, [...document.querySelectorAll('.hhPanel,.hhTile,.hhHeader,.hhRing,.hhShares,.hhTile strong,.hhFigures strong,.hhColumns span,.hhRank button,.hhRank button span,#hhFoot,.hhTape button,.hhScope')].filter(x=>x.scrollWidth>x.clientWidth+2||x.scrollHeight>x.clientHeight+2).map(x=>x.className+' '+x.innerText.slice(0,12)+' '+(x.scrollWidth-x.clientWidth)+' '+(x.scrollHeight-x.clientHeight))]"""
                )
                print(w, h, layout)
                if w in (1440, 1920, 960, 390):
                    shot(str(w))
                assert not layout[4], layout[4]
                assert layout[0] <= layout[2] + 1 and (w <= 880 or layout[1] <= layout[3] + 1)

            for w, h in [
                (1440, 900),
                (1366, 768),
                (1280, 720),
                (1920, 1080),
                (2560, 1440),
                (1024, 768),
                (1024, 576),
                (960, 540),
                (900, 506),
                (768, 1024),
                (390, 844),
                (320, 680),
            ]:
                fits(w, h)
            page.set_viewport_size({"width": 1440, "height": 900})
            page.click("[data-do=full]")
            page.wait_for_function("!document.fullscreenElement")
            if live:
                page.locator("button.hhTile").nth(1).click()
                see('.hh-line h2:has-text("菜籽油")')
                page.hover("#hhLine")
                see("#hhLine .tip")
                page.click("[data-do=source][data-v=local]")
                see(".hh-line .hhBars")
            page.select_option("[data-field=crop]", "芝麻")
            see('.hhScope:has-text("芝麻籽")')
            page.select_option("[data-field=family]", "水果")
            see('.hhShares:has-text("香蕉")')
            page.click("[data-do=rotate]")
            see("[data-do=rotate][aria-pressed=true]")
            page.click("[data-do=mode][data-v=business]")
            see('.hhEmpty:has-text("所选期间")')
            shot("empty")
            page.select_option("[data-field=days]", "7")
            page.wait_for_timeout(200)
            page.select_option("[data-field=item]", "花生米")
            see('#hhFoot:has-text("花生米")')
            page.click("[data-do=split][data-v=fees]")
            see('.hh-bars:has-text("费用明细")')
            page.click("[data-do=full]")
            page.wait_for_function("!!document.fullscreenElement")
            page.click('a[href="#board"]')
            see("#boardRoot")
            page.wait_for_function("!document.fullscreenElement")
            page.goto(url + "/#screen/business")
            page.reload()
            see('.hh-scene:has-text("粮油库存")')
            page.keyboard.press("Escape")
            see("#boardRoot")
            assert not page.evaluate("async()=> (await api('futures?commodity=花生米')).futures.length")
            viewer = secrets.token_urlsafe(18)
            page.evaluate(
                "pw=>api('users',{username:'room',display:'投屏',role:'viewer',password:pw})", viewer
            )
            page.context.clear_cookies()
            page.evaluate("window.history.replaceState(null, '', '#screen')")
            page.reload()
            see("#loginForm")
            official = []
            page.on(
                "request", lambda req: official.append(req.url) if "/api/futures/czce" in req.url else None
            )
            form("#loginForm", username="room", password=viewer)
            page.click("#loginForm [type=submit]")
            see(".hhRank button")
            assert not page.locator("[data-do=source]").count() and not official
            page.click("[data-do=rotate]")
            first = page.input_value("[data-field=crop]")
            page.wait_for_function(
                "crop=>document.querySelector('[data-field=crop]').value!==crop", arg=first, timeout=15500
            )
            page.locator(".hhRank button").first.click()
            see("[data-do=rotate][aria-pressed=false]")
            assert not [e for e in errs if live or "ERR_FAILED" not in e], errs
            print("Dashboard controls, responsive layout and fullscreen passed.")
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
