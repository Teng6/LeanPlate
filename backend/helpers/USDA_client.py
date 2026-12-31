import os

import httpx
from dotenv import load_dotenv

load_dotenv()

URL = "https://api.nal.usda.gov/fdc/v1/foods/search"

NUTRIENTS = {
    "Energy": "calories",
    "Protein": "protein",
    "Carbohydrate, by difference": "carbs",
    "Total lipid (fat)": "fats",
}


def search_usda(query):
    response = httpx.get(
        URL,
        headers={"X-Api-Key": os.getenv("USDA_API_KEY", "")},
        params={"query": query, "dataType": "SR Legacy", "pageSize": 10},
        timeout=20,
    )
    response.raise_for_status()

    results = []

    for food in response.json()["foods"]:
        item = {
            "name": food["description"],
            "calories": 0,
            "protein": 0,
            "carbs": 0,
            "fats": 0,
        }

        for nutrient in food["foodNutrients"]:
            key = NUTRIENTS.get(nutrient["nutrientName"])

            # skip the kJ version of Energy
            if key and nutrient["unitName"] != "kJ":
                item[key] = max(0, nutrient.get("value") or 0)

        results.append(item)

    return results


if __name__ == "__main__":
    print(search_usda("chicken breast"))