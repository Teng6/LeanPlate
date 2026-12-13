import os
from dotenv import load_dotenv
import httpx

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
            "pageSize": 1,
        },
        timeout=10,
    )
    response.raise_for_status()

    foods = response.json()["foods"]
    if not foods:
        return None
    
    result = {"name": foods[0]['description']}
    for n in foods[0]['foodNutrients']:
        key = NUTRIENTS.get(n['nutrientName'])
        if key is None:
            continue
        if key == "calories" and n['nutrientName'].upper() != "KCAL":
            continue
        result[key] = n['value']
    return result


if __name__ == "__main__":
    print(search_food("braised beef"))
