"""生成演示账号，方便直接看效果。

用法（仓库根目录）：
    .venv/bin/python scripts/seed_demo.py
账号：demo / demo1234（已填好健康档案）
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from app.core.db import SessionLocal, init_db  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models.user import HealthProfile, User  # noqa: E402

DEMO = {
    "username": "demo",
    "password": "demo1234",
    "nickname": "小知",
    "profile": {
        "age": 24,
        "gender": "male",
        "height_cm": 172.0,
        "weight_kg": 63.5,
        "goal": "lose_fat",
        "activity_level": "light",
        "allergies": "花生, 虾",
        "taste_prefs": "清淡, 微辣",
    },
}


def main() -> None:
    init_db()
    with SessionLocal() as db:
        user = db.query(User).filter(User.username == DEMO["username"]).first()
        if user is None:
            user = User(
                username=DEMO["username"],
                nickname=DEMO["nickname"],
                password_hash=hash_password(DEMO["password"]),
            )
            db.add(user)
            db.flush()
            print(f"已创建账号 {DEMO['username']} / {DEMO['password']}")
        else:
            print(f"账号 {DEMO['username']} 已存在，跳过创建")

        if user.profile is None:
            db.add(HealthProfile(user_id=user.id, **DEMO["profile"]))
            print("已写入示例健康档案")
        db.commit()
    print("完成。启动服务后访问 http://localhost:8000/login")


if __name__ == "__main__":
    main()
