# 接口约定

## 统一响应

```json
{ "code": 0, "message": "success", "data": {} }
```

- 成功 `code = 0`；失败为非 0，并配合 HTTP 状态码。
- 业务错误码：`1001` 用户名被占用、`1002` 账号密码错误、`1400` 参数为空、`1404` 不存在、
  `1413` 文件过大、`1415` 类型不支持、`1422` 参数校验失败、`1500` 服务端异常。

## 鉴权

- 页面：服务端下发 `zx_session`（HttpOnly / SameSite=Lax / 7 天）。
- 接口：同一 Cookie 生效，也可用 `Authorization: Bearer <token>`。
- 未登录调用受保护接口返回 `401` + `{"code":401,"message":"登录状态已失效，请重新登录"}`。

## 接口清单

### GET /api/ping

```json
{"code":0,"message":"success","data":{"pong":true,"app":"知鲜","version":"0.1.0"}}
```

### POST /api/auth/register

请求 `application/json`：

```json
{"username":"demo2","password":"abc123","nickname":"小知"}
```

约束：`username` 3–32 位字母/数字/下划线；`password` ≥ 6 位。
响应 `data`：`{"token":"...","user":{"id":1,"username":"demo2","nickname":"小知"}}`

### POST /api/auth/login

```json
{"username":"demo2","password":"abc123"}
```

`data` 同上；错误 `1002 / 401`。

### GET /api/auth/me

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "id": 2, "username": "demo2", "nickname": "小知",
    "has_profile": true,
    "profile": { "age": 24, "gender": "male", "height_cm": 172.0, "weight_kg": 63.5,
                  "goal": "lose_fat", "activity_level": "light",
                  "allergies": "花生, 虾", "taste_prefs": "清淡",
                  "target": { "...": "见下" }, "updated_at": "2026-12-04T06:05" },
    "target": { "...": "同 profile.target，便于直接取用" }
  }
}
```

### 营养目标对象

```json
{
  "bmi": 21.5, "bmi_label": "正常",
  "bmr": 1595, "tdee": 2193,
  "kcal_target": 1693,
  "protein_g": 114, "fat_g": 52, "carbs_g": 193,
  "activity_factor": 1.375,
  "goal": "lose_fat", "goal_label": "减脂", "kcal_delta": -500
}
```

### GET / PUT / POST / DELETE /api/profile

`PUT` 请求体：

```json
{"age":24,"gender":"male","height_cm":172,"weight_kg":63.5,
 "goal":"lose_fat","activity_level":"light",
 "allergies":"花生, 虾","taste_prefs":"清淡"}
```

枚举：

- `gender`: `male` | `female`
- `goal`: `lose_fat` 减脂 | `gain_muscle` 增肌 | `maintain` 维持 | `control_sugar` 控糖 | `balance` 均衡
- `activity_level`: `sedentary` | `light` | `moderate` | `high`

### POST /api/upload

`multipart/form-data`，字段 `file`。支持 jpg/jpeg/png/webp/heic，≤ 10MB。

```json
{"code":0,"message":"success","data":{"url":"/uploads/2026-12-04/2_faf759bb75f6.png","size":74321}}
```

### POST /api/detect

`multipart/form-data`：

- `file`（必填）
- `manual_ingredient`（可选，低置信度时用户手动指定的食材名）

响应 `data`：

```json
{
  "ingredient": "猪五花肉",
  "category": "肉类",
  "part": "五花",
  "freshness_level": "新鲜",
  "freshness_score": 3,
  "confidence": 0.92,
  "defects": [],
  "storage_advice": "冷藏 0-4℃ 保存，建议 2 天内食用；如需更久请分装冷冻。",
  "risk_tips": "表面轻微血水属正常现象，若发黏或有酸味则不建议食用。",
  "cooking_advice": "适合红烧、回锅；切 3cm 见方块，冷水下锅焯去浮沫。",
  "image_url": "/uploads/detect/2_123.png",
  "low_confidence": false
}
```

`freshness_level` ∈ `新鲜 | 半新鲜 | 不新鲜`（与 M2b 三级分类模型一一对应，不使用 0–100 分回归）。
`confidence < 0.6` 时 `low_confidence = true`，前端提示用户手动选择食材后重新生成建议。

## 约定

1. 所有接口以 `/api/` 开头，除 `ping`、`register`、`login` 外均需鉴权。
2. 表名下划线命名，均含 `created_at`（`health_profile` 另含 `updated_at`）。
3. 图片上传统一走 `/api/upload`，磁盘路径 `backend/uploads/`。
4. AI 推理代码只存在于 `backend/app/services/ml_service.py`。
