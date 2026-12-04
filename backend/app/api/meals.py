"""饮食记录：减脂/营养看板的数据入口。

MVP 阶段允许手动补录一餐（名称 + 宏量营养素），
后续接菜谱模块后可以由「加入今日饮食」直接写入。
"""
from datetime import date, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.response import ok
from app.core.security import get_current_user
from app.models.inventory import MealRecord
from app.models.user import User

router = APIRouter(prefix="/meals", tags=["meals"])


def meal_payload(m: MealRecord) -> dict:
    return {
        "id": m.id,
        "meal_date": m.meal_date.isoformat(),
        "meal_type": m.meal_type,
        "title": m.title,
        "kcal": round(m.kcal),
        "protein": round(m.protein, 1),
        "fat": round(m.fat, 1),
        "carb": round(m.carb, 1),
        "fiber": round(m.fiber, 1),
        "source": m.source,
    }


@router.get("")
def list_meals(days: int = Query(default=14, ge=1, le=60), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    start = date.today() - timedelta(days=days - 1)
    rows = db.scalars(
        select(MealRecord)
        .where(MealRecord.user_id == user.id, MealRecord.meal_date >= start)
        .order_by(MealRecord.meal_date.desc(), MealRecord.id.desc())
    ).all()
    return ok([meal_payload(m) for m in rows])


@router.post("")
def create_meal(payload: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    meal = MealRecord(
        user_id=user.id,
        meal_date=date.fromisoformat(payload.get("meal_date") or date.today().isoformat()),
        meal_type=payload.get("meal_type", "午餐"),
        title=payload.get("title", "未命名一餐")[:64],
        kcal=float(payload.get("kcal") or 0),
        protein=float(payload.get("protein") or 0),
        fat=float(payload.get("fat") or 0),
        carb=float(payload.get("carb") or 0),
        fiber=float(payload.get("fiber") or 0),
        source=payload.get("source", "manual"),
    )
    db.add(meal)
    db.commit()
    db.refresh(meal)
    return ok(meal_payload(meal))


@router.delete("/{meal_id}")
def delete_meal(meal_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    meal = db.get(MealRecord, meal_id)
    if meal is None or meal.user_id != user.id:
        from fastapi import HTTPException

        raise HTTPException(status_code=404, detail="记录不存在")
    db.delete(meal)
    db.commit()
    return ok({"deleted": meal_id})
