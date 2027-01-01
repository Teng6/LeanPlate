from fastapi import HTTPException

from helpers.data_access import count_use

# How often one user may use each feature per day, in Philippine time. Change the numbers here.
LIMITS = {
    "ai": (20, "AI requests"),
    "photo": (20, "photo uploads"),
    "search": (50, "food searches"),
    "chat": (20, "coach messages"),
}


def check_limit(user_id, kind):
    """Counts one use. Call it right before the work, so a wrong request does not use one up."""
    most, name = LIMITS[kind]
    if not count_use(user_id, kind, most):
        raise HTTPException(429, f"You used your {most} {name} for today. Try again tomorrow")
