from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.response import ok
from app.core.security import create_access_token, get_current_user, hash_password, verify_password
from app.models.user import User
from app.schemas.auth import LoginIn, RegisterIn
from app.services.seed import ensure_profile

router = APIRouter(prefix="/auth", tags=["auth"])


def _public_user(user: User) -> dict:
    return {"id": user.id, "username": user.username, "nickname": user.nickname or user.username}


@router.post("/register")
def register(payload: RegisterIn, db: Session = Depends(get_db)):
    exists = db.scalar(select(User).where(User.username == payload.username))
    if exists:
        raise HTTPException(status_code=409, detail="这个用户名已经有人用了，换一个试试")
    user = User(
        username=payload.username,
        password_hash=hash_password(payload.password),
        nickname=(payload.nickname or payload.username).strip(),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    ensure_profile(db, user.id)
    return ok({"access_token": create_access_token(user.id), "token_type": "bearer", "user": _public_user(user)})


@router.post("/login")
def login(payload: LoginIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.username == payload.username.strip()))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="账号或密码不正确")
    return ok({"access_token": create_access_token(user.id), "token_type": "bearer", "user": _public_user(user)})


@router.get("/me")
def me(user: User = Depends(get_current_user)):
    return ok(_public_user(user))
