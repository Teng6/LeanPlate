from pydantic import BaseModel, Field
from datetime import datetime
from typing import Literal

class Food(BaseModel):
    name: str
    grams: float
    calories: float
    protein: float
    carbs: float
    fats: float


class FoodList(BaseModel):
    items: list[Food]
    
    
class Meal(BaseModel):
    name: str
    meal_slot: Literal["breakfast", "lunch", "dinner", "snack", "pre_workout", "post_workout"] | None = None
    eaten_at: datetime
    photo_path: str | None = None
    price: float | None = Field(None, ge=0)
    items: list[Food] = Field(min_length=1)