"""所有自动化业务仅写入 unittest 创建的临时目录。"""

from contextlib import closing
from secrets import token_urlsafe
from uuid import uuid4
from unittest.mock import patch
from app import create_app, nuts
from app.common import today
from app.services import maintain, quote_add, manage_user
from app.ledger import connect, post, transaction

PASSWORDS = {role: token_urlsafe(24) for role in ("admin", "viewer", "staff")}


def product(db, name="西红柿"):
    maintain(db, 1, "products", dict(name=name, origin="云南", spec="普通", category="蔬菜"))


def temporary_app(path):
    assert not path.exists()
    with patch.dict("os.environ", HEHENG_PASSWORD=PASSWORDS["admin"], HEHENG_DOMAIN=""):
        app = create_app(dict(TESTING=True, DATABASE=path, MODEL=""))
    with closing(connect(path)) as db, transaction(db):
        for role in ("viewer", "staff"):
            manage_user(db, 1, dict(username=role, display=role, role=role, password=PASSWORDS[role]))
        for i, name in enumerate(("西红柿", "土豆"), 1):
            product(db, name)
            quote_add(
                db,
                1,
                dict(
                    name=name,
                    product=i,
                    origin="云南",
                    spec="普通",
                    day=today(),
                    source="接口校验",
                    url="https://example.org",
                    basis="毛重",
                    unit="公斤",
                    low=1,
                    avg=2,
                    high=3,
                ),
            )
        maintain(db, 1, "parties", dict(kind="supplier", name="甲"))
        post(
            db,
            dict(
                day=today(), kind="purchase", party=1, product=1, qty=100, price="1.9", token=uuid4().hex
            ),
            1,
        )
        nuts.post_nut(
            db,
            1,
            dict(
                kind="buy",
                day=today(),
                token=uuid4().hex,
                newPerson=dict(name="王师傅", role="卖粮户", phone="138****"),
                plate="豫Q",
                gross=110,
                tare=10,
                bags=0,
                per=0,
                weightUnit="斤",
                grade="原料",
                price="4.1",
                extra=[dict(name="说明", value="内部")],
            ),
        )
    return app
