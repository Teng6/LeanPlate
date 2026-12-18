import asyncio
import os
import secrets

from dotenv import load_dotenv
load_dotenv()

from fastapi import FastAPI, UploadFile, File, HTTPException, Header, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator, model_validator
from typing import Literal

from gemini import identify_food, apply_usda, Meal, identify_text, Food
from db import save_meal, store_photo, get_today, delete_old_photos, get_settings, save_settings, get_history, get_weights, save_weight, add_food, list_foods, update_food
from usda import search_food, scale_food
from targets import calc_targets
from plan_schemas import PlanMakeInput, PlanSwapInput
from plan_service import PlanServiceError, get_plan as get_saved_plan, get_plans, make_plan, swap_plan_item

MAX_IMAGE_BYTES = 10 * 1024 * 1024
ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp"}

app = FastAPI()

allowed_origins = os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


class TextInput(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


class Settings(BaseModel):
    sex: Literal["male", "female"]
    age: int = Field(ge=13, le=120)
    height_cm: float = Field(gt=0, le=300)
    weight_kg: float = Field(gt=0, le=500)
    activity: Literal["sedentary", "light", "moderate", "heavy"]
    goal: Literal["cut", "bulk"]
    liked_food_ids: list[int] = Field(default_factory=list)
    disliked_food_ids: list[int] = Field(default_factory=list)

    @model_validator(mode="after")
    def foods_cannot_be_both_liked_and_disliked(self):
        if set(self.liked_food_ids) & set(self.disliked_food_ids):
            raise ValueError("A food cannot be both liked and disliked.")
        return self


class WeightInput(BaseModel):
    weight_kg: float = Field(gt=0, le=500)


class FoodInput(BaseModel):
    name: str = Field(min_length=1)
    price: float = Field(ge=0)
    price_grams: float = Field(gt=0)
    calories: float = Field(ge=0)
    proteins: float = Field(ge=0)
    carbohydrates: float = Field(ge=0)
    fats: float = Field(ge=0)

    @field_validator("name")
    @classmethod
    def lowercase_name(cls, value: str) -> str:
        value = value.strip().lower()
        if not value:
            raise ValueError("Name cannot be empty.")
        return value


class NewFood(FoodInput):
    source: Literal["typed", "ai_guess"] = "typed"


async def read_validated_image(file: UploadFile) -> tuple[bytes, str]:
    if file.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(415, "Unsupported image type. Use JPEG, PNG, or WebP.")

    image_bytes = await file.read(MAX_IMAGE_BYTES + 1)
    if not image_bytes:
        raise HTTPException(400, "Empty file.")
    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "Image exceeds 10 MB limit.")

    return image_bytes, file.content_type

def settings_response():
    row = get_settings()
    if row is None:
        return { "settings": None, "targets": None}
    fields = {k: row.get(k, []) if k in {"liked_food_ids", "disliked_food_ids"} else row[k]
              for k in Settings.model_fields}
    target_fields = {k: fields[k] for k in ("sex", "age", "height_cm", "weight_kg", "activity", "goal")}
    return { "settings": fields, "targets": calc_targets(**target_fields)}

@app.post("/cleanup")
def cleanup(x_cleanup_key: str | None = Header(default=None)):
    key = os.getenv("CLEANUP_KEY")
    if not key:
        raise HTTPException(status_code=503, detail="Cleanup is not configured.")
    if x_cleanup_key is None or not secrets.compare_digest(x_cleanup_key, key):
        raise HTTPException(status_code=401)
    count = delete_old_photos()
    return { "deleted": count}

@app.get("/today")
def today():
    return get_today()


@app.post("/meals")
def create_meal(meal: Meal):
    return {"id": save_meal(meal)}


@app.post("/photos")
async def save_photo(file: UploadFile = File(...)):
    image_bytes, content_type = await read_validated_image(file)
    path = await asyncio.to_thread(store_photo, image_bytes, content_type)
    return {"photo_path": path}


@app.post("/upload")
async def upload_photo(file: UploadFile = File(...)):
    image_bytes, content_type = await read_validated_image(file)
    foods = await asyncio.to_thread(identify_food, image_bytes, content_type)
    await asyncio.gather(*(asyncio.to_thread(apply_usda, food) for food in foods))
    return {"foods": foods}

@app.post("/foods/scale")
def food_scale(food: Food, new_grams: float = Query(gt=0, le=100000)):
    return scale_food(food, new_grams)

@app.get("/foods/search")
def find_foods(q: str = Query(min_length=1, max_length=200)):
    return { "foods": search_food(q)}

@app.post("/foods")
def create_food(body: NewFood):
    return add_food(body.model_dump())

@app.get("/foods")
def foods():
    return {"foods": list_foods()}

@app.put("/foods/{id}")
def edit_food(id: int, body: FoodInput):
    food = update_food(id, body.model_dump())
    if food is None:
        raise HTTPException(status_code=404, detail="Food not found")
    return food


@app.post("/plans/make")
def create_plan(body: PlanMakeInput):
    try:
        return make_plan(body)
    except PlanServiceError as error:
        raise HTTPException(status_code=error.status_code, detail=error.detail)


@app.get("/plans")
def saved_plans():
    return {"plans": get_plans()}


@app.get("/plans/{plan_id}")
def read_plan(plan_id: int):
    plan = get_saved_plan(plan_id)
    if plan is None:
        raise HTTPException(status_code=404, detail="Plan not found")
    return plan


@app.post("/plans/{plan_id}/swap")
def swap_plan_food(plan_id: int, body: PlanSwapInput):
    try:
        return swap_plan_item(plan_id, body.plan_item_id, body.new_food_id)
    except PlanServiceError as error:
        raise HTTPException(status_code=error.status_code, detail=error.detail)

@app.post("/text")
async def log_text(body: TextInput):
    text = body.text.strip()
    if not text:
        raise HTTPException(400, "Text cannot be empty.")

    foods = await asyncio.to_thread(identify_text, text)
    await asyncio.gather(*(asyncio.to_thread(apply_usda, food) for food in foods))
    return {"foods": foods}

@app.get("/settings")
def read_settings():
    return settings_response()

@app.put("/settings")
def update_settings(body: Settings):
    save_settings(body.model_dump())
    return settings_response()


@app.get("/history")
def history(days: int = 7):
    if days not in (7, 30):
        raise HTTPException(status_code=400, detail="days must be 7 or 30")
    s = get_settings()
    if s is None:
        raise HTTPException(status_code=404, detail="Save settings first")
    t = calc_targets(
        s["sex"], s["age"], s["height_cm"], s["weight_kg"], s["activity"], s["goal"]
    )
    return {
        "targets": {
            "calories": t["calories"],
            "protein": t["protein"],
            "carbohydrates": t["carbohydrates"],
            "fats": t["fats"],
        },
        "days": get_history(days),
    }


@app.get("/weights")
def weight_history(days: int = 7):
    if days not in (7, 30):
        raise HTTPException(status_code=400, detail="days must be 7 or 30")
    return {"weights": get_weights(days)}


@app.post("/weights")
def add_weight(body: WeightInput):
    if get_settings() is None:
        raise HTTPException(status_code=404, detail="Save settings first")
    save_weight(body.weight_kg)
    return settings_response()
