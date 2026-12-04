from datetime import date

from pydantic import BaseModel, Field


class InventoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    category: str = Field(default="其他", max_length=16)
    part: str = Field(default="", max_length=32)
    quantity: float = Field(default=1, gt=0, le=9999)
    unit: str = Field(default="份", max_length=8)
    purchase_date: date | None = None
    shelf_life_days: int | None = Field(default=None, ge=0, le=365)
    storage: str = Field(default="冷藏", max_length=16)
    image_url: str = Field(default="", max_length=255)
    freshness_level: str = Field(default="", max_length=16)
    source: str = Field(default="manual", max_length=16)


class ConsumeIn(BaseModel):
    quantity: float | None = Field(default=None, gt=0)
    note: str = Field(default="", max_length=128)


class WasteIn(BaseModel):
    quantity: float | None = Field(default=None, gt=0)
    amount: float | None = Field(default=None, ge=0, le=9999)
    reason: str = Field(default="过期忘记", pattern="^(变质|买多吃不完|过期忘记|不愿吃)$")
    note: str = Field(default="", max_length=128)
