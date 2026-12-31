from contextlib import contextmanager
import os
import secrets

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, TypeAdapter

from features.cleanup import check_cleanup_key, cleanup_photos
from features.meal_logging import analyze_meal, get_today, save_meal, scale_food, search_food, store_photo
from redact import redact
from schema import Food, Meal

MAX_PHOTO_BYTES = 10 * 1024 * 1024


def check_passcode(x_passcode: str = Header("")):
    passcode = os.getenv("DEMO_PASSCODE")
    if not passcode:
        raise HTTPException(503, "DEMO_PASSCODE is not set on the server")
    if not secrets.compare_digest(x_passcode.encode(), passcode.encode()):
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
    grams: float = Field(gt=0, allow_inf_nan=False)


@app.get("/foods/search")
def foods_search(query: str):
    with clear_error(502, "Food search failed"):
        return {"foods": search_food(query)}


@app.post("/foods/scale")
def foods_scale(data: ScaleRequest):
    with clear_error(400, "These grams do not work for this food"):
        return scale_food(data.food, data.grams)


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


@app.post("/cleanup")
def cleanup(x_cleanup_key: str = Header("")):
    check_cleanup_key(x_cleanup_key)
    with clear_error(502, "Could not clean up photos"):
        return {"deleted": cleanup_photos()}
