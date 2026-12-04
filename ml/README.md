# ml · 训练代码与数据（与后端解耦）

```
ml/
├── datasets/
│   ├── freshness/     # 鲜度三级：fresh / half / spoiled
│   └── parts/         # 部位四分类：五花 / 里脊 / 前腿 / 后腿
├── training/          # 训练脚本（阶段四）
└── exported_models/   # 训练产物，后端 ml_service 直接读取
```

## 约定

- 训练脚本不依赖 `backend/` 内任何代码，可用独立的 `torch` 环境运行。
- 导出模型统一放 `exported_models/`，命名：`freshness_effnetb0.pt`、`parts_mnv3.pt`。
- 数据集与权重体积大，已在 `.gitignore` 中排除，不入库。

## 阶段四待补脚本

1. `training/prepare_dataset.py`：合并 Kaggle 数据集 + 自采数据，8:1:1 划分
2. `training/train_freshness.py`：EfficientNet-B0 迁移学习，输出混淆矩阵 / 分类报告 / 训练曲线
3. `training/train_parts.py`：MobileNetV3 四分类
4. `training/export_onnx.py`：可选 ONNX 加速

产物放入 `exported_models/` 后，`backend/app/services/ml_service.py` 的 `predict()`
改为加载权重即可，接口返回结构不变。
