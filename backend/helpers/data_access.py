import os
from uuid import uuid4

from dotenv import load_dotenv
from supabase import create_client

load_dotenv()

db = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SECRET_KEY"])


def upload_photo(photo):
    extension = photo.content_type.split("/")[1]
    path = f"{uuid4()}.{extension}"
    db.storage.from_("meal-photos").upload(
        path, photo.file.read(), {"content-type": photo.content_type}
    )
    return path


def insert_meal(meal):
    row = meal.model_dump(mode="json", exclude={"items"})
    meal_id = db.table("meals").insert(row).execute().data[0]["id"]  # type: ignore

    items = [{**food.model_dump(), "meal_id": meal_id} for food in meal.items]
    db.table("food_items").insert(items).execute()

    return meal_id