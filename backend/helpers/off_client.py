import httpx


URL = "https://world.openfoodfacts.org/cgi/search.pl"

NUTRIENTS = {
    "calories": "energy-kcal_100g",
    "protein": "proteins_100g",
    "carbs": "carbohydrates_100g",
    "fats": "fat_100g",
}

SEARCH_TOOL = {
    "type": "function",
    "name": "search_label_food",
    "description": "Search label numbers of a branded or packaged food. Numbers are per 100 g.",
    "parameters": {
        "type": "object",
        "properties": {
            "query": {
                "type": "string",
                "description": "Brand and product name",
            }
        },
        "required": ["query"],
    },
}


def search_label_food(query):
    try:
        response = httpx.get(
            URL,
            params={
                "search_terms": query,
                "search_simple": 1,
                "action": "process",
                "json": 1,
                "page_size": 5,
            },
            headers={"User-Agent": "LeanPlate/0.1 (https://github.com/Teng6/LeanPlate)"},
            timeout=10,
        )
        response.raise_for_status()

        results = []

        for product in response.json().get("products", []):
            nutrients = product.get("nutriments") or {}
            if nutrients.get(NUTRIENTS["calories"]) is None:
                continue

            results.append({
                "name": product.get("product_name") or "",
                "brand": product.get("brands") or "",
                **{
                    item_key: nutrients.get(off_key)
                    for item_key, off_key in NUTRIENTS.items()
                },
            })

        print("label search:", query, results)
        return results
    except Exception as error:
        print("Open Food Facts", error)
        return []
