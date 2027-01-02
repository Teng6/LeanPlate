"""Checks with two users that neither can see or change the other's data.

test_accounts.py runs cross_check and limit_check on a fake database.
Run this file to do it on the real Supabase project:  python check_accounts.py
It needs SUPABASE_PUBLISHABLE_KEY in the environment. It makes two temporary users and deletes only those two,
with their rows and photos. It makes no AI, web or USDA calls.
"""
import os
import secrets
from unittest import TestCase
from unittest.mock import AsyncMock, patch
from uuid import uuid4

EGG = {
    "name": "Egg", "calories": 143, "protein": 12.6, "carbs": 0.7, "fats": 9.5,
    "price_per_kg": 200, "preference": "liked",
}
SETTINGS = {
    "sex": "male", "age": 30, "height_cm": 180, "weight_kg": 80, "activity": "moderate", "goal": "cut",
    "height_unit": "cm", "weight_unit": "kg", "custom_calories": None,
}
RICE = {"name": "Rice", "grams": 100, "calories": 130, "protein": 2.7, "carbs": 28, "fats": 0.3}
PLAN_ITEM = {**RICE, "day": 1, "meal_slot": "lunch", "dish": "Adobo", "price": 5}
PLAN = {
    "budget": 1500, "slots": ["lunch"], "variety": "low", "items": [PLAN_ITEM],
    "targets": {"calories": 2200, "protein": 120, "carbs": 293, "fats": 61},
}
PHOTO = {"photo": ("a.png", b"not a real photo", "image/png")}

test = TestCase()
test.maxDiff = None


def ok(response):
    test.assertEqual(response.status_code, 200, response.text)
    return response.json()


def refused(response, status, detail):
    test.assertEqual((response.status_code, response.json()), (status, {"detail": detail}))


def cross_check(a, b, a_id, b_id, eaten_at, same_request_id=True):
    """a and b are clients with a login. Before claim_data.sql ran, two users cannot use the same request_id yet."""
    # settings
    for client, weight in ((a, 80), (b, 60)):
        test.assertIsNone(ok(client.get("/settings"))["settings"])
        ok(client.put("/settings", json={**SETTINGS, "weight_kg": weight, "user_id": a_id}))
    ok(b.put("/settings", json={**SETTINGS, "weight_kg": 61}))
    test.assertEqual(ok(a.get(f"/settings?user_id={b_id}"))["settings"], SETTINGS)
    test.assertEqual(ok(b.get(f"/settings?user_id={a_id}"))["settings"], {**SETTINGS, "weight_kg": 61})

    # weights
    ok(b.post("/weights", json={"weight_kg": 62, "user_id": a_id}))
    for client, weights in ((a, [80]), (b, [60, 61, 62])):
        rows = ok(client.get(f"/weights?days=7&user_id={a_id}"))["weights"]
        test.assertEqual([row["weight_kg"] for row in rows], weights)
    test.assertEqual(ok(a.get("/settings"))["settings"]["weight_kg"], 80)

    # foods, with the same name
    food = ok(a.post("/foods", json=EGG))["id"]
    own = ok(b.post("/foods", json={**EGG, "price_per_kg": 1, "preference": "disliked", "user_id": a_id}))["id"]
    refused(b.put(f"/foods/{food}", json={**EGG, "name": "Stolen", "user_id": a_id}), 404, "Food not found")
    refused(b.delete(f"/foods/{food}?user_id={a_id}"), 404, "Food not found")
    test.assertEqual(ok(a.get("/foods")), {"foods": [{"id": food, **EGG}]})
    test.assertEqual([row["id"] for row in ok(b.get(f"/foods?user_id={a_id}"))["foods"]], [own])
    # only b dislikes eggs
    found = [{"name": "Egg, raw", "calories": 1, "protein": 1, "carbs": 1, "fats": 1}]
    with patch("features.meal_logging.search_usda", return_value=found):
        for client, count in ((a, 1), (b, 0)):
            foods = ok(client.get("/foods/search?query=egg&hide_disliked=true"))["foods"]
            test.assertEqual(len(foods), count)

    # the coach gets the user's own id and chat
    with patch("features.coach.run_coach", new=AsyncMock(side_effect=lambda user_id, messages, message: f"to {message}")) as coach:
        for client, name in ((a, "a"), (b, "b"), (a, "a2")):
            reply = ok(client.post(f"/chat?user_id={b_id}", json={"message": name, "user_id": b_id}))
            test.assertEqual(reply, {"reply": f"to {name}"})
    chat = [{"role": "user", "text": "a"}, {"role": "coach", "text": "to a"}]
    test.assertEqual([call.args[:2] for call in coach.call_args_list], [(a_id, []), (b_id, []), (a_id, chat)])

    # photos
    photo = ok(a.post("/photos", files=PHOTO, data={"user_id": b_id}))["photo_path"]
    test.assertTrue(photo.startswith(f"{a_id}_"), photo)
    meal = {"name": "Lunch", "eaten_at": eaten_at, "items": [RICE], "request_id": str(uuid4())}
    for path in (photo, "old.png", f"{b_id}_/../{photo}"):
        refused(b.post("/meals", json={**meal, "photo_path": path}), 400, "This photo is not yours. Add it again")

    # meals and plans: a reused request_id replaces only the user's own
    def reuse(path, body):
        """Saves for a, twice, then for b with the same request_id. Returns both ids."""
        first = ok(a.post(path, json=body))
        test.assertEqual(ok(a.post(path, json=body)), first)
        body = {**body, "items": body["items"] * 2, "photo_path": None, "user_id": a_id}
        other = b.post(path, json=body)
        if other.status_code != 200 and not same_request_id:
            other = b.post(path, json={**body, "request_id": None})
        test.assertNotEqual(ok(other), first)
        return *first.values(), *other.json().values()

    mine, other = reuse("/meals", {**meal, "photo_path": photo})
    for client, calories in ((a, 130), (b, 260)):
        test.assertEqual(ok(client.get(f"/today?user_id={a_id}"))["calories"], calories)

    # saved meals: list, change and delete only the user's own
    edit = {**meal, "name": "Changed", "request_id": None, "user_id": a_id}
    refused(b.put(f"/meals/{mine}", json=edit), 404, "Meal not found")
    refused(b.delete(f"/meals/{mine}?user_id={a_id}"), 404, "Meal not found")
    refused(b.put(f"/meals/{other}", json={**edit, "photo_path": photo}), 400, "This photo is not yours. Add it again")
    test.assertEqual(ok(b.put(f"/meals/{other}", json={**edit, "items": [RICE] * 2})), {"meal_id": other})
    for client, meal_id, name, count in ((a, mine, "Lunch", 1), (b, other, "Changed", 2)):
        rows = ok(client.get(f"/meals?days=7&user_id={a_id}"))["meals"]
        test.assertEqual([(row["id"], row["name"], row["items"]) for row in rows], [(meal_id, name, [RICE] * count)])
    extra = ok(b.post("/meals", json={**meal, "request_id": str(uuid4())}))["meal_id"]
    test.assertEqual(ok(b.delete(f"/meals/{extra}")), {"deleted": 1})
    test.assertEqual([row["id"] for row in ok(b.get("/meals?days=7"))["meals"]], [other])

    plan, other = reuse("/meal-plans", {**PLAN, "request_id": str(uuid4())})
    for client, mine, foreign, count in ((a, plan, other, 1), (b, other, plan, 2)):
        test.assertEqual([row["id"] for row in ok(client.get(f"/meal-plans?user_id={a_id}"))["plans"]], [mine])
        refused(client.get(f"/meal-plans/{foreign}"), 404, "Plan not found")
        refused(client.delete(f"/meal-plans/{foreign}"), 404, "Plan not found")
        test.assertEqual(len(ok(client.get(f"/meal-plans/{mine}"))["items"]), count)
    ok(b.delete(f"/meal-plans/{other}"))
    test.assertEqual(ok(b.get("/meal-plans")), {"plans": []})
    test.assertEqual(ok(a.get(f"/meal-plans/{plan}"))["items"], [PLAN_ITEM])


def limit_check(a, b):
    """a uses every limit up. b can still go on."""
    from features.limits import LIMITS

    calls = {
        "ai": lambda client: client.post("/meals/analyze", data={"text": "egg"}),
        "photo": lambda client: client.post("/photos", files=PHOTO),
        "search": lambda client: client.get("/foods/search?query=egg"),
        "chat": lambda client: client.post("/chat", json={"message": "hi"}),
    }
    with (
        patch("features.meal_logging.search_usda", return_value=[]),
        patch("features.meal_logging.ask_gemini") as ai,
        patch("features.coach.run_coach", new=AsyncMock(return_value="hi")),
    ):
        ai.return_value.items = []
        for kind, call in calls.items():
            name = LIMITS[kind][1]
            most = 0
            while call(a).status_code == 200:
                most += 1
                test.assertLessEqual(most, LIMITS[kind][0])
            refused(call(a), 429, f"You used your {LIMITS[kind][0]} {name} for today. Try again tomorrow")
            ok(call(b))  # b has an own limit
        test.assertLessEqual(ai.call_count, LIMITS["ai"][0] + 1)


def main():
    import httpx
    from fastapi.testclient import TestClient
    from supabase import create_client

    import backup  # loads .env
    import main as app
    from features.account import delete_account
    from features.limits import LIMITS
    from helpers import data_access

    db = data_access.db
    url = os.environ["SUPABASE_URL"].rstrip("/")
    public_key = os.environ["SUPABASE_PUBLISHABLE_KEY"]
    owned = ("meals", "foods", "settings", "weight_logs", "meal_plans")
    parents = {"food_items": ("meal_id", "meals"), "plan_items": ("plan_id", "meal_plans")}

    def read_all(name, columns=("id",)):
        return backup.read_table(name, columns)[0]

    def snapshot(skip=()):
        """Everything in the project, except the rows and photos of the users in skip."""
        rows = {name: [row for row in read_all(name) if row["user_id"] not in skip] for name in owned}
        for name, (column, parent) in parents.items():
            kept = {row["id"] for row in rows[parent]}
            rows[name] = [row for row in read_all(name) if row[column] in kept]
        rows["chat_memory"] = [row for row in read_all("chat_memory", ("user_id",)) if row["user_id"] not in skip]
        usage = read_all("daily_usage", ("user_id", "day", "kind"))
        rows["daily_usage"] = [row for row in usage if row["user_id"] not in skip]
        files = db.storage.from_("meal-photos").list(options={"limit": 1000})
        rows["photos"] = sorted(file["name"] for file in files if not file["name"].startswith(tuple(skip)))
        rows["users"] = sorted(user.id for user in db.auth.admin.list_users(per_page=1000) if user.id not in skip)
        return rows

    def login():
        """A temporary user with a real token. No email is sent."""
        email, password = f"leanplate-test-{secrets.token_hex(8)}@example.com", secrets.token_urlsafe(24)
        user = db.auth.admin.create_user({"email": email, "password": password, "email_confirm": True}).user
        users.append(user.id)
        # a client of its own: a login changes the key a client uses
        session = create_client(url, public_key).auth.sign_in_with_password({"email": email, "password": password})
        token = session.session.access_token
        return token, TestClient(app.app, headers={"Authorization": f"Bearer {token}"})

    def browser_check(token):
        """The key in the browser must not open any table, function or photo, also with a login."""
        headers = {"apikey": public_key, "Authorization": f"Bearer {token}"}
        for name in (*owned, *parents, "daily_usage", "chat_memory"):
            reply = httpx.get(f"{url}/rest/v1/{name}?select=*", headers=headers, timeout=30)
            test.assertTrue(reply.status_code in (401, 403) or reply.json() == [], f"{name} is open")
        body = {"p_user_id": users[0], "p_kind": "ai", "p_max": 99}
        reply = httpx.post(f"{url}/rest/v1/rpc/count_use", headers=headers, json=body, timeout=30)
        test.assertIn(reply.status_code, (401, 403, 404), "count_use is open")
        reply = httpx.post(
            f"{url}/storage/v1/object/list/meal-photos", headers=headers, json={"prefix": "", "limit": 10}, timeout=30
        )
        test.assertTrue(reply.status_code >= 400 or reply.json() == [], "photos are open")

    before = snapshot()
    print("Rows before:", {name: len(rows) for name, rows in before.items()})
    users = []
    try:
        a_token, a = login()
        _, b = login()
        with (
            # the meals are from 2020, so they never show in the totals of the live app
            patch.object(data_access, "first_day", lambda days: f"2020-01-0{1 if days else 2}T00:00:00+08:00"),
            patch("features.meal_planning.ask_gemini", side_effect=AssertionError("no AI here")),
            patch("features.meal_logging.ask_gemini", side_effect=AssertionError("no AI here")),
        ):
            cross_check(a, b, *users, "2020-01-01T12:00:00+08:00", same_request_id=False)
        print("ok   neither user can see or change the other's data")
        browser_check(a_token)
        print("ok   the browser key opens no table, function or photo")
        small = {kind: (3, name) for kind, (_, name) in LIMITS.items()}
        with patch.dict(LIMITS, small):
            limit_check(a, b)
        print("ok   limits")
        test.assertEqual(snapshot(users), before)
        print("ok   all other rows, photos and users are unchanged")

        b_rows = {name: [row for row in read_all(name) if row["user_id"] == users[1]] for name in owned}
        ok(a.delete("/account"))
        test.assertEqual(data_access.select_user_photos(users[0]), [])
        for name in owned:
            rows = read_all(name)
            test.assertEqual([row for row in rows if row["user_id"] == users[0]], [], name)
            test.assertEqual([row for row in rows if row["user_id"] == users[1]], b_rows[name], name)
        test.assertEqual(data_access.select_chat(users[0]), [])
        test.assertNotEqual(data_access.select_chat(users[1]), [])
        test.assertEqual(len(data_access.select_user_photos(users[1])), 1)
        test.assertEqual(a.post("/foods", json=EGG).status_code, 502)  # the old token can save nothing
        print("ok   deleting account A deletes its rows and photos, and nothing of B")
    finally:
        left = {user.id for user in db.auth.admin.list_users(per_page=1000)}
        for user_id in users:
            if user_id in left:
                delete_account(user_id)
    test.assertEqual(snapshot(), before)
    print("ok   the temporary users are gone, and everything is as before")


if __name__ == "__main__":
    main()
