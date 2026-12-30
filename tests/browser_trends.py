"""联网验收行情趋势。在临时账套内读取郑商所历史日文件和万邦最近一周的公开数据。"""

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
            page.screenshot(path=".work/trend-" + k + ".png", full_page=True)

        try:
            passwd = secrets.token_urlsafe(17)
            page.goto(url + "/#futures")
            form("#loginForm", display="行情核验", password=passwd, confirm=passwd)
            page.click("#loginForm [type=submit]")
            see('a[href="#czce/range"]')
            assert not page.locator("#marketTrend").count()
            page.click('a[href="#czce/range"]')
            page.locator("#czRangeTrend svg").wait_for(timeout=58000)
            assert not page.evaluate(
                "async()=> (await api('futures?commodity='+encodeURIComponent('花生米'))).futures.length"
            )

            def image(sel, name):
                page.mouse.move(0, 0)
                page.wait_for_timeout(240)
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), page.url
                page.locator(sel).screenshot(path=".work/trend-" + name + ".png")

            def curve(selector, n=1):
                page.wait_for_timeout(90)
                paths = page.locator(selector + " .chartLine").evaluate_all(
                    'lines=>lines.map(l=>l.getAttribute("d"))'
                )
                assert len(paths) == n and all("C" in d for d in paths), (selector, paths)
                assert not page.locator(selector).evaluate("el=>/NaN|Infinity/.test(el.innerHTML)")

            def fetch(start):
                page.goto(url + "/#czce")
                page.locator("#czSymbol").wait_for(timeout=52000)
                page.click("[data-act=czMode][data-id=range]")
                form("#czQuery", start=start, end="2026-12-28")
                with page.expect_response("**/api/futures/preview", timeout=57000) as preview:
                    page.click("#czGo")
                data = preview.value.json()
                assert "records" in data, data
                page.select_option("#czSymbol", "PK")
                see('#czRangeStudy:has-text("PK703")')
                see("#czRangeTrend .chartLine")
                click("czSave")
                with page.expect_response("**/api/futures/apply") as applied:
                    page.click("dialog [type=submit]")
                see("#marketTrend svg")
                return data["records"], applied.value.json()

            records, result = fetch("2026-12-15")
            saved = [r for r in records if r["symbol"] == "PK" and r["settle"]]
            assert result["inserted"] == len(saved)
            contract = page.input_value("#marketFilters [name=contract]")
            assert (
                contract
                == max((r for r in saved if r["day"] == "2026-12-28"), key=lambda r: r["volume"])["contract"]
            )
            hist = sorted((r for r in saved if r["contract"] == contract), key=lambda r: r["day"])
            assert len(hist) == 10, len(hist)
            stats = "#marketStudy .studyStats strong"

            def check_stats(items, key="settle"):
                values = [r[key] for r in items if r[key] is not None]
                divisor = 1 if key in ("volume", "interest") else 100
                expected = [values[-1] - values[0], sum(values) / len(values), max(values), min(values)]
                numbers = [float(s.replace(",", "")) for s in page.locator(stats).all_text_contents()]
                assert all(
                    abs(a - b / divisor) <= 0.005001 for a, b in zip(numbers, expected, strict=True)
                ), (numbers, expected)
                if values[0]:
                    pct = float(
                        page.locator("#marketStudy .studyStats small")
                        .first.inner_text()
                        .rstrip("%")
                        .replace(",", "")
                    )
                    assert abs(pct - (values[-1] - values[0]) * 100 / values[0]) <= 0.005001

            check_stats(hist)
            curve("#marketTrend", 2)
            image("#marketStudy", "period")
            page.focus("#marketTrend")
            page.keyboard.press("Home")
            tip = page.locator("#marketTrend .tip")
            assert hist[0]["day"] in tip.inner_text() and "—" in tip.inner_text()
            page.keyboard.press("End")
            assert (
                hist[-1]["day"] in tip.inner_text()
                and f"{sum(v['settle'] for v in hist[-5:]) / 500:,.3f}" in tip.inner_text()
            )
            page.keyboard.press("ArrowLeft")
            assert hist[-2]["day"] in tip.inner_text()
            page.keyboard.press("Escape")
            assert tip.is_hidden()
            page.click("#marketStudy [data-study=average]")
            curve("#marketTrend")
            page.click("#marketStudy [data-study=average]")
            page.select_option("#marketStudy [data-range]", "7")
            check_stats(hist[-7:])
            for field in ["close", "volume", "interest", "settle"]:
                page.click(f"#marketStudy [data-study=field][value={field}]")
                check_stats(hist[-7:], field)
                curve("#marketTrend", 2)
            page.click("#marketStudy [data-study=mode][value=month]")
            months = sorted([r for r in saved if r["day"] == hist[-1]["day"]], key=lambda r: r["contract"])
            check_stats(months)
            curve("#marketTrend")
            image("#marketStudy", "months")
            page.click("#marketStudy [data-study=mode][value=time]")
            page.select_option("#marketStudy [data-range]", "all")
            for w in (1060, 390, 320):
                page.set_viewport_size({"width": w, "height": 850})
                image("#marketStudy", str(w))
                curve("#marketTrend", 2)
            page.set_viewport_size({"width": 1440, "height": 1000})
            again, duplicate = fetch("2026-12-22")
            assert duplicate["inserted"] == 0 and duplicate["duplicate"] == len(
                [r for r in again if r["symbol"] == "PK" and r["settle"]]
            )
            assert page.input_value("#marketStudy [data-range]") == "batch"
            check_stats([r for r in hist if r["day"] >= "2026-12-22"])
            page.select_option("#marketStudy [data-range]", "all")
            check_stats(hist)
            print(
                "CZCE preview, saved records, stats, MA5, keyboard, range, all fields, maturity, duplicates, mobile passed",
                contract,
                len(hist),
                len(saved),
                flush=True,
            )

            # 只在内存中删除一个已采集字段，验证缺测分段和单点显示，不修改任何账套。
            assert page.evaluate(
                """rows=>{
              const host=document.createElement('section');
              document.body.append(host);
              try {
                const sample=rows.slice(0,6); sample[2].settle=null;
                const spec={id:'checkStudy',title:'',history:sample,fields:{settle:'结算价'},unit:'元/吨'};
                mountPriceStudy(host,spec);
                if(host.querySelectorAll('.chartLine').length!==2 || host.querySelectorAll('.chartPoint').length!==5) return false;
                mountPriceStudy(host,{...spec,history:sample.slice(0,1)});
                return !host.querySelector('.chartLine') && host.querySelectorAll('.chartPoint').length===1 && !/NaN|Infinity/.test(host.innerHTML);
              }finally{host.remove()}
            }""",
                hist,
            )
            page.goto(url + "/#market/peanut")
            see("#feedResults .empty")
            with page.expect_response("**/api/feeds/query", timeout=40000) as lookup:
                click("fetchReference")
            assert lookup.value.ok, lookup.value.text()
            see("#refTrend svg")
            curve("#refTrend", 3)
            product = page.evaluate("feedState.cached.peanut.items[0]")
            page.evaluate(
                "p=>api('maintain/products',{name:p.name,origin:p.origin,spec:p.spec,category:'粮油',threshold:0})",
                product,
            )
            click("fetchQuotes")
            form("dialog", category="粮油")
            with page.expect_response("**/api/feeds/query", timeout=40000) as test:
                page.click("dialog [type=submit]")
            matched = test.value.json()["matches"]
            assert len(matched) >= 2, matched
            click("saveFeed")
            see("#quoteTrend svg")
            assert page.url.endswith("#market/archive")
            curve("#quoteTrend", 3)
            vals = sorted(matched, key=lambda r: r["day"])
            assert page.locator("#quoteTrend").get_attribute("aria-valuemax") == str(len(vals))
            page.locator("#quoteTrend").press("End")
            tip = page.inner_text("#quoteTrend .tip")
            for name in ("avg", "low", "high"):
                assert f"{vals[-1][name] / 100:,.2f}" in tip, tip
            page.keyboard.press("Escape")
            page.locator("#quoteTrend").blur()
            page.wait_for_timeout(3800)
            image("#quoteStudy", "quotes")
            page.set_viewport_size({"width": 320, "height": 800})
            image("#quoteStudy", "quotes-320")
            assert not errs, errs
            print("Wanbang wholesale quote preview, apply, low/avg/high and mobile passed", len(vals))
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
