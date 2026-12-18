"""Meal planning with plain Python inputs and outputs."""

from __future__ import annotations

import pulp


ALLOWED_SLOTS = ("pre-workout", "post-workout", "breakfast", "lunch", "dinner")
VARIETY_LIMITS = {"low": 4, "medium": 8, "high": 12}
DEFAULT_TOLERANCES = {"calories": 0.05, "proteins": 0.10, "carbohydrates": 0.10, "fats": 0.10}
LIKE_DISCOUNT = 0.02

NUTRIENTS = ("calories", "proteins", "carbohydrates", "fats")


def _target_value(targets: dict, nutrient: str) -> float:
    if nutrient == "proteins" and nutrient not in targets:
        return float(targets["protein"])
    return float(targets[nutrient])


def _food_key(food: dict, index: int):
    return food.get("id", food.get("name", index))


def _preference_aliases(food: dict, index: int) -> set:
    aliases = {_food_key(food, index)}
    if food.get("name"):
        aliases.add(food["name"].strip().lower())
    return aliases


def _prepare_foods(foods: list[dict], likes: list, dislikes: list) -> list[dict]:
    prepared = []
    liked = set(likes or [])
    disliked = set(dislikes or [])

    for index, food in enumerate(foods):
        item = dict(food)
        item.setdefault("name", f"Food {index + 1}")
        item["_key"] = _food_key(item, index)
        item["_liked"] = bool(_preference_aliases(item, index) & liked)
        if _preference_aliases(item, index) & disliked:
            continue

        for field in ("price", "price_grams", *NUTRIENTS):
            if field not in item:
                raise ValueError(f"Food {item['name']} is missing {field}.")
            item[field] = float(item[field])
            if item[field] < 0:
                raise ValueError(f"Food {item['name']} has a negative {field}.")
        if item["price_grams"] <= 0:
            raise ValueError(f"Food {item['name']} must have price_grams greater than zero.")
        prepared.append(item)
    return prepared


def _item_output(food: dict, grams: float) -> dict:
    item = {"name": food["name"], "grams": round(grams, 1)}
    if "id" in food:
        item["id"] = food["id"]
    item["cost"] = round(food["price"] / food["price_grams"] * grams, 2)
    return item


def _solve(
    foods: list[dict],
    targets: dict,
    *,
    days: int,
    slots: list[str],
    weekly_budget: float | None,
    likes: list,
    dislikes: list,
    variety: str,
    variety_limit: int | None,
    exact_variety: bool,
    max_grams_per_food: float,
    required_food_ids: list | None = None,
    tolerances: dict | None = None,
) -> dict:
    if variety not in VARIETY_LIMITS:
        raise ValueError("variety must be 'low', 'medium', or 'high'.")
    if not slots:
        raise ValueError("Choose at least one slot.")
    if days > 1 and (len(set(slots)) != len(slots) or any(slot not in ALLOWED_SLOTS for slot in slots)):
        raise ValueError(f"Slots must be unique and chosen from: {', '.join(ALLOWED_SLOTS)}.")
    if max_grams_per_food <= 0:
        raise ValueError("max_grams_per_food must be greater than zero.")
    if weekly_budget is not None and weekly_budget < 0:
        raise ValueError("weekly_budget cannot be negative.")

    prepared = _prepare_foods(foods, likes, dislikes)
    if not prepared:
        return {"feasible": False, "status": "No usable foods remain after dislikes."}
    required_food_ids = set(required_food_ids or [])
    if required_food_ids and not required_food_ids.issubset(
        {food.get("id") for food in prepared}
    ):
        return {"feasible": False, "status": "A required food is not available."}

    ranges = {**DEFAULT_TOLERANCES, **(tolerances or {})}
    problem = pulp.LpProblem("meal_plan", pulp.LpMinimize)
    grams = {
        (i, day, slot_index): problem.add_variable(
            f"grams_{i}_{day}_{slot_index}", lowBound=0, cat="Continuous"
        )
        for i in range(len(prepared))
        for day in range(days)
        for slot_index in range(len(slots))
    }
    used = {
        i: problem.add_variable(f"used_{i}", cat="Binary")
        for i in range(len(prepared))
    }

    actual_cost = pulp.lpSum(
        grams[i, day, slot_index] * prepared[i]["price"] / prepared[i]["price_grams"]
        for i in range(len(prepared))
        for day in range(days)
        for slot_index in range(len(slots))
    )
    preferred_cost = pulp.lpSum(
        grams[i, day, slot_index]
        * prepared[i]["price"] / prepared[i]["price_grams"]
        * (1 - LIKE_DISCOUNT if prepared[i]["_liked"] else 1)
        for i in range(len(prepared))
        for day in range(days)
        for slot_index in range(len(slots))
    )
    problem += preferred_cost

    for i in range(len(prepared)):
        food_grams = [
            grams[i, day, slot_index]
            for day in range(days)
            for slot_index in range(len(slots))
        ]
        problem += pulp.lpSum(food_grams) <= max_grams_per_food * days * used[i]
        if exact_variety:
            problem += pulp.lpSum(food_grams) >= used[i]
        if prepared[i].get("id") in required_food_ids:
            problem += pulp.lpSum(food_grams) >= used[i]
            problem += pulp.lpSum(food_grams) >= 1
        for day in range(days):
            problem += pulp.lpSum(
                grams[i, day, slot_index] for slot_index in range(len(slots))
            ) <= max_grams_per_food

    food_limit = VARIETY_LIMITS[variety] if variety_limit is None else variety_limit
    food_limit = min(food_limit, len(prepared))
    if exact_variety:
        problem += pulp.lpSum(used.values()) == food_limit
    else:
        problem += pulp.lpSum(used.values()) <= food_limit

    for day in range(days):
        for slot_index in range(len(slots)):
            for nutrient in NUTRIENTS:
                target = _target_value(targets, nutrient) / len(slots)
                tolerance = ranges[nutrient]
                amount = pulp.lpSum(
                    grams[i, day, slot_index] * prepared[i][nutrient] / 100
                    for i in range(len(prepared))
                )
                problem += amount >= target * (1 - tolerance)
                problem += amount <= target * (1 + tolerance)

    if weekly_budget is not None:
        problem += actual_cost <= weekly_budget

    solve_stats = problem.solve(pulp.COIN_CMD(msg=False))
    status = solve_stats.status_str
    if not solve_stats.has_solution:
        return {"feasible": False, "status": status}

    days_out = []
    totals_per_day = []
    shopping = {i: 0.0 for i in range(len(prepared))}
    for day in range(days):
        slot_rows = []
        day_totals = {nutrient: 0.0 for nutrient in NUTRIENTS}
        for slot_index, slot_name in enumerate(slots):
            items = []
            for i, food in enumerate(prepared):
                amount = max(0.0, pulp.value(grams[i, day, slot_index]) or 0.0)
                if amount <= 0.01:
                    continue
                items.append(_item_output(food, amount))
                shopping[i] += amount
                for nutrient in NUTRIENTS:
                    day_totals[nutrient] += amount * food[nutrient] / 100
            slot_rows.append({"slot": slot_name, "foods": items})
        days_out.append({"day": day + 1, "slots": slot_rows})
        totals_per_day.append({key: round(value, 1) for key, value in day_totals.items()})

    shopping_list = []
    for i, amount in shopping.items():
        if amount <= 0.01:
            continue
        food = prepared[i]
        row = {"name": food["name"], "grams": round(amount, 1)}
        if "id" in food:
            row["id"] = food["id"]
        row["price"] = round(amount * food["price"] / food["price_grams"], 2)
        shopping_list.append(row)

    total = pulp.value(actual_cost) or 0.0
    return {
        "feasible": True,
        "status": status,
        "days": days_out,
        "totals_per_day": totals_per_day,
        "shopping_list": shopping_list,
        "total_cost": round(total, 2),
    }


def solve_one_day(
    foods: list[dict],
    targets: dict,
    *,
    likes: list | None = None,
    dislikes: list | None = None,
    max_grams_per_food: float = 500,
    tolerances: dict | None = None,
    required_food_ids: list | None = None,
) -> dict:
    """Return a lowest-cost one-day food plan, or a plain infeasible result."""
    result = _solve(
        foods,
        targets,
        days=1,
        slots=["daily"],
        weekly_budget=None,
        likes=likes or [],
        dislikes=dislikes or [],
        variety="high",
        variety_limit=len(foods),
        exact_variety=False,
        max_grams_per_food=max_grams_per_food,
        required_food_ids=required_food_ids,
        tolerances=tolerances,
    )
    if not result["feasible"]:
        return result
    result["foods"] = result["days"][0]["slots"][0]["foods"]
    result["totals"] = result["totals_per_day"][0]
    del result["days"]
    del result["totals_per_day"]
    del result["shopping_list"]
    return result


def plan_week(
    foods: list[dict],
    targets: dict,
    weekly_budget: float,
    slots: list[str],
    *,
    likes: list | None = None,
    dislikes: list | None = None,
    variety: str = "medium",
    max_grams_per_food: float = 500,
    fat_tolerance: float = 0.10,
) -> dict:
    """Plan seven days and return any checked alternatives if the plan is infeasible."""
    likes = likes or []
    dislikes = dislikes or []
    tolerances = {**DEFAULT_TOLERANCES, "fats": fat_tolerance}
    baseline = _solve(
        foods, targets, days=7, slots=slots, weekly_budget=weekly_budget,
        likes=likes, dislikes=dislikes, variety=variety,
        variety_limit=None,
        exact_variety=True,
        max_grams_per_food=max_grams_per_food,
        tolerances=tolerances,
    )
    if baseline["feasible"]:
        baseline["proposed_changes"] = []
        return baseline

    proposals = []
    lower_variety = {"high": "medium", "medium": "low"}.get(variety)
    if lower_variety:
        result = _solve(
            foods, targets, days=7, slots=slots, weekly_budget=weekly_budget,
            likes=likes, dislikes=dislikes, variety=lower_variety,
            variety_limit=None,
            exact_variety=True,
            max_grams_per_food=max_grams_per_food,
            tolerances=tolerances,
        )
        proposals.append({
            "change": f"Lower variety from {variety} to {lower_variety} ({VARIETY_LIMITS[lower_variety]} foods, or fewer if unavailable).",
            "result": result,
        })

    without_budget = _solve(
        foods, targets, days=7, slots=slots, weekly_budget=None,
        likes=likes, dislikes=dislikes, variety=variety,
        variety_limit=None,
        exact_variety=True,
        max_grams_per_food=max_grams_per_food,
        tolerances=tolerances,
    )
    if without_budget["feasible"]:
        new_budget = without_budget["total_cost"] + 0.05
        increase = max(0.01, new_budget - weekly_budget)
        result = _solve(
            foods, targets, days=7, slots=slots, weekly_budget=new_budget,
            likes=likes, dislikes=dislikes, variety=variety,
            variety_limit=None,
            exact_variety=True,
            max_grams_per_food=max_grams_per_food,
            tolerances=tolerances,
        )
        proposals.append({
            "change": f"Raise the weekly budget by {round(increase, 2)} pesos to {round(new_budget, 2)} pesos.",
            "result": result,
        })

    if fat_tolerance < 0.20:
        relaxed = _solve(
            foods, targets, days=7, slots=slots, weekly_budget=weekly_budget,
            likes=likes, dislikes=dislikes, variety=variety,
            variety_limit=None,
            exact_variety=True,
            max_grams_per_food=max_grams_per_food,
            tolerances={**DEFAULT_TOLERANCES, "fats": 0.20},
        )
        proposals.append({
            "change": "Relax the fats range from 10% to 20% of its target.",
            "result": relaxed,
        })

    return {
        "feasible": False,
        "status": baseline["status"],
        "proposed_changes": proposals,
    }
