import os

import httpx
from dotenv import load_dotenv


load_dotenv()

URL = "https://api.tavily.com/search"

SEARCH_TOOL = {
    "type": "function",
    "name": "search_web",
    "description": "Search the web for nutrition facts about a branded or packaged food.",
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


def _sanitize(value, api_key):
    message = str(value)
    return message.replace(api_key, "[redacted]") if api_key else message


def search_web(query):
    api_key = os.getenv("TAVILY_API_KEY")

    try:
        if not api_key:
            raise RuntimeError("TAVILY_API_KEY is not set")

        response = httpx.post(
            URL,
            headers={"Authorization": f"Bearer {api_key}"},
            json={
                "query": query,
                "search_depth": "basic",
                "max_results": 5,
            },
            timeout=10,
        )
        response.raise_for_status()

        results = [
            {
                "title": result.get("title", ""),
                "url": result.get("url", ""),
                "content": result.get("content", ""),
            }
            for result in response.json().get("results", [])
            if isinstance(result, dict)
        ]
        urls = [result["url"] for result in results]
        print(
            "Web search:",
            _sanitize(query, api_key),
            [_sanitize(url, api_key) for url in urls],
        )
        return results
    except Exception as error:
        message = _sanitize(error, api_key)
        print("Tavily search failed:", message or type(error).__name__)
        return []
