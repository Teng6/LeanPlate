from __future__ import annotations

import re

from db import (
    get_meal_plan,
    get_settings,
    list_foods,
    list_meal_plans,
    replace_meal_plan_slot_items,
    save_meal_plan,
)
from gemini import explain_plan_change, guess_and_save_foods, suggest_missing_food_names
from plan_schemas import PlanMakeInput
from planner import VARIETY_LIMITS, plan_week, solve_one_day
from targets import calc_targets


class PlanServiceError(Exception):
    def __init__(self, status_code: int, detail: str):
        self.status_code = status_code
        self.detail = detail
        super().__init__(detail)


def _read_profile():
    settings = get_settings()
    if settings is None:
        raise PlanServiceError(404, "Save settings first.")
    target_values = calc_targets(
        settings["sex"], settings["age"], settings["height_cm"],
        settings["weight_kg"], settings["activity"], settings["goal"],
    )
    targets = {
        "calories": target_values["calories"],
        "proteins": target_values["protein"],
        "carbohydrates": target_values["carbohydrates"],
        "fats": target_values["fats"],
    }
    return settings, targets


def _solver_result(foods, targets, settings, budget, slots, variety, fat_tolerance=0.10):
    return plan_week(
        foods,
        targets,
        budget,
        slots,
        likes=settings.get("liked_food_ids", []),
        dislikes=settings.get("disliked_food_ids", []),
        variety=variety,
        fat_tolerance=fat_tolerance,
    )


def _try_guess_missing_foods(foods, targets, settings):
    current_names = {food["name"].strip().lower() for food in foods}
    disliked_ids = set(settings.get("disliked_food_ids", []))
    disliked_names = [
        food["name"] for food in foods if food["id"] in disliked_ids
    ]
    try:
        suggested = suggest_missing_food_names(
            targets,
            [food["name"] for food in foods],
            disliked_names,
        )
    except Exception as error:
        print(f"Could not suggest additional foods: {error}")
        return foods

    missing_names = [name for name in suggested if name.strip().lower() not in current_names]
    if not missing_names:
        return foods

    try:
        guess_and_save_foods(missing_names)
    except Exception as error:
        raise PlanServiceError(502, f"Could not estimate missing foods: {error}") from error
    return list_foods()


def _plan_items(solved, foods):
    foods_by_id = {food["id"]: food for food in foods}
    rows = []
    for day in solved["days"]:
        for slot in day["slots"]:
            for item in slot["foods"]:
                food = foods_by_id[item["id"]]
                grams = item["grams"]
                rows.append({
                    "day": day["day"],
                    "slot": slot["slot"],
                    "food_id": food["id"],
                    "name": food["name"],
                    "grams": grams,
                    "calories": round(food["calories"] * grams / 100, 2),
                    "proteins": round(food["proteins"] * grams / 100, 2),
                    "carbohydrates": round(food["carbohydrates"] * grams / 100, 2),
                    "fats": round(food["fats"] * grams / 100, 2),
                    "cost": food["price"] / food["price_grams"] * grams,
                })
    return rows


def _totals(items):
    return {
        "calories": round(sum(item["calories"] for item in items), 1),
        "proteins": round(sum(item["proteins"] for item in items), 1),
        "carbohydrates": round(sum(item["carbohydrates"] for item in items), 1),
        "fats": round(sum(item["fats"] for item in items), 1),
        "cost": round(sum(item["cost"] for item in items), 2),
    }


def _format_plan(saved):
    plan = saved["plan"]
    items = saved["items"]
    slots = plan["slots"]
    days = []
    shopping = {}
    for day_number in range(1, 8):
        day_items = [item for item in items if item["day"] == day_number]
        day_slots = []
        for slot_name in slots:
            slot_items = [item for item in day_items if item["slot"] == slot_name]
            for item in slot_items:
                shopping.setdefault(item["food_id"], {
                    "food_id": item["food_id"],
                    "name": item["name"],
                    "grams": 0.0,
                    "price": 0.0,
                })
                shopping[item["food_id"]]["grams"] += item["grams"]
                shopping[item["food_id"]]["price"] += item["cost"]
            day_slots.append({
                "slot": slot_name,
                "foods": [
                    {key: item[key] for key in (
                        "id", "food_id", "name", "grams", "calories", "proteins",
                        "carbohydrates", "fats", "cost",
                    )}
                    for item in slot_items
                ],
                "totals": _totals(slot_items),
            })
        days.append({
            "day": day_number,
            "slots": day_slots,
            "totals": _totals(day_items),
        })

    shopping_list = [
        {**food, "grams": round(food["grams"], 1), "price": round(food["price"], 2)}
        for food in shopping.values()
    ]
    totals = _totals(items)
    target_slot = next(
        (slot for day in days for slot in day["slots"] if slot["foods"]),
        None,
    )
    return {
        "id": plan["id"],
        "name": plan["name"],
        "created_at": plan["created_at"],
        "weekly_budget": plan["weekly_budget"],
        "variety": {
            value: level for level, value in VARIETY_LIMITS.items()
        }.get(plan["variety"], plan["variety"]),
        "slots": slots,
        "targets": {
            "calories": plan["calories"],
            "proteins": plan["proteins"],
            "carbohydrates": plan["carbohydrates"],
            "fats": plan["fats"],
        },
        "days": days,
        "first_slot_for_swap": None if target_slot is None else {
            "day": next(day["day"] for day in days if target_slot in day["slots"]),
            "slot": target_slot["slot"],
            "items": target_slot["foods"],
        },
        "shopping_list": shopping_list,
        "totals": totals,
        "total_cost": totals["cost"],
    }


def _infeasible_response(solved, budget, variety):
    changes = []
    for proposal in solved.get("proposed_changes", []):
        changes.append({
            "change": proposal["change"],
            "explanation": explain_plan_change(proposal["change"]),
            "result": {
                "feasible": proposal["result"]["feasible"],
                "total_cost": proposal["result"].get("total_cost"),
            },
        })
    return {
        "feasible": False,
        "weekly_budget": budget,
        "variety": variety,
        "proposed_changes": changes,
    }


def _accepted_change(change, solved):
    proposal = next(
        (p for p in solved.get("proposed_changes", []) if p["change"] == change),
        None,
    )
    if proposal is None:
        raise PlanServiceError(400, "That change is not one of the current solver proposals.")
    if not proposal["result"]["feasible"]:
        raise PlanServiceError(409, "The solver could not make a feasible plan with that change.")

    budget = None
    variety = None
    fat_tolerance = 0.10
    if change.startswith("Raise the weekly budget"):
        match = re.search(r" to ([0-9]+(?:\.[0-9]+)?) pesos", change)
        if match is None:
            raise PlanServiceError(400, "Could not read the proposed budget change.")
        budget = float(match.group(1))
    elif change.startswith("Lower variety"):
        match = re.search(r" to (low|medium|high)\b", change)
        if match is None:
            raise PlanServiceError(400, "Could not read the proposed variety change.")
        variety = match.group(1)
    elif change.startswith("Relax the fats range"):
        fat_tolerance = 0.20
    else:
        raise PlanServiceError(400, "Unsupported solver change.")
    return budget, variety, fat_tolerance


def make_plan(request: PlanMakeInput) -> dict:
    settings, targets = _read_profile()
    foods = list_foods()
    budget = request.weekly_budget
    variety = request.variety
    fat_tolerance = 0.10

    solved = _solver_result(foods, targets, settings, budget, request.slots, variety)
    can_meet_targets_without_budget = any(
        proposal["change"].startswith("Raise the weekly budget")
        and proposal["result"]["feasible"]
        for proposal in solved.get("proposed_changes", [])
    )
    if (
        not solved["feasible"]
        and request.accepted_change is None
        and not can_meet_targets_without_budget
    ):
        foods = _try_guess_missing_foods(foods, targets, settings)
        solved = _solver_result(foods, targets, settings, budget, request.slots, variety)

    if request.accepted_change is not None:
        new_budget, new_variety, fat_tolerance = _accepted_change(
            request.accepted_change, solved
        )
        if new_budget is not None:
            budget = new_budget
        if new_variety is not None:
            variety = new_variety
        solved = _solver_result(
            foods, targets, settings, budget, request.slots, variety, fat_tolerance
        )

    if not solved["feasible"]:
        return _infeasible_response(solved, budget, variety)

    saved = save_meal_plan(
        {
            "name": "Weekly meal plan",
            "weekly_budget": budget,
            "variety": VARIETY_LIMITS[variety],
            "slots": request.slots,
            **targets,
        },
        _plan_items(solved, foods),
    )
    return {"feasible": True, "plan": _format_plan(saved)}


def get_plans() -> list[dict]:
    return list_meal_plans()


def get_plan(plan_id: int) -> dict | None:
    saved = get_meal_plan(plan_id)
    return _format_plan(saved) if saved else None


def swap_plan_item(plan_id: int, item_id: int, new_food_id: int) -> dict:
    saved = get_meal_plan(plan_id)
    if saved is None:
        raise PlanServiceError(404, "Plan not found.")
    item = next((row for row in saved["items"] if row["id"] == item_id), None)
    if item is None:
        raise PlanServiceError(404, "Plan item not found.")

    settings = get_settings()
    foods = list_foods()
    foods_by_id = {food["id"]: food for food in foods}
    new_food = foods_by_id.get(new_food_id)
    if new_food is None:
        raise PlanServiceError(404, "Food not found.")

    slot_items = [
        row for row in saved["items"]
        if row["day"] == item["day"] and row["slot"] == item["slot"]
    ]
    candidate_ids = {row["food_id"] for row in slot_items}
    candidate_ids.add(new_food_id)
    candidates = [foods_by_id[food_id] for food_id in candidate_ids if food_id in foods_by_id]
    plan = saved["plan"]
    slot_count = len(plan["slots"])
    slot_targets = {
        "calories": plan["calories"] / slot_count,
        "proteins": plan["proteins"] / slot_count,
        "carbohydrates": plan["carbohydrates"] / slot_count,
        "fats": plan["fats"] / slot_count,
    }
    solution = solve_one_day(
        candidates,
        slot_targets,
        dislikes=(settings or {}).get("disliked_food_ids", []),
        required_food_ids=[new_food_id],
    )
    if not solution["feasible"]:
        raise PlanServiceError(409, "Could not meet this slot's targets with the selected food.")

    new_items = []
    for entry in solution["foods"]:
        food = foods_by_id[entry["id"]]
        grams = entry["grams"]
        new_items.append({
            "food_id": food["id"],
            "name": food["name"],
            "grams": grams,
            "calories": round(food["calories"] * grams / 100, 2),
            "proteins": round(food["proteins"] * grams / 100, 2),
            "carbohydrates": round(food["carbohydrates"] * grams / 100, 2),
            "fats": round(food["fats"] * grams / 100, 2),
            "cost": food["price"] / food["price_grams"] * grams,
        })
    replace_meal_plan_slot_items(plan_id, item["day"], item["slot"], new_items)
    return _format_plan(get_meal_plan(plan_id))
