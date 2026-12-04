"""系统级接口：健康检查、元数据（下拉选项 / 品类默认值）。"""
from fastapi import APIRouter

from app.core.config import settings
from app.core.response import ok
from app.services.catalog import CATEGORY_DEFAULT_SHELF_LIFE, CATEGORY_STORAGE, INGREDIENTS

router = APIRouter(tags=["system"])


@router.get("/ping")
def ping():
    return ok({"pong": True, "app": settings.app_name, "engine": "mock-v0.3"})


@router.get("/meta")
def meta():
    categories = [
        {"name": c, "shelf_life_days": d, "storage": CATEGORY_STORAGE.get(c, "冷藏")}
        for c, d in CATEGORY_DEFAULT_SHELF_LIFE.items()
    ]
    ingredients = [
        {"name": i["name"], "category": i["category"], "part": i["part"], "unit": i["unit"], "price": i["price"]}
        for i in INGREDIENTS
    ]
    return ok(
        {
            "categories": categories,
            "ingredients": ingredients,
            "freshness_levels": ["新鲜", "半新鲜", "不新鲜"],
            "waste_reasons": ["变质", "买多吃不完", "过期忘记", "不愿吃"],
            "samples": [
                {"name": "猪五花肉", "url": "/samples/pork-belly.jpg", "part": "五花", "hint": "猪五花"},
                {"name": "番茄", "url": "/samples/tomato.jpg", "part": "", "hint": "番茄"},
                {"name": "小白菜", "url": "/samples/bok-choy.jpg", "part": "", "hint": "青菜"},
                {"name": "鸡胸肉", "url": "/samples/chicken-breast.jpg", "part": "胸肉", "hint": "鸡胸"},
            ],
        }
    )
