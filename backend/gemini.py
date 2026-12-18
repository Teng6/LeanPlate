import base64
import json
import re
import time
from usda import search_food
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pydantic import BaseModel, Field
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


class FoodPriceGuess(BaseModel):
    name: str
    price: float = Field(ge=0)
    price_grams: float = Field(gt=0)
    calories: float = Field(ge=0)
    proteins: float = Field(ge=0)
    carbohydrates: float = Field(ge=0)
    fats: float = Field(ge=0)


class FoodPriceGuessList(BaseModel):
    items: list[FoodPriceGuess]


class PlanExplanation(BaseModel):
    explanation: str = Field(min_length=1)


class MissingFoodSuggestions(BaseModel):
    names: list[str]

class MealSlot(StrEnum):
    breakfast = "breakfast"
    lunch = "lunch"
    dinner = "dinner"
    snack = "snack"

class Meal(BaseModel):
    name: str
    meal_slot: MealSlot | None = None
    items: list[Food]
    price: float | None = Field(default=None, ge=0)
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
MODEL_ORDER = [
    "gemini-4-hydrogen",
    "gemini-3.8-flash",
    "gemini-3.6-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-3-flash-preview",
    "gemini-2.5-flash-lite",
]
FOOD_GUESS_MODEL_ORDER = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-3.8-flash",
    "gemini-3.6-flash",
    "gemini-4-hydrogen",
    "gemini-3-flash-preview",
    "gemini-2.5-flash-lite",
]
MODEL_TIMEOUT_SECONDS = 45.0
FOOD_GUESS_TIMEOUT_SECONDS = 25.0
FOOD_NAME_SUGGESTION_TIMEOUT_SECONDS = 25.0
PLAN_EXPLANATION_TIMEOUT_SECONDS = 30.0
PLAN_TOTAL_TIMEOUT_SECONDS = 120.0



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


def _ask_plan_gemini(
    input,
    prompt: str,
    response_model: type[BaseModel],
    timeout_seconds: float,
    model_order: list[str],
):
    last_error = None
    call_started = time.perf_counter()
    deadline = call_started + PLAN_TOTAL_TIMEOUT_SECONDS
    for model in model_order:
        remaining = deadline - time.perf_counter()
        if remaining <= 0:
            last_error = TimeoutError(
                f"Meal plan Gemini call exceeded {PLAN_TOTAL_TIMEOUT_SECONDS:.0f} seconds."
            )
            print(
                f"Meal plan Gemini call reached its {PLAN_TOTAL_TIMEOUT_SECONDS:.0f}-second "
                f"limit after {time.perf_counter() - call_started:.2f} seconds."
            )
            break

        started = time.perf_counter()
        try:
            interaction = client.interactions.create(
                model=model,
                system_instruction=prompt,
                input=input,
                response_format={
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": response_model.model_json_schema(),
                },
                timeout=min(timeout_seconds, remaining),
            )
            response = response_model.model_validate_json(interaction.output_text)
            elapsed = time.perf_counter() - started
            print(f"{model} succeeded in {elapsed:.2f} seconds.")
            return response
        except Exception as e:
            elapsed = time.perf_counter() - started
            print(f"{model} failed after {elapsed:.2f} seconds. Error -> {str(e)}")
            last_error = e
            if time.perf_counter() >= deadline:
                print(
                    f"Meal plan Gemini call reached its {PLAN_TOTAL_TIMEOUT_SECONDS:.0f}-second "
                    f"limit after {time.perf_counter() - call_started:.2f} seconds."
                )
                break
    raise last_error


def guess_and_save_foods(food_names: list[str]) -> list[dict]:
    """Ask once for estimates for all names, then save them as AI guesses."""
    names = [name.strip() for name in food_names if name.strip()]
    if not names:
        return []

    prompt = (
        "Estimate typical Philippine retail food prices in pesos. For each requested food, "
        "return its name, a price in pesos, the grams covered by that price, and calories, "
        "protein, carbohydrates, and fat for exactly those grams. Return exactly one item "
        "per requested name, keeping the requested names recognizable. These are estimates, "
        "not verified prices."
    )
    response = _ask_plan_gemini(
        json.dumps({"foods": names}),
        prompt,
        FoodPriceGuessList,
        FOOD_GUESS_TIMEOUT_SECONDS,
        FOOD_GUESS_MODEL_ORDER,
    )
    if len(response.items) != len(names):
        raise ValueError("Gemini did not return exactly one estimate per requested food.")

    from db import save_ai_guess_food

    saved = []
    for guess in response.items:
        amount_per_100g = 100 / guess.price_grams
        food = {
            "name": guess.name,
            "price": guess.price,
            "price_grams": guess.price_grams,
            "calories": guess.calories * amount_per_100g,
            "proteins": guess.proteins * amount_per_100g,
            "carbohydrates": guess.carbohydrates * amount_per_100g,
            "fats": guess.fats * amount_per_100g,
        }
        saved.append(save_ai_guess_food(food))
    return saved


def suggest_missing_food_names(targets: dict, available_foods: list[str], dislikes: list[str]) -> list[str]:
    response = _ask_plan_gemini(
        json.dumps({
            "daily_targets": targets,
            "available_foods": available_foods,
            "disliked_foods": dislikes,
        }),
        "Suggest up to four common, affordable Philippine foods that could complement the "
        "available foods and help meet the daily nutrition targets. Do not suggest any food "
        "already available or disliked. Return names only in the required structured format.",
        MissingFoodSuggestions,
        FOOD_NAME_SUGGESTION_TIMEOUT_SECONDS,
        FOOD_GUESS_MODEL_ORDER,
    )
    return list(dict.fromkeys(name.strip().lower() for name in response.names if name.strip()))


def explain_plan_change(change: str) -> str:
    """Return a short plain-language explanation of a solver proposal."""
    try:
        response = _ask_plan_gemini(
            json.dumps({"proposed_change": change}),
            "Explain the proposed meal-plan change in one or two short, plain sentences. "
            "Use simple words and explain the practical effect. Do not add advice or invent facts.",
            PlanExplanation,
            PLAN_EXPLANATION_TIMEOUT_SECONDS,
            MODEL_ORDER,
        )
    except Exception:
        return "I couldn't explain this change right now. Please try again later."
    sentences = re.split(r"(?<=[.!?])\s+", response.explanation.strip())
    return " ".join(sentences[:2])
