from contextlib import contextmanager
import os
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, BeforeValidator, Field, StringConstraints, TypeAdapter

from features.account import delete_account
from features.cleanup import check_cleanup_key, cleanup_photos
from features.coach import ask_coach
from features.meal_logging import (
    analyze_meal,
    delete_meal,
    get_today,
    list_meals,
    save_meal,
    scale_food,
    search_food,
    store_photo,
    update_meal,
)
from features.meal_planning import (
    add_food,
    delete_food,
    delete_plan,
    generate_plan,
    get_plan,
    list_foods,
    list_plans,
    save_plan,
    swap_food,
    update_food,
)
from features.progress import add_weight, get_history, get_weights
from features.settings import get_settings, save_settings
from helpers.data_access import check_token
from redact import redact
from schema import Food, GenerateRequest, Meal, MealPlan, SavedFood, Settings, SwapRequest

MAX_PHOTO_BYTES = 10 * 1024 * 1024

# query values are text, so change them to int first
Days = Annotated[Literal[7, 30], BeforeValidator(int)]


def check_user(authorization: str = Header("")):
    """The id of the logged-in user. It comes only from the token, never from what the app sends."""
    kind, _, token = authorization.partition(" ")
    user_id = None
    if kind.lower() == "bearer" and token:
        with clear_error(503, "Could not check your login. Try again"):
            user_id = check_token(token)
    if not user_id:
        raise HTTPException(401, "Log in again")
    return user_id


UserId = Annotated[str, Depends(check_user)]


def check_photo(photo):
    if photo.content_type not in ("image/jpeg", "image/png", "image/webp"):
        raise HTTPException(400, "Use a JPEG, PNG or WebP photo")
    if not photo.size:
        raise HTTPException(400, "This photo is empty. Choose another one")
    if photo.size > MAX_PHOTO_BYTES:
        raise HTTPException(413, "Photo must be 10 MB or smaller")


@contextmanager
def clear_error(status, detail):
    try:
        yield
    except HTTPException:
        raise
    except Exception as e:
        print(detail, type(e).__name__, redact(e))
        raise HTTPException(status, detail)


# Every endpoint needs check_user, except /cleanup, which has its own key
app = FastAPI()

allowed_origins = [
    origin.strip()
    for origin in (os.getenv("ALLOWED_ORIGINS") or "http://localhost:3000").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(RequestValidationError)
def invalid_request(request, error):
    # leave out the input: a reply cannot hold inf or NaN
    detail = [{key: item[key] for key in ("type", "loc", "msg")} for item in error.errors()]
    return JSONResponse({"detail": detail}, 422)


@app.get("/today")
def today(user_id: UserId):
    with clear_error(502, "Could not load today's totals"):
        return get_today(user_id)


class ScaleRequest(BaseModel):
    food: Food
    grams: float = Field(gt=0, le=10000, allow_inf_nan=False)


@app.get("/foods/search")
def foods_search(user_id: UserId, query: str, hide_disliked: bool = False):
    if not query.strip():
        raise HTTPException(400, "Type a food to search")
    with clear_error(502, "Food search failed"):
        return {"foods": search_food(user_id, query, hide_disliked)}


@app.post("/foods/scale", dependencies=[Depends(check_user)])
def foods_scale(data: ScaleRequest):
    too_much = "With these grams this food goes over 10,000 kcal or 10,000 g of a nutrient. Use fewer grams"
    with clear_error(400, too_much):
        return scale_food(data.food, data.grams)


@app.get("/foods")
def foods(user_id: UserId, hide_disliked: bool = False):
    with clear_error(502, "Could not load your foods"):
        return {"foods": list_foods(user_id, hide_disliked)}


@app.post("/foods")
def new_food(user_id: UserId, food: SavedFood):
    with clear_error(502, "Could not save the food"):
        return add_food(user_id, food)


@app.put("/foods/{food_id}")
def change_food(user_id: UserId, food_id: int, food: SavedFood):
    with clear_error(502, "Could not save the food"):
        return update_food(user_id, food_id, food)


@app.delete("/foods/{food_id}")
def remove_food(user_id: UserId, food_id: int):
    with clear_error(502, "Could not delete the food"):
        delete_food(user_id, food_id)
        return {"deleted": 1}


@app.post("/meals/analyze")
def analyze(
    user_id: UserId,
    photo: UploadFile | None = File(None),
    text: str | None = Form(None),
    current_foods: str = Form("[]"),
):
    if not photo and not (text and text.strip()):
        raise HTTPException(400, "Send a photo or text")
    if photo:
        check_photo(photo)

    with clear_error(400, "Food list is not valid"):
        foods = TypeAdapter(list[Food]).validate_json(current_foods)

    with clear_error(503, "AI is busy, try again"):
        return {"foods": analyze_meal(user_id, photo, text, foods)}


@app.post("/photos")
def photos(user_id: UserId, photo: UploadFile):
    check_photo(photo)
    with clear_error(502, "Could not save the photo"):
        return {"photo_path": store_photo(user_id, photo)}


@app.post("/meals")
def meals(user_id: UserId, meal: Meal):
    with clear_error(502, "Could not save the meal"):
        return {"meal_id": save_meal(user_id, meal)}


@app.get("/meals")
def saved_meals(user_id: UserId, days: Days):
    with clear_error(502, "Could not load your meals"):
        return {"meals": list_meals(user_id, days)}


@app.put("/meals/{meal_id}")
def change_meal(user_id: UserId, meal_id: int, meal: Meal):
    with clear_error(502, "Could not save the meal"):
        return {"meal_id": update_meal(user_id, meal_id, meal)}


@app.delete("/meals/{meal_id}")
def remove_meal(user_id: UserId, meal_id: int):
    with clear_error(502, "Could not delete the meal"):
        delete_meal(user_id, meal_id)
        return {"deleted": 1}


@app.post("/meal-plans/generate")
def generate(user_id: UserId, data: GenerateRequest):
    with clear_error(502, "Could not make the plan"):
        return generate_plan(
            user_id,
            data.budget,
            data.slots,
            data.variety,
            data.mode,
            data.locks,
            [item.model_dump() for item in data.last_plan],
        )


@app.post("/meal-plans/swap", dependencies=[Depends(check_user)])
def swap(data: SwapRequest):
    with clear_error(502, "Could not swap the food"):
        items = [item.model_dump() for item in data.items]
        return swap_food(items, data.locks, data.old_food, data.new_food.model_dump(), data.targets.model_dump())


@app.post("/meal-plans")
def new_plan(user_id: UserId, plan: MealPlan):
    with clear_error(502, "Could not save the plan"):
        return {"plan_id": save_plan(user_id, plan)}


@app.get("/meal-plans")
def plans(user_id: UserId):
    with clear_error(502, "Could not load your plans"):
        return {"plans": list_plans(user_id)}


@app.get("/meal-plans/{plan_id}")
def open_plan(user_id: UserId, plan_id: int):
    with clear_error(502, "Could not load the plan"):
        return get_plan(user_id, plan_id)


@app.delete("/meal-plans/{plan_id}")
def remove_plan(user_id: UserId, plan_id: int):
    with clear_error(502, "Could not delete the plan"):
        delete_plan(user_id, plan_id)
        return {"deleted": 1}


@app.get("/settings")
def settings(user_id: UserId):
    with clear_error(502, "Could not load your settings"):
        return get_settings(user_id)


@app.put("/settings")
def change_settings(user_id: UserId, data: Settings):
    with clear_error(502, "Could not save your settings"):
        return save_settings(user_id, data)


@app.get("/history")
def history(user_id: UserId, days: Days):
    with clear_error(502, "Could not load your history"):
        return {"days": get_history(user_id, days)}


class WeightRequest(BaseModel):
    weight_kg: float = Field(ge=30, le=300, allow_inf_nan=False)


@app.get("/weights")
def weights(user_id: UserId, days: Days):
    with clear_error(502, "Could not load your weigh-ins"):
        return {"weights": get_weights(user_id, days)}


@app.post("/weights")
def weigh_in(user_id: UserId, data: WeightRequest):
    with clear_error(502, "Could not save your weigh-in"):
        return {"weight_kg": add_weight(user_id, data.weight_kg)}


class ChatRequest(BaseModel):
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]


@app.post("/chat")
def chat(user_id: UserId, data: ChatRequest):
    with clear_error(503, "Coach is busy, try again"):
        return {"reply": ask_coach(user_id, data.message)}


@app.delete("/account")
def remove_account(user_id: UserId):
    with clear_error(502, "Could not delete your account. Try again"):
        delete_account(user_id)
        return {"deleted": 1}


@app.post("/cleanup")
def cleanup(x_cleanup_key: str = Header("")):
    check_cleanup_key(x_cleanup_key)
    with clear_error(502, "Could not clean up photos"):
        return {"deleted": cleanup_photos()}
