# 知鲜 API 约定

统一响应：`{"code": 0, "message": "success", "data": ...}`；错误时 `code` 非 0，HTTP 状态同步。
除 `/api/auth/*`、`/api/ping`、`/api/meta` 外，全部接口需 `Authorization: Bearer <token>`。

| 模块 | 方法 | 路径 | 说明 |
| --- | --- | --- | --- |
| 系统 | GET | `/api/ping` | 健康检查，M0 验收用 |
| 系统 | GET | `/api/meta` | 品类/食材/样张/丢弃原因等下拉数据 |
| 认证 | POST | `/api/auth/register` | 注册并直接签发 token |
| 认证 | POST | `/api/auth/login` | 登录 |
| 认证 | GET | `/api/auth/me` | 当前用户 |
| 档案 | GET/PUT | `/api/profile` | 健康档案；PUT 后返回重算的营养目标 |
| 上传 | POST | `/api/upload` | 通用图片上传，返回 `/uploads/...` |
| 检测 | POST | `/api/detect` | 上传图片 → 结构化评估（当前 Mock） |
| 检测 | POST | `/api/detect/manual` | 低置信度兜底：手动指定食材后重算 |
| 检测 | GET | `/api/detect/history` | 检验台账 |
| 检测 | GET/DELETE | `/api/detect/{id}` | 详情 / 删除 |
| 库存 | GET | `/api/inventory?status=active` | 按剩余天数升序 |
| 库存 | GET | `/api/inventory/priority` | 「优先吃这些」 |
| 库存 | POST | `/api/inventory` | 新增（按品类自动填保质期） |
| 库存 | PATCH | `/api/inventory/{id}` | 修改 |
| 库存 | POST | `/api/inventory/{id}/consume` | 吃了 → 扣减/置为已消耗 |
| 库存 | POST | `/api/inventory/{id}/waste` | 扔了 → 写浪费记录 |
| 统计 | GET | `/api/stats/waste?period=month` | 帕累托 + 控制图 + 规则洞察 |
| 统计 | GET | `/api/stats/intake?days=14` | 每日摄入 vs 目标 |
| 统计 | GET | `/api/stats/overview` | 首页聚合 |
| 饮食 | GET/POST | `/api/meals` | 饮食流水 / 记一餐 |
| 饮食 | DELETE | `/api/meals/{id}` | 删除 |

## 营养计算（M1 验收口径）

- BMI = 体重 / 身高²
- BMR（Mifflin-St Jeor）：
  - 男：`10w + 6.25h − 5a + 5`
  - 女：`10w + 6.25h − 5a − 161`
- TDEE = BMR × 活动系数（1.2 / 1.375 / 1.55 / 1.725）
- 每日热量 = TDEE + 目标偏移（减脂 −500，增肌 +300，控糖 −200，维持 0），下限为 BMR×0.95
- 蛋白质 1.6 g/kg；脂肪占总热量 28%；碳水 = 剩余热量 / 4

手算校验示例（demo 账号）：24 岁 / 女 / 165 cm / 56 kg / 轻度活动 / 减脂
- BMR = 10×56 + 6.25×165 − 5×24 − 161 = 1310
- TDEE = 1310 × 1.375 ≈ 1802
- 目标 = 1302 kcal，蛋白 90 g，脂肪 41 g，碳水 141 g

## SPC 控制图口径（论文可写）

10 周窗口：前 6 周作为**基线期**计算中心线 CL 与 σ（样本标准差），
后 4 周作为**监控期**，单点超出 `CL ± 3σ` 即判异。这样避免"用全部数据建限再判异"的事后偏差。
