from datetime import date, datetime

from sqlalchemy import Date, DateTime, Float, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.models.user import TimestampMixin


class InventoryItem(TimestampMixin, Base):
    __tablename__ = "inventory_item"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(Integer, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    category: Mapped[str] = mapped_column(String(16), default="其他")
    part: Mapped[str] = mapped_column(String(32), default="")
    quantity: Mapped[float] = mapped_column(Float, default=1)
    unit: Mapped[str] = mapped_column(String(8), default="份")
    purchase_date: Mapped[date] = mapped_column(Date, default=date.today)
    shelf_life_days: Mapped[int] = mapped_column(Integer, default=3)
    storage: Mapped[str] = mapped_column(String(16), default="冷藏")  # 冷藏 / 冷冻 / 常温
    status: Mapped[str] = mapped_column(String(16), default="active", index=True)  # active / consumed / wasted
    source: Mapped[str] = mapped_column(String(16), default="manual")  # detect / manual
    image_url: Mapped[str] = mapped_column(String(255), default="")
    freshness_level: Mapped[str] = mapped_column(String(16), default="")
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, default=None)


class WasteRecord(TimestampMixin, Base):
    __tablename__ = "waste_record"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(Integer, index=True, nullable=False)
    item_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    category: Mapped[str] = mapped_column(String(16), default="其他", index=True)
    quantity: Mapped[float] = mapped_column(Float, default=1)
    unit: Mapped[str] = mapped_column(String(8), default="份")
    amount: Mapped[float] = mapped_column(Float, default=0)  # 估算金额（元）
    reason: Mapped[str] = mapped_column(String(16), default="过期忘记")  # 变质 / 买多吃不完 / 过期忘记 / 不愿吃
    note: Mapped[str] = mapped_column(String(128), default="")


class MealRecord(TimestampMixin, Base):
    __tablename__ = "meal_record"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(Integer, index=True, nullable=False)
    meal_date: Mapped[date] = mapped_column(Date, default=date.today, index=True)
    meal_type: Mapped[str] = mapped_column(String(8), default="午餐")  # 早餐 / 午餐 / 晚餐 / 加餐
    title: Mapped[str] = mapped_column(String(64), default="")
    kcal: Mapped[float] = mapped_column(Float, default=0)
    protein: Mapped[float] = mapped_column(Float, default=0)
    fat: Mapped[float] = mapped_column(Float, default=0)
    carb: Mapped[float] = mapped_column(Float, default=0)
    fiber: Mapped[float] = mapped_column(Float, default=0)
    source: Mapped[str] = mapped_column(String(16), default="manual")
