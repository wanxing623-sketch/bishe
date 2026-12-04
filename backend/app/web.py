"""页面路由（服务端渲染）。

设计取舍：登录/档案等表单走服务端渲染 + 重定向，
错误信息回填到字段旁，避免把 JSON 报错抛给用户；
JS 只做渐进增强（预览、草稿、上传进度）。
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import APIRouter, Form, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.templating import Jinja2Templates
from pydantic import ValidationError

from app.core.config import BACKEND_DIR, settings
from app.core.deps import OptionalUser
from app.core.responses import BizError
from app.core.security import create_access_token, hash_password, verify_password
from app.models.user import HealthProfile, User
from app.schemas.auth import ProfileIn
from app.services.nutrition import (
    ACTIVITY_LABELS,
    GENDER_LABELS,
    GOAL_LABELS,
    calc_macro_targets,
)
from app.services.profile import get_profile, profile_to_dict, upsert_profile

router = APIRouter(include_in_schema=False)
templates = Jinja2Templates(directory=str(BACKEND_DIR / "app" / "templates"))

NAV = [
    {"key": "home", "href": "/", "label": "首页", "icon": "home"},
    {"key": "detect", "href": "/detect", "label": "检测", "icon": "scan", "stage": "阶段二"},
    {"key": "inventory", "href": "/inventory", "label": "库存", "icon": "box", "stage": "阶段二"},
    {"key": "recipe", "href": "/recipe", "label": "菜谱", "icon": "book", "stage": "阶段三"},
    {"key": "stats", "href": "/stats", "label": "统计", "icon": "chart", "stage": "阶段二"},
    {"key": "me", "href": "/me", "label": "我的", "icon": "user"},
]

templates.env.globals.update(
    nav=NAV,
    app_name=settings.APP_NAME,
    app_version=settings.APP_VERSION,
    goal_labels=GOAL_LABELS,
    activity_labels=ACTIVITY_LABELS,
    gender_labels=GENDER_LABELS,
)


def render(
    request: Request, template: str, *, user: User | None, status_code: int = 200, **ctx: Any
) -> HTMLResponse:
    base = {"request": request, "user": user, "now": datetime.now()}
    base.update(ctx)
    return templates.TemplateResponse(request, template, base, status_code=status_code)


def _redirect(url: str, *, token: str | None = None) -> RedirectResponse:
    resp = RedirectResponse(url, status_code=303)
    if token:
        resp.set_cookie(
            settings.SESSION_COOKIE_NAME,
            token,
            max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
            httponly=True,
            samesite="lax",
            secure=False,  # 本地/内网 http 演示；上线 HTTPS 后置 True
            path="/",
        )
    return resp


def _form_errors(exc: ValidationError) -> dict[str, str]:
    out: dict[str, str] = {}
    for err in exc.errors():
        field = str(err["loc"][-1]) if err["loc"] else "form"
        msg = err["msg"].replace("Value error, ", "")
        mapping = {
            "age": "年龄需在 10-100 岁之间",
            "height_cm": "身高需在 120-230cm 之间",
            "weight_kg": "体重需在 30-200kg 之间",
            "username": "用户名需 3-32 位，仅限字母、数字、下划线",
            "password": "密码至少 6 位",
        }
        out.setdefault(field, mapping.get(field, msg))
    return out


# ---------------------------------------------------------------- 首页
@router.get("/", response_class=HTMLResponse)
def home(request: Request, user: OptionalUser, saved: str | None = None):
    if user is None:
        return _redirect("/login")

    from app.core.db import SessionLocal

    with SessionLocal() as db:
        profile = get_profile(db, user.id)

    target = None
    if profile:
        target = calc_macro_targets(
            gender=profile.gender,
            age=profile.age,
            height_cm=profile.height_cm,
            weight_kg=profile.weight_kg,
            goal=profile.goal,
            activity_level=profile.activity_level,
        )
    return render(request, "pages/home.html", user=user, active="home", profile=profile, target=target, saved=saved)


# ---------------------------------------------------------------- 登录 / 注册
@router.get("/login", response_class=HTMLResponse)
def login_page(request: Request, user: OptionalUser, next: str = "/"):
    if user:
        return _redirect("/")
    return render(request, "pages/login.html", user=None, mode="login", next=next)


@router.post("/login", response_class=HTMLResponse)
def login_submit(
    request: Request,
    username: str = Form(""),
    password: str = Form(""),
    next: str = Form("/"),
):
    from app.core.db import SessionLocal

    username = username.strip()
    errors: dict[str, str] = {}
    if not username or not password:
        errors["form"] = "请填写用户名和密码"

    if not errors:
        with SessionLocal() as db:
            user = db.query(User).filter(User.username == username).first()
            if not user or not verify_password(password, user.password_hash):
                errors["form"] = "用户名或密码不正确"
            else:
                user.last_login_at = datetime.now()
                db.commit()
                target = next if next.startswith("/") and not next.startswith("//") else "/"
                return _redirect(target, token=create_access_token(user.id, user.username))

    return render(
        request,
        "pages/login.html",
        user=None,
        mode="login",
        errors=errors,
        values={"username": username},
        next=next,
    )


@router.get("/register", response_class=HTMLResponse)
def register_page(request: Request, user: OptionalUser):
    if user:
        return _redirect("/")
    return render(request, "pages/login.html", user=None, mode="register")


@router.post("/register", response_class=HTMLResponse)
def register_submit(
    request: Request,
    username: str = Form(""),
    password: str = Form(""),
    password2: str = Form(""),
    nickname: str = Form(""),
):
    from app.core.db import SessionLocal

    username = username.strip()
    nickname = nickname.strip()
    errors: dict[str, str] = {}

    if not (3 <= len(username) <= 32) or not all(c.isalnum() or c == "_" for c in username):
        errors["username"] = "3-32 位，仅限字母、数字、下划线"
    if len(password) < 6:
        errors["password"] = "密码至少 6 位"
    elif password != password2:
        errors["password2"] = "两次输入的密码不一致"

    if not errors:
        with SessionLocal() as db:
            if db.query(User).filter(User.username == username).first():
                errors["username"] = "该用户名已被占用"
            else:
                user = User(
                    username=username,
                    nickname=nickname or username,
                    password_hash=hash_password(password),
                )
                db.add(user)
                db.commit()
                db.refresh(user)
                return _redirect("/profile?onboarding=1", token=create_access_token(user.id, user.username))

    return render(
        request,
        "pages/login.html",
        user=None,
        mode="register",
        errors=errors,
        values={"username": username, "nickname": nickname},
    )


@router.post("/logout")
def logout():
    resp = RedirectResponse("/login", status_code=303)
    resp.delete_cookie(settings.SESSION_COOKIE_NAME, path="/")
    return resp


@router.get("/logout")
def logout_get():
    return logout()


# ---------------------------------------------------------------- 我的 / 档案
def _profile_ctx(profile: HealthProfile | None) -> dict[str, Any]:
    if not profile:
        return {"profile": None, "target": None, "form": {}}
    target = calc_macro_targets(
        gender=profile.gender,
        age=profile.age,
        height_cm=profile.height_cm,
        weight_kg=profile.weight_kg,
        goal=profile.goal,
        activity_level=profile.activity_level,
    )
    return {
        "profile": profile,
        "target": target,
        "form": {
            "age": profile.age,
            "gender": profile.gender,
            "height_cm": profile.height_cm,
            "weight_kg": profile.weight_kg,
            "goal": profile.goal,
            "activity_level": profile.activity_level,
            "allergies": profile.allergies,
            "taste_prefs": profile.taste_prefs,
        },
    }


@router.get("/me", response_class=HTMLResponse)
def me_page(request: Request, user: OptionalUser, onboarding: str | None = None, saved: str | None = None):
    if user is None:
        return _redirect("/login?next=/me")
    from app.core.db import SessionLocal

    with SessionLocal() as db:
        profile = get_profile(db, user.id)
        ctx = _profile_ctx(profile)

    # 每日宏量分布（用于档案页的小型分布条）
    return render(
        request,
        "pages/me.html",
        user=user,
        active="me",
        onboarding=onboarding,
        saved=saved,
        **ctx,
    )


@router.post("/me", response_class=HTMLResponse)
def me_save(
    request: Request,
    user: OptionalUser,
    age: str = Form(""),
    gender: str = Form("male"),
    height_cm: str = Form(""),
    weight_kg: str = Form(""),
    goal: str = Form("maintain"),
    activity_level: str = Form("light"),
    allergies: str = Form(""),
    taste_prefs: str = Form(""),
):
    if user is None:
        return _redirect("/login?next=/me")

    from app.core.db import SessionLocal

    raw = {
        "age": age,
        "gender": gender,
        "height_cm": height_cm,
        "weight_kg": weight_kg,
        "goal": goal,
        "activity_level": activity_level,
        "allergies": allergies,
        "taste_prefs": taste_prefs,
    }
    errors: dict[str, str] = {}
    payload: ProfileIn | None = None
    try:
        payload = ProfileIn(**raw)
    except ValidationError as exc:
        errors = _form_errors(exc)

    if errors or payload is None:
        with SessionLocal() as db:
            profile = get_profile(db, user.id)
            ctx = _profile_ctx(profile)
        ctx["form"] = {**ctx.get("form", {}), **raw}
        return render(request, "pages/me.html", user=user, active="me", errors=errors, **ctx)

    with SessionLocal() as db:
        fresh_user = db.get(User, user.id)
        upsert_profile(db, fresh_user, payload)

    return _redirect("/me?saved=1")


# ---------------------------------------------------------------- 占位页（阶段二起逐步替换）
@router.get("/detect", response_class=HTMLResponse)
def detect_page(request: Request, user: OptionalUser):
    if user is None:
        return _redirect("/login?next=/detect")
    return render(request, "pages/detect.html", user=user, active="detect")


@router.get("/inventory", response_class=HTMLResponse)
def inventory_page(request: Request, user: OptionalUser):
    if user is None:
        return _redirect("/login?next=/inventory")
    return render(request, "pages/placeholder.html", user=user, active="inventory")


@router.get("/recipe", response_class=HTMLResponse)
def recipe_page(request: Request, user: OptionalUser):
    if user is None:
        return _redirect("/login?next=/recipe")
    return render(request, "pages/placeholder.html", user=user, active="recipe")


@router.get("/stats", response_class=HTMLResponse)
def stats_page(request: Request, user: OptionalUser):
    if user is None:
        return _redirect("/login?next=/stats")
    return render(request, "pages/placeholder.html", user=user, active="stats")


@router.get("/styleguide", response_class=HTMLResponse)
def styleguide(request: Request, user: OptionalUser):
    return render(request, "pages/styleguide.html", user=user, active=None)


@router.get("/docs/api", response_class=HTMLResponse)
def api_docs(request: Request):
    return RedirectResponse("/api/docs", status_code=307)
