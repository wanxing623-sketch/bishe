# ml/ —— 训练代码与模型产物（与后端解耦）

后端只通过 `backend/app/services/ml_service.py` 这一个文件与模型打交道，
所以这里怎么迭代都不影响 Web。

## 目录约定

```
ml/
├── datasets/           # 数据（不进 Git）
│   ├── freshness/      # 鲜度三级：fresh / half / spoiled
│   └── parts/          # 猪肉部位自采：五花 / 里脊 / 前腿 / 后腿
├── training/           # 训练脚本（阶段四补）
└── exported_models/    # 训练产物，后端读取
```

## 第二阶段（M2b/M3）接入顺序

1. 训练鲜度三级分类（EfficientNet-B0 迁移学习），导出 `freshness_b0.pt`
2. 训练食材 20 类分类，导出 `ingredient_b0.pt`
3. 训练部位四分类（自采数据），导出 `part_mnv3.pt`
4. 修改 `ml_service._infer()`：加载权重 → 预处理 → 返回与现在**完全相同**的字段结构
5. 前端只需把「Mock 推理」标签改为读取 `is_mock` 字段自动切换（已就位）

## 与 mock 的字段契约

```python
{
  "ingredient": "猪五花肉", "category": "肉类", "part": "五花",
  "freshness_level": "半新鲜", "freshness_score": 66, "confidence": 0.88,
  "defects": [{"label": "边缘氧化变色", "severity": "中"}],
  "storage_advice": "...", "risk_tips": "...", "cooking_advice": "...",
  "detail": "...", "shelf_life_days": 2, "storage": "冷藏",
  "price_ref": 16, "engine": "mock-v0.3", "is_mock": True
}
```
