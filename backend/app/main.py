"""知鲜 Web 端入口。

启动：cd backend && uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from app.api import auth, detect, profile, system
from app.core.config import BACKEND_DIR, settings
from app.core.db import init_db
from app.core.logging_conf import get_logger, setup_logging
from app.core.responses import BizError
from app.web import router as web_router

setup_logging()
log = get_logger("zhixian")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    log.info("%s v%s 启动 | DB=%s", settings.APP_NAME, settings.APP_VERSION, settings.DATABASE_URL)
    yield


app = FastAPI(
    title=f"{settings.APP_NAME} API",
    version=settings.APP_VERSION,
    description="AI 图像驱动的智能食材全生命周期管家 · 后端接口",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"] if settings.DEBUG else [],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def access_log(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    cost = (time.perf_counter() - start) * 1000
    if request.url.path.startswith("/api"):
        log.info("%s %s -> %s (%.1fms)", request.method, request.url.path, response.status_code, cost)
    response.headers["X-Process-Time-Ms"] = f"{cost:.1f}"
    return response


# ---- 异常统一为 {"code","message","data"} ----
@app.exception_handler(BizError)
async def _biz_error(_: Request, exc: BizError):
    return JSONResponse(
        status_code=exc.status_code,
        content={"code": exc.code, "message": exc.message, "data": None},
    )


@app.exception_handler(RequestValidationError)
async def _validation_error(_: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    field = ".".join(str(x) for x in first.get("loc", []) if x != "body")
    return JSONResponse(
        status_code=422,
        content={
            "code": 1422,
            "message": f"参数校验失败：{field} {first.get('msg', '')}".strip(),
            "data": exc.errors(),
        },
    )


@app.exception_handler(404)
async def _not_found(request: Request, _exc):
    if request.url.path.startswith("/api"):
        return JSONResponse(status_code=404, content={"code": 1404, "message": "接口不存在", "data": None})
    from app.web import render

    return render(request, "pages/404.html", user=None, active=None, status_code=404)


@app.exception_handler(500)
async def _server_error(request: Request, exc):
    log.exception("未处理异常 %s", request.url.path)
    if request.url.path.startswith("/api"):
        return JSONResponse(
            status_code=500,
            content={"code": 1500, "message": "服务器开小差了，请稍后再试", "data": None},
        )
    from app.web import render

    return render(request, "pages/500.html", user=None, active=None, status_code=500)


# ---- 路由 ----
app.include_router(system.router)
app.include_router(auth.router)
app.include_router(profile.router)
app.include_router(detect.router)
app.include_router(web_router)

app.mount("/static", StaticFiles(directory=str(BACKEND_DIR / "app" / "static")), name="static")
app.mount("/uploads", StaticFiles(directory=str(settings.UPLOAD_DIR)), name="uploads")


@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    return RedirectResponse("/static/img/favicon.svg", status_code=307)
