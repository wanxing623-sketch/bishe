"""健康档案业务逻辑。"""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.models.user import HealthProfile, User
from app.schemas.auth import ProfileIn
from app.services.nutrition import calc_macro_targets


def get_profile(db: Session, user_id: int) -> HealthProfile | None:
    return db.query(HealthProfile).filter(HealthProfile.user_id == user_id).first()


def upsert_profile(db: Session, user: User, payload: ProfileIn) -> HealthProfile:
    profile = get_profile(db, user.id)
    if profile is None:
        profile = HealthProfile(user_id=user.id, **payload.model_dump())
        db.add(profile)
    else:
        for field, value in payload.model_dump().items():
            setattr(profile, field, value)
    db.commit()
    db.refresh(profile)
    return profile


def profile_to_dict(profile: HealthProfile) -> dict:
    target = calc_macro_targets(
        gender=profile.gender,
        age=profile.age,
        height_cm=profile.height_cm,
        weight_kg=profile.weight_kg,
        goal=profile.goal,
        activity_level=profile.activity_level,
    )
    return {
        "age": profile.age,
        "gender": profile.gender,
        "height_cm": profile.height_cm,
        "weight_kg": profile.weight_kg,
        "goal": profile.goal,
        "activity_level": profile.activity_level,
        "allergies": profile.allergies,
        "taste_prefs": profile.taste_prefs,
        "target": target.to_dict(),
        "updated_at": profile.updated_at.isoformat(timespec="minutes") if profile.updated_at else None,
    }
