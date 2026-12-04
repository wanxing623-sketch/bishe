"""营养目标计算的手算校验（对应 M1 验收标准）。"""

from __future__ import annotations

import pytest

from app.services.nutrition import calc_macro_targets


def test_bmr_mifflin_male():
    # BMR = 10*70 + 6.25*175 - 5*25 + 5 = 700 + 1093.75 - 125 + 5 = 1673.75
    t = calc_macro_targets(gender="male", age=25, height_cm=175, weight_kg=70)
    assert t.bmr == 1674


def test_bmr_mifflin_female():
    # BMR = 10*55 + 6.25*162 - 5*23 - 161 = 550 + 1012.5 - 115 - 161 = 1286.5
    t = calc_macro_targets(gender="female", age=23, height_cm=162, weight_kg=55)
    assert t.bmr == 1286  # round(1286.5) 按银行家舍入取偶


def test_lose_fat_is_tdee_minus_500():
    t = calc_macro_targets(
        gender="male", age=24, height_cm=172, weight_kg=63.5, goal="lose_fat", activity_level="light"
    )
    # TDEE = 1595.25 * 1.375 = 2193.5 -> 2193（银行家舍入）；减脂 -500
    assert t.tdee == 2193
    assert t.kcal_target == 1693


def test_gain_muscle_is_tdee_plus_300():
    t = calc_macro_targets(
        gender="male", age=24, height_cm=172, weight_kg=63.5,
        goal="gain_muscle", activity_level="moderate",
    )
    assert t.kcal_target == round(t.bmr * 1.55 + 300)


def test_protein_by_goal_and_weight():
    t = calc_macro_targets(
        gender="male", age=24, height_cm=172, weight_kg=63.5, goal="lose_fat"
    )
    assert t.protein_g == round(63.5 * 1.8)  # 114

    t2 = calc_macro_targets(
        gender="male", age=24, height_cm=172, weight_kg=63.5, goal="maintain"
    )
    assert t2.protein_g == round(63.5 * 1.6)  # 102


def test_macros_sum_to_kcal_target():
    t = calc_macro_targets(
        gender="female", age=27, height_cm=165, weight_kg=58,
        goal="lose_fat", activity_level="moderate",
    )
    total = t.protein_g * 4 + t.fat_g * 9 + t.carbs_g * 4
    assert abs(total - t.kcal_target) <= 6  # 允许取整误差


def test_bmi_categories():
    under = calc_macro_targets(gender="female", age=22, height_cm=170, weight_kg=50)
    normal = calc_macro_targets(gender="female", age=22, height_cm=170, weight_kg=60)
    over = calc_macro_targets(gender="female", age=22, height_cm=170, weight_kg=72)
    obese = calc_macro_targets(gender="female", age=22, height_cm=170, weight_kg=85)
    assert (under.bmi_label, normal.bmi_label, over.bmi_label, obese.bmi_label) == (
        "偏瘦", "正常", "超重", "肥胖"
    )


def test_kcal_floor_guard():
    # 极端小个子减脂时不应低于 1200 kcal 生理下限
    t = calc_macro_targets(
        gender="female", age=30, height_cm=150, weight_kg=40,
        goal="lose_fat", activity_level="sedentary",
    )
    assert t.kcal_target >= 1200


@pytest.mark.parametrize("goal", ["lose_fat", "gain_muscle", "maintain", "control_sugar", "balance"])
def test_all_goals_produce_positive_macros(goal: str):
    t = calc_macro_targets(
        gender="male", age=25, height_cm=175, weight_kg=70, goal=goal
    )
    assert t.protein_g > 0 and t.fat_g > 0 and t.carbs_g > 0
