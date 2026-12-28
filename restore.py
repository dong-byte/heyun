"""从完整备份恢复到新安装的空目录。已有账套永不覆盖。"""

import argparse
from contextlib import closing
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from app.ledger import ROOT, connect
from app.production import initialize


def restore(source, dest):
    source = source.resolve(strict=True)
    if not source.is_file() or source.stat().st_size == 0:
        raise ValueError("请选择从禾衡导出的完整 SQLite 备份")
    dest.parent.mkdir(parents=True, exist_ok=True)
    if any(Path(str(dest) + ext).exists() for ext in ("", "-shm", "-wal", "-journal")):
        raise ValueError("已存在账套文件，请在另一个全新解压且尚未启动的正式版目录执行恢复")
    with TemporaryDirectory(dir=dest.parent) as folder:
        temp = Path(folder) / "verified.sqlite"
        with (
            closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)) as old,
            closing(connect(temp)) as new,
        ):
            if old.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise ValueError("备份未通过完整性校验")
            old.backup(new)
            initialize(new)
            if not new.execute("SELECT 1 FROM users WHERE role='admin' AND enabled=1").fetchone():
                raise ValueError("备份中没有可用的管理员")
            new.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        # 同一磁盘以独占方式发布已校验的数据库。目标已存在时 link 会失败。
        dest.hardlink_to(temp)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="恢复到新目录，不会覆盖任何现有账套")
    parser.add_argument("source", nargs="?", type=Path)
    args = parser.parse_args()
    path = args.source or Path(input("将备份文件拖到窗口并按回车 ").strip().strip('"'))
    try:
        restore(path, ROOT / "instance" / "business.sqlite")
    except (ValueError, sqlite3.Error, OSError) as error:
        parser.error(str(error))
    print("已校验并恢复账套。请在原版停止后启动此目录中的禾衡，用备份时的账号密码登录。")
