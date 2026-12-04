"""全局配置。

所有可变配置集中在此处，读取 .env（见仓库根目录 .env.example）。
数据库默认使用 SQLite 便于开箱即跑，切换 MySQL 只需改 DATABASE_URL。
"""

from __future__ import annotations

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# backend/app/core/config.py -> backend/
BACKEND_DIR = Path(__file__).resolve().parents[2]
ROOT_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(ROOT_DIR / ".env", BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # ---- 基础信息 ----
    APP_NAME: str = "知鲜"
    APP_NAME_EN: str = "ZHIXIAN"
    APP_VERSION: str = "0.1.0"
    DEBUG: bool = True

    # ---- 安全 ----
    SECRET_KEY: str = "zhixian-dev-secret-key-change-me-in-production-32b"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7  # 7 天
    SESSION_COOKIE_NAME: str = "zx_session"

    # ---- 数据存储 ----
    # 例：mysql+pymysql://root:123456@127.0.0.1:3306/zhixian?charset=utf8mb4
    DATABASE_URL: str = f"sqlite+pysqlite:///{BACKEND_DIR / 'data' / 'zhixian.db'}"
    SQL_ECHO: bool = False

    # ---- 文件上传 ----
    UPLOAD_DIR: Path = BACKEND_DIR / "uploads"
    UPLOAD_MAX_MB: int = 10
    ALLOWED_IMAGE_EXT: tuple[str, ...] = (".jpg", ".jpeg", ".png", ".webp", ".heic")

    # ---- 大模型（M4/M5 使用，本阶段仅占位）----
    LLM_PROVIDER: str = "deepseek"
    LLM_API_KEY: str = ""
    LLM_BASE_URL: str = "https://api.deepseek.com/v1"
    LLM_MODEL: str = "deepseek-chat"

    @property
    def data_dir(self) -> Path:
        return BACKEND_DIR / "data"


settings = Settings()

# 目录就绪
settings.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
settings.data_dir.mkdir(parents=True, exist_ok=True)
