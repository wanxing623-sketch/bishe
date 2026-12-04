"""健康档案 API。"""

from __future__ import annotations

from fastapi import APIRouter

from app.core.deps import CurrentUser, DbSession
from app.core.responses import BizError, ok
from app.schemas.auth import ProfileIn
from app.services.profile import get_profile, profile_to_dict, upsert_profile

router = APIRouter(prefix="/api/profile", tags=["profile"])


@router.get("")
def read_profile(user: CurrentUser, db: DbSession):
    profile = get_profile(db, user.id)
    if profile is None:
        return ok(None, message="尚未填写健康档案")
    return ok(profile_to_dict(profile))


@router.put("")
def update_profile(payload: ProfileIn, user: CurrentUser, db: DbSession):
    profile = upsert_profile(db, user, payload)
    return ok(profile_to_dict(profile), message="档案已保存")


@router.post("")
def create_profile(payload: ProfileIn, user: CurrentUser, db: DbSession):
    profile = upsert_profile(db, user, payload)
    return ok(profile_to_dict(profile), message="档案已创建")


@router.delete("")
def delete_profile(user: CurrentUser, db: DbSession):
    profile = get_profile(db, user.id)
    if profile is None:
        raise BizError("档案不存在", code=1404, status_code=404)
    db.delete(profile)
    db.commit()
    return ok(None, message="档案已删除")
