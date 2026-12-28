"""服务器入口。只在反向代理所在的网络命名空间里监听回环地址。"""

import argparse
import getpass
import os
import re
from contextlib import closing
from waitress import serve
from app import create_app
from app.ledger import ROOT, connect, transaction
from app.production import create_owner, initialize


def main():
    parser = argparse.ArgumentParser(description="禾衡 · HTTPS 服务器")
    parser.add_argument("--init", action="store_true")
    args = parser.parse_args()
    domain = os.environ.get("HEHENG_DOMAIN", "").strip().lower()
    if len(domain) > 253 or not re.fullmatch(
        r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", domain
    ):
        parser.error("请在 HEHENG_DOMAIN 中填写完整域名，不含协议或端口")
    os.environ.pop("HEHENG_PASSWORD", None)
    if args.init:
        path = ROOT / "instance" / "business.sqlite"
        path.parent.mkdir(parents=True, exist_ok=True)
        with closing(connect(path)) as db:
            initialize(db)
            if db.execute("SELECT 1 FROM users").fetchone():
                parser.error("已存在管理员，初始化不会覆盖账号")
            name = input("管理员称呼 ")
            pw = getpass.getpass("设置 admin 密码（12 至 100 位） ")
            if pw != getpass.getpass("请再输一次 "):
                parser.error("两次密码不一致")
            with transaction(db):
                create_owner(db, name, pw)
        print("已创建管理员 admin")
        return
    app = create_app()
    serve(
        app,
        host="127.0.0.1",
        port=5056,
        threads=6,
        max_request_body_size=65536,
        trusted_proxy="127.0.0.1",
        trusted_proxy_count=1,
        trusted_proxy_headers={"x-forwarded-for", "x-forwarded-proto"},
    )


if __name__ == "__main__":
    main()
