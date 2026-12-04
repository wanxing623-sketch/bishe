#!/usr/bin/env bash
# 一键启动开发环境：首次运行会自动建虚拟环境、装依赖、生成演示账号
set -euo pipefail
cd "$(dirname "$0")"

PY=${PYTHON:-python3}

if [ ! -d .venv ]; then
  echo "→ 创建虚拟环境 .venv"
  "$PY" -m venv .venv
fi

. .venv/bin/activate
if ! python -c "import fastapi" 2>/dev/null; then
  echo "→ 安装依赖"
  pip install -q --upgrade pip
  pip install -q -r requirements.txt
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo "→ 已根据 .env.example 生成 .env（可按需修改）"
fi

if [ ! -f backend/data/zhixian.db ]; then
  echo "→ 初始化数据库与演示账号"
  python scripts/seed_demo.py
fi

echo "→ 启动：http://localhost:8000   （Ctrl+C 退出）"
cd backend
exec python -m uvicorn app.main:app --reload --host 0.0.0.0 --port "${PORT:-8000}"
