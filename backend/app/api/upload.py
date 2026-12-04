from pathlib import Path

import uuid

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from app.core.config import settings
from app.core.response import ok
from app.core.security import get_current_user
from app.models.user import User

router = APIRouter(prefix="/upload", tags=["upload"])

ALLOWED = {".jpg", ".jpeg", ".png", ".webp", ".heic"}


@router.post("")
async def upload_image(file: UploadFile = File(...), user: User = Depends(get_current_user)):
    suffix = Path(file.filename or "image.jpg").suffix.lower() or ".jpg"
    if suffix not in ALLOWED:
        raise HTTPException(status_code=400, detail="只支持 jpg / png / webp 格式")
    raw = await file.read()
    if len(raw) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail="图片太大了，请压缩后再上传")
    if not raw:
        raise HTTPException(status_code=400, detail="没有读到图片内容")

    from datetime import date as _date

    day_dir = settings.upload_dir / _date.today().strftime("%Y/%m%d")
    day_dir.mkdir(parents=True, exist_ok=True)
    name = f"{uuid.uuid4().hex}{suffix}"
    (day_dir / name).write_bytes(raw)
    return ok({"url": f"/uploads/{_date.today().strftime('%Y/%m%d')}/{name}", "size": len(raw)})
