def add_up(items):
    totals = {"calories": 0, "protein": 0, "carbs": 0, "fats": 0}

    for item in items:
        for key in totals:
            totals[key] += item[key]

    return {key: round(value, 1) for key, value in totals.items()}
