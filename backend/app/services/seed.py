"""首次启动的演示数据：让评审/答辩打开就有东西看。"""
from __future__ import annotations

import random
from datetime import date, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password
from app.models.inventory import InventoryItem, MealRecord, WasteRecord
from app.models.profile import DetectionRecord, HealthProfile
from app.models.user import User


def ensure_profile(db: Session, user_id: int) -> HealthProfile:
    profile = db.scalar(select(HealthProfile).where(HealthProfile.user_id == user_id))
    if profile is None:
        profile = HealthProfile(user_id=user_id)
        db.add(profile)
        db.commit()
        db.refresh(profile)
    return profile


def seed_demo(db: Session) -> None:
    if not settings.seed_demo:
        return
    if db.scalar(select(func.count(User.id))) > 0:
        return

    user = User(
        username=settings.demo_username,
        password_hash=hash_password(settings.demo_password),
        nickname="阿岚",
        avatar_seed="5",
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    db.add(
        HealthProfile(
            user_id=user.id,
            age=24,
            gender="female",
            height_cm=165,
            weight_kg=56,
            goal="lose",
            activity="light",
            allergies="花生",
            dislikes="香菜",
            taste="家常清淡",
            cook_days=4,
            budget_note="每周 150 元",
            onboarded=True,
        )
    )

    today = date.today()
    inventory = [
        # name, category, part, qty, unit, 买了几天, 保质期, 存放, 来源, 图片, 检测鲜度
        ("猪五花肉", "肉类", "五花", 1, "份", 2, 2, "冷藏", "detect", "/samples/pork-belly.jpg", "半新鲜"),
        ("小白菜", "叶菜", "", 2, "把", 1, 2, "冷藏", "detect", "/samples/bok-choy.jpg", "新鲜"),
        ("番茄", "茄果", "", 4, "个", 2, 5, "常温", "detect", "/samples/tomato.jpg", "新鲜"),
        ("鸡蛋", "蛋类", "", 8, "枚", 4, 14, "冷藏", "manual", "", "新鲜"),
        ("土豆", "根茎", "", 3, "个", 2, 7, "常温", "manual", "", ""),
        ("香菇", "菌菇", "", 1, "份", 1, 3, "冷藏", "manual", "", ""),
        ("鲜牛奶", "乳制品", "", 1, "盒", 6, 4, "冷藏", "manual", "", ""),
        ("鲈鱼", "水产", "", 1, "条", 1, 2, "冷藏", "detect", "", "半新鲜"),
        ("胡萝卜", "根茎", "", 2, "根", 3, 10, "冷藏", "manual", "", ""),
    ]
    for name, cat, part, qty, unit, bought_days_ago, shelf, storage, source, img, fresh in inventory:
        db.add(
            InventoryItem(
                user_id=user.id,
                name=name,
                category=cat,
                part=part,
                quantity=qty,
                unit=unit,
                purchase_date=today - timedelta(days=bought_days_ago),
                shelf_life_days=shelf,
                storage=storage,
                source=source,
                image_url=img,
                freshness_level=fresh,
            )
        )

    detections = [
        ("猪五花肉", "肉类", "五花", "半新鲜", 66, 0.88, "/samples/pork-belly.jpg", 0),
        ("番茄", "茄果", "", "新鲜", 91, 0.94, "/samples/tomato.jpg", 1),
        ("小白菜", "叶菜", "", "新鲜", 84, 0.9, "/samples/bok-choy.jpg", 2),
        ("鸡胸肉", "肉类", "胸肉", "新鲜", 87, 0.79, "/samples/chicken-breast.jpg", 3),
    ]
    for name, cat, part, level, score, conf, img, days_ago in detections:
        db.add(
            DetectionRecord(
                user_id=user.id,
                image_url=img,
                ingredient=name,
                category=cat,
                part=part,
                freshness_level=level,
                freshness_score=score,
                confidence=conf,
                defects="[]",
                storage_advice="冷藏保存，建议2天内食用" if cat == "肉类" else "阴凉处存放，3天内食用",
                risk_tips="表面轻微血水属正常现象" if cat == "肉类" else "避免挤压与暴晒",
                cooking_advice="适合红烧、回锅" if name == "猪五花肉" else "适合快炒、煮汤",
                engine="mock-v0.3",
                created_at=datetime.utcnow() - timedelta(days=days_ago),
            )
        )

    # 9 周浪费数据：叶菜高频小额、肉类低频大额，另有一次囤货周制造失控点
    week_start = today - timedelta(days=(today.weekday() + 1) % 7)
    weekly_waste = [
        (8, [("小白菜", "叶菜", 2.4, "买多吃不完"), ("番茄", "茄果", 3.0, "过期忘记"), ("香菇", "菌菇", 5.5, "变质"), ("鸡蛋", "蛋类", 2.0, "过期忘记")]),
        (7, [("菠菜", "叶菜", 4.5, "变质"), ("鸡蛋", "蛋类", 2.4, "过期忘记"), ("小白菜", "叶菜", 1.8, "买多吃不完"), ("苹果", "水果", 3.0, "不愿吃")]),
        (6, [("土豆", "根茎", 2.0, "买多吃不完"), ("鲈鱼", "水产", 9.0, "过期忘记"), ("番茄", "茄果", 2.0, "过期忘记")]),
        (5, [("苹果", "水果", 4.3, "不愿吃"), ("小白菜", "叶菜", 3.2, "买多吃不完"), ("菠菜", "叶菜", 3.6, "变质"), ("豆腐", "豆制品", 2.5, "变质"), ("香蕉", "水果", 1.5, "过期忘记")]),
        (4, [("鲜牛奶", "乳制品", 8.5, "过期忘记"), ("菠菜", "叶菜", 3.8, "变质"), ("番茄", "茄果", 2.7, "过期忘记")]),
        (3, [("牛肉", "肉类", 18.0, "买多吃不完"), ("番茄", "茄果", 3.4, "过期忘记"), ("小白菜", "叶菜", 3.2, "买多吃不完")]),
        (2, [("羊排", "肉类", 20.0, "买多吃不完"), ("鲜牛奶", "乳制品", 5.0, "过期忘记"), ("小白菜", "叶菜", 2.6, "买多吃不完"), ("香蕉", "水果", 1.5, "过期忘记")]),
        (1, [("基围虾", "水产", 12.0, "过期忘记"), ("猪五花肉", "肉类", 8.0, "买多吃不完"), ("菠菜", "叶菜", 2.5, "变质"), ("小白菜", "叶菜", 2.0, "买多吃不完"), ("豆制品", "豆制品", 2.5, "变质"), ("番茄", "茄果", 2.0, "过期忘记")]),
        (0, [("番茄", "茄果", 2.8, "过期忘记"), ("小白菜", "叶菜", 3.1, "买多吃不完"), ("鲜牛奶", "乳制品", 6.1, "过期忘记")]),
    ]
    unit_of = {"叶菜": "把", "肉类": "份", "水产": "条", "水果": "个", "茄果": "个", "菌菇": "份", "豆制品": "盒", "乳制品": "盒", "根茎": "个", "蛋类": "枚"}
    for week_ago, entries in weekly_waste:
        base = week_start - timedelta(weeks=week_ago)
        for idx, (name, cat, amount, reason) in enumerate(entries):
            moment = datetime.combine(base + timedelta(days=[1, 3, 5][idx % 3]), datetime.min.time()) + timedelta(hours=18 + idx)
            db.add(
                WasteRecord(
                    user_id=user.id,
                    name=name,
                    category=cat,
                    quantity=1,
                    unit=unit_of.get(cat, "份"),
                    amount=amount,
                    reason=reason,
                    created_at=moment,
                )
            )

    rng = random.Random(20251204)

    # 近 14 天饮食记录，用于摄入看板
    meal_templates = [
        ("番茄炒蛋配米饭", 480, 21, 14, 58, 5),
        ("鸡胸肉沙拉", 380, 34, 16, 24, 7),
        ("清蒸鲈鱼 + 小白菜", 420, 30, 12, 38, 4),
        ("香菇滑鸡", 510, 29, 20, 46, 6),
        ("猪五花盖饭", 660, 24, 34, 62, 3),
        ("酸奶麦片", 260, 12, 8, 36, 4),
    ]
    for d in range(13, -1, -1):
        day = today - timedelta(days=d)
        for meal_type, (title, kcal, protein, fat, carb, fiber) in zip(["早餐", "午餐", "晚餐"], rng.sample(meal_templates, 3)):
            if rng.random() < 0.15:
                continue
            jitter = rng.uniform(0.92, 1.08)
            db.add(
                MealRecord(
                    user_id=user.id,
                    meal_date=day,
                    meal_type=meal_type,
                    title=title,
                    kcal=round(kcal * jitter),
                    protein=round(protein * jitter, 1),
                    fat=round(fat * jitter, 1),
                    carb=round(carb * jitter, 1),
                    fiber=round(fiber * jitter, 1),
                    source="recipe",
                )
            )

    db.commit()
