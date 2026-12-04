"""检测 API（阶段一：契约先定，推理走 ml_service 假数据）。"""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, UploadFile, File, Form

from app.core.config import settings
from app.core.deps import CurrentUser
from app.core.responses import BizError, ok
from app.services import ml_service

router = APIRouter(prefix="/api/detect", tags=["detect"])


@router.post("")
async def detect(
    user: CurrentUser,
    file: UploadFile = File(...),
    manual_ingredient: str | None = Form(None),
):
    """接收图片 → 落盘 → 推理 → 返回结构化结果。

    若用户手动指定食材（低置信度兜底），则跳过识别直接生成建议文案。
    """
    name = file.filename or "image.jpg"
    ext = "." + name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if ext not in settings.ALLOWED_IMAGE_EXT:
        raise BizError("仅支持 jpg / png / webp / heic 图片", code=1415, status_code=415)

    raw = await file.read()
    if not raw:
        raise BizError("文件内容为空", code=1400)

    folder = settings.UPLOAD_DIR / "detect"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{user.id}_{abs(hash(raw)) % 10**12}{ext}"
    path.write_bytes(raw)

    result = ml_service.predict(path, seed=manual_ingredient or str(path))
    if manual_ingredient:
        result["ingredient"] = manual_ingredient
        result["confidence"] = 1.0
        result["manual"] = True

    result["image_url"] = f"/uploads/detect/{path.name}"
    result["low_confidence"] = ml_service.is_low_confidence(result)
    return ok(result)
