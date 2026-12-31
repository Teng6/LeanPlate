from pydantic import BaseModel, ConfigDict, Field
from datetime import datetime
from typing import Literal

class Food(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    name: str
    grams: float = Field(gt=0)
    calories: float = Field(ge=0)
    protein: float = Field(ge=0)
    carbs: float = Field(ge=0)
    fats: float = Field(ge=0)


class FoodList(BaseModel):
    items: list[Food]
    
    
class Meal(BaseModel):
    name: str
    meal_slot: Literal["breakfast", "lunch", "dinner", "snack", "pre_workout", "post_workout"] | None = None
    eaten_at: datetime
    photo_path: str | None = None
    price: float | None = Field(None, ge=0, allow_inf_nan=False)
    items: list[Food] = Field(min_length=1)