# 知鲜 KnowFresh

> 拍一下，知鲜、知切、知吃。
> AI 图像驱动的智能食材全生命周期管家 —— 毕业设计 M0 + M1 + 核心闭环的 Web 端实现。

这个仓库当前是可跑通的产品骨架：**登录 → 建健康档案 → 拍照检测 → 放入食材库 → 临期提醒 → 记一餐 → 浪费 SPC 分析** 全链路都是真实数据，只有 AI 推理是 Mock（接口契约已定稿，换模型时前端一行不改）。

---

## 快速启动

```bash
# 1. 后端（零配置，默认 SQLite）
cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --host 0.0.0.0 --port 8000
# API 文档：http://localhost:8000/api/docs

# 2. 前端
cd frontend
npm install
npm run dev          # http://localhost:5173（已代理 /api 与 /uploads 到 8000）
```

演示账号：**demo / zhixian2025**（首次启动自动写入 9 周浪费数据、14 天饮食记录与库存）。

切换到 MySQL 8：复制 `backend/.env.example` 为 `backend/.env`，改 `DATABASE_URL=mysql+pymysql://...`，再 `pip install PyMySQL` 即可，模型层无需改动。

---

## 已完成（对应计划书）

| 计划 | 状态 | 说明 |
| --- | --- | --- |
| M0 工程初始化 | ✅ | 统一目录、CORS、全局异常、请求日志、统一响应、`/api/upload`、`/api/ping` |
| M1 用户系统与健康档案 | ✅ | JWT、注册登录、档案表单、BMI/BMR/TDEE/宏量目标（前后端同一套公式，实时预览） |
| M2a 检测流程（Mock） | ✅ | 上传压缩至长边 1024、结果检验单、缺陷项、低置信度手动兜底、历史台账 |
| M6 库存与临期 | ✅ | 先进先出排序、临期/过期、吃了/扔了、双击联动写 `waste_record` |
| M7 浪费 SPC | ✅ | 帕累托图（含 80% 线）、X 个体值控制图（**基线建限 + 监控判异**）、规则洞察 |
| 摄入看板 | ✅ | 14 天热量/蛋白曲线、目标线、记一餐与删除 |
| M4 切配 / M5 菜谱 | ⬜ 阶段三 | 按钮已就位并标注"第二阶段接入"，不假装能用 |

### 设计取向（为什么长这样）

- **像台账，不像仪表盘**：暖纸底 + 墨色字 + 发丝分隔线，用排版而不是卡片阴影来分级。
- **人因工程优先**：所有状态色都配文字（"今天到期"/"过期 3 天"），不依赖颜色；主按钮 ≥ 38px 可点区；表单错误就地提示；抽屉打开锁定背景滚动。
- **减少 AI 味**：无渐变按钮、无玻璃拟态、无 emoji 图标、无"✨ 智能推荐"式文案；数字用等宽字体、单位小一号；样张与配图使用真实质感照片。
- **诚实的 Mock**：侧栏常驻"推理引擎 · Mock"，检测页标注"待接模型"，未实现的模块明确标注而不是给假按钮。

---

## 目录

```
backend/
├── app/
│   ├── api/        # auth profile detect inventory stats meals system upload
│   ├── models/     # SQLAlchemy 表模型
│   ├── schemas/    # Pydantic 入参校验
│   ├── services/   # ml_service.py（唯一推理文件）/ nutrition.py / catalog.py / seed.py
│   └── core/       # config db security response
├── uploads/        # 图片存储（Git 忽略）
└── main.py
frontend/
├── src/
│   ├── pages/      # Auth Overview Detect Inventory Diet Waste Profile
│   ├── components/ # PageHead FreshTag MeterRow EmptyBlock ToastStack
│   ├── lib/        # api.js format.js
│   ├── stores/     # auth ui
│   └── styles/     # base.scss（设计 token 全在这里）
└── scripts/render-check.mjs   # 无浏览器环境下的页面渲染验收
ml/                 # 训练代码与导出模型（与 Web 解耦，见 ml/README.md）
docs/API.md         # 接口契约、营养公式、SPC 判异口径
```

---

## 验收自测

```bash
# 接口冒烟（后端已启动）
curl -s localhost:8000/api/ping

# 页面渲染验收：真实挂载 Vue + 连接后端，逐页检查运行时错误
cd frontend
npx vite build --config vite.check.config.js
node scripts/render-check.mjs
```

营养公式手算对照见 `docs/API.md`。

---

## 下一步（按计划书阶段三~五）

1. **M4 切配**：`POST /api/cutting-guide` + `cutting_cache`，LLM 只返回 JSON，解析失败走模板兜底。
2. **M5 菜谱**：导入 `nutrition_fact` 与 `recipe_recipe_ingredient`，按"还缺几种食材"排序，营养 = Σ(用量 × 每 100g 值)/100。
3. **M2b/M3 模型**：训练完只替换 `backend/app/services/ml_service.py` 的 `_infer()`，把 `engine` 从 `mock-v0.3` 改为真实模型名，前端会自动去掉"Mock"标签。
4. **阶段六**：PWA manifest + Service Worker，手机"添加到主屏幕"即变应用。

---

## 说明

- 图片、封面样张为 AI 生成素材，仅用于演示，正式发布前请替换为自有拍摄素材。
- 本仓库为课程毕业设计用途，未接入支付、未做多租户隔离以外的权限模型。
