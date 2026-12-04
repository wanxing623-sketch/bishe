# 里程碑与验收对照

对应开发计划书的阶段划分。每阶段完成后勾选，并把验收证据（截图 / 测试输出）附在论文附录。

## 阶段一 · Web 骨架（第 1–2 周）✅

| 验收项 | 状态 | 证据 |
|---|---|---|
| `GET /api/ping` 返回 pong | ✅ | `curl /api/ping`，`tests/test_api.py::test_ping_contract` |
| 上传图片返回可访问 URL | ✅ | `tests/test_api.py::test_upload_returns_accessible_url` |
| 注册 → 登录 → 填档案 → 我的页显示四项目标 | ✅ | `tests/test_api.py::test_profile_saved_and_targets_rendered` |
| 公式结果与手算一致 | ✅ | `tests/test_nutrition.py`（9 例，含 Müller 手册数值校验） |
| 除登录注册外全部鉴权 | ✅ | `tests/test_api.py::test_api_requires_auth` |
| 统一响应格式 | ✅ | `/api/ping`、错误分支均符合 `{code,message,data}` |
| 表单错误保留用户输入 | ✅ | `test_profile_validation_message` |
| 移动端适配（底栏 + safe-area） | ✅ | `layout.css` 断点 860px |

## 阶段二 · 功能块（Mock 版）（第 3–5 周）

- [ ] M2a 检测：结果落库 `detection_record`、历史列表、低置信度手动兜底
- [ ] M6 库存：`inventory_item` 双通道入库、临期排序与变色
- [ ] M7 SPC：`waste_record` 聚合、帕累托图、控制图、规则洞察

> 骨架已就绪：`/detect` 页交互与上传压缩、`/inventory` `/stats` 路由与占位说明、
> `ml_service.predict()` 契约、`/api/detect` 落盘逻辑。

## 阶段三 · LLM 与营养库（第 6–7 周）

- [ ] M4 切配：`/api/cutting-guide` + `cutting_cache` + 模板兜底
- [ ] M5 菜谱：`nutrition_fact` / `recipe` / `recipe_ingredient` 导入脚本 + 匹配接口

## 阶段四 · 模型训练（第 8–11 周）

- [ ] M2b 鲜度三级分类（EfficientNet-B0），验证集 ≥ 90%
- [ ] M3 部位四分类（MobileNetV3），测试集 ≥ 90%
- [ ] 跨数据集泛化实验（自采 500 张）
- [ ] `ml_service.predict()` 切换为真实权重，接口结构不变

## 阶段五 · 集成联调（第 12–14 周）

- [ ] Mock 替换、端到端回归、单张推理 < 3s

## 阶段六 · 论文与打包（第 15–20 周）

- [ ] PWA manifest + Service Worker
- [ ] 论文图表（训练曲线、混淆矩阵、帕累托图、控制图）

## 训练与开发并行

第 3 周即完成自采拍摄（猪 4 部位 × ≥120 张），不要等 Web 全做完。
拍完先按 `ml/datasets/部位名/` 归档，脚本见 `ml/README.md`（阶段四补充）。
