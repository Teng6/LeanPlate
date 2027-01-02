import base64
import json
import re
from datetime import datetime
from uuid import NAMESPACE_OID, UUID, uuid5

from fastapi import HTTPException

from features.limits import check_limit
from features.meal_planning import remove_disliked
from helpers.ai_client import ask_gemini
from helpers.USDA_client import search_usda
from helpers.data_access import (
    delete_meal_row,
    insert_meal,
    select_foods,
    select_meal,
    select_meals,
    update_meal_row,
    upload_photo,
)
from helpers.food_numbers import add_up, scale_food
from helpers.web_client import SEARCH_TOOL, search_web

from schema import Food, FoodList

PROMPT = """You log meals. Return the full list of foods in the meal.
If there is a photo and text, use both: return the foods in the photo and the foods named in the text.
If the text describes or corrects a food in the photo, list that food once, with the text's details.
List each part separately, like rice, meat, vegetables, oil and sauce.
If you list a dish by its parts, do not also list the whole dish.
Many meals are Filipino.
grams is the amount eaten and must be above 0. calories, protein, carbs and fats are for that amount, not per 100 g.
If there is a current list, apply the user's changes to it and keep the other foods the same.
For branded or packaged food, call search_web for its nutrition facts.
Prefer the maker's official site or the product label. Ignore results for a different product.
Change the numbers to the grams eaten.
If the search finds nothing useful or fails, estimate."""


def get_today(user_id):
    meals = select_meals(user_id, 1)
    items = [item for meal in meals for item in meal["food_items"]]  # type: ignore
    return add_up(items)


def analyze_meal(user_id, photo, text, current_foods):
    input = []

    if current_foods:
        foods = json.dumps([food.model_dump() for food in current_foods])
        input.append({"type": "text", "text": f"Current list: {foods}"})

    if text:
        input.append({"type": "text", "text": text})

    if photo:
        input.append({
            "type": "image",
            "data": base64.b64encode(photo.file.read()).decode(),
            "mime_type": photo.content_type,
        })
        
    check_limit(user_id, "ai")
    result = ask_gemini(
        input,
        PROMPT,
        FoodList,
        [SEARCH_TOOL],
        {"search_web": search_web},
    )
    return result.items

def search_food(user_id, query, hide_disliked=False):
    check_limit(user_id, "search")
    foods = search_usda(query)
    if hide_disliked:
        foods = remove_disliked(foods, select_foods(user_id))
    return [Food(grams=100, **food) for food in foods]

def store_photo(user_id, photo):
    check_limit(user_id, "photo")
    return upload_photo(user_id, photo)


def check_photo_owner(user_id, photo_path):
    # deleting an account deletes the photos in its meals, so a meal may only have the user's own
    if photo_path is not None and not re.fullmatch(rf"{user_id}_[0-9a-f-]{{36}}\.(jpeg|png|webp)", photo_path):
        raise HTTPException(400, "This photo is not yours. Add it again")


def save_meal(user_id, meal):
    check_photo_owner(user_id, meal.photo_path)
    return insert_meal(user_id, meal)


def list_meals(user_id, days):
    meals = sorted(select_meals(user_id, days), key=lambda meal: datetime.fromisoformat(meal["eaten_at"]), reverse=True)
    return [
        {
            **{key: meal[key] for key in ("id", "name", "meal_slot", "eaten_at", "price")},
            "items": [
                {key: food[key] for key in Food.model_fields}
                for food in sorted(meal["food_items"], key=lambda food: food["id"])
            ],
        }
        for meal in meals
    ]


def update_meal(user_id, meal_id, meal):
    saved = select_meal(user_id, meal_id)
    if not saved:
        raise HTTPException(404, "Meal not found")
    # a photo from before the accounts has no user id in its name, so the saved one is not checked
    photo_path = meal.photo_path or saved["photo_path"]
    if photo_path != saved["photo_path"]:
        check_photo_owner(user_id, photo_path)
    request_id = saved["request_id"]
    if not request_id:
        # made from the meal id, so two edits at the same moment use the same one and make no second meal
        request_id = str(uuid5(NAMESPACE_OID, f"meal {meal_id}"))
        if not update_meal_row(user_id, meal_id, {"request_id": request_id}):
            raise HTTPException(404, "Meal not found")
    return insert_meal(user_id, meal.model_copy(update={
        "eaten_at": datetime.fromisoformat(saved["eaten_at"]),
        "photo_path": photo_path,
        "request_id": UUID(request_id),
    }))


def delete_meal(user_id, meal_id):
    if not delete_meal_row(user_id, meal_id):
        raise HTTPException(404, "Meal not found")
