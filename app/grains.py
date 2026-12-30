"""可选择的经营品类、质检项和加工路线。字典本身不建立任何档案或库存。"""

from .common import text
from .chainspec import CATALOG
from .ledger import audit, rows

# 只描述记录维度。阈值、损耗、出率、报价均由经办人核对后输入。
PROFILES = {}


def group(family, names, checks, grades, use, hint):
    for name in names.split():
        PROFILES[name] = dict(
            name=name, family=family, checks=checks.split(), grades=grades.split(), use=use.split(), hint=hint
        )


group(
    "油料",
    "花生米 花生果",
    "水分% 杂质% 含油率% 霉变粒% 百果重g",
    "混米 大粒 中粒 小粒 油料米 碎米",
    "食品厂 油厂 脱壳 分选",
    "按筛号、完整粒和用途分批。脱壳或分筛时记录壳、碎粒和实际损耗。",
)
group(
    "油料",
    "芝麻 白芝麻 黑芝麻 黄芝麻",
    "水分% 杂质% 纯度% 含油率% 异色粒%",
    "毛芝麻 水洗 色选 脱皮 油用",
    "香油坊 糕点厂 炒货厂 色选",
    "清选前后分别称重。脱皮、炒制和压榨分步登记，油与饼分别核价。",
)
group(
    "油料",
    "油菜籽 葵花籽 棉籽 亚麻籽 苏子 油茶籽 红花籽",
    "水分% 杂质% 含油率% 破损率%",
    "毛籽 净籽 油用 食用",
    "油厂 食品厂 脱壳",
    "按含油率及含杂量分仓。压榨时分列清油、油饼及损耗，核对出油率。",
)
group(
    "豆类",
    "黄豆 大豆 进口大豆 黑豆 青豆",
    "水分% 杂质% 蛋白质% 含油率% 破损率%",
    "毛豆粮 净粮 大粒 小粒 碎豆",
    "豆制品厂 油厂 种用 饲料厂",
    "区分食用和压榨用途。按蛋白质、完整粒与粒径分档，压榨时按油、粕货值分摊成本。",
)
group(
    "豆类",
    "绿豆 红小豆 赤小豆 芸豆 豇豆 蚕豆 豌豆 鹰嘴豆 扁豆 眉豆 饭豆 花豆",
    "水分% 杂质% 百粒重g 虫蚀粒% 破碎率%",
    "毛粮 色选 大粒 中粒 小粒 碎粒",
    "杂粮店 制粉厂 食品厂 零售",
    "按颜色和粒径分选。记录虫蚀与破碎，筛下物有销售价值时另列产出。",
)
group(
    "谷物",
    "小麦 强筋小麦 软质小麦 大麦 青稞 燕麦",
    "水分% 杂质% 容重g/L 湿面筋% 不完善粒%",
    "毛粮 净粮 制粉级 饲用级",
    "面粉厂 麦片厂 饲料厂",
    "按容重与加工用途分批。制粉时分别登记面粉、麸皮及损耗，核对面粉出率。",
)
group(
    "谷物",
    "玉米 黄玉米 糯玉米 高粱",
    "水分% 杂质% 容重g/L 破碎率% 霉变粒%",
    "湿粮 干粮 净粮 破碎粒",
    "烘干 饲料厂 淀粉厂 酿造厂",
    "湿粮与干粮分批跟踪。烘干水分损失计入加工损耗，燃料及电费归集到产出批次。",
)
group(
    "稻米",
    "稻谷 粳稻 早籼稻 晚籼稻 糯稻",
    "水分% 杂质% 出糙率% 整精米率% 黄粒米%",
    "原粮 净稻 待碾",
    "米厂 烘干 仓储",
    "碾米分别称量整米、碎米、米糠和稻壳，区分副产品与实际损耗。",
)
group(
    "稻米",
    "大米 粳米 籼米 糯米 黑米 红米 糙米 碎米 香米 胚芽米",
    "水分% 杂质% 碎米率% 垩白粒% 黄粒米%",
    "散装 精选 袋装 分装",
    "商超 餐饮 粮油店 零售",
    "按品种、加工批号及碎米率分仓。袋装销售依据实际净含量转换重量。",
)
group(
    "杂粮",
    "小米 谷子 荞麦 苦荞 薏米 藜麦 黍米 玉米糁 莲子 芡实 燕麦片",
    "水分% 杂质% 完整粒% 破损率%",
    "毛粮 脱壳 色选 精选",
    "杂粮店 分装 餐饮 食品厂",
    "记录脱壳、抛光和分装各环节的实产量，残次品和报损单独处理。",
)
group(
    "食用油",
    "花生油 芝麻油 豆油 大豆油 菜籽油 玉米油 葵花籽油 棕榈油 茶籽油 亚麻籽油 调和油 橄榄油",
    "水分% 杂质% 酸价mgKOH/g 过氧化值g/100g",
    "毛油 成品油 散装 桶装 瓶装",
    "灌装 餐饮 商超 零售",
    "记录油品工艺、批号和保质期。按实测净重或标签净质量入账，升数不可直接换算为斤。",
)
group(
    "加工品",
    "面粉 小麦粉 玉米粉 玉米淀粉 红薯淀粉 糯米粉 荞麦粉 豆粉 米粉 白砂糖 红糖 冰糖",
    "水分% 灰分% 包装净重kg",
    "散装 袋装 分装",
    "烘焙 餐饮 商超 零售",
    "记录原包装批号、净重和保质期。拆包分装时登记包装费和实际短重。",
)
group(
    "副产品",
    "豆粕 菜籽粕 花生粕 棉粕 芝麻饼 花生饼 豆饼 菜籽饼 米糠 麸皮 稻壳 豆皮 花生壳",
    "水分% 杂质% 粗蛋白% 残油率% 粗纤维%",
    "散装 袋装 粉状 颗粒",
    "饲料厂 养殖场 再加工",
    "记录来源批号和含水量。确认副产品分摊成本后，独立跟踪其出库和退货。",
)

group(
    "水果",
    "苹果 梨 葡萄 橙子 橘子 香蕉 猕猴桃",
    "单果重g 果径mm 可溶性固形物% 伤果率% 腐损率%",
    "一级 二级 加工果",
    "鲜销 批发 果汁厂 冷库",
    "核对采收日、成熟度、周转筐扣重与冷链损耗。",
)
group(
    "蔬菜",
    "西红柿 黄瓜 土豆 洋葱",
    "单体重g 直径mm 长度cm 机械伤% 腐损率%",
    "精品 统货 次级 加工级",
    "批发 商超 餐饮 加工厂",
    "核实茬口、采收时间、去泥与筐皮。按实际等级计价。",
)
PROFILES["花生米"]["checks"] += ["酸价mgKOH/g", "7mm筛上%", "5.5mm筛下%"]
PROFILES["绿豆"]["checks"].append("发芽率%")
PROFILES["苹果"]["checks"].append("硬度kgf/cm²")
PROFILES["黄豆"]["checks"].append("异色粒%")
PROFILES["高粱"]["checks"] += ["淀粉%", "单宁%"]
PROFILES["玉米淀粉"]["checks"].append("白度%")
PROFILES["白砂糖"]["checks"] += ["色值IU", "蔗糖分%"]
PROFILES["棕榈油"]["checks"].append("熔点℃")
PROFILES["强筋小麦"]["checks"].append("稳定时间min")
PROFILES["豆粕"]["checks"].append("尿素酶活性U/g")
PROFILES["菜籽粕"]["checks"].append("硫苷μmol/g")

# 品种代码是核对工具，不表示店内货物满足交割标准。
SYMBOLS = {
    "AP": ("郑商所", "鲜苹果", "苹果"),
    "LR": ("郑商所", "晚籼稻", "晚籼稻"),
    "PK": ("郑商所", "花生仁", "花生米"),
    "SO": ("郑商所", "葵花籽油", "葵花籽油"),
    "OI": ("郑商所", "菜籽油", "菜籽油"),
    "RS": ("郑商所", "油菜籽", "油菜籽"),
    "RM": ("郑商所", "菜籽粕", "菜籽粕"),
    "SR": ("郑商所", "白糖", "白砂糖"),
    "PM": ("郑商所", "普麦", "小麦"),
    "WH": ("郑商所", "强麦", "强筋小麦"),
    "JR": ("郑商所", "粳稻", "粳稻"),
    "RI": ("郑商所", "早籼稻", "早籼稻"),
    "A": ("大商所", "黄大豆1号", "黄豆 大豆"),
    "B": ("大商所", "黄大豆2号", "进口大豆"),
    "C": ("大商所", "玉米", "玉米 黄玉米"),
    "CS": ("大商所", "玉米淀粉", "玉米淀粉"),
    "Y": ("大商所", "豆油", "豆油 大豆油"),
    "P": ("大商所", "棕榈油", "棕榈油"),
    "M": ("大商所", "豆粕", "豆粕"),
    "RR": ("大商所", "粳米", "粳米"),
}
for code, (_, _, names) in SYMBOLS.items():
    for name in names.split():
        PROFILES[name]["direct"] = code

SHARED = "全店公共费用"
LEGACY = "花生米"


# 保留旧名称以便已有批次继续流转。工序产物只在加工和存量业务中列出。
SECONDARY = set("豆皮 芝麻油 芝麻饼 花生饼 花生壳 米糠 稻壳 麸皮 玉米粉 玉米糁".split())


def profiles(db):
    historical = {
        r[0]
        for r in db.execute(
            "SELECT commodity FROM grain_slices UNION SELECT commodity FROM spot_prices UNION SELECT commodity FROM nut_lots"
        )
    }
    visible = set(CATALOG) | (historical & PROFILES.keys())
    result = {name: dict(PROFILES[name], listed=name in CATALOG) for name in visible}
    for r in rows(db, "SELECT name,template FROM grain_custom ORDER BY id"):
        if r["name"] not in result:
            result[r["name"]] = dict(
                PROFILES[r["template"]], direct=None, name=r["name"], template=r["template"], listed=False
            )
    return result


def item(db, value, shared=False, output=False):
    v = text(value, "经营品类", 32)
    if v in CATALOG or (shared and v == SHARED) or (output and v in SECONDARY) or v in profiles(db):
        return v
    raise ValueError("请选择有期货或有规模交易记录的品类")


def add(db, uid, d):
    name = text(d.get("name"), "品类名", 32)
    if (
        name in PROFILES
        or name in profiles(db)
        or name in [SHARED, "全部品类", "全部", "__proto__", "constructor", "prototype"]
        or any(c in name for c in "/?#<>")
    ):
        raise ValueError("品类名重复或包含保留字符")
    template = text(d.get("template"), "参照品类", 32)
    if template not in CATALOG:
        raise ValueError("请选择基础模板")
    db.execute("INSERT INTO grain_custom(name,template) VALUES(?,?)", (name, template))
    audit(db, uid, "新增经营品类", name)


def quality(db, commodity, d):
    data = d.get("quality", {})
    if not isinstance(data, dict):
        raise ValueError("请核对质检记录")
    from .common import number

    checks = profiles(db)[commodity]["checks"]
    out = {}
    for label, v in data.items():
        if label not in checks:
            raise ValueError("质检项与品类不匹配")
        if v not in (None, ""):
            out[label] = str(number(v, label, 4, 0, 100 if label.endswith("%") else 1000000))
    return out
