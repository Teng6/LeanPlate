import base64
import json

from helpers.ai_client import ask_gemini
from helpers.foodnumbers import scale_food
from helpers.USDA_client import search_usda
from helpers.data_access import insert_meal, select_meals, upload_photo
from helpers.food_numbers import add_up
from helpers.off_client import SEARCH_TOOL, search_label_food

from schema import Food, FoodList


PROMPT = """You log meals. Return the full list of foods in the meal.
List each part separately, like rice, meat, vegetables, oil and sauce.
Many meals are Filipino.
grams is the amount eaten. calories, protein, carbs and fats are for that amount, not per 100 g.
If there is a current list, apply the user's changes to it and keep the other foods the same.
For branded or packaged food, call search_label_food. Its numbers are per 100 g, so change them to the grams eaten. If nothing matches, estimate."""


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
        {"search_label_food": search_label_food},
    )
    return result.items

def search_food(query):
    foods = search_usda(query)
    return [Food(grams=100, **food) for food in foods]

def store_photo(photo):
    return upload_photo(photo)


def save_meal(meal):
    return insert_meal(meal)

if __name__ == "__main__":
    print(analyze_meal(None, "1 cup rice and chicken adobo", []))