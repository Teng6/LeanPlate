from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from dotenv import load_dotenv
from supabase import create_client
from gemini import Food, Meal, MealSlot
from uuid import uuid4
import os


load_dotenv()
supabase = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_API_KEY"])

PH = ZoneInfo("Asia/Manila")

def save_meal(meal: Meal):
    meal_data = meal.model_dump(mode="json", exclude={"items", "price"})
    if meal.price is not None:
        meal_data["price"] = meal.price
    result = supabase.table("meals").insert(meal_data).execute()
    meal_id = result.data[0]['id']

    rows = []
    for food in meal.items:
        row = food.model_dump(exclude={"usda_query"})
        row['meal_id'] = meal_id
        rows.append(row)
    
    supabase.table("food_items").insert(rows).execute()

    return meal_id

def store_photo(image_bytes: bytes, mime_type: str): 
    ext = mime_type.split("/")[1]
    path = f"{uuid4()}.jpg"
    supabase.storage.from_("meal-photos").upload(path, image_bytes, { "content_type": mime_type})
    return path


def get_today():
    now = datetime.now(ZoneInfo("Asia/Manila"))
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    end = start + timedelta(days=1)

    result = supabase.table("meals").select("*, food_items(*)").gte("eaten_at", start.isoformat()).lt("eaten_at", end.isoformat()).execute()
    calories = 0
    carbohydrates = 0
    fats = 0
    protein = 0

    for meal in result.data:
        for food in meal['food_items']:
            calories += food['calories']
            protein += food['proteins']
            carbohydrates += food['carbohydrates']
            fats += food['fats']
    
    return { "calories": round(calories, 1), "carbohydrates": round(carbohydrates, 1), "fats": round(fats, 1), "protein": round(protein, 1)}


def get_old_photos(days: int = 7) -> list[dict]:
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    result = (
        supabase.table("meals")
        .select("id", "photo_path")
        .lt("eaten_at", cutoff.isoformat())
        .not_.is_("photo_path", "null")
        .execute()
    )
    return result.data

def delete_old_photos() -> int:
    photos = get_old_photos()
    if not photos:
        return 0
    photo_paths = [p["photo_path"] for p in photos]
    supabase.storage.from_("meal-photos").remove(photo_paths)
    ids = [p["id"] for p in photos]
    supabase.table("meals").update({"photo_path": None}).in_("id", ids).execute()
    return len(photo_paths)


def get_settings():
    result = (
        supabase.table("settings")
        .select("sex, age, height_cm, weight_kg, activity, goal, liked_food_ids, disliked_food_ids")
        .eq("id", 1)
        .execute()
    )
    return result.data[0] if result.data else None

def save_settings(data: dict):
    settings = {
        "id": 1,
        **data,
        "liked_food_ids": data.get("liked_food_ids", []),
        "disliked_food_ids": data.get("disliked_food_ids", []),
    }
    supabase.table("settings").upsert(settings).execute()
    supabase.table("weight_logs").insert({"weight_kg": data["weight_kg"]}).execute()
    

def add_food(data: dict) -> dict:
    result = supabase.table("foods").insert(data).execute()
    return result.data[0]


def save_ai_guess_food(data: dict) -> dict:
    food = {**data, "name": data["name"].strip().lower(), "source": "ai_guess"}
    existing = (
        supabase.table("foods")
        .select("*")
        .eq("name", food["name"])
        .execute()
        .data
    )

    if existing:
        current = existing[0]
        if current["source"] == "typed":
            return {"saved": False, "food": current}

        result = (
            supabase.table("foods")
            .update(food)
            .eq("id", current["id"])
            .eq("source", "ai_guess")
            .execute()
        )
        if result.data:
            return {"saved": True, "food": result.data[0]}

        current = (
            supabase.table("foods")
            .select("*")
            .eq("name", food["name"])
            .execute()
            .data
        )
        if current and current[0]["source"] == "typed":
            return {"saved": False, "food": current[0]}
        if not current:
            return {"saved": False, "food": None}
        return {"saved": False, "food": current[0]}

    result = supabase.table("foods").insert(food).execute()
    return {"saved": True, "food": result.data[0]}


def list_foods() -> list[dict]:
    result = supabase.table("foods").select("*").order("name").execute()
    return result.data


def save_meal_plan(plan: dict, items: list[dict]) -> dict:
    result = supabase.table("meal_plans").insert(plan).execute()
    saved_plan = result.data[0]
    plan_id = saved_plan["id"]

    rows = [{**item, "plan_id": plan_id} for item in items]
    if rows:
        supabase.table("plan_items").insert(rows).execute()
    return get_meal_plan(plan_id)


def list_meal_plans() -> list[dict]:
    plans = (
        supabase.table("meal_plans")
        .select("id, created_at, weekly_budget")
        .order("created_at", desc=True)
        .execute()
        .data
    )
    if not plans:
        return []

    items = (
        supabase.table("plan_items")
        .select("plan_id, cost")
        .in_("plan_id", [plan["id"] for plan in plans])
        .execute()
        .data
    )
    totals = {}
    for item in items:
        totals[item["plan_id"]] = totals.get(item["plan_id"], 0) + (item["cost"] or 0)
    return [
        {**plan, "total_cost": round(totals.get(plan["id"], 0), 2)}
        for plan in plans
    ]


def get_meal_plan(plan_id: int) -> dict | None:
    plan = (
        supabase.table("meal_plans")
        .select("*")
        .eq("id", plan_id)
        .execute()
        .data
    )
    if not plan:
        return None
    items = (
        supabase.table("plan_items")
        .select("*")
        .eq("plan_id", plan_id)
        .order("day")
        .execute()
        .data
    )
    return {"plan": plan[0], "items": items}


def update_meal_plan_item(plan_id: int, item_id: int, data: dict) -> dict | None:
    result = (
        supabase.table("plan_items")
        .update(data)
        .eq("plan_id", plan_id)
        .eq("id", item_id)
        .execute()
    )
    return result.data[0] if result.data else None


def replace_meal_plan_slot_items(plan_id: int, day: int, slot: str, items: list[dict]) -> None:
    (
        supabase.table("plan_items")
        .delete()
        .eq("plan_id", plan_id)
        .eq("day", day)
        .eq("slot", slot)
        .execute()
    )
    rows = [{**item, "plan_id": plan_id, "day": day, "slot": slot} for item in items]
    if rows:
        supabase.table("plan_items").insert(rows).execute()


def update_food(food_id: int, data: dict) -> dict | None:
    existing = (
        supabase.table("foods")
        .select("id, price, source")
        .eq("id", food_id)
        .execute()
    )
    if not existing.data:
        return None

    current = existing.data[0]
    if current["source"] == "ai_guess" and float(current["price"]) != data["price"]:
        data = {**data, "source": "typed"}

    result = supabase.table("foods").update(data).eq("id", food_id).execute()
    return result.data[0] if result.data else None


def get_history(days: int) -> list[dict]:
    today = datetime.now(PH).date()
    start = today - timedelta(days=days - 1)
    start_time = datetime.combine(start, datetime.min.time(), tzinfo=PH)

    rows = (
        supabase.table("meals")
        .select("eaten_at, price, food_items(calories, proteins, carbohydrates, fats)")
        .gte("eaten_at", start_time.isoformat())
        .execute()
        .data
    )

    totals = {
        start + timedelta(days=i): {
            "calories": 0, "protein": 0, "carbohydrates": 0, "fats": 0, "spent": 0
        }
        for i in range(days)
    }
    for meal in rows:
        day = datetime.fromisoformat(meal["eaten_at"]).astimezone(PH).date()
        if day not in totals:
            continue
        totals[day]["spent"] += meal["price"] or 0
        for item in meal["food_items"]:
            totals[day]["calories"] += item["calories"] or 0
            totals[day]["protein"] += item["proteins"] or 0
            totals[day]["carbohydrates"] += item["carbohydrates"] or 0
            totals[day]["fats"] += item["fats"] or 0

    return [{"date": d.isoformat(), **t} for d, t in totals.items()]


def get_weights(days: int) -> list[dict]:
    today = datetime.now(PH).date()
    start = today - timedelta(days=days - 1)
    start_time = datetime.combine(start, datetime.min.time(), tzinfo=PH)

    rows = (
        supabase.table("weight_logs")
        .select("weight_kg, logged_at")
        .gte("logged_at", start_time.isoformat())
        .order("logged_at", desc=True)
        .execute()
        .data
    )

    latest_by_day = {}
    for row in rows:
        logged_at = datetime.fromisoformat(row["logged_at"])
        if logged_at.tzinfo is None:
            logged_at = logged_at.replace(tzinfo=timezone.utc)
        day = logged_at.astimezone(PH).date()
        latest_by_day.setdefault(day, float(row["weight_kg"]))

    return [
        {"date": (start + timedelta(days=i)).isoformat(), "weight_kg": latest_by_day[day]}
        for i in range(days)
        if (day := start + timedelta(days=i)) in latest_by_day
    ]


def save_weight(weight_kg: float) -> None:
    supabase.table("weight_logs").insert({"weight_kg": weight_kg}).execute()
    supabase.table("settings").update({"weight_kg": weight_kg}).eq("id", 1).execute()
