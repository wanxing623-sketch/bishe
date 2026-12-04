"""鉴权依赖：Web 端走 HttpOnly Cookie，API 调用兼容 Authorization: Bearer。"""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import get_db
from app.core.responses import BizError
from app.core.security import decode_access_token
from app.models.user import User


def _extract_token(request: Request) -> str | None:
    auth = request.headers.get("Authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    return request.cookies.get(settings.SESSION_COOKIE_NAME)


def get_current_user_optional(
    request: Request, db: Annotated[Session, Depends(get_db)]
) -> User | None:
    token = _extract_token(request)
    if not token:
        return None
    payload = decode_access_token(token)
    if not payload:
        return None
    try:
        user_id = int(payload.get("sub", ""))
    except (TypeError, ValueError):
        return None
    return db.get(User, user_id)


def get_current_user(
    user: Annotated[User | None, Depends(get_current_user_optional)],
) -> User:
    if user is None:
        raise BizError("登录状态已失效，请重新登录", code=401, status_code=401)
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]
OptionalUser = Annotated[User | None, Depends(get_current_user_optional)]
DbSession = Annotated[Session, Depends(get_db)]


def require_api_user(user: OptionalUser) -> User:
    """给 /api/* 复用（与 get_current_user 等价，便于阅读）。"""
    if user is None:
        raise BizError("登录状态已失效，请重新登录", code=401, status_code=401)
    return user
