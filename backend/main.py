"""知鲜 KnowFresh —— FastAPI 入口。

启动：cd backend && uvicorn main:app --reload --host 0.0.0.0 --port 8000
文档：http://localhost:8000/docs
"""
from contextlib import asynccontextmanager
import logging
import time

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api import auth, detect, inventory, meals, profile, stats, system, upload
from app.core.config import settings
from app.core.db import SessionLocal, init_db
from app.core.response import fail, ok
from app.services.seed import seed_demo

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("zhixian")

API_PREFIX = settings.api_prefix


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    with SessionLocal() as db:
        seed_demo(db)
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    log.info("知鲜后端就绪，推理引擎：mock")
    yield


app = FastAPI(title=settings.app_name, version="0.1.0", lifespan=lifespan, docs_url="/api/docs", openapi_url="/api/openapi.json")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def access_log(request: Request, call_next):
    started = time.perf_counter()
    response = await call_next(request)
    cost = (time.perf_counter() - started) * 1000
    if request.url.path.startswith(API_PREFIX):
        log.info("%s %s -> %s (%.0fms)", request.method, request.url.path, response.status_code, cost)
    return response


@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException):
    return fail(exc.status_code, str(exc.detail), status_code=exc.status_code)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    field = ".".join(str(p) for p in first.get("loc", []) if p not in ("body", "query"))
    message = first.get("msg", "参数不合法")
    return fail(422, f"{field}：{message}" if field else message, status_code=422)


@app.exception_handler(Exception)
async def unhandled_error(request: Request, exc: Exception):
    log.exception("未处理异常: %s", exc)
    return fail(500, "服务器开小差了，请稍后重试", status_code=500)


@app.get("/api/health")
def health():
    return ok({"ok": True})

for module in (system, auth, profile, upload, detect, inventory, stats, meals):
    app.include_router(module.router, prefix=API_PREFIX)

settings.upload_dir.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=settings.upload_dir), name="uploads")
