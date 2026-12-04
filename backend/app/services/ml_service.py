"""AI 推理服务 —— 整个后端唯一允许出现“模型推理”的文件。

当前为 M2a 阶段的占位实现（Mock）：不加载任何权重，按图片内容 + 可选的 hint
生成稳定的假结果。函数签名与返回结构已按真实模型定稿，M2b/M3 训练完成后，
只需要替换本文件内部的 `_infer`，路由、Schema、前端一行都不用动。

真实模型接入示例（保留接口不变）：
    import torch
    model = torch.load("ml/exported_models/freshness_effnet_b0.pt", map_location="cpu")
    ...
    def _infer(image_bytes: bytes) -> dict:
        logits = model(preprocess(image_bytes))
        ...
"""
from __future__ import annotations

import hashlib
import json
import random

from app.services.catalog import CATEGORY_DEFAULT_SHELF_LIFE, FRESHNESS_TIPS, INGREDIENTS, lookup

ENGINE_NAME = "mock-v0.3"
DISTINCTIVE_PHRASES = {
    "新鲜": ["断面有光泽，脂肪层整齐", "叶面挺立，切口湿润", "颜色均匀，无明显异味"],
    "半新鲜": ["边缘轻微氧化", "局部轻微失水", "色泽略暗但仍可加热后食用"],
    "不新鲜": ["表面发暗且失去弹性", "有明显渗出液", "气味异常，不建议食用"],
}


def predict(image_bytes: bytes, hint: str | None = None) -> dict:
    """输入图片字节流，输出结构化评估结果。"""
    return _infer(image_bytes, hint)


def _infer(image_bytes: bytes, hint: str | None) -> dict:
    rng = random.Random(hashlib.sha256(image_bytes[:65536]).hexdigest())

    item = lookup(hint) if hint else None
    if item is None:
        # 真实模型中此处为分类头 argmax；Mock 阶段按内容哈希稳定取样
        item = rng.choice(INGREDIENTS)

    # 新鲜度：约 62% 新鲜 / 28% 半新鲜 / 10% 不新鲜，保证演示时三级都能看到
    roll = rng.random()
    if roll < 0.62:
        level, score = "新鲜", rng.randint(78, 96)
    elif roll < 0.90:
        level, score = "半新鲜", rng.randint(52, 74)
    else:
        level, score = "不新鲜", rng.randint(18, 45)

    confidence = round(rng.uniform(0.71, 0.96), 2)
    defects = _defects_for(level, item, rng)
    shelf_days = max(1, CATEGORY_DEFAULT_SHELF_LIFE.get(item["category"], 3) - (0 if level == "新鲜" else 1))
    storage_tpl, risk_tpl = FRESHNESS_TIPS[level]
    storage = storage_tpl.format(day=shelf_days)

    return {
        "ingredient": item["name"],
        "category": item["category"],
        "part": item["part"],
        "freshness_level": level,
        "freshness_score": score,
        "confidence": confidence,
        "defects": defects,
        "storage_advice": storage,
        "risk_tips": risk_tpl if level != "新鲜" else item["risk"],
        "cooking_advice": item["cooking"],
        "detail": rng.choice(DISTINCTIVE_PHRASES[level]),
        "shelf_life_days": shelf_days,
        "storage": _storage_of(item["category"]),
        "price_ref": item["price"],
        "engine": ENGINE_NAME,
        "is_mock": True,
    }


def _storage_of(category: str) -> str:
    from app.services.catalog import CATEGORY_STORAGE

    return CATEGORY_STORAGE.get(category, "冷藏")


def _defects_for(level: str, item: dict, rng: random.Random) -> list[dict]:
    pool = {
        "新鲜": ["轻微包装褶皱", "表面少量血水", "个别叶片边缘轻微擦伤"],
        "半新鲜": ["边缘氧化变色", "局部失水发皱", "叶缘发黄", "轻微软塌"],
        "不新鲜": ["表面黏滑", "明显渗液", "大面积变色", "胀袋"],
    }[level]
    if level == "新鲜":
        n = 0 if rng.random() < 0.5 else 1
    elif level == "半新鲜":
        n = rng.randint(1, 2)
    else:
        n = rng.randint(2, 3)
    picked = rng.sample(pool, k=min(n, len(pool)))
    return [{"label": p, "severity": {"新鲜": "低", "半新鲜": "中", "不新鲜": "高"}[level]} for p in picked]


def defects_to_json(defects: list[dict]) -> str:
    return json.dumps(defects, ensure_ascii=False)
