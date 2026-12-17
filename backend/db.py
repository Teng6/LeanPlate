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
    meal_data = meal.model_dump(mode="json", exclude={"items"})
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
    result = supabase.table("settings").select("*").eq("id", 1).execute()
    return result.data[0] if result.data else None

def save_settings(data: dict):
    supabase.table("settings").upsert({"id": 1, **data}).execute()
    supabase.table("weight_logs").insert({"weight_kg": data["weight_kg"]}).execute()
    

def get_history(days: int) -> list[dict]:
    today = datetime.now(PH).date()
    start = today - timedelta(days=days - 1)
    start_time = datetime.combine(start, datetime.min.time(), tzinfo=PH)

    rows = (
        supabase.table("meals")
        .select("eaten_at, food_items(calories, proteins, carbohydrates, fats)")
        .gte("eaten_at", start_time.isoformat())
        .execute()
        .data
    )

    totals = {
        start + timedelta(days=i): {
            "calories": 0, "protein": 0, "carbohydrates": 0, "fats": 0
        }
        for i in range(days)
    }
    for meal in rows:
        day = datetime.fromisoformat(meal["eaten_at"]).astimezone(PH).date()
        if day not in totals:
            continue
        for item in meal["food_items"]:
            totals[day]["calories"] += item["calories"] or 0
            totals[day]["protein"] += item["proteins"] or 0
            totals[day]["carbohydrates"] += item["carbohydrates"] or 0
            totals[day]["fats"] += item["fats"] or 0

    return [{"date": d.isoformat(), **t} for d, t in totals.items()]