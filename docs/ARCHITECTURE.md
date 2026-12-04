# 架构说明

## 分层

```
浏览器
  │  页面请求（HTML，表单 POST/303 重定向）
  ▼
web.py  ── Jinja2 模板 ── static/{css,js}
  │  渲染上下文（user / target / errors）
  ▼
api/*   ── Pydantic 校验 ── core/responses（统一 {"code","message","data"}）
  │
  ▼
services/*  （nutrition 纯函数 / profile 业务 / ml_service 推理唯一入口）
  │
  ▼
models/*  ── SQLAlchemy 2.0 ── SQLite | MySQL
```

设计原则：

1. **页面与接口分离但共享领域逻辑**：`/me` 页面与 `/api/profile` 走同一个 `services/profile.py`，公式只有一份实现，不会出现"页面数字和接口数字不一致"。
2. **推理代码单点收敛**：全部 AI 相关代码只在 `services/ml_service.py`，Mock 与真实模型切换只改这个文件。
3. **认证方式兼容双端**：页面用 HttpOnly Cookie（防 XSS 读取），接口额外接受 `Authorization: Bearer`，便于将来小程序/第三方调用。
4. **异常出口统一**：`BizError` 抛业务异常，全局处理器统一转换成约定结构；页面侧遇到未登录用 303 跳转而不是抛错误页。

## 数据模型（阶段一）

```
user 1 ──── 1 health_profile
```

- `user`：`username`（唯一）、`password_hash`（PBKDF2-SHA256$240000$salt$digest）、`nickname`、`last_login_at`、时间戳
- `health_profile`：`user_id`（唯一外键，级联删除）、身体数据、目标、活动量、过敏、口味、时间戳

营养目标**不落库**，每次读取时按公式实时计算。原因：公式与目标映射会随论文迭代调整，存派生值反而要处理一致性；计算是 O(1) 纯函数。

## 认证流程

```
注册/登录 → 生成 JWT（sub=user_id, exp=7d）
         → Set-Cookie zx_session（HttpOnly, SameSite=Lax, Path=/）
页面请求 → core/deps.py 取 Cookie 或 Bearer → 解 JWT → 查 user
         → 有效则注入 CurrentUser / OptionalUser
```

- `OptionalUser`：页面用，未登录返回 `None`，由页面决定跳转
- `CurrentUser`：接口用，未登录抛 `BizError(401)`

Cookie 的 `secure` 在 `web.py::_redirect` 中显式写为 `False` 以便内网/本地 HTTP 演示，**HTTPS 部署时必须改为 `True`**。

## 上传与存储

- `POST /api/upload`：校验扩展名与大小（默认 10MB）→ 存 `backend/uploads/YYYY-MM-DD/{user_id}_{随机}.png` → 返回 `/uploads/...`
- `POST /api/detect`：存 `backend/uploads/detect/`，然后交给 `ml_service.predict(path)`
- 静态挂载：`/uploads`（用户内容）与 `/static`（前端资源）分离，便于将来把 uploads 换成对象存储/CDN

## 阶段二接入点

| 待接入 | 现有钩子 |
|---|---|
| 检测记录持久化 | 新建 `models/detection.py`，`api/detect.py` 中写库；页面 `/detect` 已有结果区 |
| 库存 | `pages/home.html` 的"优先处理"区块预留位置，注释标注替换点 |
| 浪费 SPC | `/stats` 占位页，`ECharts` 通过 CDN 或本地包引入 |
| LLM | `core/config.py` 已预留 `LLM_*` 配置，`services/` 新增 `llm_service.py` |

## 性能与容量（毕设规模）

- 单进程 Uvicorn + SQLAlchemy 连接池（`pool_pre_ping`），SQLite 开 WAL，读多写少场景足够
- 图片落本地磁盘；推理与后端同进程，避免序列化开销
- 若接 PyTorch 模型，用 `torch.set_num_threads(2)` 并考虑将推理放到 `run_in_threadpool`（FastAPI 默认对同步路由已是线程池执行）
