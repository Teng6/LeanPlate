import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from dotenv import load_dotenv
from supabase import create_client

PH_TIME = timezone(timedelta(hours=8))

load_dotenv()

db = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SECRET_KEY"])


def select_meals(days):
    today = datetime.now(PH_TIME).replace(hour=0, minute=0, second=0, microsecond=0)
    start = today - timedelta(days=days - 1)

    return (
        db.table("meals")
        .select("*, food_items(*)")
        .gte("eaten_at", start.isoformat())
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
