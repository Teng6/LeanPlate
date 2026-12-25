from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, TypeAdapter
import os

from features.meal_logging import analyze_meal, get_today, save_meal, scale_food, search_food, store_photo
from schema import Food, Meal

app = FastAPI()

allowed_origins = [
    origin.strip()
    for origin in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/today")
def today():
    return get_today()


class ScaleRequest(BaseModel):
    food: Food
    grams: float = Field(gt=0)


@app.get("/foods/search")
def foods_search(query: str):
    try:
        return {"foods": search_food(query)}
    except Exception:
        raise HTTPException(502, "Food search failed")


@app.post("/foods/scale")
def foods_scale(data: ScaleRequest):
    return scale_food(data.food, data.grams)


@app.post("/meals/analyze")
def analyze(
    photo: UploadFile | None = File(None),
    text: str | None = Form(None),
    current_foods: str = Form("[]"),
):
    if not photo and not text:
        raise HTTPException(400, "Send a photo or text")

    foods = TypeAdapter(list[Food]).validate_json(current_foods)

    try:
        return {"foods": analyze_meal(photo, text, foods)}
    except Exception:
        raise HTTPException(503, "AI is busy, try again")
    
    
@app.post("/photos")
def photos(photo: UploadFile):
    if photo.content_type not in ("image/jpeg", "image/png", "image/webp"):
        raise HTTPException(400, "Use a JPEG, PNG or WebP photo")
    return {"photo_path": store_photo(photo)}


@app.post("/meals")
def meals(meal: Meal):
    return {"meal_id": save_meal(meal)}