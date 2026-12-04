import json
import uuid
from datetime import date

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import get_db
from app.core.response import ok
from app.core.security import get_current_user
from app.models.profile import DetectionRecord
from app.models.user import User
from app.schemas.detect import DetectManualIn
from app.services import ml_service
from app.services.catalog import CATEGORY_DEFAULT_SHELF_LIFE, CATEGORY_STORAGE, FRESHNESS_TIPS, lookup

router = APIRouter(prefix="/detect", tags=["detect"])


def _record_payload(rec: DetectionRecord) -> dict:
    return {
        "record_id": rec.id,
        "image_url": rec.image_url,
        "ingredient": rec.ingredient,
        "category": rec.category,
        "part": rec.part,
        "freshness_level": rec.freshness_level,
        "freshness_score": rec.freshness_score,
        "confidence": rec.confidence,
        "defects": json.loads(rec.defects or "[]"),
        "storage_advice": rec.storage_advice,
        "risk_tips": rec.risk_tips,
        "cooking_advice": rec.cooking_advice,
        "engine": rec.engine,
        "is_mock": rec.engine.startswith("mock"),
        "needs_review": rec.confidence < 0.6,
        "created_at": rec.created_at.isoformat() if rec.created_at else None,
    }


def _save_image(raw: bytes) -> str:
    day_dir = settings.upload_dir / date.today().strftime("%Y/%m%d")
    day_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid.uuid4().hex}.jpg"
    (day_dir / filename).write_bytes(raw)
    return f"/uploads/{date.today().strftime('%Y/%m%d')}/{filename}"


@router.post("")
async def detect(
    file: UploadFile = File(...),
    hint: str = Form(default=""),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="请上传一张图片")
    if len(raw) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail="图片超过 8MB，请压缩后再试")

    result = ml_service.predict(raw, hint=hint or None)
    image_url = _save_image(raw)
    item = lookup(result["ingredient"]) or {}

    rec = DetectionRecord(
        user_id=user.id,
        image_url=image_url,
        ingredient=result["ingredient"],
        category=result["category"],
        part=result.get("part", ""),
        freshness_level=result["freshness_level"],
        freshness_score=result["freshness_score"],
        confidence=result["confidence"],
        defects=ml_service.defects_to_json(result["defects"]),
        storage_advice=result["storage_advice"],
        risk_tips=result["risk_tips"],
        cooking_advice=result["cooking_advice"],
        engine=result["engine"],
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)

    payload = _record_payload(rec)
    payload.update(
        {
            "storage": result.get("storage", ""),
            "detail": result.get("detail", ""),
            "shelf_life_days": result.get("shelf_life_days", 2),
            "price_ref": item.get("price"),
        }
    )
    return ok(payload)


@router.post("/manual")
def detect_manual(payload: DetectManualIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """低置信度兜底 / 手动补录：用户指定食材与部位后重新生成建议，不产生新图片。"""
    item = lookup(payload.ingredient)
    if item is None:
        raise HTTPException(status_code=404, detail="知识库里还没有这个食材，可先在库存页手动添加")
    level = payload.freshness_level
    tpl, risk = FRESHNESS_TIPS[level]
    day = max(1, CATEGORY_DEFAULT_SHELF_LIFE.get(item["category"], 3))
    storage_advice = tpl.format(day=day)
    cooking = item["cooking"]
    part = payload.part or item["part"]

    rec = db.get(DetectionRecord, payload.record_id) if payload.record_id else None
    if rec is not None and rec.user_id == user.id:
        rec.ingredient, rec.category, rec.part = item["name"], item["category"], part
        rec.freshness_level = level
        rec.storage_advice = storage_advice
        rec.risk_tips = risk
        rec.cooking_advice = cooking
        rec.confidence = 1.0
    else:
        rec = DetectionRecord(
            user_id=user.id,
            ingredient=item["name"],
            category=item["category"],
            part=part,
            freshness_level=level,
            freshness_score={"新鲜": 90, "半新鲜": 65, "不新鲜": 30}[level],
            confidence=1.0,
            defects="[]",
            storage_advice=storage_advice,
            risk_tips=risk,
            cooking_advice=cooking,
            engine="manual",
        )
        db.add(rec)
    db.commit()
    db.refresh(rec)
    payload_out = _record_payload(rec)
    payload_out.update(
        {
            "storage": CATEGORY_STORAGE.get(item["category"], "冷藏"),
            "detail": "已按手动选择更新判定",
            "shelf_life_days": day,
            "price_ref": item.get("price"),
        }
    )
    return ok(payload_out)


@router.get("/history")
def history(limit: int = 20, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(DetectionRecord)
        .where(DetectionRecord.user_id == user.id)
        .order_by(desc(DetectionRecord.id))
        .limit(min(limit, 100))
    ).all()
    return ok([_record_payload(r) for r in rows])


@router.get("/{record_id}")
def detail(record_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rec = db.get(DetectionRecord, record_id)
    if rec is None or rec.user_id != user.id:
        raise HTTPException(status_code=404, detail="记录不存在")
    return ok(_record_payload(rec))


@router.delete("/{record_id}")
def remove(record_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rec = db.get(DetectionRecord, record_id)
    if rec is None or rec.user_id != user.id:
        raise HTTPException(status_code=404, detail="记录不存在")
    db.delete(rec)
    db.commit()
    return ok({"deleted": record_id})
