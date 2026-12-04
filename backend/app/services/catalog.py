"""食材知识库（Mock 阶段的事实来源，后续可平滑迁到数据库）。

每条记录同时供三处使用：
1. ml_service 生成占位推理结果（接口结构与真实模型一致）
2. 库存页按类别自动带出默认保质期
3. 检测结果页给出储存 / 风险 / 做法建议
"""

CATEGORY_DEFAULT_SHELF_LIFE = {
    "肉类": 2,
    "水产": 2,
    "蛋类": 14,
    "叶菜": 2,
    "根茎": 7,
    "茄果": 5,
    "菌菇": 3,
    "水果": 5,
    "豆制品": 2,
    "乳制品": 7,
    "主食": 7,
    "其他": 3,
}

CATEGORY_STORAGE = {
    "肉类": "冷藏",
    "水产": "冷藏",
    "蛋类": "冷藏",
    "叶菜": "冷藏",
    "根茎": "常温",
    "茄果": "常温",
    "菌菇": "冷藏",
    "水果": "冷藏",
    "豆制品": "冷藏",
    "乳制品": "冷藏",
    "主食": "常温",
    "其他": "常温",
}

# 价格仅作“防坑参考”，单位：元 / 500g，标品按份估算
INGREDIENTS: list[dict] = [
    {
        "aliases": ["猪五花", "五花肉", "三层肉"],
        "name": "猪五花肉", "category": "肉类", "part": "五花",
        "unit": "份", "price": 16,
        "cooking": "适合红烧、回锅、烤制",
        "storage": "冷藏保存，建议2天内食用；冷冻可存3周",
        "risk": "表面轻微血水属正常现象，发黏或酸味则不建议食用",
        "alt_parts": ["五花", "里脊", "前腿", "后腿"],
    },
    {
        "aliases": ["猪里脊", "里脊", "瘦肉"],
        "name": "猪里脊", "category": "肉类", "part": "里脊",
        "unit": "份", "price": 14,
        "cooking": "适合炒肉片、糖醋、滑炒",
        "storage": "冷藏保存，建议2天内食用",
        "risk": "颜色发暗、渗水明显时优先处理",
        "alt_parts": ["里脊", "前腿", "后腿"],
    },
    {
        "aliases": ["鸡胸", "鸡胸肉", "鸡脯肉"],
        "name": "鸡胸肉", "category": "肉类", "part": "胸肉",
        "unit": "块", "price": 9,
        "cooking": "适合低温煎、水煮后撕丝、咖喱",
        "storage": "冷藏2天，冷冻可存1个月",
        "risk": "反复解冻会明显影响口感与安全",
        "alt_parts": ["胸肉", "腿肉", "翅中"],
    },
    {
        "aliases": ["鸡蛋", "蛋"],
        "name": "鸡蛋", "category": "蛋类", "part": "",
        "unit": "枚", "price": 0.8,
        "cooking": "适合炒、蒸、水波蛋",
        "storage": "冷藏保存，尖头朝下，可存2周",
        "risk": "散黄、异味说明已不新鲜",
        "alt_parts": [],
    },
    {
        "aliases": ["番茄", "西红柿", "tomato"],
        "name": "番茄", "category": "茄果", "part": "",
        "unit": "个", "price": 2,
        "cooking": "适合炒蛋、煮汤、烤制",
        "storage": "常温阴凉处，避免暴晒；熟透后可冷藏",
        "risk": "软塌、表皮破损后易霉变，需尽快处理",
        "alt_parts": [],
    },
    {
        "aliases": ["小白菜", "青菜", "上海青", "bok choy"],
        "name": "小白菜", "category": "叶菜", "part": "",
        "unit": "把", "price": 1.5,
        "cooking": "适合快炒、汆汤",
        "storage": "厨房纸包裹后冷藏，建议2天内吃完",
        "risk": "叶缘发黄脱水是老化的信号",
        "alt_parts": [],
    },
    {
        "aliases": ["菠菜", "spinach"],
        "name": "菠菜", "category": "叶菜", "part": "",
        "unit": "把", "price": 2,
        "cooking": "适合汆水凉拌、煮汤",
        "storage": "冷藏保存，建议2天内食用",
        "risk": "根部发黑、叶片黏滑请丢弃",
        "alt_parts": [],
    },
    {
        "aliases": ["牛肉", "牛里脊", "牛腩"],
        "name": "牛里脊", "category": "肉类", "part": "里脊",
        "unit": "份", "price": 28,
        "cooking": "适合快炒、煎牛排、炖",
        "storage": "冷藏2天，冷冻可分装保存",
        "risk": "表面褐变但无异味多属氧化，可切去表层",
        "alt_parts": ["里脊", "牛腩"],
    },
    {
        "aliases": ["鲈鱼", "鱼", "海鱼"],
        "name": "鲈鱼", "category": "水产", "part": "",
        "unit": "条", "price": 18,
        "cooking": "适合清蒸、煮汤",
        "storage": "去内脏后冷藏1天，冷冻可存1周",
        "risk": "鱼眼浑浊、腮色发暗说明新鲜度下降",
        "alt_parts": [],
    },
    {
        "aliases": ["土豆", "马铃薯", "potato"],
        "name": "土豆", "category": "根茎", "part": "",
        "unit": "个", "price": 1.5,
        "cooking": "适合炖、炒丝、烤",
        "storage": "常温避光，避免与洋葱同放",
        "risk": "发芽、青皮部位含龙葵碱，需削净或丢弃",
        "alt_parts": [],
    },
    {
        "aliases": ["胡萝卜", "carrot"],
        "name": "胡萝卜", "category": "根茎", "part": "",
        "unit": "根", "price": 1,
        "cooking": "适合炒、炖、生食",
        "storage": "冷藏可存1周，去叶后更耐放",
        "risk": "发软、长毛后不建议食用",
        "alt_parts": [],
    },
    {
        "aliases": ["香菇", "菌菇", "mushroom"],
        "name": "香菇", "category": "菌菇", "part": "",
        "unit": "份", "price": 4,
        "cooking": "适合炒、炖、蒸",
        "storage": "纸袋装冷藏，2-3天内食用",
        "risk": "表面黏滑、有酸味即变质",
        "alt_parts": [],
    },
    {
        "aliases": ["豆腐", "北豆腐", "tofu"],
        "name": "豆腐", "category": "豆制品", "part": "",
        "unit": "盒", "price": 2.5,
        "cooking": "适合煎、炖、凉拌",
        "storage": "冷藏保存，开封后当天吃完",
        "risk": "发酸、出水浑浊即不可食用",
        "alt_parts": [],
    },
    {
        "aliases": ["黄瓜", "青瓜", "cucumber"],
        "name": "黄瓜", "category": "茄果", "part": "",
        "unit": "根", "price": 1.5,
        "cooking": "适合拍黄瓜、快炒",
        "storage": "冷藏保存，避免与番茄同放",
        "risk": "表皮发黏、软塌请丢弃",
        "alt_parts": [],
    },
    {
        "aliases": ["西兰花", "broccoli"],
        "name": "西兰花", "category": "叶菜", "part": "",
        "unit": "颗", "price": 5,
        "cooking": "适合白灼、蒜蓉炒",
        "storage": "冷藏保存，建议3天内食用",
        "risk": "花球发黄、出现黑点是老化信号",
        "alt_parts": [],
    },
    {
        "aliases": ["苹果", "apple"],
        "name": "苹果", "category": "水果", "part": "",
        "unit": "个", "price": 3,
        "cooking": "适合生食、烤",
        "storage": "常温或冷藏均可，冷藏更脆",
        "risk": "局部软烂会迅速扩散，宜切去并尽快食用",
        "alt_parts": [],
    },
    {
        "aliases": ["香蕉", "banana"],
        "name": "香蕉", "category": "水果", "part": "",
        "unit": "根", "price": 1.5,
        "cooking": "适合生食、奶昔",
        "storage": "常温悬挂，避免挤压",
        "risk": "表皮黑斑不影响内部；果肉发酸则不可食",
        "alt_parts": [],
    },
    {
        "aliases": ["洋葱", "onion"],
        "name": "洋葱", "category": "根茎", "part": "",
        "unit": "个", "price": 1.5,
        "cooking": "适合炒、炖、凉拌",
        "storage": "常温干燥通风可存2周",
        "risk": "发软、有异味说明已腐坏",
        "alt_parts": [],
    },
    {
        "aliases": ["虾", "基围虾", "白虾"],
        "name": "基围虾", "category": "水产", "part": "",
        "unit": "份", "price": 22,
        "cooking": "适合白灼、蒜蓉蒸",
        "storage": "冷藏当天食用，冷冻可存2周",
        "risk": "虾头变黑、肉质发绵说明不新鲜",
        "alt_parts": [],
    },
    {
        "aliases": ["牛奶", "鲜奶", "milk"],
        "name": "鲜牛奶", "category": "乳制品", "part": "",
        "unit": "盒", "price": 4,
        "cooking": "直接饮用、做奶昔",
        "storage": "冷藏保存，开封后3天内喝完",
        "risk": "胀袋、分层、酸味即变质",
        "alt_parts": [],
    },
]

FRESHNESS_LEVELS = ["新鲜", "半新鲜", "不新鲜"]
FRESHNESS_TIPS = {
    "新鲜": ("冷藏保存，建议{day}天内食用", "外观与气味正常，可按计划安排烹饪"),
    "半新鲜": ("建议当天处理，或焯水后冷藏延长1天", "轻微风味下降，充分加热后再食用"),
    "不新鲜": ("不建议继续存放，请尽快处理", "存在变质风险，不建议食用"),
}


def lookup(name: str) -> dict | None:
    if not name:
        return None
    key = name.strip().lower()
    for item in INGREDIENTS:
        if key == item["name"].lower() or key in [a.lower() for a in item["aliases"]]:
            return item
    return None
