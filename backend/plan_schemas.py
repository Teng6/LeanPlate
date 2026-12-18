from typing import Literal

from pydantic import BaseModel, Field, field_validator


PlanSlot = Literal["pre-workout", "post-workout", "breakfast", "lunch", "dinner"]
Variety = Literal["low", "medium", "high"]


class PlanMakeInput(BaseModel):
    weekly_budget: float = Field(ge=0)
    slots: list[PlanSlot] = Field(min_length=1)
    variety: Variety
    accepted_change: str | None = Field(default=None, max_length=300)

    @field_validator("slots")
    @classmethod
    def slots_are_unique(cls, slots: list[str]) -> list[str]:
        if len(set(slots)) != len(slots):
            raise ValueError("Meal slots must be unique.")
        return slots


class PlanSwapInput(BaseModel):
    plan_item_id: int = Field(gt=0)
    new_food_id: int = Field(gt=0)
