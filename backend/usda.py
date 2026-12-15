from __future__ import annotations

import os
from typing import TYPE_CHECKING
from dotenv import load_dotenv
import httpx

if TYPE_CHECKING:
    from gemini import Food

load_dotenv()

URL = "https://api.nal.usda.gov/fdc/v1/foods/search"

NUTRIENTS = {
    "Energy": "calories",
    "Protein": "proteins",
    "Carbohydrate, by difference": "carbohydrates",
    "Total lipid (fat)": "fats",
}


def search_food(query: str) -> dict | None:
    response = httpx.get(
        URL,
        params={
            "api_key": os.getenv("USDA_API_KEY"),
            "query": query,
            "dataType": "SR Legacy",
            "pageSize": 5,
        },
        timeout=10,
    )
    response.raise_for_status()

    foods = response.json()["foods"]
    if not foods:
        return None
    
    results = []
    for food in foods:
        item = {"name": food['description']}
        for n in food["foodNutrients"]:
            if n["nutrientName"] == "Energy" and n.get("unitName") != "KCAL":
                continue
            key = NUTRIENTS.get(n["nutrientName"])
            if key:
                item[key] = n["value"]
        results.append(item)
    
    return results
    

def scale_food(food: Food, new_grams: float):
    if not food.grams:
        return food

    factor = new_grams / food.grams
    food.calories = round(food.calories * factor, 1)
    food.proteins = round(food.proteins * factor, 1)
    food.carbohydrates = round(food.carbohydrates * factor, 1)
    food.fats = round(food.fats * factor, 1)
    food.grams = new_grams

    return food


if __name__ == "__main__":
    print(search_food("braised beef")[0])
