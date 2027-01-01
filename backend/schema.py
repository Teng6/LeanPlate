from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from datetime import datetime
from typing import Literal
from uuid import UUID

from helpers.targets import MIN_CALORIES

MealSlot = Literal["breakfast", "lunch", "dinner", "snack", "pre_workout", "post_workout"]


class Food(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    name: str
    grams: float = Field(gt=0, le=10000)
    calories: float = Field(ge=0, le=10000)
    protein: float = Field(ge=0, le=10000)
    carbs: float = Field(ge=0, le=10000)
    fats: float = Field(ge=0, le=10000)


class SavedFood(BaseModel):
    # the numbers are per 100 g. Pure fat has about 900 kcal, so 1000 is enough
    model_config = ConfigDict(allow_inf_nan=False, str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=100)
    calories: float | None = Field(None, ge=0, le=1000)
    protein: float | None = Field(None, ge=0, le=1000)
    carbs: float | None = Field(None, ge=0, le=1000)
    fats: float | None = Field(None, ge=0, le=1000)
    price_per_kg: float | None = Field(None, ge=0, le=100000)
    preference: Literal["liked", "disliked"] | None = None

    @model_validator(mode="after")
    def check_nutrition(self):
        empty = [value is None for value in (self.calories, self.protein, self.carbs, self.fats)]
        if any(empty) and not all(empty):
            raise ValueError("Give calories, protein, carbs and fats together, or leave all four empty")
        return self


class FoodList(BaseModel):
    items: list[Food]
    
    
class Meal(BaseModel):
    name: str
    meal_slot: MealSlot | None = None
    eaten_at: datetime
    photo_path: str | None = None
    price: float | None = Field(None, ge=0, le=100000, allow_inf_nan=False)
    items: list[Food] = Field(min_length=1)
    request_id: UUID | None = None  # saving again with the same id replaces the first try


class PlanItem(Food):
    day: int = Field(ge=1, le=7)
    meal_slot: MealSlot
    dish: str
    # without a limit, huge numbers add up to infinity and the plans cannot be loaded
    grams: float = Field(gt=0, le=100000)
    calories: float = Field(ge=0, le=100000)
    protein: float = Field(ge=0, le=100000)
    carbs: float = Field(ge=0, le=100000)
    fats: float = Field(ge=0, le=100000)
    price: float = Field(ge=0, le=100000)


class PlanInputs(BaseModel):
    budget: float = Field(gt=0, le=100000, allow_inf_nan=False)
    slots: list[MealSlot] = Field(min_length=1, max_length=6)
    variety: Literal["low", "medium", "high"]

    @field_validator("slots")
    @classmethod
    def check_slots(cls, slots):
        if len(set(slots)) < len(slots):
            raise ValueError("Use each meal slot once")
        return slots


class Targets(BaseModel):
    # whole numbers, like calc_targets makes
    calories: int = Field(ge=0, le=100000)
    protein: int = Field(ge=0, le=100000)
    carbs: int = Field(ge=0, le=100000)
    fats: int = Field(ge=0, le=100000)


class MealPlan(PlanInputs):
    items: list[PlanItem] = Field(min_length=1, max_length=1000)
    targets: Targets
    request_id: UUID | None = None  # saving again with the same id replaces the first try


def check_locks(locks, items):
    if any(not 0 <= i < len(items) for i in locks):
        raise ValueError("A lock is not in the plan")


class GenerateRequest(PlanInputs):
    mode: Literal["new", "reshuffle"]
    last_plan: list[PlanItem] = Field([], max_length=1000)
    locks: list[int] = []

    @model_validator(mode="after")
    def check_last_plan(self):
        check_locks(self.locks, self.last_plan)
        if self.mode == "reshuffle" and not self.last_plan:
            raise ValueError("There is no plan to reshuffle")
        return self


class NewFood(BaseModel):
    # the numbers are per 100 g
    model_config = ConfigDict(allow_inf_nan=False, str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=100)
    calories: float = Field(ge=0, le=1000)
    protein: float = Field(ge=0, le=1000)
    carbs: float = Field(ge=0, le=1000)
    fats: float = Field(ge=0, le=1000)
    price_per_kg: float = Field(ge=0, le=100000)


class SwapRequest(BaseModel):
    items: list[PlanItem] = Field(min_length=1, max_length=1000)
    locks: list[int]
    old_food: str
    new_food: NewFood
    targets: Targets

    @model_validator(mode="after")
    def check_items(self):
        check_locks(self.locks, self.items)
        return self


class Settings(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    sex: Literal["male", "female"]
    age: int = Field(ge=18, le=100)
    height_cm: float = Field(ge=100, le=250)
    weight_kg: float = Field(ge=30, le=300)
    activity: Literal["sedentary", "light", "moderate", "heavy"]
    goal: Literal["cut", "bulk"]
    height_unit: Literal["cm", "ft"]
    weight_unit: Literal["kg", "lb"]
    custom_calories: int | None = Field(None, le=10000)  # empty means use the calculated number

    @field_validator("custom_calories")
    @classmethod
    def check_custom_calories(cls, calories, info):
        sex = info.data.get("sex")  # missing if it was wrong, and that has its own error
        if sex and calories is not None and calories < MIN_CALORIES[sex]:
            raise ValueError(f"Daily calories must be at least {MIN_CALORIES[sex]} for {sex}")
        return calories
