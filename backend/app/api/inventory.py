from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.response import ok
from app.core.security import get_current_user
from app.models.inventory import InventoryItem, WasteRecord
from app.models.user import User
from app.schemas.inventory import ConsumeIn, InventoryIn, WasteIn
from app.services.catalog import CATEGORY_DEFAULT_SHELF_LIFE, CATEGORY_STORAGE, lookup

router = APIRouter(prefix="/inventory", tags=["inventory"])


def item_payload(item: InventoryItem) -> dict:
    today = date.today()
    expire_date = item.purchase_date + timedelta(days=item.shelf_life_days)
    days_left = (expire_date - today).days
    if days_left < 0:
        urgency = "expired"
    elif days_left <= 2:
        urgency = "soon"
    else:
        urgency = "ok"
    return {
        "id": item.id,
        "name": item.name,
        "category": item.category,
        "part": item.part,
        "quantity": item.quantity,
        "unit": item.unit,
        "purchase_date": item.purchase_date.isoformat(),
        "shelf_life_days": item.shelf_life_days,
        "expire_date": expire_date.isoformat(),
        "days_left": days_left,
        "urgency": urgency,
        "storage": item.storage,
        "status": item.status,
        "source": item.source,
        "image_url": item.image_url,
        "freshness_level": item.freshness_level,
        "price_ref": (lookup(item.name) or {}).get("price"),
    }


@router.get("")
def list_items(
    status: str = Query(default="active", pattern="^(active|consumed|wasted|all)$"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(InventoryItem).where(InventoryItem.user_id == user.id)
    if status != "all":
        stmt = stmt.where(InventoryItem.status == status)
    items = db.scalars(stmt).all()
    if status == "active":
        items = sorted(items, key=lambda i: (i.purchase_date + timedelta(days=i.shelf_life_days)))
    return ok([item_payload(i) for i in items])


@router.get("/priority")
def priority(limit: int = 5, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    items = db.scalars(select(InventoryItem).where(InventoryItem.user_id == user.id, InventoryItem.status == "active")).all()
    items = sorted(items, key=lambda i: (i.purchase_date + timedelta(days=i.shelf_life_days)))
    return ok([item_payload(i) for i in items[: max(1, min(limit, 10))]])


@router.post("")
def create_item(payload: InventoryIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    category = payload.category or "其他"
    known = lookup(payload.name)
    if known:
        category = known["category"]
    shelf = payload.shelf_life_days
    if shelf is None:
        shelf = (known or {}).get("shelf_days") or CATEGORY_DEFAULT_SHELF_LIFE.get(category, 3)
    item = InventoryItem(
        user_id=user.id,
        name=payload.name.strip(),
        category=category,
        part=payload.part or (known or {}).get("part", ""),
        quantity=payload.quantity,
        unit=payload.unit or (known or {}).get("unit", "份"),
        purchase_date=payload.purchase_date or date.today(),
        shelf_life_days=shelf,
        storage=payload.storage or CATEGORY_STORAGE.get(category, "冷藏"),
        source=payload.source,
        image_url=payload.image_url,
        freshness_level=payload.freshness_level,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return ok(item_payload(item))


@router.patch("/{item_id}")
def update_item(item_id: int, payload: InventoryIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    item = db.get(InventoryItem, item_id)
    if item is None or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="库存条目不存在")
    data = payload.model_dump(exclude_unset=True)
    for key, value in data.items():
        if value is not None:
            setattr(item, key, value)
    db.commit()
    db.refresh(item)
    return ok(item_payload(item))


@router.post("/{item_id}/consume")
def consume(item_id: int, payload: ConsumeIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    item = db.get(InventoryItem, item_id)
    if item is None or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="库存条目不存在")
    qty = payload.quantity or item.quantity
    item.quantity = max(item.quantity - qty, 0)
    if item.quantity <= 0:
        item.status = "consumed"
        item.consumed_at = datetime.utcnow()
    db.commit()
    db.refresh(item)
    return ok(item_payload(item))


@router.post("/{item_id}/waste")
def waste(item_id: int, payload: WasteIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    item = db.get(InventoryItem, item_id)
    if item is None or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="库存条目不存在")
    qty = payload.quantity or item.quantity
    price = (lookup(item.name) or {}).get("price") or 3
    amount = payload.amount if payload.amount is not None else round(price * qty, 1)
    record = WasteRecord(
        user_id=user.id,
        item_id=item.id,
        name=item.name,
        category=item.category,
        quantity=qty,
        unit=item.unit,
        amount=amount,
        reason=payload.reason,
        note=payload.note,
    )
    item.status = "wasted"
    item.quantity = 0
    db.add(record)
    db.commit()
    return ok({"waste_id": record.id, "amount": amount})


@router.delete("/{item_id}")
def delete_item(item_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    item = db.get(InventoryItem, item_id)
    if item is None or item.user_id != user.id:
        raise HTTPException(status_code=404, detail="库存条目不存在")
    db.delete(item)
    db.commit()
    return ok({"deleted": item_id})
