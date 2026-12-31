import base64
import json
import threading
from datetime import datetime

from helpers.ai_client import ask_gemini
from helpers.USDA_client import search_usda
from helpers.data_access import insert_meal, select_meals, upload_photo
from helpers.food_numbers import add_up, scale_food
from helpers.web_client import SEARCH_TOOL, search_web

from schema import Food, FoodList

# shortcut: works for one server process, use a unique request id column if there are more
save_lock = threading.Lock()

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


def get_today():
    meals = select_meals(1)
    items = [item for meal in meals for item in meal["food_items"]]  # type: ignore
    return add_up(items)


def analyze_meal(photo, text, current_foods):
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
        
    result = ask_gemini(
        input,
        PROMPT,
        FoodList,
        [SEARCH_TOOL],
        {"search_web": search_web},
    )
    return result.items

def search_food(query):
    foods = search_usda(query)
    return [Food(grams=100, **food) for food in foods]

def store_photo(photo):
    return upload_photo(photo)


def save_meal(meal):
    # if the reply got lost, the app sends the same meal and time again, maybe while the first save still runs
    with save_lock:
        for saved in select_meals(2):  # 2 days, for a retry just after midnight
            if datetime.fromisoformat(saved["eaten_at"]) == meal.eaten_at:
                return saved["id"]
        return insert_meal(meal)

if __name__ == "__main__":
    print(analyze_meal(None, "1 cup rice and chicken adobo", []))