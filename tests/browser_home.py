"""首页、定价试算和对话在临时账套内的端到端检查。"""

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

        try:
            p.goto(url)
            see("#loginForm [name=display]")
            password = token_urlsafe(18)
            p.fill("#loginForm [name=display]", "负责人")
            p.fill("#loginForm [name=password]", password)
            p.fill("#loginForm [name=confirm]", password)
            click("#loginForm [type=submit]")
            see(".startGrid")

            def display(w, h=900, tag="blank"):
                p.set_viewport_size(dict(width=w, height=h))
                p.wait_for_timeout(300)
                print(
                    tag,
                    w,
                    p.evaluate(
                        """()=> [document.documentElement.scrollWidth,innerWidth,[...document.querySelectorAll('.hpHero,.hpTop,.hpAdvisor,.hpPricing,.hpMetrics,.hpFields,.hpSend,.hpContext,.hpAction,.hpPrompts')].filter(x=>x.scrollWidth>x.clientWidth+2).map(x=>x.className)]"""
                    ),
                )
                p.screenshot(path=f".work/desk-{tag}-{w}.png", full_page=w < 800)
                assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1")

            assert "基于Python的农产品购销台账管理与保本定价分析系统设计与实现" in p.inner_text(".hpHero h1")
            for w, h in [
                (1440, 900),
                (1366, 768),
                (1280, 720),
                (1024, 768),
                (820, 960),
                (390, 850),
                (320, 760),
            ]:
                display(w, h)
            click(".hpChatJump")
            assert p.locator("#hpAsk textarea").evaluate(
                "el=>el===document.activeElement && el.getBoundingClientRect().top<innerHeight"
            )
            p.set_viewport_size(dict(width=1440, height=900))
            click(".hpPrompts button")
            click("#hpAsk [type=submit]")
            see('#messages:has-text("销售扣费率")')
            act("clearChat")

            def quick(**fields):
                for k, v in fields.items():
                    p.fill("#hpQuick [name=" + k + "]", str(v))
                click("#hpQuick [type=submit]")
                see(".hpVerdict")

            quick(qty=1000, cost=4, price=5, loss=10, margin=10, fixed=20, unit=".1", rate=2)
            print(p.inner_text("#hpResult"))
            assert "4.6599" in p.inner_text("#hpResult") and "300.00" in p.inner_text("#hpResult")
            click("#hpExplain")
            assert p.input_value("#hpAsk [name=scope]") == "trial"
            click(".hpPreview")
            see('dialog:has-text("4.6599")')
            act("close")
            click("#hpAsk [type=submit]")
            see('#messages:has-text("4.6599")')
            click('.hpPrompts button:has-text("损耗")')
            p.press("#hpAsk textarea", "Enter")
            see('#messages:has-text("其他条件不变")')
            display(1440, 900, "trial")
            display(390, 844, "trial")
            display(320, 690, "trial")
            p.set_viewport_size(dict(width=1440, height=900))
            p.fill("#hpQuick [name=price]", "")
            assert not p.locator(".hpVerdict").count()
            assert not p.locator("#hpExplain").is_visible()
            p.fill("#hpAsk textarea", "继续核对")
            click("#hpAsk [type=submit]")
            see('.hpError:has-text("重新计算")')
            p.fill("#hpQuick [name=price]", "5")
            see(".hpVerdict")
            click("#hpMore")
            see('#cResults:has-text("4.6599")')
            click(".hpFold summary")
            click('.hpPrompts button:has-text("卖多少")')
            click("#hpAsk [type=submit]")
            see('#messages:has-text("按销量配货")')
            nav("home")
            act("clearChat")
            click("[data-kind=product]")
            see(".hpNoProduct")
            click("#hpBack")
            p.evaluate(
                "()=>api('maintain/products',{name:'测试用苹果',origin:'验收产地',spec:'一级',category:'水果',threshold:0})"
            )
            p.reload()
            see("#hpQuick")
            click("[data-kind=product]")
            quick(
                qty=1000,
                cost=4,
                price=5,
                loss=10,
                margin=10,
                unit=".1",
                rate=2,
                fixed=20,
                allocation="按本批分摊",
            )
            see('#hpResult:has-text("4.66")')
            click("#hpMore")
            see('#results:has-text("4.66")')
            click(".hpFold summary")
            click('.hpPrompts button:has-text("保本")')
            click("#hpAsk [type=submit]")
            see('#messages:has-text("4.66 元/公斤")')
            display(1366, 768, "pricing")
            display(390, 820, "pricing")
            p.set_viewport_size(dict(width=1440, height=900))
            nav("assistant")
            see('#messages:has-text("4.66 元/公斤")')
            act("clearChat")
            nav("home")
            quick(qty=1000, cost=4, price=5, loss=10, margin=10)
            with p.expect_popup() as opened:
                click(".hpNotice a")
            settings = opened.value
            settings.select_option("#modelForm [name=provider]", "ollama")
            settings.click("#modelForm [type=submit]")
            settings.wait_for_selector("[data-act=testModel]")
            settings.close()
            p.bring_to_front()
            p.evaluate("window.dispatchEvent(new Event('focus'))")
            p.wait_for_selector("#hpAsk [value=model]", state="attached")
            assert p.input_value("#hpAsk [name=mode]") == "rules"
            see('#hpResult:has-text("4.4445")')
            click("#hpExplain")
            p.select_option("#hpAsk [name=mode]", "model")
            # 截止于浏览器请求，验收不会实际连接语言模型或消耗额度。
            prompts = []

            def intercept(route):
                prompts.append(route.request.post_data_json)
                route.fulfill(status=409, json={"error": "测试已拦截外部请求"})

            p.route("**/api/chat", intercept)
            click("#hpAsk [type=submit]")
            see('.hpError:has-text("测试已拦截")')
            assert prompts[0]["mode"] == "model" and "4.4445" in prompts[0]["question"]
            assert not {"secret", "trial", "phone"}.intersection(prompts[0])
            assert p.evaluate(
                "async()=>{const s=await api('state');return !s.docs.length&&!s.nutCount&&!s.peanuts.qty&&!s.quotes.length}"
            )
            p.unroute("**/api/chat")
            viewer = token_urlsafe(18)
            p.evaluate(
                "password=>api('users',{username:'room',display:'投屏',role:'viewer',password})", viewer
            )
            p.context.clear_cookies()
            p.reload()
            p.fill("#loginForm [name=username]", "room")
            p.fill("#loginForm [name=password]", viewer)
            click("#loginForm [type=submit]")
            see("#hpAsk")
            assert not p.locator(".hpNotice a, #hpAsk [value=model]").count()
            quick(qty=1000, cost=4, price=5)
            click("#hpExplain")
            click("#hpAsk [type=submit]")
            see('#messages:has-text("4.0000")')
            assert not errors, errors
            print("Home, both price models, assistant, data boundaries and mobile checks passed.")
        except Exception:
            print(errors, p.locator("body").inner_text()[-850:])
            p.screenshot(path=".work/desk-failure.png")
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
