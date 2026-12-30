"""仅在账套所在的本机交互运行。无网络入口，不接收命令行密码。"""

import getpass
import os
import sqlite3
import sys
from contextlib import closing
from datetime import datetime
from werkzeug.security import generate_password_hash
from app.ledger import ROOT, transaction, audit, one
from run import lock_desktop


def recover(path, password):
    if not 12 <= len(password.strip()) <= 100 or len(password) > 100:
        raise ValueError("新密码须为 12 至 100 位，首尾空格不计入最小长度")
    with closing(sqlite3.connect(path.resolve(strict=True).as_uri() + "?mode=rw", uri=True)) as db:
        db.row_factory = sqlite3.Row
        owner = one(
            db,
            "SELECT id FROM users WHERE username='admin' AND role='admin' AND enabled=1",
            (),
            "没有可用的原始管理员，请联系当前账套管理员",
        )
        if db.execute("PRAGMA quick_check").fetchone()[0] != "ok":
            raise ValueError("账套校验异常，已取消")
        folder = path.parent / "backups"
        folder.mkdir(exist_ok=True)
        snapshot = folder / (
            "before-local-recovery-" + datetime.now().strftime("%Y%m%d-%H%M%S-%f") + ".sqlite"
        )
        with closing(sqlite3.connect(snapshot)) as backup:
            db.backup(backup)
            if backup.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise ValueError("备份校验失败，已取消")
        with transaction(db):
            result = db.execute(
                "UPDATE users SET password=?,version=version+1 WHERE id=? AND username='admin' AND role='admin' AND enabled=1",
                (generate_password_hash(password), owner["id"]),
            )
            if result.rowcount != 1:
                raise ValueError("账号状态已变化，已取消")
            audit(db, owner["id"], "本机控制台重置管理员密码")


def main():
    if not sys.stdin.isatty() or not sys.stdout.isatty() or os.environ.get("HEHENG_DOMAIN"):
        raise ValueError("请从本机终端交互运行")
    path = ROOT / "instance/business.sqlite"
    if not path.is_file():
        raise ValueError("当前安装目录没有正式账套")
    lock = lock_desktop()
    if not lock:
        raise ValueError("请确认没有未提交的操作，双击「停止禾衡.cmd」后再试")
    with lock:
        print(
            f"账套位置 {path}\n仅供本机账套所有者在忘记密码时使用。将备份本账套并重置 admin 密码，所有旧会话失效。"
        )
        if input("确认操作请输入 RESET admin ，直接回车可取消\n") != "RESET admin":
            return
        password = getpass.getpass("新密码（12 至 100 位，输入时不显示） ")
        if getpass.getpass("请再输入一次 ") != password:
            raise ValueError("两次密码不一致，已取消")
        recover(path, password)
        print("已备份并更新。请双击「启动禾衡.cmd」后使用 admin 与新密码登录。")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, sqlite3.DatabaseError) as exc:
        print("未完成恢复。", exc)
        sys.exit(1)
    except (KeyboardInterrupt, EOFError):
        print("已取消")
