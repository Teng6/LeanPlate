

ACTIVITY = {
    "sedentary": 1.2,
    "light": 1.375,
    "moderate": 1.55,
    "heavy": 1.725,
}

GOAL_CHANGE = {
    "cut": -500,
    "bulk": 300,
}

PROTEIN_PER_KG = 1.6
FAT_PERCENT = 0.25

def calc_targets(sex, age, height_cm, weight_kg, activity, goal):
    bmr = 10 * weight_kg + 6.25 * height_cm - 5 * age
    bmr += 5 if sex == "male" else -161

    maintenance = bmr * ACTIVITY[activity]
    calories = maintenance + GOAL_CHANGE[goal]
    protein = weight_kg * PROTEIN_PER_KG
    fats = calories * FAT_PERCENT / 9
    carbohydrates = (calories - protein * 4 - fats * 9) / 4

    return {
        "maintenance": round(maintenance),
        "calories": round(calories),
        "protein": round(protein),
        "fats": round(fats),
        "carbohydrates": round(carbohydrates),
    }
