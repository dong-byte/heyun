"""只打包正式程序、操作说明及必要运行时，排除账套、凭据和测试资源。"""

from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = ROOT / ".runtime/cpython-3.12.15-windows-x86_64-none"


def files(portable):
    for f in (ROOT / "app").rglob("*"):
        if f.suffix in {".py", ".js", ".svg", ".webp", ".css", ".html", ".sql"}:
            yield f
    for name in (
        "README.md",
        "docs/Lucide-LICENSE.txt",
        "docs/服务器部署.md",
        "requirements.txt",
        "run.py",
        "restore.py",
        "recover_local.py",
        "本机找回管理员密码.cmd",
        "docs/产业链与定价模型.md",
        "docs/科普中心图文来源.md",
        "server.py",
        "Dockerfile",
        "compose.yaml",
        "Caddyfile",
        ".dockerignore",
        ".gitignore",
        "start.cmd",
        "启动禾衡.cmd",
        "启动独立账套.cmd",
        "停止禾衡.cmd",
        "从备份恢复.cmd",
    ):
        yield ROOT / name
    if portable:
        if not (RUNTIME / "python.exe").exists():
            raise FileNotFoundError("缺少 Windows 运行时")
        yield from RUNTIME.rglob("*")
    else:
        yield ROOT / ".vscode/launch.json"
        yield ROOT / ".vscode/settings.json"
        yield ROOT / "tools/package.py"
        yield ROOT / "tools/build_statistics.py"


def write_package(path, portable):
    with ZipFile(path, "w", compression=ZIP_DEFLATED, compresslevel=5) as archive:
        for f in files(portable):
            rel = f.relative_to(ROOT)
            if not f.exists():
                raise FileNotFoundError(str(f))
            if (
                f.is_file()
                and "__pycache__" not in rel.parts
                and f.suffix not in (".pyc", ".sqlite", ".db", ".zip")
            ):
                archive.write(f, "heyun/" + rel.as_posix())
    with ZipFile(path) as archive:
        assert archive.testzip() is None
        assert not any(
            n.startswith(("heyun/instance/", "heyun/.work/", "heyun/tests/", "heyun/data/"))
            or n.endswith((".env", "/seed.py", ".sqlite", ".db", ".log"))
            for n in archive.namelist()
        )
        print(path.name, len(archive.namelist()), "files", path.stat().st_size, "bytes")


if __name__ == "__main__":
    write_package(ROOT / "禾衡-正式版源码.zip", False)
    if RUNTIME.exists():
        write_package(ROOT / "禾衡-Windows正式版.zip", True)
