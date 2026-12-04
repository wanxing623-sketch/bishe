"""基础接口：健康检查 / 通用图片上传。"""

from __future__ import annotations

import uuid
from datetime import date

from fastapi import APIRouter, File, UploadFile
from fastapi.responses import HTMLResponse

from app.core.config import settings
from app.core.deps import CurrentUser
from app.core.responses import BizError, ok
from app.core.logging_conf import get_logger

router = APIRouter(prefix="/api", tags=["system"])
log = get_logger(__name__)


@router.get("/ping")
def ping():
    return ok({"pong": True, "app": settings.APP_NAME, "version": settings.APP_VERSION})


@router.post("/upload")
async def upload_image(user: CurrentUser, file: UploadFile = File(...)):
    """保存到 uploads/YYYY-MM-DD/ 并返回可直接访问的 URL。"""
    name = file.filename or "image.jpg"
    ext = "." + name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if ext not in settings.ALLOWED_IMAGE_EXT:
        raise BizError("仅支持 jpg / png / webp / heic 图片", code=1415, status_code=415)

    raw = await file.read()
    if not raw:
        raise BizError("文件内容为空", code=1400)
    if len(raw) > settings.UPLOAD_MAX_MB * 1024 * 1024:
        raise BizError(f"图片不能超过 {settings.UPLOAD_MAX_MB}MB", code=1413, status_code=413)

    day = date.today().isoformat()
    folder = settings.UPLOAD_DIR / day
    folder.mkdir(parents=True, exist_ok=True)
    filename = f"{user.id}_{uuid.uuid4().hex[:12]}{ext}"
    (folder / filename).write_bytes(raw)

    url = f"/uploads/{day}/{filename}"
    log.info("upload user=%s size=%s url=%s", user.id, len(raw), url)
    return ok({"url": url, "size": len(raw)})


@router.get("/health", response_class=HTMLResponse, include_in_schema=False)
def health():
    return HTMLResponse("<p style='font-family:monospace'>ok</p>")
