from helpers.data_access import insert_weight, select_settings, select_weights, upsert_settings
from helpers.targets import average_weight, calc_targets


def get_settings(user_id):
    settings = select_settings(user_id)
    if not settings:
        return {"settings": None, "calculated_calories": None, "daily": None, "weekly": None}

    weight = average_weight(select_weights(user_id, 7)) or settings["weight_kg"]
    person = {**settings, "weight_kg": weight}
    daily = calc_targets(person)
    calculated = calc_targets({**person, "custom_calories": None})["calories"]
    weekly = {key: value * 7 for key, value in daily.items()}
    return {"settings": settings, "calculated_calories": calculated, "daily": daily, "weekly": weekly}


def save_settings(user_id, settings):
    new = settings.model_dump()
    saved = select_settings(user_id)

    # weigh-in first: if the next step fails, trying again still adds it
    if not saved or saved["weight_kg"] != new["weight_kg"]:
        insert_weight(user_id, new["weight_kg"])
    upsert_settings(user_id, new)
    return get_settings(user_id)
