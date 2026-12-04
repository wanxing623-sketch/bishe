from datetime import datetime

from sqlalchemy import Boolean, Date, DateTime, Float, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.models.user import TimestampMixin


class HealthProfile(TimestampMixin, Base):
    __tablename__ = "health_profile"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(Integer, unique=True, index=True, nullable=False)
    age: Mapped[int] = mapped_column(Integer, default=24)
    gender: Mapped[str] = mapped_column(String(8), default="female")  # female / male / other
    height_cm: Mapped[float] = mapped_column(Float, default=165)
    weight_kg: Mapped[float] = mapped_column(Float, default=55)
    goal: Mapped[str] = mapped_column(String(16), default="maintain")  # lose / gain / maintain / glucose
    activity: Mapped[str] = mapped_column(String(16), default="light")  # sedentary / light / moderate / high
    allergies: Mapped[str] = mapped_column(String(255), default="")  # 逗号分隔
    dislikes: Mapped[str] = mapped_column(String(255), default="")
    taste: Mapped[str] = mapped_column(String(32), default="家常清淡")
    cook_days: Mapped[int] = mapped_column(Integer, default=4)  # 每周做饭天数
    budget_note: Mapped[str] = mapped_column(String(64), default="")
    onboarded: Mapped[bool] = mapped_column(Boolean, default=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class DetectionRecord(TimestampMixin, Base):
    __tablename__ = "detection_record"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(Integer, index=True, nullable=False)
    image_url: Mapped[str] = mapped_column(String(255), default="")
    ingredient: Mapped[str] = mapped_column(String(64), default="")
    category: Mapped[str] = mapped_column(String(16), default="")
    part: Mapped[str] = mapped_column(String(32), default="")
    freshness_level: Mapped[str] = mapped_column(String(16), default="")
    freshness_score: Mapped[int] = mapped_column(Integer, default=0)  # 0-100，仅作展示参考
    confidence: Mapped[float] = mapped_column(Float, default=0)
    defects: Mapped[str] = mapped_column(Text, default="[]")  # JSON 字符串
    storage_advice: Mapped[str] = mapped_column(String(255), default="")
    risk_tips: Mapped[str] = mapped_column(String(255), default="")
    cooking_advice: Mapped[str] = mapped_column(String(255), default="")
    engine: Mapped[str] = mapped_column(String(16), default="mock")
    note: Mapped[str] = mapped_column(String(255), default="")
