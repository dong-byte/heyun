"""本机单进程部署。连接参数和密钥仅存于当前登录对应的内存中。"""

import http.client
import ipaddress
import json
import re
import socket
import ssl
import time
from threading import RLock
from urllib.parse import urlsplit

from flask import session

from .common import text

OLLAMA = "http://127.0.0.1:11434/api/chat"
PRESETS = {
    "deepseek": ("DeepSeek", "https://api.deepseek.com/chat/completions", "deepseek-flash"),
    "qwen": (
        "通义千问",
        "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
        "qwen-plus",
    ),
    "ollama": ("本机 Ollama", OLLAMA, "qwen2.5:7b"),
    "custom": ("自定义 Chat Completions", "", ""),
}


class Sessions:
    def __init__(self):
        self.data = {}
        self.lock = RLock()

    def current(self):
        with self.lock:
            now = time.monotonic()
            for sid in list(self.data):
                if self.data[sid]["until"] < now:
                    del self.data[sid]
            state = self.data.setdefault(session["csrf"], {})
            state["until"] = now + 8 * 3600
            return state

    def active(self):
        with self.lock:
            state = self.data.get(session.get("csrf"))
            if not state or state["until"] < time.monotonic():
                self.forget()
                return False
            state["until"] = time.monotonic() + 8 * 3600
            return True

    def forget(self):
        with self.lock:
            self.data.pop(session.get("csrf"), None)


def endpoint(raw):
    url = text(raw, "HTTPS 地址", 350)
    if not re.fullmatch(r"https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?(?:/[A-Za-z0-9_./~-]*)?", url):
        raise ValueError("请使用完整公网 HTTPS 地址，不含参数、密钥或片段")
    try:
        u = urlsplit(url)
        if u.port == 0 or "." not in u.hostname or ".." in u.hostname:
            raise ValueError
    except ValueError:
        raise ValueError("域名或端口无效") from None
    return url


def _public_socket(address, timeout, *args):
    # 逐个校验解析出的实际目标并连接该 IP，保留 HTTPS 原始主机名校验。
    infos = socket.getaddrinfo(*address, type=socket.SOCK_STREAM)
    if not infos:
        raise OSError
    for _, _, _, _, addr in infos:
        ip = ipaddress.ip_address(addr[0])
        if not ip.is_global or ip.is_multicast or getattr(ip, "ipv4_mapped", None):
            raise ValueError("仅允许连接公网 HTTPS 接口")
    start = time.monotonic()
    for af, typ, proto, _, addr in infos:
        sock = socket.socket(af, typ, proto)
        try:
            sock.settimeout(max(0.2, timeout - (time.monotonic() - start)))
            sock.connect(addr)
            return sock
        except OSError:
            sock.close()
            if time.monotonic() - start >= timeout:
                break
    raise OSError


def fetch(url, payload=None, headers=None, *, timeout=15, local=False, post=False, plain=False):
    u = urlsplit(url)
    if local and url == OLLAMA:
        conn = http.client.HTTPConnection("127.0.0.1", 11434, timeout=timeout)
    else:
        if u.scheme != "https" or not u.hostname:
            raise ValueError("接口需要 HTTPS")
        conn = http.client.HTTPSConnection(
            u.hostname, u.port or 443, timeout=timeout, context=ssl.create_default_context()
        )
        conn._create_connection = _public_socket
    body = json.dumps(payload, ensure_ascii=False).encode() if payload is not None else None
    try:
        conn.request(
            "POST" if body is not None or post else "GET",
            (u.path or "/") + ("?" + u.query if u.query else ""),
            body,
            {
                "User-Agent": "Heheng/2.0 academic client",
                "Content-Type": "application/json",
                "Accept": "text/plain" if plain else "application/json",
                **(headers or {}),
            },
        )
        r = conn.getresponse()
        if r.status != 200:
            reason = {
                401: "请检查密钥",
                403: "请核对权限",
                402: "请检查额度",
                404: "请检查路径或模型名",
                429: "请求受限，请稍后重试",
            }.get(r.status, "请检查服务及配置")
            raise ValueError(f"接口返回 HTTP {r.status}，{reason}")
        raw = r.read(3_000_001)
        if len(raw) > 3_000_000:
            raise ValueError("响应超过 3 MB，请缩小查询范围")
        return raw.decode("utf-8-sig") if plain else json.loads(raw.decode("utf-8-sig"))
    except (UnicodeError, json.JSONDecodeError, RecursionError):
        raise ValueError("接口未返回有效 JSON，请核对路径和格式") from None
    except (OSError, http.client.HTTPException):
        raise ValueError("连接失败，请检查网络、证书和服务状态，稍后再试") from None
    finally:
        conn.close()


def configure(kind, d):
    secret = text(d.get("secret"), "密钥", 1024, True)
    if secret and not re.fullmatch(r"[!-~]+", secret):
        raise ValueError("密钥只能包含可见的英文字符、数字和符号")
    if kind == "model":
        provider = text(d.get("provider"), "模型服务")
        if provider not in PRESETS:
            raise ValueError("未知服务")
        model = text(d.get("model"), "模型名", 120)
        url = PRESETS[provider][1] or endpoint(d.get("url"))
        if provider == "ollama":
            secret = ""
        elif not secret:
            raise ValueError("请填写模型 API Key")
        if provider == "custom" and not url.rstrip("/").endswith("/chat/completions"):
            url = url.rstrip("/") + "/chat/completions"
        config = dict(provider=provider, url=url, model=model)
    elif kind in ("feed", "futures"):
        auth = d.get("auth")
        if auth not in ["none", "bearer", "key"] or d.get("method") not in ["GET", "POST"]:
            raise ValueError("请核对鉴权与请求方式")
        if auth == "none":
            secret = ""
        elif not secret:
            raise ValueError("请填写行情接口密钥")
        name = text(d.get("name"), "市场来源", 50)
        if name in ("郑州万邦", "郑商所每日行情") or name.startswith("核录 · "):
            raise ValueError("请使用独立的来源名称")
        path = text(d.get("path"), "列表路径", 100, True)
        fields = text(d.get("fields"), "字段名", 260).split(",")
        fields = [v.strip() for v in fields]
        n = 8 if kind == "futures" else 9
        if len(fields) != n or len(set(fields)) != n or not all(re.fullmatch(r"[\w-]+", v) for v in fields):
            raise ValueError(f"请填写 {n} 个不同的字段名，以英文逗号分隔")
        config = dict(
            name=name,
            url=endpoint(d.get("url")),
            method=d["method"],
            auth=auth,
            path=path,
            fields=",".join(fields),
        )
    else:
        raise ValueError("连接类型无效")
    if secret and any(secret in str(v) for v in config.values()):
        raise ValueError("请把密钥仅填写在密钥框内")
    return dict(**config, secret=secret)


def public_config(c):
    return {k: v for k, v in c.items() if k != "secret"} if c else None


def complete(c, messages, testing=False):
    local = c["provider"] == "ollama"
    body = dict(model=c["model"], messages=messages, stream=False)
    headers = {}
    limit = 64 if testing else 1200
    if local:
        body["options"] = dict(num_predict=limit, temperature=0.2)
    else:
        headers["Authorization"] = "Bearer " + c["secret"]
        body.update(max_tokens=limit)
        if c["provider"] == "deepseek":
            body["thinking"] = {"type": "disabled"}
    r = fetch(c["url"], body, headers, timeout=65, local=local)
    try:
        msg = r["message"] if local else r["choices"][0]["message"]
        answer = msg["content"].strip()
        if not answer:
            raise KeyError
        return (answer.replace(c["secret"], "[密钥已隐藏]") if c["secret"] else answer)[:8000]
    except (IndexError, KeyError, TypeError, AttributeError):
        raise ValueError("未获取到回答，请核对模型名和接口协议") from None
