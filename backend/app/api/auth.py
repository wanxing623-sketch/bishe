"""用户系统 API：注册 / 登录 / 当前用户。"""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter

from app.core.deps import CurrentUser, DbSession
from app.core.responses import BizError, ok
from app.core.security import create_access_token, hash_password, verify_password
from app.models.user import HealthProfile, User
from app.schemas.auth import LoginIn, RegisterIn, UserOut
from app.services.nutrition import calc_macro_targets
from app.services.profile import profile_to_dict

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register")
def register(payload: RegisterIn, db: DbSession):
    exists = db.query(User).filter(User.username == payload.username).first()
    if exists:
        raise BizError("该用户名已被占用", code=1001, status_code=409)

    user = User(
        username=payload.username,
        nickname=payload.nickname or payload.username,
        password_hash=hash_password(payload.password),
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token(user.id, user.username)
    return ok({"token": token, "user": UserOut.model_validate(user).model_dump()})


@router.post("/login")
def login(payload: LoginIn, db: DbSession):
    user = db.query(User).filter(User.username == payload.username).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise BizError("用户名或密码不正确", code=1002, status_code=401)

    user.last_login_at = datetime.now()
    db.commit()

    token = create_access_token(user.id, user.username)
    return ok({"token": token, "user": UserOut.model_validate(user).model_dump()})


@router.get("/me")
def me(user: CurrentUser, db: DbSession):
    data = UserOut.model_validate(user).model_dump()
    profile = db.query(HealthProfile).filter(HealthProfile.user_id == user.id).first()
    data["has_profile"] = profile is not None
    if profile:
        data["profile"] = profile_to_dict(profile)
        data["target"] = calc_macro_targets(
            gender=profile.gender,
            age=profile.age,
            height_cm=profile.height_cm,
            weight_kg=profile.weight_kg,
            goal=profile.goal,
            activity_level=profile.activity_level,
        ).to_dict()
    return ok(data)
