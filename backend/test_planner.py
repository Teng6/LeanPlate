from planner import plan_week, solve_one_day


foods = [
    {
        "id": 1,
        "name": "balanced food",
        "price": 5,
        "price_grams": 100,
        "calories": 100,
        "proteins": 10,
        "carbohydrates": 10,
        "fats": 2,
    },
    {
        "id": 2,
        "name": "liked food",
        "price": 5.1,
        "price_grams": 100,
        "calories": 100,
        "proteins": 10,
        "carbohydrates": 10,
        "fats": 2,
    },
    {
        "id": 3,
        "name": "disliked food",
        "price": 1,
        "price_grams": 100,
        "calories": 100,
        "proteins": 10,
        "carbohydrates": 10,
        "fats": 2,
    },
]

targets = {"calories": 1000, "proteins": 100, "carbohydrates": 100, "fats": 20}
likes = [2]
dislikes = [3]

one_day = solve_one_day(foods, targets, likes=likes, dislikes=dislikes)
assert one_day["feasible"], one_day
assert all(food.get("id") != 3 for food in one_day["foods"])
assert all(food["grams"] <= 500 for food in one_day["foods"])

week = plan_week(
    foods,
    targets,
    weekly_budget=355,
    slots=["breakfast", "lunch", "dinner"],
    likes=likes,
    dislikes=dislikes,
    variety="low",
)
assert week["feasible"], week
assert week["total_cost"] <= 355
assert len(week["days"]) == 7
assert all(len(day["slots"]) == 3 for day in week["days"])
assert all(item.get("id") != 3 for item in week["shopping_list"])
assert all(item["grams"] > 0 for item in week["shopping_list"])

print("Planner checks passed.")
print("One-day result:", one_day)
print("Weekly shopping list:", week["shopping_list"])
print("Weekly cost:", week["total_cost"], "pesos")
