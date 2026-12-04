"""营养目标计算：BMI / BMR(Mifflin-St Jeor) / TDEE / 三大宏量营养素目标。

纯函数，无 IO，方便单测与论文中引用公式说明。
"""

from __future__ import annotations

from dataclasses import asdict, dataclass

# 活动系数
ACTIVITY_FACTORS: dict[str, float] = {
    "sedentary": 1.2,   # 久坐
    "light": 1.375,     # 轻度活动（每周 1-3 次）
    "moderate": 1.55,   # 中度
    "high": 1.725,      # 高度
}

ACTIVITY_LABELS: dict[str, str] = {
    "sedentary": "久坐不动",
    "light": "轻度活动",
    "moderate": "中度活动",
    "high": "高度活动",
}

GOAL_LABELS: dict[str, str] = {
    "lose_fat": "减脂",
    "gain_muscle": "增肌",
    "maintain": "维持",
    "control_sugar": "控糖",
    "balance": "均衡饮食",
}

GENDER_LABELS: dict[str, str] = {"male": "男", "female": "女"}

# 目标 -> 每日热量调整量
GOAL_KCAL_DELTA: dict[str, int] = {
    "lose_fat": -500,
    "gain_muscle": 300,
    "maintain": 0,
    "control_sugar": -200,
    "balance": 0,
}

# 目标 -> 每公斤体重蛋白质系数
GOAL_PROTEIN_FACTOR: dict[str, float] = {
    "lose_fat": 1.8,
    "gain_muscle": 1.8,
    "maintain": 1.6,
    "control_sugar": 1.6,
    "balance": 1.4,
}


@dataclass
class NutritionTarget:
    bmi: float
    bmi_label: str
    bmr: int
    tdee: int
    kcal_target: int
    protein_g: int
    fat_g: int
    carbs_g: int
    activity_factor: float
    goal: str
    goal_label: str
    kcal_delta: int

    def to_dict(self) -> dict:
        return asdict(self)


def bmi_label_of(bmi: float) -> str:
    """中国成人 BMI 标准（WS/T 428-2013）。"""
    if bmi < 18.5:
        return "偏瘦"
    if bmi < 24:
        return "正常"
    if bmi < 28:
        return "超重"
    return "肥胖"


def calc_macro_targets(
    *,
    gender: str,
    age: int,
    height_cm: float,
    weight_kg: float,
    goal: str = "maintain",
    activity_level: str = "light",
) -> NutritionTarget:
    height_m = height_cm / 100.0
    bmi = weight_kg / (height_m**2) if height_m > 0 else 0.0

    # Mifflin-St Jeor
    base = 10 * weight_kg + 6.25 * height_cm - 5 * age
    bmr = base + (5 if gender == "male" else -161)

    factor = ACTIVITY_FACTORS.get(activity_level, 1.375)
    tdee = bmr * factor
    delta = GOAL_KCAL_DELTA.get(goal, 0)
    kcal_target = max(1200.0, tdee + delta)  # 生理下限保护

    protein_g = weight_kg * GOAL_PROTEIN_FACTOR.get(goal, 1.6)
    # 脂肪占总热量 25%~30%，取 27.5% 中值
    fat_g = kcal_target * 0.275 / 9
    carb_kcal = kcal_target - protein_g * 4 - fat_g * 9
    carbs_g = max(carb_kcal, 0) / 4

    return NutritionTarget(
        bmi=round(bmi, 1),
        bmi_label=bmi_label_of(bmi),
        bmr=round(bmr),
        tdee=round(tdee),
        kcal_target=round(kcal_target),
        protein_g=round(protein_g),
        fat_g=round(fat_g),
        carbs_g=round(carbs_g),
        activity_factor=factor,
        goal=goal,
        goal_label=GOAL_LABELS.get(goal, goal),
        kcal_delta=delta,
    )
