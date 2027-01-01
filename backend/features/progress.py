from datetime import datetime, timedelta

from helpers.data_access import (
    PH_TIME,
    insert_weight,
    select_meals,
    select_settings,
    select_weights,
    upsert_settings,
)
from helpers.food_numbers import add_up


def get_history(user_id, days):
    today = datetime.now(PH_TIME).date()
    meals_by_day = {today - timedelta(days=ago): [] for ago in reversed(range(days))}

    for meal in select_meals(user_id, days):
        day = datetime.fromisoformat(meal["eaten_at"]).astimezone(PH_TIME).date()
        if day in meals_by_day:
            meals_by_day[day].append(meal)

    return [
        {
            "date": day.isoformat(),
            **add_up([item for meal in meals for item in meal["food_items"]]),
            "spent": round(sum(meal["price"] or 0 for meal in meals), 2),
        }
        for day, meals in meals_by_day.items()
    ]


def get_weights(user_id, days):
    return select_weights(user_id, days)


def add_weight(user_id, weight_kg):
    # weigh-in first: if the next step fails, trying again still adds it
    insert_weight(user_id, weight_kg)
    settings = select_settings(user_id)
    if settings:
        upsert_settings(user_id, {**settings, "weight_kg": weight_kg})
    return weight_kg
