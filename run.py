import argparse
import os
import urllib.request
import webbrowser
from pathlib import Path
from waitress import create_server
from app import create_app


def already_running(address):
    try:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(address, timeout=2) as response:
            return response.headers.get("X-Heheng") == "business"
    except OSError:
        return False


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="禾衡 · 正式业务账套")
    parser.add_argument("--open", action="store_true")
    parser.add_argument("--business", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--port", type=int, default=5056)
    args = parser.parse_args()
    address = f"http://127.0.0.1:{args.port}/"
    if os.environ.get("HEHENG_DOMAIN"):
        parser.error("本机启动器不支持公网配置，请使用服务器启动器")
    if args.open and already_running(address):
        webbrowser.open(address)
        raise SystemExit()
    os.environ.pop("HEHENG_PASSWORD", None)
    app = create_app()
    server = create_server(app, host="127.0.0.1", port=args.port, threads=6, max_request_body_size=65536)
    if args.port == 5056:
        Path(app.config["DATABASE"]).with_name("desktop.pid").write_text(
            str(os.getpid()), encoding="ascii"
        )
    print("禾衡已启动，请访问 " + address + "    按 Ctrl+C 停止。", flush=True)
    if args.open:
        webbrowser.open(address)
    server.run()
