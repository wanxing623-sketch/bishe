"""模型推理服务（唯一允许出现 AI 推理代码的地方）。

阶段一：返回确定性假数据，保证前端链路可跑通。
阶段四：此处改为加载 ml/exported_models/ 下的权重做真实推理，
        函数签名与返回结构保持不变，页面无需改动。
"""

from __future__ import annotations

import hashlib
import random
from pathlib import Path
from typing import Any

FRESHNESS_LEVELS = ("新鲜", "半新鲜", "不新鲜")

# 骨架期的演示样本；真实模型接入后删除
_DEMO_SAMPLES: list[dict[str, Any]] = [
    {
        "ingredient": "猪五花肉", "category": "肉类", "part": "五花",
        "freshness_level": "新鲜", "freshness_score": 3, "confidence": 0.92,
        "defects": [],
        "storage_advice": "冷藏 0-4℃ 保存，建议 2 天内食用；如需更久请分装冷冻。",
        "risk_tips": "表面轻微血水属正常现象，若发黏或有酸味则不建议食用。",
        "cooking_advice": "适合红烧、回锅；切 3cm 见方块，冷水下锅焯去浮沫。",
    },
    {
        "ingredient": "鸡胸肉", "category": "肉类", "part": "胸肉",
        "freshness_level": "半新鲜", "freshness_score": 2, "confidence": 0.81,
        "defects": ["表面轻微失水"],
        "storage_advice": "冷藏保存，建议 1 天内烹饪；不建议再冷冻。",
        "risk_tips": "颜色略暗但无异味时可食用，务必彻底加热至中心全熟。",
        "cooking_advice": "适合煎、炒；逆纹切 1cm 厚片，用少量淀粉抓匀更嫩。",
    },
    {
        "ingredient": "上海青", "category": "蔬菜", "part": "叶菜",
        "freshness_level": "半新鲜", "freshness_score": 2, "confidence": 0.76,
        "defects": ["叶缘轻微发黄"],
        "storage_advice": "用厨房纸包裹后冷藏，建议 2 天内食用。",
        "risk_tips": "发黄叶片可摘除，出现黏滑或异味则不要再吃。",
        "cooking_advice": "适合清炒、汆汤；整棵对半切，旺火快炒 1 分钟。",
    },
]


def predict(image_path: str | Path, *, seed: str | None = None) -> dict[str, Any]:
    """食材识别 + 鲜度分级 + 缺陷分类。

    Args:
        image_path: 已落盘的图片路径（backend/uploads/...）。
        seed: 可选种子，同一张图返回稳定结果，便于联调与测试。

    Returns:
        与前端约定的固定结构（见 docs/API.md）。
    """
    key = seed or str(image_path)
    digest = hashlib.md5(key.encode("utf-8")).hexdigest()
    rng = random.Random(int(digest[:8], 16))

    sample = dict(rng.choice(_DEMO_SAMPLES))
    # 置信度做小幅扰动，验证前端低置信度兜底逻辑
    if rng.random() < 0.15:
        sample["confidence"] = round(rng.uniform(0.42, 0.58), 2)
    return sample


def is_low_confidence(result: dict[str, Any], threshold: float = 0.6) -> bool:
    return float(result.get("confidence", 0)) < threshold


def model_status() -> dict[str, Any]:
    """供 /api/ping 或运维页查看模型是否已接入。"""
    weights = list(Path(__file__).resolve().parents[3].joinpath("ml/exported_models").glob("*.onnx"))
    weights += list(Path(__file__).resolve().parents[3].joinpath("ml/exported_models").glob("*.pt"))
    return {"mode": "mock" if not weights else "torch", "weights": [w.name for w in weights]}
