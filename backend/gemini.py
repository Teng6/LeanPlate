import base64
import time
from usda import search_food
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pydantic import BaseModel
from enum import StrEnum
from datetime import datetime

load_dotenv()
client = genai.Client(
    http_options=types.HttpOptions(
        retry_options=types.HttpRetryOptions(attempts=1),
    )
)

class Food(BaseModel):
    name: str
    grams: float
    calories: float
    proteins: float
    carbohydrates: float
    fats: float
    usda_query: str | None = None

class FoodList(BaseModel):
    items: list[Food]

class MealSlot(StrEnum):
    breakfast = "breakfast"
    lunch = "lunch"
    dinner = "dinner"
    snack = "snack"

class Meal(BaseModel):
    name: str
    meal_slot: MealSlot | None = None
    items: list[Food]
    photo_path: str | None = None
    eaten_at: datetime




RULES = (
    "List each food in it. Split mixed dishes into their main ingredients "
    "(e.g. kare-kare: beef, sitaw, eggplant, peanut sauce). List rice separately. "
    "For each one, estimate the grams, calories, "
    "protein, carbs and fat for the portion. Include oil and sauce. "
    "For plain common foods, set usda_query to a short English USDA search name, "
    "including how it is cooked, like 'rice white long-grain cooked' or "
    "'egg whole fried'. For mixed dishes and sauces, set usda_query to null."
)

PHOTO_PROMPT = "This is a photo of a meal, likely Filipino. " + RULES

TEXT_PROMPT = (
    "This is a typed description of a meal, likely Filipino. "
    "If grams or a count is given, use it. " + RULES
)


MODELS = ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash"]
MODEL_TIMEOUT_SECONDS = 45.0



def apply_usda(food):
    if not food.usda_query:
        return
    
    try:
        data = search_food(food.usda_query)
    except Exception as e:
        print(f"USDA failed for {food.usda_query}: {str(e)}")
        return
    
    if data is None:
        return
    
    for key in ["calories", "proteins", "carbohydrates", "fats"]:
        if key in data:
            value = data[key] * food.grams / 100
            setattr(food, key, round(value, 1))


def identify_food(image_bytes: bytes, mime_type: str) -> list[Food]:
    image = [
        {
            "type": "image",
            "data": base64.b64encode(image_bytes).decode("utf-8"),
            "mime_type": mime_type,
        },
    ]
    result = ask_gemini(image, PHOTO_PROMPT)
    return result

def identify_text(input) -> list[Food]:
    result = ask_gemini(input, TEXT_PROMPT)
    return result

def ask_gemini(input, prompt) -> list[Food]:
    last_error = None
    for model in MODELS:
        try:
            interaction = client.interactions.create(
                model=model,
                system_instruction=prompt,
                input=input,
                response_format={
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": FoodList.model_json_schema(),
                },
                timeout=MODEL_TIMEOUT_SECONDS,
            )
            return FoodList.model_validate_json(interaction.output_text).items
        except Exception as e:
            print(f"{model} failed. Error -> {str(e)}")
            last_error = e
    
    raise last_error