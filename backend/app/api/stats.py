"""M7 浪费 SPC 分析 + 摄入看板。

把工业质量管理的 SPC 思维挪到家庭食材浪费上：
- 帕累托图：找出贡献 80% 浪费的少数品类
- 控制图（X 个体值）：按周浪费金额，均值 ± 3σ 判异
"""
from __future__ import annotations

import math
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.response import ok
from app.core.security import get_current_user
from app.models.inventory import MealRecord, WasteRecord
from app.models.user import User
from app.services.nutrition import compute_targets
from app.services.seed import ensure_profile

router = APIRouter(prefix="/stats", tags=["stats"])


def _period_days(period: str) -> int:
    return {"week": 7, "month": 30, "quarter": 90}.get(period, 30)


@router.get("/waste")
def waste_stats(
    period: str = Query(default="month", pattern="^(week|month|quarter)$"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    days = _period_days(period)
    start = datetime.utcnow() - timedelta(days=days)
    rows = db.scalars(
        select(WasteRecord).where(WasteRecord.user_id == user.id, WasteRecord.created_at >= start)
    ).all()
    # 控制图需要固定 10 周窗口，不能用 period 截断，否则前几周永远是空的
    ctrl_start = datetime.combine(date.today() - timedelta(days=70), datetime.min.time())
    ctrl_rows = db.scalars(
        select(WasteRecord).where(WasteRecord.user_id == user.id, WasteRecord.created_at >= ctrl_start)
    ).all()

    by_category: dict[str, dict] = {}
    for r in rows:
        bucket = by_category.setdefault(r.category, {"category": r.category, "amount": 0.0, "count": 0})
        bucket["amount"] = round(bucket["amount"] + r.amount, 1)
        bucket["count"] += 1

    total_amount = round(sum(b["amount"] for b in by_category.values()), 1)
    ordered = sorted(by_category.values(), key=lambda b: b["amount"], reverse=True)
    cumulative = 0.0
    for b in ordered:
        cumulative += b["amount"]
        b["share"] = round(b["amount"] / total_amount * 100, 1) if total_amount else 0
        b["cumulative"] = round(cumulative / total_amount * 100, 1) if total_amount else 0
    pareto_cut = next((b["category"] for b in ordered if b["cumulative"] >= 80), ordered[0]["category"] if ordered else "")

    by_reason: dict[str, dict] = {}
    for r in rows:
        bucket = by_reason.setdefault(r.reason, {"reason": r.reason, "amount": 0.0, "count": 0})
        bucket["amount"] = round(bucket["amount"] + r.amount, 1)
        bucket["count"] += 1
    reasons = sorted(by_reason.values(), key=lambda b: b["amount"], reverse=True)

    # 控制图：按周聚合金额。用前 6 周建立基线控制限，后 4 周作为监控期判异
    week_start = date.today() - timedelta(days=(date.today().weekday() + 1) % 7)
    weeks: list[dict] = []
    for i in range(9, -1, -1):
        w_start = week_start - timedelta(weeks=i)
        w_end = w_start + timedelta(weeks=1)
        amount = sum(
            r.amount
            for r in ctrl_rows
            if w_start <= r.created_at.date() < w_end
        )
        weeks.append(
            {
                "label": f"{w_start.month}/{w_start.day}",
                "start": w_start.isoformat(),
                "amount": round(amount, 1),
                "phase": "",
            }
        )

    baseline = [w["amount"] for w in weeks[:6]]
    mean = round(sum(baseline) / len(baseline), 1) if baseline else 0
    sigma = 0.0
    if len(baseline) > 1:
        sigma = round(math.sqrt(sum((v - mean) ** 2 for v in baseline) / (len(baseline) - 1)), 2)
    ucl = round(mean + 3 * sigma, 1)
    lcl = max(round(mean - 3 * sigma, 1), 0)

    for idx, w in enumerate(weeks):
        w["phase"] = "baseline" if idx < 6 else "monitor"
        if idx >= 6 and w["amount"] > ucl:
            w["signal"] = "above"
        elif idx >= 6 and w["amount"] < lcl:
            w["signal"] = "below"
        else:
            w["signal"] = ""

    outliers = [w for w in weeks[6:] if w["amount"] > ucl]

    by_count = sorted(ordered, key=lambda b: b["count"], reverse=True)
    insights = _insights(ordered, by_count, total_amount, pareto_cut, outliers, weeks, reasons)

    return ok(
        {
            "period": period,
            "total_amount": total_amount,
            "total_count": len(rows),
            "pareto": ordered,
            "pareto_cut": pareto_cut,
            "reasons": reasons,
            "control": {
                "weeks": weeks,
                "mean": mean,
                "sigma": sigma,
                "ucl": ucl,
                "lcl": lcl,
                "baseline_weeks": 6,
                "outliers": len(outliers),
                "signals": [w["label"] for w in outliers],
            },
            "insights": insights,
        }
    )


def _insights(pareto, by_count, total, cut, outliers, weeks, reasons) -> list[dict]:
    out: list[dict] = []
    if total <= 0:
        return [{"type": "neutral", "title": "这段时间没有浪费记录", "body": "保持住，比任何优化都有效。"}]
    if pareto:
        lead = pareto[0]
        out.append(
            {
                "type": "warn",
                "title": f"{lead['category']}贡献了 {lead['share']}% 的浪费金额",
                "body": f"属于典型的“少数关键项”。下次买{lead['category']}时把分量减半，预计每周可省约 {round(lead['amount'] / 4, 1)} 元。",
            }
        )
    if by_count and by_count[0]["count"] >= 3 and by_count[0]["category"] != pareto[0]["category"]:
        freq = by_count[0]
        out.append(
            {
                "type": "neutral",
                "title": f"{freq['category']}是丢弃频次最高的品类（{freq['count']} 次）",
                "body": f"但它只占金额的 {freq['share']}%——单次损失小、频次高。把每次购买量减半，比省着吃更有效。",
            }
        )
    if outliers:
        out.append(
            {
                "type": "alert",
                "title": f"监控期有 {len(outliers)} 个失控点（>UCL）",
                "body": "以第 1–6 周为基线建立控制限，第 7–10 周单周浪费额超过均值+3σ，通常和一次性囤货有关。",
            }
        )
    if reasons:
        top_reason = reasons[0]
        label = top_reason["reason"]
        action = {
            "变质": "与其一次买很多，不如把采购频率提到每周两次。",
            "买多吃不完": "把叶菜和肉类按单次用量分装，冷冻能有效减少“用不完”。",
            "过期忘记": "开启临期提醒：让“优先吃这些”卡片替你记事。",
            "不愿吃": "记下不喜欢的食材，菜谱推荐会自动跳过。",
        }.get(label, "调整采购节奏是最便宜的办法。")
        out.append(
            {
                "type": "neutral",
                "title": f"主要原因是「{label}」",
                "body": action,
            }
        )
    return out[:3]


@router.get("/intake")
def intake(days: int = Query(default=14, ge=7, le=60), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    profile = ensure_profile(db, user.id)
    targets = compute_targets(profile.age, profile.gender, profile.height_cm, profile.weight_kg, profile.goal, profile.activity)
    start = date.today() - timedelta(days=days - 1)
    rows = db.scalars(
        select(MealRecord).where(MealRecord.user_id == user.id, MealRecord.meal_date >= start)
    ).all()

    series: list[dict] = []
    for i in range(days):
        d = start + timedelta(days=i)
        day_rows = [r for r in rows if r.meal_date == d]
        series.append(
            {
                "date": d.isoformat(),
                "label": f"{d.month}/{d.day}",
                "kcal": round(sum(r.kcal for r in day_rows)),
                "protein": round(sum(r.protein for r in day_rows), 1),
                "fat": round(sum(r.fat for r in day_rows), 1),
                "carb": round(sum(r.carb for r in day_rows), 1),
                "fiber": round(sum(r.fiber for r in day_rows), 1),
                "meals": len(day_rows),
            }
        )

    return ok(
        {
            "targets": targets.dict(),
            "series": series,
            "avg_kcal": round(sum(s["kcal"] for s in series) / len(series)) if series else 0,
            "avg_protein": round(sum(s["protein"] for s in series) / len(series), 1) if series else 0,
        }
    )


@router.get("/overview")
def overview(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """首页要的聚合数据，一次请求拿全，减少首屏等待。"""
    profile = ensure_profile(db, user.id)
    targets = compute_targets(profile.age, profile.gender, profile.height_cm, profile.weight_kg, profile.goal, profile.activity)
    today = date.today()
    today_meals = db.scalars(
        select(MealRecord).where(MealRecord.user_id == user.id, MealRecord.meal_date == today)
    ).all()
    month_start = datetime.utcnow() - timedelta(days=30)
    month_waste = db.scalars(
        select(WasteRecord).where(WasteRecord.user_id == user.id, WasteRecord.created_at >= month_start)
    ).all()
    return ok(
        {
            "targets": targets.dict(),
            "goal": profile.goal,
            "today": {
                "kcal": round(sum(m.kcal for m in today_meals)),
                "protein": round(sum(m.protein for m in today_meals), 1),
                "fat": round(sum(m.fat for m in today_meals), 1),
                "carb": round(sum(m.carb for m in today_meals), 1),
                "fiber": round(sum(m.fiber for m in today_meals), 1),
                "meals": len(today_meals),
            },
            "waste_30d": {
                "amount": round(sum(w.amount for w in month_waste), 1),
                "count": len(month_waste),
            },
        }
    )
