import json

from fastapi.testclient import TestClient

from main import app


client = TestClient(app)


def compact_plan(plan):
    return {
        "id": plan["id"],
        "weekly_budget": plan["weekly_budget"],
        "variety": plan["variety"],
        "total_cost": plan["total_cost"],
        "totals": plan["totals"],
        "shopping_list": plan["shopping_list"],
        "days": [
            {
                "day": day["day"],
                "slots": [slot["slot"] for slot in day["slots"]],
                "totals": day["totals"],
            }
            for day in plan["days"]
        ],
        "first_slot_for_swap": plan.get("first_slot_for_swap"),
    }


def show(label, response):
    try:
        body = response.json()
    except ValueError:
        body = response.text
    if isinstance(body, dict) and isinstance(body.get("plan"), dict):
        body = {"feasible": body["feasible"], "plan": compact_plan(body["plan"])}
    elif isinstance(body, dict) and "days" in body and "shopping_list" in body:
        body = compact_plan(body)
    elif isinstance(body, dict) and "proposed_changes" in body:
        body = {
            "feasible": body.get("feasible"),
            "weekly_budget": body.get("weekly_budget"),
            "variety": body.get("variety"),
            "proposed_changes": body["proposed_changes"],
        }
    print(f"{label} [{response.status_code}]")
    print(json.dumps(body, indent=2, ensure_ascii=False, default=str))
    return body


request = {
    "weekly_budget": 0,
    "slots": ["breakfast", "lunch", "dinner"],
    "variety": "low",
}

made = show("POST /plans/make", client.post("/plans/make", json=request))
plan = made.get("plan") if isinstance(made, dict) else None

if plan is None and isinstance(made, dict):
    proposals = made.get("proposed_changes", [])
    accepted = next(
        (proposal for proposal in proposals if proposal.get("result", {}).get("feasible")),
        None,
    )
    if accepted:
        accepted_request = {**request, "accepted_change": accepted["change"]}
        accepted_request["weekly_budget"] = max(request["weekly_budget"], 0)
        accepted_result = show(
            "POST /plans/make with accepted_change",
            client.post("/plans/make", json=accepted_request),
        )
        plan = accepted_result.get("plan")

if plan is None:
    fallback_request = {**request, "weekly_budget": 100000}
    fallback_result = show(
        "POST /plans/make with higher budget",
        client.post("/plans/make", json=fallback_request),
    )
    plan = fallback_result.get("plan") if isinstance(fallback_result, dict) else None

plans = show("GET /plans", client.get("/plans")).get("plans", [])
plan_id = plan["id"] if plan else (plans[0]["id"] if plans else 999999999)
detail = show(f"GET /plans/{plan_id}", client.get(f"/plans/{plan_id}"))

if isinstance(detail, dict) and detail.get("days"):
    foods = client.get("/foods").json().get("foods", [])
    target_slot = detail.get("first_slot_for_swap")
    if target_slot is None or not target_slot["items"]:
        first_item = None
        candidates = []
    else:
        first_item = target_slot["items"][0]
        current_ids = {item["food_id"] for item in target_slot["items"]}
        candidates = [food for food in foods if food["id"] not in current_ids]
    if not candidates and first_item:
        candidates = [food for food in foods if food["id"] == first_item["food_id"]]

    swapped = None
    for food in candidates:
        swapped = client.post(
            f"/plans/{plan_id}/swap",
            json={"plan_item_id": first_item["id"], "new_food_id": food["id"]},
        )
        if swapped.status_code == 200:
            break
    if swapped is not None:
        show(f"POST /plans/{plan_id}/swap", swapped)
    else:
        show(
            f"POST /plans/{plan_id}/swap",
            client.post(
                f"/plans/{plan_id}/swap",
                json={"plan_item_id": 1, "new_food_id": 1},
            ),
        )
else:
    show(
        f"POST /plans/{plan_id}/swap",
        client.post(
            f"/plans/{plan_id}/swap",
            json={"plan_item_id": 1, "new_food_id": 1},
        ),
    )
