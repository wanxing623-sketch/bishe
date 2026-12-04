"""用户 / 档案相关 Pydantic 模型。"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator

Gender = Literal["male", "female"]
Goal = Literal["lose_fat", "gain_muscle", "maintain", "control_sugar", "balance"]
Activity = Literal["sedentary", "light", "moderate", "high"]


class RegisterIn(BaseModel):
    username: str = Field(min_length=3, max_length=32, description="3-32 位字母数字下划线")
    password: str = Field(min_length=6, max_length=64)
    nickname: str = Field(default="", max_length=32)

    @field_validator("username")
    @classmethod
    def _check_username(cls, v: str) -> str:
        v = v.strip()
        if not all(c.isalnum() or c == "_" for c in v):
            raise ValueError("用户名只能包含字母、数字和下划线")
        return v

    @field_validator("nickname")
    @classmethod
    def _trim_nickname(cls, v: str) -> str:
        return v.strip()


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=32)
    password: str = Field(min_length=1, max_length=64)


class ProfileIn(BaseModel):
    age: int = Field(ge=10, le=100)
    gender: Gender
    height_cm: float = Field(ge=120, le=230)
    weight_kg: float = Field(ge=30, le=200)
    goal: Goal = "maintain"
    activity_level: Activity = "light"
    allergies: str = Field(default="", max_length=200)
    taste_prefs: str = Field(default="", max_length=200)

    @field_validator("allergies", "taste_prefs")
    @classmethod
    def _trim(cls, v: str) -> str:
        return v.strip()


class UserOut(BaseModel):
    id: int
    username: str
    nickname: str

    model_config = {"from_attributes": True}
