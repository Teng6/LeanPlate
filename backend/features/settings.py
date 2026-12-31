from helpers.data_access import insert_weight, select_settings, select_weights, upsert_settings
from helpers.targets import average_weight, calc_targets


def get_settings():
    settings = select_settings()
    if not settings:
        return {"settings": None, "daily": None, "weekly": None}

    weight = average_weight(select_weights(7)) or settings["weight_kg"]
    daily = calc_targets({**settings, "weight_kg": weight})
    weekly = {key: value * 7 for key, value in daily.items()}
    return {"settings": settings, "daily": daily, "weekly": weekly}


def save_settings(settings):
    new = settings.model_dump()
    saved = select_settings()

    # weigh-in first: if the next step fails, trying again still adds it
    if not saved or saved["weight_kg"] != new["weight_kg"]:
        insert_weight(new["weight_kg"])
    upsert_settings(new)
    return get_settings()
