"""作物图文、可查出处和商品到原料路线的映射。"""

from .chainspec import CATALOG
from .lessons import LESSONS
from .photo_credits import PHOTOS

FAO = ("FAO · 作物生育期参考表 6", "https://www.fao.org/4/s2022e/s2022e07.htm")
PURDUE = "https://www.hort.purdue.edu/newcrop/afcm/"
UC = "https://postharvest.ucdavis.edu/produce-facts-sheets"
UMN = "https://extension.umn.edu/"
REFS = {
    "peanut": [
        (
            "FAO EcoCrop · 花生栽培类型和生育期",
            "https://ecocrop.apps.fao.org/ecocrop/srv/en/cropView?id=2199",
        ),
        ("FAO · 花生下针与结荚", "https://www.fao.org/family-farming/detail/en/c/1710939/"),
    ],
    "canola": [
        (
            "加拿大油菜理事会 · 油菜生育分期",
            "https://www.canolacouncil.org/canola-encyclopedia/growth-stages/",
        )
    ],
    "soy": [
        ("明尼苏达大学 · 大豆生育分期", UMN + "agriculture/crop-production/soybean/soybean-growth-stages")
    ],
    "corn": [
        ("明尼苏达大学 · 玉米生长发育", UMN + "agriculture/crop-production/corn/growth-and-development"),
        ("普渡大学 · 水分与折重", "https://www.agry.purdue.edu/EXT/corn/news/timeless/WaterShrink.html"),
    ],
    "wheat": [("FAO · 小麦生长和生理", "https://www.fao.org/4/Y4011E/y4011e06.htm")],
    "rice": [
        ("国际水稻研究所 · 稻作全程图解", "https://education.irri.org/wp-content/uploads/2022/10/RKB-v2.pdf")
    ],
    "palm": [("FAO · 油棕育苗、种植与收获", "https://www.fao.org/4/t0309e/T0309E00.htm")],
    "apple-fuji": [
        (
            "明尼苏达大学 · 苹果树的周年管理",
            UMN + "garden-and-home/yard-and-garden/gardening-in-minnesota/growing-apples",
        ),
        ("加州大学戴维斯分校 · 富士苹果采后品质", UC + "/apple-fuji"),
    ],
    "asian-pear": [("加州大学戴维斯分校 · 亚洲梨采后品质", UC + "/asian-pear")],
    "grape": [
        (
            "明尼苏达大学 · 葡萄生长与结果",
            UMN + "garden-and-home/yard-and-garden/gardening-in-minnesota/growing-grapes-in-the-home-garden",
        )
    ],
    "fao": [("FAO · 各生育期对缺水的敏感度", "https://www.fao.org/4/t7202e/t7202e05.htm")],
}


CN_GUIDES = {
    "peanut": (
        "辽宁省农业农村厅 · 花生中后期观察与适收特征",
        "https://nync.ln.gov.cn/nync/index/zwgk/zszdgkwj/2023081116591949167/index.shtml",
    ),
    "rice": ("农业农村部 · 水稻机收减损", "https://njhs.moa.gov.cn/qcjxhtjxd/202206/t20220601_6401272.htm"),
    "wheat": ("农业农村部 · 小麦机收减损", "https://njhs.moa.gov.cn/qcjxhtjxd/202206/t20220601_6401271.htm"),
    "corn": (
        "农业农村部 · 大豆玉米复合种植技术图",
        "https://www.moa.gov.cn/gk/nszd_1/2022/202201/P020220126618153172603.pdf",
    ),
    "soy": (
        "农业农村部 · 大豆玉米分带收获",
        "https://njhs.moa.gov.cn/qcjxhtjxd/202303/t20230322_6423680.htm",
    ),
    "canola": (
        "农业农村部公报 · 油菜机械化收获减损",
        "https://www.moa.gov.cn/nybgb/2022/202205/202206/P020220616319546469813.pdf#page=62",
    ),
}


def references(crop, key, period):
    refs = [CN_GUIDES[key]] if key in CN_GUIDES else []
    refs.extend(REFS.get(key, []))
    if key in "sesame sunflower flax drypea mungbean fieldbean sorghum buckwheat sugarbeet".split():
        refs.append((f"普渡大学 · {crop}栽培手册", PURDUE + key + ".html"))
    if key in "grape orange mandarin banana kiwifruit".split():
        refs.append((f"加州大学戴维斯分校 · 水果采后手册（{key.title()}）", UC))
    if key in "tomato cucumber potato onion".split():
        refs.append((f"加州大学戴维斯分校 · 蔬菜采后手册（{key.title()}）", UC + "/vegetables"))
    if "FAO" in period:
        refs.append(FAO)
    return refs


def routes(name):
    crop = CATALOG[name]["crop"]
    if crop == "甘蔗或甜菜":
        return ["甘蔗", "甜菜"]
    if crop == "柑橘":
        return [name]
    return [crop]


GUIDES = {}
for article in LESSONS.strip().split("\n\n"):
    head, *lines = article.splitlines()
    crop, question, period, key = head.split("|")
    steps = [dict(name=n, cue=c, record=r) for n, c, r in (line.split("|") for line in lines)]
    GUIDES[crop] = dict(
        crop=crop, question=question, period=period, steps=steps, photos=PHOTOS[crop], products=[]
    )
    GUIDES[crop]["refs"] = references(crop, key, period)

PRODUCTS = {}
for name, spec in CATALOG.items():
    PRODUCTS[name] = dict(routes=routes(name), process=spec["process"], inputs=spec["inputs"])
    for crop in routes(name):
        GUIDES[crop]["products"].append(name)


def stage_names(name):
    return {crop: [step["name"] for step in GUIDES[crop]["steps"]] for crop in routes(name)}
