import base64
import time
from usda import search_food
from dotenv import load_dotenv
from google import genai
from pydantic import BaseModel

load_dotenv()
client = genai.Client()

class Food(BaseModel):
    name: str
    grams: float
    calories: float
    proteins: float
    carbohydrates: float
    fats: float
    usda_query: str | None

class FoodList(BaseModel):
    items: list[Food]


PROMPT = (
    "This is a photo of a meal, likely Filipino. "
    "List each food in it. For each one, estimate the grams, calories, "
    "protein, carbs and fat for the portion shown. Include oil and sauce. "
    "For plain common foods, set usda_query to a short English USDA search name, "
    "including how it is cooked, like 'rice white long-grain cooked' or "
    "'egg whole fried'. For mixed dishes and sauces, set usda_query to null."
)


MODELS = ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.6-flash"]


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
    last_error = None
    for model in MODELS:
        try:
            interaction = client.interactions.create(
                model=model,
                input=[
                    {"type": "text", "text": PROMPT},
                    {
                        "type": "image",
                        "data": base64.b64encode(image_bytes).decode("utf-8"),
                        "mime_type": mime_type,
                    }
                ],
                response_format={
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": FoodList.model_json_schema(),
                },
            )
            return FoodList.model_validate_json(interaction.output_text).items
        except Exception as e:
            print(f"{model} failed. Error -> {str(e)}")
            last_error = str(e)
    
    raise last_error
