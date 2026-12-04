"""全局配置。所有敏感项走环境变量 / .env，不写死在代码里。"""
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
PROJECT_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=str(BACKEND_DIR / ".env"), extra="ignore")

    app_name: str = "知鲜 KnowFresh"
    debug: bool = True
    api_prefix: str = "/api"

    # 默认用 SQLite 保证开箱即跑；上线换成 MySQL 8：
    # mysql+pymysql://user:pass@127.0.0.1:3306/zhixian?charset=utf8mb4
    database_url: str = f"sqlite:///{BACKEND_DIR / 'zhixian.db'}"

    secret_key: str = "dev-only-change-me-before-deploy"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60 * 24 * 7

    upload_dir: Path = BACKEND_DIR / "uploads"
    max_upload_bytes: int = 8 * 1024 * 1024

    # 首次启动写入演示账号与样例数据，方便答辩/评审直接体验
    seed_demo: bool = True
    demo_username: str = "demo"
    demo_password: str = "zhixian2025"

    cors_origins: str = "*"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
