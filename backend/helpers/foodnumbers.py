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