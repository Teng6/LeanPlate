from schema import Food


def scale_food(food, grams):
    factor = grams / food.grams

    return Food(
        name=food.name,
        grams=grams,
        calories=round(food.calories * factor, 1),
        protein=round(food.protein * factor, 1),
        carbs=round(food.carbs * factor, 1),
        fats=round(food.fats * factor, 1),
    )


def add_up(items):
    totals = {"calories": 0, "protein": 0, "carbs": 0, "fats": 0}

    for item in items:
        for key in totals:
            totals[key] += item[key]

    return {key: round(value, 1) for key, value in totals.items()}
