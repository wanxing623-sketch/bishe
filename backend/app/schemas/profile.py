from pydantic import BaseModel, Field


class ProfileIn(BaseModel):
    age: int = Field(ge=14, le=90, default=24)
    gender: str = Field(default="female", pattern="^(female|male|other)$")
    height_cm: float = Field(ge=120, le=230, default=165)
    weight_kg: float = Field(ge=30, le=250, default=55)
    goal: str = Field(default="maintain", pattern="^(lose|gain|maintain|glucose)$")
    activity: str = Field(default="light", pattern="^(sedentary|light|moderate|high)$")
    allergies: str = Field(default="", max_length=255)
    dislikes: str = Field(default="", max_length=255)
    taste: str = Field(default="家常清淡", max_length=32)
    cook_days: int = Field(default=4, ge=0, le=7)
    budget_note: str = Field(default="", max_length=64)
    onboarded: bool = True


class ProfileOut(ProfileIn):
    id: int
    user_id: int
    targets: dict
    bmi_hint: str = ""
