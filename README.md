# 知鲜 · ZhiXian

> 拍一下，知鲜、知切、知吃。

AI 图像驱动的智能食材全生命周期管家 —— 毕业设计 Web 端。
当前进度：**阶段一（M0 工程骨架 + M1 用户系统与健康档案）已完成**，并附带检测流程的交互骨架（Mock 推理）。

---

## 1. 技术选型

| 层 | 选型 | 说明 |
|---|---|---|
| 前端 | **原生 HTML + CSS + 少量 JS，服务端渲染（Jinja2）** | 不用构建链、无框架运行时；表单在禁用 JS 时依然可用 |
| 后端 | Python 3.11 + FastAPI | 与将来挂载 PyTorch 推理同进程 |
| ORM | SQLAlchemy 2.0 | 默认 SQLite，切 MySQL 只改一行 `DATABASE_URL` |
| 认证 | JWT + HttpOnly Cookie | 页面走 Cookie，接口兼容 `Authorization: Bearer` |
| 校验 | Pydantic v2 | 表单与 API 共用同一套 schema |

> 与原计划书（uni-app）的差异：本阶段先用 **纯 Python + HTML** 落地 Web 端，把接口契约、数据表与信息架构固定下来。
> 后续若需转小程序，`/api/*` 契约可直接被 uni-app 复用；页面层是一套可独立替换的表示层。

## 2. 快速开始

```bash
./run.sh            # 首次运行会建虚拟环境、装依赖、初始化演示账号
```

或手动：

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python scripts/seed_demo.py
cd backend && python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

打开 <http://localhost:8000> → 自动跳转登录。

- 演示账号：`demo` / `demo1234`（已填好健康档案）
- 接口文档：<http://localhost:8000/api/docs>
- 视觉规范：<http://localhost:8000/styleguide>

测试：

```bash
pip install -r requirements-dev.txt
python -m pytest          # 27 个用例，覆盖营养公式手算、认证、上传、检测契约、页面渲染
```

## 3. 目录结构

```
.
├── backend/
│   ├── app/
│   │   ├── api/          # 接口路由：auth / profile / detect / system
│   │   ├── core/         # 配置、数据库、鉴权依赖、统一响应、日志
│   │   ├── models/       # SQLAlchemy 模型（user、health_profile）
│   │   ├── schemas/      # Pydantic 请求/响应模型
│   │   ├── services/     # nutrition（公式）、profile（业务）、ml_service（唯一推理入口）
│   │   ├── static/       # CSS 设计令牌与组件、JS 渐进增强、图标
│   │   ├── templates/    # Jinja2 页面
│   │   ├── web.py        # 页面路由（服务端渲染 + 表单校验）
│   │   └── main.py       # 应用入口、中间件、全局异常
│   ├── sql/schema_mysql.sql   # MySQL 8 建表脚本
│   ├── uploads/          # 图片落盘（不入库）
│   └── data/             # SQLite 数据库（不入库）
├── ml/                   # 训练代码 / 数据集 / 导出模型（与后端解耦）
├── tests/                # pytest
├── docs/                 # 架构、接口、设计说明
└── run.sh                # 一键启动
```

## 4. 已实现功能

### M0 工程骨架
- 前后端同仓、统一响应格式 `{"code":0,"message":"success","data":{}}`
- 全局异常处理（业务异常 / 参数校验 / 404 / 500 统一为同一结构）
- 请求日志 + `X-Process-Time-Ms` 响应头
- 通用上传 `POST /api/upload`：落盘到 `uploads/YYYY-MM-DD/`，返回可访问 URL，限制类型与大小
- 静态目录、上传目录挂载，SVG favicon，移动端 safe-area 适配

### M1 用户系统与健康档案
- 注册 / 登录 / 退出，JWT 存 HttpOnly Cookie（7 天），密码 PBKDF2-SHA256（24 万次迭代）
- 所有接口除登录注册外均需鉴权；未登录访问页面自动跳登录并回跳
- 健康档案：年龄、性别、身高、体重、目标、活动量、过敏、口味
- 自动计算并展示 **BMI（含量级判读，WS/T 428-2013）/ BMR（Mifflin-St Jeor）/ TDEE / 每日热量 / 蛋白质 / 脂肪 / 碳水**
  - 减脂 −500 kcal、增肌 +300、控糖 −200、维持与均衡不增减；热量下限保护 1200 kcal
  - 蛋白质 1.4–1.8 g/kg（按目标），脂肪约 27.5% 热量，碳水为剩余热量
- 表单错误就地回填（不丢用户输入），并带实时 BMR/TDEE/BMI 预估

### M2a 检测流程骨架（Mock 推理）
- 检测页：拍照 / 选图 / 拖拽，前端压缩长边至 1024px 后上传
- `POST /api/detect` → `ml_service.predict()` 返回与真实模型一致的结构（食材、类别、部位、鲜度等级、置信度、缺陷、储存/风险/烹饪建议）
- 结果页：大图 + 三色鲜度标签 + 置信度 + 鲜度刻度 + 建议区 + 后续动作入口
- `confidence < 0.6` 判定为 `low_confidence`，接口支持 `manual_ingredient` 手动兜底

> **替换真实模型的唯一改动点**：`backend/app/services/ml_service.py` 的 `predict()`。

## 5. 接口一览

| 方法 | 路径 | 鉴权 | 说明 |
|---|---|---|---|
| GET | `/api/ping` | 否 | 健康检查 |
| POST | `/api/auth/register` | 否 | 注册，返回 token |
| POST | `/api/auth/login` | 否 | 登录，返回 token |
| GET | `/api/auth/me` | 是 | 当前用户 + 档案 + 目标 |
| GET/PUT/POST/DELETE | `/api/profile` | 是 | 健康档案读写 |
| POST | `/api/upload` | 是 | 图片上传，返回 URL |
| POST | `/api/detect` | 是 | 食材检测（Mock） |

页面路由：`/`、`/login`、`/register`、`/me`、`/detect`、`/inventory`、`/recipe`、`/stats`、`/styleguide`。

## 6. 部署到 MySQL

```bash
pip install pymysql
export DATABASE_URL="mysql+pymysql://root:123456@127.0.0.1:3306/zhixian?charset=utf8mb4"
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

表结构亦可用 `backend/sql/schema_mysql.sql` 手工建库（论文附录可直接引用）。

## 7. 后续计划

| 阶段 | 内容 | 状态 |
|---|---|---|
| 一 | M0 骨架 + M1 用户与档案 | ✅ 已完成 |
| 二 | M2a 检测全链路 + M6 库存 + M7 浪费 SPC 看板 | 检测骨架已就绪 |
| 三 | M4 切配（LLM）+ M5 菜谱营养 | 待开始 |
| 四 | M2b 鲜度模型 + M3 部位识别（自采数据） | 待开始 |
| 五 | Mock 接口替换为真实模型、全链路联调 | 待开始 |
| 六 | 论文、PWA 打包 | 待开始 |

设计取舍与依据见 [`docs/DESIGN.md`](docs/DESIGN.md)，架构说明见 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。
