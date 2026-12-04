"""接口与页面冒烟测试（阶段一验收）。"""

from __future__ import annotations

import io
import struct
import zlib

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.db import Base, engine
from app.main import app


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "UPLOAD_DIR", tmp_path / "uploads")
    settings.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    with TestClient(app) as c:
        yield c
    Base.metadata.drop_all(bind=engine)


def tiny_png() -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        body = tag + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

    raw = b"".join(b"\x00" + bytes([200, 120, 90]) * 8 for _ in range(8))
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", 8, 8, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw))
        + chunk(b"IEND", b"")
    )


def register(client, username="tester", password="abc123"):
    return client.post(
        "/register",
        data={"username": username, "password": password, "password2": password, "nickname": "测试"},
        follow_redirects=False,
    )


def test_ping_contract(client):
    r = client.get("/api/ping")
    assert r.status_code == 200
    body = r.json()
    assert body["code"] == 0 and body["data"]["pong"] is True


def test_root_redirects_when_anonymous(client):
    r = client.get("/", follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"].startswith("/login")


def test_register_login_and_cookie_session(client):
    assert register(client).status_code == 303
    me = client.get("/api/auth/me").json()
    assert me["code"] == 0 and me["data"]["username"] == "tester"
    assert me["data"]["has_profile"] is False

    client.post("/logout", follow_redirects=False)
    assert client.get("/api/auth/me").status_code == 401

    r = client.post("/login", data={"username": "tester", "password": "abc123"}, follow_redirects=False)
    assert r.status_code == 303
    assert client.get("/api/auth/me").json()["code"] == 0


def test_duplicate_username_shows_inline_error(client):
    register(client)
    client.post("/logout", follow_redirects=False)
    r = register(client, username="tester")
    assert r.status_code == 200
    assert "该用户名已被占用" in r.text


def test_wrong_password_keeps_user_on_page(client):
    register(client)
    client.post("/logout", follow_redirects=False)
    r = client.post("/login", data={"username": "tester", "password": "wrong"}, follow_redirects=False)
    assert r.status_code == 200 and "用户名或密码不正确" in r.text


def test_profile_saved_and_targets_rendered(client):
    register(client)
    r = client.post(
        "/me",
        data={
            "age": "24", "gender": "male", "height_cm": "172", "weight_kg": "63.5",
            "goal": "lose_fat", "activity_level": "light",
            "allergies": "花生", "taste_prefs": "清淡",
        },
        follow_redirects=False,
    )
    assert r.status_code == 303 and r.headers["location"] == "/me?saved=1"

    data = client.get("/api/profile").json()["data"]
    assert data["target"]["kcal_target"] == 1693
    assert data["target"]["protein_g"] == 114

    page = client.get("/me").text
    assert "1693" in page and "114" in page


def test_profile_validation_message(client):
    register(client)
    r = client.post(
        "/me",
        data={"age": "24", "gender": "male", "height_cm": "300", "weight_kg": "63.5",
              "goal": "maintain", "activity_level": "light"},
        follow_redirects=False,
    )
    assert r.status_code == 200 and "身高需在 120-230cm 之间" in r.text


def test_api_requires_auth(client):
    assert client.get("/api/profile").status_code == 401
    assert client.post("/api/upload").status_code == 401


def test_upload_returns_accessible_url(client):
    register(client)
    r = client.post("/api/upload", files={"file": ("a.png", tiny_png(), "image/png")})
    body = r.json()
    assert body["code"] == 0
    url = body["data"]["url"]
    assert url.startswith("/uploads/")
    # 静态目录在启动时挂载，测试中替换了上传根目录，这里直接校验落盘
    assert (settings.UPLOAD_DIR / url.removeprefix("/uploads/")).is_file()


def test_upload_rejects_non_image(client):
    register(client)
    r = client.post("/api/upload", files={"file": ("a.txt", b"hi", "text/plain")})
    assert r.status_code == 415 and r.json()["code"] == 1415


def test_detect_returns_contract(client):
    register(client)
    r = client.post("/api/detect", files={"file": ("a.png", tiny_png(), "image/png")})
    data = r.json()["data"]
    for key in (
        "ingredient", "category", "part", "freshness_level", "freshness_score",
        "confidence", "defects", "storage_advice", "risk_tips", "cooking_advice",
    ):
        assert key in data
    assert data["freshness_level"] in ("新鲜", "半新鲜", "不新鲜")
    assert (settings.UPLOAD_DIR / data["image_url"].removeprefix("/uploads/")).is_file()


def test_detect_manual_override_low_confidence(client):
    register(client)
    r = client.post(
        "/api/detect",
        files={"file": ("a.png", tiny_png(), "image/png")},
        data={"manual_ingredient": "牛里脊"},
    )
    data = r.json()["data"]
    assert data["ingredient"] == "牛里脊" and data["confidence"] == 1.0
    assert data["low_confidence"] is False


def test_pages_render_for_logged_in_user(client):
    register(client)
    for path, marker in [
        ("/", "今日目标"),
        ("/detect", "拍照检测"),
        ("/inventory", "库存管理"),
        ("/recipe", "菜谱与营养"),
        ("/stats", "浪费分析"),
        ("/styleguide", "视觉规范"),
    ]:
        r = client.get(path)
        assert r.status_code == 200, path
        assert marker in r.text, path


def test_404_pages(client):
    assert client.get("/no-such-page").status_code == 404
    api = client.get("/api/no-such-endpoint")
    assert api.status_code == 404 and api.json()["code"] == 1404
