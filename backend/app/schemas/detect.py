from pydantic import BaseModel, Field


class DetectManualIn(BaseModel):
    ingredient: str = Field(min_length=1, max_length=64)
    freshness_level: str = Field(default="新鲜", pattern="^(新鲜|半新鲜|不新鲜)$")
    part: str = Field(default="", max_length=32)
    record_id: int | None = None
