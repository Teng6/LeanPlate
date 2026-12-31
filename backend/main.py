from contextlib import contextmanager
import hashlib
import os
import secrets
import threading
import time
from ipaddress import IPv6Address, ip_address
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, BeforeValidator, Field, TypeAdapter

from features.cleanup import check_cleanup_key, cleanup_photos
from features.meal_logging import analyze_meal, get_today, save_meal, scale_food, search_food, store_photo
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
from redact import redact
from schema import Food, GenerateRequest, Meal, MealPlan, SavedFood, Settings, SwapRequest

MAX_PHOTO_BYTES = 10 * 1024 * 1024
MAX_WRONG_TRIES = 20
WRONG_TRY_SECONDS = 15 * 60

# shortcut: lost on restart and counted per server process, use the database if there are more
wrong_tries = {}  # {visitor address: {digest of a wrong passcode: time}}
wrong_tries_lock = threading.Lock()

# query values are text, so change them to int first
Days = Annotated[Literal[7, 30], BeforeValidator(int)]


def group_address(address):
    """One home connection has a whole /64 of IPv6 addresses, so count those as one."""
    try:
        ip = ip_address(address)
    except ValueError:
        return address
    if ip.version == 4:
        return address
    return str(ip.ipv4_mapped or IPv6Address(int(ip) >> 64 << 64))


def count_try(address, passcode, wrong):
    """Refuse an address with too many wrong tries. Otherwise remember a wrong one.
    The app sends a passcode with several requests, so the same wrong one counts once."""
    now = time.monotonic()
    with wrong_tries_lock:
        for key, tries in list(wrong_tries.items()):
            wrong_tries[key] = {digest: t for digest, t in tries.items() if now - t < WRONG_TRY_SECONDS}
            if not wrong_tries[key]:
                del wrong_tries[key]
        if len(wrong_tries.get(address, {})) >= MAX_WRONG_TRIES:
            raise HTTPException(429, "Too many wrong passcode tries. Wait 15 minutes and try again")
        if wrong:
            wrong_tries.setdefault(address, {}).setdefault(hashlib.sha256(passcode.encode()).digest(), now)


def check_passcode(request: Request, x_passcode: str = Header("")):
    passcode = os.getenv("DEMO_PASSCODE")
    if not passcode:
        raise HTTPException(503, "DEMO_PASSCODE is not set on the server")
    wrong = not secrets.compare_digest(x_passcode.encode(), passcode.encode())
    if x_passcode:  # the app sends an empty one before the user types it
        # Cloudflare is in front of Render and always sets this header. X-Forwarded-For can be faked
        address = request.headers.get("CF-Connecting-IP") or request.client.host
        count_try(group_address(address), x_passcode, wrong)
    if wrong:
        raise HTTPException(401, "Wrong passcode")


def check_photo(photo):
    if photo.content_type not in ("image/jpeg", "image/png", "image/webp"):
        raise HTTPException(400, "Use a JPEG, PNG or WebP photo")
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


app = FastAPI(dependencies=[Depends(check_passcode)])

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
def today():
    with clear_error(502, "Could not load today's totals"):
        return get_today()


class ScaleRequest(BaseModel):
    food: Food
    grams: float = Field(gt=0, le=10000, allow_inf_nan=False)


@app.get("/foods/search")
def foods_search(query: str):
    with clear_error(502, "Food search failed"):
        return {"foods": search_food(query)}


@app.post("/foods/scale")
def foods_scale(data: ScaleRequest):
    with clear_error(400, "These grams do not work for this food"):
        return scale_food(data.food, data.grams)


@app.get("/foods")
def foods():
    with clear_error(502, "Could not load your foods"):
        return {"foods": list_foods()}


@app.post("/foods")
def new_food(food: SavedFood):
    with clear_error(502, "Could not save the food"):
        return add_food(food)


@app.put("/foods/{food_id}")
def change_food(food_id: int, food: SavedFood):
    with clear_error(502, "Could not save the food"):
        return update_food(food_id, food)


@app.delete("/foods/{food_id}")
def remove_food(food_id: int):
    with clear_error(502, "Could not delete the food"):
        delete_food(food_id)
        return {"deleted": 1}


@app.post("/meals/analyze")
def analyze(
    photo: UploadFile | None = File(None),
    text: str | None = Form(None),
    current_foods: str = Form("[]"),
):
    if not photo and not text:
        raise HTTPException(400, "Send a photo or text")
    if photo:
        check_photo(photo)

    with clear_error(400, "Food list is not valid"):
        foods = TypeAdapter(list[Food]).validate_json(current_foods)

    with clear_error(503, "AI is busy, try again"):
        return {"foods": analyze_meal(photo, text, foods)}


@app.post("/photos")
def photos(photo: UploadFile):
    check_photo(photo)
    with clear_error(502, "Could not save the photo"):
        return {"photo_path": store_photo(photo)}


@app.post("/meals")
def meals(meal: Meal):
    with clear_error(502, "Could not save the meal"):
        return {"meal_id": save_meal(meal)}


@app.post("/meal-plans/generate")
def generate(data: GenerateRequest):
    with clear_error(502, "Could not make the plan"):
        return generate_plan(
            data.budget,
            data.slots,
            data.variety,
            data.mode,
            data.locks,
            [item.model_dump() for item in data.last_plan],
        )


@app.post("/meal-plans/swap")
def swap(data: SwapRequest):
    with clear_error(502, "Could not swap the food"):
        items = [item.model_dump() for item in data.items]
        return swap_food(items, data.locks, data.old_food, data.new_food.model_dump(), data.targets.model_dump())


@app.post("/meal-plans")
def new_plan(plan: MealPlan):
    with clear_error(502, "Could not save the plan"):
        return {"plan_id": save_plan(plan)}


@app.get("/meal-plans")
def plans():
    with clear_error(502, "Could not load your plans"):
        return {"plans": list_plans()}


@app.get("/meal-plans/{plan_id}")
def open_plan(plan_id: int):
    with clear_error(502, "Could not load the plan"):
        return get_plan(plan_id)


@app.delete("/meal-plans/{plan_id}")
def remove_plan(plan_id: int):
    with clear_error(502, "Could not delete the plan"):
        delete_plan(plan_id)
        return {"deleted": 1}


@app.get("/settings")
def settings():
    with clear_error(502, "Could not load your settings"):
        return get_settings()


@app.put("/settings")
def change_settings(data: Settings):
    with clear_error(502, "Could not save your settings"):
        return save_settings(data)


@app.get("/history")
def history(days: Days):
    with clear_error(502, "Could not load your history"):
        return {"days": get_history(days)}


class WeightRequest(BaseModel):
    weight_kg: float = Field(ge=30, le=300, allow_inf_nan=False)


@app.get("/weights")
def weights(days: Days):
    with clear_error(502, "Could not load your weigh-ins"):
        return {"weights": get_weights(days)}


@app.post("/weights")
def weigh_in(data: WeightRequest):
    with clear_error(502, "Could not save your weigh-in"):
        return {"weight_kg": add_weight(data.weight_kg)}


@app.post("/cleanup")
def cleanup(x_cleanup_key: str = Header("")):
    check_cleanup_key(x_cleanup_key)
    with clear_error(502, "Could not clean up photos"):
        return {"deleted": cleanup_photos()}
