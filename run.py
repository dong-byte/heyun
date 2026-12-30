import argparse
import os
import time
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


def lock_desktop():
    # 同一账套从多个快捷方式同时打开时，只允许一份本机服务管理会话和数据库。
    folder = Path(__file__).resolve().parent / "instance"
    folder.mkdir(exist_ok=True)
    handle = (folder / "desktop.lock").open("a+b")
    try:
        if os.name == "nt":
            import msvcrt

            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        return None
    return handle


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
    desktop_lock = lock_desktop()
    if desktop_lock is None:
        for _ in range(28):
            if already_running(address):
                if args.open:
                    webbrowser.open(address)
                raise SystemExit()
            time.sleep(0.25)
        parser.error("本机账套已在启动或被占用，请核对启动端口")
    os.environ.pop("HEHENG_PASSWORD", None)
    app = create_app()
    server = create_server(app, host="127.0.0.1", port=args.port, threads=6, max_request_body_size=65536)
    if args.port == 5056:
        Path(app.config["DATABASE"]).with_name("desktop.pid").write_text(str(os.getpid()), encoding="ascii")
    print("禾衡已启动，请访问 " + address + "    按 Ctrl+C 停止。", flush=True)
    if args.open:
        webbrowser.open(address)
    server.run()
