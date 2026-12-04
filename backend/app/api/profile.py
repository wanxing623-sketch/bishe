from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.response import ok
from app.core.security import get_current_user
from app.models.profile import HealthProfile
from app.models.user import User
from app.schemas.profile import ProfileIn
from app.services.nutrition import ACTIVITY_LABEL, GOAL_LABEL, compute_targets
from app.services.seed import ensure_profile

router = APIRouter(prefix="/profile", tags=["profile"])


def profile_payload(profile: HealthProfile) -> dict:
    targets = compute_targets(
        profile.age, profile.gender, profile.height_cm, profile.weight_kg, profile.goal, profile.activity
    ).dict()
    return {
        "id": profile.id,
        "user_id": profile.user_id,
        "age": profile.age,
        "gender": profile.gender,
        "height_cm": profile.height_cm,
        "weight_kg": profile.weight_kg,
        "goal": profile.goal,
        "goal_label": GOAL_LABEL.get(profile.goal, ""),
        "activity": profile.activity,
        "activity_label": ACTIVITY_LABEL.get(profile.activity, ""),
        "allergies": profile.allergies,
        "dislikes": profile.dislikes,
        "taste": profile.taste,
        "cook_days": profile.cook_days,
        "budget_note": profile.budget_note,
        "onboarded": profile.onboarded,
        "targets": targets,
    }


@router.get("")
def get_profile(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    profile = db.scalar(select(HealthProfile).where(HealthProfile.user_id == user.id))
    if profile is None:
        profile = ensure_profile(db, user.id)
    return ok(profile_payload(profile))


@router.put("")
def update_profile(payload: ProfileIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    profile = db.scalar(select(HealthProfile).where(HealthProfile.user_id == user.id))
    if profile is None:
        profile = ensure_profile(db, user.id)
    for field, value in payload.model_dump().items():
        setattr(profile, field, value.strip() if isinstance(value, str) else value)
    db.commit()
    db.refresh(profile)
    return ok(profile_payload(profile))
