"""营养学计算：BMI / BMR / TDEE / 宏量营养素目标。

公式来源（论文可引用）：
- BMR：Mifflin-St Jeor (1990)
- 活动系数：FAO/WHO 常用取值
- 蛋白质：1.6 g/kg（减脂期保肌推荐区间 1.6-2.2）
- 脂肪：占总热量 28%
"""
from dataclasses import dataclass, asdict

ACTIVITY_FACTOR = {
    "sedentary": 1.2,
    "light": 1.375,
    "moderate": 1.55,
    "high": 1.725,
}
ACTIVITY_LABEL = {
    "sedentary": "久坐少动",
    "light": "轻度活动",
    "moderate": "中度活动",
    "high": "高度活动",
}
GOAL_LABEL = {
    "lose": "减脂",
    "gain": "增肌",
    "maintain": "维持",
    "glucose": "控糖",
}
GOAL_DELTA = {"lose": -500, "gain": 300, "maintain": 0, "glucose": -200}
FAT_RATIO = 0.28


@dataclass
class Targets:
    bmi: float
    bmi_label: str
    bmr: int
    tdee: int
    kcal: int
    protein_g: int
    fat_g: int
    carb_g: int
    fiber_g: int
    water_ml: int
    calorie_floor_applied: bool

    def dict(self) -> dict:
        return asdict(self)


def bmi_label(bmi: float) -> str:
    if bmi < 18.5:
        return "偏瘦"
    if bmi < 24:
        return "正常"
    if bmi < 28:
        return "偏重"
    return "肥胖"


def compute_targets(age: int, gender: str, height_cm: float, weight_kg: float, goal: str, activity: str) -> Targets:
    age = max(14, min(int(age), 90))
    height_cm = max(120.0, min(float(height_cm), 230.0))
    weight_kg = max(30.0, min(float(weight_kg), 250.0))
    activity = activity if activity in ACTIVITY_FACTOR else "light"
    goal = goal if goal in GOAL_DELTA else "maintain"

    # Mifflin-St Jeor
    base = 10 * weight_kg + 6.25 * height_cm - 5 * age
    bmr = base + (5 if gender == "male" else -161)
    tdee = bmr * ACTIVITY_FACTOR[activity]

    kcal = tdee + GOAL_DELTA[goal]
    # 安全下限：不低于 BMR 的 0.95，避免给出极端节食建议
    floor = bmr * 0.95
    floor_applied = kcal < floor
    if floor_applied:
        kcal = floor
    kcal = round(kcal)

    protein_g = round(1.6 * weight_kg)
    fat_g = round(kcal * FAT_RATIO / 9)
    carb_g = max(round((kcal - protein_g * 4 - fat_g * 9) / 4), 0)
    fiber_g = 25
    water_ml = round(weight_kg * 33 / 50) * 50

    bmi = round(weight_kg / ((height_cm / 100) ** 2), 1)
    return Targets(
        bmi=bmi,
        bmi_label=bmi_label(bmi),
        bmr=round(bmr),
        tdee=round(tdee),
        kcal=kcal,
        protein_g=protein_g,
        fat_g=fat_g,
        carb_g=carb_g,
        fiber_g=fiber_g,
        water_ml=water_ml,
        calorie_floor_applied=floor_applied,
    )
