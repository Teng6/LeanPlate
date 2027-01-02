import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from dotenv import load_dotenv
from jwt import PyJWTError
from supabase import create_client
from supabase_auth.errors import AuthApiError, AuthInvalidJwtError

PH_TIME = timezone(timedelta(hours=8))

load_dotenv()

db = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SECRET_KEY"])


def check_token(token):
    """The id of the user who logged in, or None for a bad token. Raises if Supabase cannot be asked."""
    try:
        claims = db.auth.get_claims(jwt=token)["claims"]
    except (AuthInvalidJwtError, PyJWTError, NotImplementedError):  # the last two: a wrong algorithm in the token
        return None
    except AuthApiError as e:
        if e.status in (401, 403):
            return None
        raise
    return claims["sub"] if claims.get("role") == "authenticated" else None


def delete_user(user_id):
    """Deletes the login. The database then deletes the user's rows."""
    try:
        db.auth.admin.delete_user(user_id)
    except AuthApiError as e:
        if e.code != "user_not_found":  # already deleted, but the reply was lost and the user tried again
            raise


def count_use(user_id, kind, most):
    """False if the user has had the most for today. Otherwise one more use is counted."""
    return db.rpc("count_use", {"p_user_id": user_id, "p_kind": kind, "p_max": most}).execute().data


def first_day(days):
    today = datetime.now(PH_TIME).replace(hour=0, minute=0, second=0, microsecond=0)
    return (today - timedelta(days=days - 1)).isoformat()


def select_meals(user_id, days):
    return (
        db.table("meals")
        .select("*, food_items(*)")
        .eq("user_id", user_id)
        .gte("eaten_at", first_day(days))
        .lt("eaten_at", first_day(0))  # tomorrow
        .execute()
        .data
    )


def upload_photo(user_id, photo):
    extension = photo.content_type.split("/")[1]
    path = f"{user_id}_{uuid4()}.{extension}"  # no folder, cleanup does not look in folders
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


def select_user_photos(user_id):
    """The names of up to 1000 stored photos of the user."""
    files = db.storage.from_("meal-photos").list(options={"limit": 1000, "search": f"{user_id}_"})
    return [file["name"] for file in files if file["name"].startswith(f"{user_id}_")]


def select_unnamed_photos(user_id):
    """Photos in the user's meals from before the accounts. Their names do not start with the user id."""
    rows = (
        db.table("meals")
        .select("photo_path")
        .eq("user_id", user_id)
        .not_.like("photo_path", f"{user_id}_%")
        .execute()
        .data
    )
    return [row["photo_path"] for row in rows]


def remove_photos(paths):
    return db.storage.from_("meal-photos").remove(paths)


def insert_meal(user_id, meal):
    row = meal.model_dump(mode="json", exclude={"items"})
    items = [food.model_dump() for food in meal.items]

    # one database call, so a meal is never saved without its foods
    return db.rpc("save_meal", {"p_user_id": user_id, "p_meal": row, "p_items": items}).execute().data


def select_meal(user_id, meal_id):
    rows = (
        db.table("meals")
        .select("id, eaten_at, photo_path, request_id")
        .eq("id", meal_id)
        .eq("user_id", user_id)
        .execute()
        .data
    )
    return rows[0] if rows else None


def update_meal_row(user_id, meal_id, changes):
    rows = db.table("meals").update(changes).eq("id", meal_id).eq("user_id", user_id).execute().data
    return rows[0] if rows else None


def delete_meal_row(user_id, meal_id):
    # the database deletes its food_items too
    rows = db.table("meals").delete().eq("id", meal_id).eq("user_id", user_id).execute().data
    return rows[0] if rows else None


def select_settings(user_id):
    rows = (
        db.table("settings")
        .select("sex, age, height_cm, weight_kg, activity, goal, height_unit, weight_unit, custom_calories")
        .eq("user_id", user_id)
        .execute()
        .data
    )
    return rows[0] if rows else None


def upsert_settings(user_id, settings):
    db.table("settings").upsert({**settings, "user_id": user_id}, on_conflict="user_id").execute()


def select_weights(user_id, days):
    return (
        db.table("weight_logs")
        .select("weight_kg, logged_at")
        .eq("user_id", user_id)
        .gte("logged_at", first_day(days))
        .order("logged_at")
        .execute()
        .data
    )


def insert_weight(user_id, weight_kg):
    db.table("weight_logs").insert({"user_id": user_id, "weight_kg": weight_kg}).execute()


def select_chat(user_id):
    """The user's last messages with the coach, oldest first."""
    rows = db.table("chat_memory").select("messages").eq("user_id", user_id).execute().data
    return rows[0]["messages"] if rows else []


def upsert_chat(user_id, messages):
    db.table("chat_memory").upsert({"user_id": user_id, "messages": messages}, on_conflict="user_id").execute()


def select_foods(user_id):
    return (
        db.table("foods")
        .select("id, name, calories, protein, carbs, fats, price_per_kg, preference")
        .eq("user_id", user_id)
        .order("name")
        .execute()
        .data
    )


def insert_food(user_id, food):
    return db.table("foods").insert({**food, "user_id": user_id}).execute().data[0]


def update_food_row(user_id, food_id, changes):
    rows = db.table("foods").update(changes).eq("id", food_id).eq("user_id", user_id).execute().data
    return rows[0] if rows else None


def delete_food_row(user_id, food_id):
    rows = db.table("foods").delete().eq("id", food_id).eq("user_id", user_id).execute().data
    return rows[0] if rows else None


def insert_plan(user_id, plan):
    row = {key: value for key, value in plan.items() if key != "items"}

    # one database call, so a plan is never saved without its foods
    return db.rpc("save_plan", {"p_user_id": user_id, "p_plan": row, "p_items": plan["items"]}).execute().data


def select_plans(user_id):
    return (
        db.table("meal_plans")
        .select("id, created_at, weekly_budget, meal_slots, variety, plan_items(price)")
        .eq("user_id", user_id)
        .order("created_at", desc=True)
        .execute()
        .data
    )


def select_plan(user_id, plan_id):
    rows = (
        db.table("meal_plans")
        .select(
            "id, created_at, weekly_budget, meal_slots, variety, "
            "daily_calories, daily_protein, daily_carbs, daily_fats, "
            "plan_items(day, meal_slot, dish, name, grams, calories, protein, carbs, fats, price)"
        )
        .eq("id", plan_id)
        .eq("user_id", user_id)
        .order("day", foreign_table="plan_items")
        .order("id", foreign_table="plan_items")
        .execute()
        .data
    )
    return rows[0] if rows else None


def delete_plan_row(user_id, plan_id):
    # the database deletes its plan_items too
    rows = db.table("meal_plans").delete().eq("id", plan_id).eq("user_id", user_id).execute().data
    return rows[0] if rows else None
