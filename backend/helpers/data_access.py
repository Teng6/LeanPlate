import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from dotenv import load_dotenv
from supabase import create_client

PH_TIME = timezone(timedelta(hours=8))

load_dotenv()

db = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SECRET_KEY"])


def count_try(address, digest, wrong, max_tries, seconds):
    """False if the address has too many wrong tries. Otherwise a wrong try is saved."""
    params = {"p_address": address, "p_digest": digest, "p_wrong": wrong, "p_max": max_tries, "p_seconds": seconds}
    return db.rpc("count_try", params).execute().data


def first_day(days):
    today = datetime.now(PH_TIME).replace(hour=0, minute=0, second=0, microsecond=0)
    return (today - timedelta(days=days - 1)).isoformat()


def select_meals(days):
    return (
        db.table("meals")
        .select("*, food_items(*)")
        .gte("eaten_at", first_day(days))
        .lt("eaten_at", first_day(0))  # tomorrow
        .execute()
        .data
    )


def upload_photo(photo):
    extension = photo.content_type.split("/")[1]
    path = f"{uuid4()}.{extension}"
    db.storage.from_("meal-photos").upload(
        path, photo.file.read(), {"content-type": photo.content_type}
    )
    return path


def select_old_photos():
    # shortcut: at most 1000 photos per run, loop if more than that are saved a day
    files = db.storage.from_("meal-photos").list(
        options={"limit": 1000, "sortBy": {"column": "created_at", "order": "asc"}}
    )
    week_ago = datetime.now(timezone.utc) - timedelta(days=7)

    # folders have no created_at
    return [
        file["name"]
        for file in files
        if file.get("created_at") and datetime.fromisoformat(file["created_at"]) < week_ago
    ]


def remove_photos(paths):
    return db.storage.from_("meal-photos").remove(paths)


def insert_meal(meal):
    row = meal.model_dump(mode="json", exclude={"items"})
    items = [food.model_dump() for food in meal.items]

    # one database call, so a meal is never saved without its foods
    return db.rpc("save_meal", {"p_meal": row, "p_items": items}).execute().data


def select_settings():
    rows = (
        db.table("settings")
        .select("sex, age, height_cm, weight_kg, activity, goal, height_unit, weight_unit, custom_calories")
        .eq("id", 1)
        .execute()
        .data
    )
    return rows[0] if rows else None


def upsert_settings(settings):
    db.table("settings").upsert({"id": 1, **settings}).execute()


def select_weights(days):
    return (
        db.table("weight_logs")
        .select("weight_kg, logged_at")
        .gte("logged_at", first_day(days))
        .order("logged_at")
        .execute()
        .data
    )


def insert_weight(weight_kg):
    db.table("weight_logs").insert({"weight_kg": weight_kg}).execute()


def select_foods():
    return (
        db.table("foods")
        .select("id, name, calories, protein, carbs, fats, price_per_kg, preference")
        .order("name")
        .execute()
        .data
    )


def insert_food(food):
    return db.table("foods").insert(food).execute().data[0]


def update_food_row(food_id, changes):
    rows = db.table("foods").update(changes).eq("id", food_id).execute().data
    return rows[0] if rows else None


def delete_food_row(food_id):
    rows = db.table("foods").delete().eq("id", food_id).execute().data
    return rows[0] if rows else None


def insert_plan(plan):
    row = {key: value for key, value in plan.items() if key != "items"}

    # one database call, so a plan is never saved without its foods
    return db.rpc("save_plan", {"p_plan": row, "p_items": plan["items"]}).execute().data


def select_plans():
    return (
        db.table("meal_plans")
        .select("id, created_at, weekly_budget, meal_slots, variety, plan_items(price)")
        .order("created_at", desc=True)
        .execute()
        .data
    )


def select_plan(plan_id):
    rows = (
        db.table("meal_plans")
        .select(
            "id, created_at, weekly_budget, meal_slots, variety, "
            "daily_calories, daily_protein, daily_carbs, daily_fats, "
            "plan_items(day, meal_slot, dish, name, grams, calories, protein, carbs, fats, price)"
        )
        .eq("id", plan_id)
        .order("day", foreign_table="plan_items")
        .order("id", foreign_table="plan_items")
        .execute()
        .data
    )
    return rows[0] if rows else None


def delete_plan_row(plan_id):
    # items first: if the next step fails, trying again still deletes the plan
    db.table("plan_items").delete().eq("plan_id", plan_id).execute()
    rows = db.table("meal_plans").delete().eq("id", plan_id).execute().data
    return rows[0] if rows else None
