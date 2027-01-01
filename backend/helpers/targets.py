ACTIVITY = {"sedentary": 1.2, "light": 1.375, "moderate": 1.55, "heavy": 1.725}
GOAL = {"cut": -500, "bulk": 300}
MIN_CALORIES = {"male": 1500, "female": 1200}


def average_weight(weights):
    if not weights:
        return None
    return sum(row["weight_kg"] for row in weights) / len(weights)


def calc_targets(settings):
    kg = settings["weight_kg"]
    base = 10 * kg + 6.25 * settings["height_cm"] - 5 * settings["age"]
    base += 5 if settings["sex"] == "male" else -161

    calories = round(base * ACTIVITY[settings["activity"]] + GOAL[settings["goal"]])
    calories = settings["custom_calories"] or max(MIN_CALORIES[settings["sex"]], calories)
    protein = round(1.6 * kg)
    fats = round(calories * 0.25 / 9)
    carbs = max(0, round((calories - protein * 4 - fats * 9) / 4))
    return {"calories": calories, "protein": protein, "carbs": carbs, "fats": fats}
