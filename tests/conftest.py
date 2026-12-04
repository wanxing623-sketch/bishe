"""测试配置：使用独立数据库，避免污染开发库。"""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

# 必须在导入 app 之前设置环境变量
_TMP_DB = Path(tempfile.gettempdir()) / "zhixian_test.db"
os.environ["DATABASE_URL"] = f"sqlite+pysqlite:///{_TMP_DB}"
os.environ["SECRET_KEY"] = "test-secret-key-for-pytest-32-bytes-long"
