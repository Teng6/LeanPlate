# Run: python -m unittest test_accounts
import io
import os
import re
import time
import unittest
from contextlib import redirect_stdout
from datetime import date, datetime, timedelta, timezone
from unittest.mock import patch
from uuid import uuid4

# setUpModule blocks the network in this file too
from test_backend import DUMMY_ENV, main, setUpModule

import httpx
import jwt
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from supabase_auth import SyncGoTrueClient
from supabase_auth.errors import AuthApiError

from check_accounts import EGG, PHOTO, PLAN, PLAN_ITEM, RICE, SETTINGS, cross_check, limit_check, ok, refused
from features import limits, meal_planning
from helpers import data_access

A = "aaaaaaaa-1111-4111-8111-111111111111"
B = "bbbbbbbb-2222-4222-8222-222222222222"
KEY = ec.generate_private_key(ec.SECP256R1())
ITEM_TABLES = {"meals": ("food_items", "meal_id"), "meal_plans": ("plan_items", "plan_id")}


def make_token(user_id, key=KEY, algorithm="ES256", kid="key-1", **claims):
    claims = {"sub": user_id, "role": "authenticated", "aud": "authenticated", "exp": int(time.time()) + 3600, **claims}
    return jwt.encode(claims, key, algorithm, headers={"kid": kid} if kid else None)


class Query:
    """One request to a table. The filters really run."""

    def __init__(self, db, table):
        self.db, self.table, self.filters, self.orders = db, table, [], []
        self.action, self.columns, self.negate = "select", "*", False

    def select(self, columns):
        self.columns = columns
        return self

    def insert(self, row):
        self.action, self.row = "insert", row
        return self

    def upsert(self, row, on_conflict):
        self.action, self.row, self.key = "upsert", row, on_conflict
        return self

    def update(self, row):
        self.action, self.row = "update", row
        return self

    def delete(self):
        self.action = "delete"
        return self

    def eq(self, column, value):
        self.filters.append(lambda row: row[column] == value)
        return self

    def gte(self, column, value):
        self.filters.append(lambda row: datetime.fromisoformat(row[column]) >= datetime.fromisoformat(value))
        return self

    def lt(self, column, value):
        self.filters.append(lambda row: datetime.fromisoformat(row[column]) < datetime.fromisoformat(value))
        return self

    @property
    def not_(self):
        self.negate = True
        return self

    def like(self, column, pattern):
        assert self.negate and pattern.endswith("%")
        # like the database: an empty value is in neither like nor not like
        self.filters.append(lambda row: row[column] is not None and not row[column].startswith(pattern[:-1]))
        return self

    def order(self, column, desc=False, foreign_table=None):
        if not foreign_table:
            self.orders.append((column, desc))
        return self

    def read(self, row):
        row = dict(row)
        if self.table in ITEM_TABLES:
            items, parent = ITEM_TABLES[self.table]
            row[items] = [
                {key: value for key, value in item.items() if "(*)" in self.columns or key not in ("id", parent)}
                for item in self.db.rows[items] if item[parent] == row["id"]
            ]
        names = re.sub(r"\(.*?\)", "", self.columns)
        return row if "*" in names else {name.strip(): row[name.strip()] for name in names.split(",")}

    def execute(self):
        rows = self.db.rows[self.table]
        found = [row for row in rows if all(test(row) for test in self.filters)]
        if self.action == "insert":
            found = [self.db.insert(self.table, self.row)]
        elif self.action == "upsert":
            found = [row for row in rows if row[self.key] == self.row[self.key]]
            if found:
                found[0].update(self.row)
            else:
                found = [self.db.insert(self.table, self.row)]
        elif self.action == "update":
            for row in found:
                row.update(self.row)
        elif self.action == "delete":
            self.db.remove(self.table, found)
        for column, desc in self.orders:
            found = sorted(found, key=lambda row: row[column], reverse=desc)
        return Reply([self.read(row) for row in found] if self.action == "select" else [dict(row) for row in found])


class Reply:
    def __init__(self, data):
        self.data = data

    def execute(self):
        return self


class FakeSupabase:
    """Supabase in memory, with the rules of migration.sql. The token check is the real library."""

    def __init__(self):
        self.rows = {name: [] for name in (
            "meals", "foods", "settings", "weight_logs", "meal_plans", "food_items", "plan_items", "daily_usage", "chat_memory",
        )}
        self.users = {A, B}
        self.photos = []
        self.last_id = 0
        self.today = date(2026, 1, 11)
        self.login_reply = None
        self.stuck_photo = None
        self.storage = Storage(self)
        self.auth = SyncGoTrueClient(
            url="http://login", headers={}, http_client=httpx.Client(transport=httpx.MockTransport(self.answer_login))
        )

    def answer_login(self, request):
        if self.login_reply:
            return self.login_reply(request)
        if request.url.path.endswith("jwks.json"):
            return httpx.Response(200, json={"keys": [{**jwt.algorithms.ECAlgorithm.to_jwk(KEY.public_key(), as_dict=True), "kid": "key-1", "alg": "ES256"}]})
        if request.method == "DELETE":
            user_id = request.url.path.rsplit("/", 1)[1]
            self.users.remove(user_id)
            for name in ("meals", "foods", "settings", "weight_logs", "meal_plans", "daily_usage", "chat_memory"):
                self.remove(name, [row for row in self.rows[name] if row["user_id"] == user_id])
            return httpx.Response(200, json={})
        return httpx.Response(403, json={"code": "bad_jwt", "msg": "invalid JWT"})  # GET /user

    def table(self, name):
        return Query(self, name)

    def insert(self, name, row):
        if "user_id" in row and row["user_id"] not in self.users:
            raise RuntimeError("no such user")
        self.last_id += 1
        extra = {"logged_at": datetime.now(timezone.utc).isoformat()} if name == "weight_logs" else {}
        extra = {"created_at": f"{self.last_id:06}"} if name == "meal_plans" else extra
        row = {"id": self.last_id, **extra, **row}
        self.rows[name].append(row)
        return row

    def remove(self, name, gone):
        self.rows[name] = [row for row in self.rows[name] if row not in gone]
        if name in ITEM_TABLES:
            items, parent = ITEM_TABLES[name]
            ids = {row["id"] for row in gone}
            self.rows[items] = [item for item in self.rows[items] if item[parent] not in ids]

    def rpc(self, name, params):
        user_id = params["p_user_id"]
        if name == "count_use":
            key = {"user_id": user_id, "day": self.today, "kind": params["p_kind"]}
            found = [row for row in self.rows["daily_usage"] if key.items() <= row.items()]
            if not found:
                found = [self.insert("daily_usage", {**key, "used": 0})]
            elif found[0]["used"] >= params["p_max"]:
                return Reply(False)
            found[0]["used"] += 1
            return Reply(True)
        table, new = {"save_meal": ("meals", "p_meal"), "save_plan": ("meal_plans", "p_plan")}[name]
        new = {**params[new], "user_id": user_id}
        found = [
            row for row in self.rows[table]
            if new["request_id"] and (row["user_id"], row["request_id"]) == (user_id, new["request_id"])
        ]
        if found:
            found[0].update(new)
        else:
            found = [self.insert(table, new)]
        items, parent = ITEM_TABLES[table]
        self.rows[items] = [item for item in self.rows[items] if item[parent] != found[0]["id"]]
        for item in params["p_items"]:
            self.insert(items, {**item, parent: found[0]["id"]})
        return Reply(found[0]["id"])


class Storage:
    """The photo bucket."""

    def __init__(self, db):
        self.db = db

    def from_(self, bucket):
        assert bucket == "meal-photos"
        return self

    def upload(self, path, data, options):
        self.db.photos.append(path)

    def list(self, options):
        # two per page, so more than one page is tested
        return [{"name": name} for name in self.db.photos if name.startswith(options["search"])][:2]

    def remove(self, paths):
        gone = [name for name in paths if name in self.db.photos and name != self.db.stuck_photo]
        self.db.photos = [name for name in self.db.photos if name not in gone]
        return [{"name": name} for name in gone]


class AccountsTest(unittest.TestCase):
    def setUp(self):
        self.db = FakeSupabase()
        for fake in (patch.dict(os.environ, DUMMY_ENV), patch.object(data_access, "db", self.db)):
            fake.start()
            self.addCleanup(fake.stop)
        self.a, self.b = self.client(make_token(A)), self.client(make_token(B))

    def client(self, token=None):
        return TestClient(main.app, headers={"Authorization": f"Bearer {token}"} if token else {})

    def today(self):
        return datetime.now(data_access.PH_TIME).isoformat()

    def test_two_users(self):
        cross_check(self.a, self.b, A, B, self.today())
        for client, calories in ((self.a, 130), (self.b, 260)):
            days = ok(client.get(f"/history?days=7&user_id={A}"))["days"]
            self.assertEqual([day["calories"] for day in days], [0] * 6 + [calories])

    def test_saved_meals(self):
        eaten = datetime.now(data_access.PH_TIME).replace(hour=1, minute=0, second=0, microsecond=0)
        photo, new_photo = (ok(self.a.post("/photos", files=PHOTO))["photo_path"] for _ in range(2))
        egg = {**RICE, "name": "Egg"}
        meal = {"name": "First", "eaten_at": eaten.isoformat(), "items": [RICE, egg], "photo_path": photo, "request_id": str(uuid4())}
        first = ok(self.a.post("/meals", json=meal))["meal_id"]
        later = {**meal, "name": "Later", "eaten_at": (eaten + timedelta(minutes=5)).isoformat(), "request_id": None, "price": 50}
        second = ok(self.a.post("/meals", json=later))["meal_id"]
        # from before the accounts: no request_id, and a photo name without the user id
        next(row for row in self.db.rows["meals"] if row["id"] == second)["photo_path"] = "old.png"

        rows = ok(self.a.get("/meals?days=7"))["meals"]
        self.assertEqual([row["id"] for row in rows], [second, first])
        self.assertEqual(set(rows[0]), {"id", "name", "meal_slot", "eaten_at", "price", "items"})
        self.assertEqual(rows[1]["items"], [RICE, egg])

        def saved(meal_id):
            row = next(row for row in self.db.rows["meals"] if row["id"] == meal_id)
            return {**row, "eaten_at": datetime.fromisoformat(row["eaten_at"])}

        edit = {"name": "New", "eaten_at": "2020-01-01T00:00:00Z", "items": [egg], "meal_slot": "lunch", "price": 9, "request_id": str(uuid4())}
        for meal_id, path in ((first, photo), (second, "old.png")):
            before = saved(meal_id)
            for body in (edit, {**edit, "photo_path": path}):
                self.assertEqual(ok(self.a.put(f"/meals/{meal_id}", json=body)), {"meal_id": meal_id})
            request_id = before["request_id"] or saved(meal_id)["request_id"]
            self.assertTrue(request_id)
            self.assertEqual(saved(meal_id), {**before, "name": "New", "meal_slot": "lunch", "price": 9, "request_id": request_id})
        rows = ok(self.a.get("/meals?days=30"))["meals"]
        self.assertEqual([(row["id"], row["items"]) for row in rows], [(second, [egg]), (first, [egg])])
        self.assertEqual(len(self.db.rows["food_items"]), 2)

        ok(self.a.put(f"/meals/{first}", json={**edit, "photo_path": new_photo}))
        self.assertEqual(saved(first)["photo_path"], new_photo)
        before = saved(first)
        refused(self.a.put(f"/meals/{first}", json={**edit, "photo_path": "old.png"}), 400, "This photo is not yours. Add it again")
        refused(self.b.put(f"/meals/{first}", json=edit), 404, "Meal not found")
        refused(self.b.delete(f"/meals/{first}"), 404, "Meal not found")
        for body in ({}, {**edit, "items": []}, {**edit, "price": -1}):
            self.assertEqual(self.a.put(f"/meals/{first}", json=body).status_code, 422)
        for days in ("", "?days=1", "?days=x"):
            self.assertEqual(self.a.get(f"/meals{days}").status_code, 422)
        self.assertEqual(saved(first), before)

        self.assertEqual(ok(self.a.delete(f"/meals/{first}")), {"deleted": 1})
        refused(self.a.delete(f"/meals/{first}"), 404, "Meal not found")
        refused(self.a.put(f"/meals/{first}", json=edit), 404, "Meal not found")
        self.assertEqual([row["id"] for row in ok(self.a.get("/meals?days=7"))["meals"]], [second])
        self.assertEqual(ok(self.a.get("/today"))["calories"], 130)

    def test_plan_uses_own_goals_and_foods(self):
        seen = []

        def write_input(budget, daily, counts, kept, saved):
            seen.append((daily["protein"], [food["name"] for food in saved]))
            raise RuntimeError("stop here")

        for client, weight, name in ((self.a, 80, "Egg"), (self.b, 60, "Tofu")):
            ok(client.put("/settings", json={**SETTINGS, "weight_kg": weight}))
            ok(client.post("/foods", json={**EGG, "name": name}))
            with patch.object(meal_planning, "write_input", write_input), redirect_stdout(io.StringIO()):
                body = {"budget": 1500, "slots": ["lunch"], "variety": "low", "mode": "new", "user_id": A}
                self.assertEqual(client.post("/meal-plans/generate", json=body).status_code, 502)
        self.assertEqual(seen, [(128, ["Egg"]), (96, ["Tofu"])])

    def test_login_needed_everywhere(self):
        seen = set()
        for route in main.app.routes:
            if not getattr(route, "dependant", None):
                continue
            for method in route.methods:
                seen.add((method, route.path))
                path = route.path.replace("{food_id}", "1").replace("{plan_id}", "1").replace("{meal_id}", "1")
                for client in (self.client(), self.client("nope")):
                    with self.subTest(path, method=method):
                        detail = "Wrong cleanup key" if path == "/cleanup" else "Log in again"
                        refused(client.request(method, path), 401, detail)
        self.assertGreaterEqual(len(seen), 24)
        self.assertIn(("DELETE", "/account"), seen)
        self.assertEqual(self.db.users, {A, B})
        # a login does not open the cleanup
        refused(self.a.post("/cleanup"), 401, "Wrong cleanup key")

    def test_bad_tokens(self):
        ok(self.client(make_token(A)).get("/foods"))
        good = make_token(A).split(".")
        for name, token in {
            "other key": make_token(A, ec.generate_private_key(ec.SECP256R1())),
            "expired": make_token(A, exp=int(time.time()) - 1),
            "no end": jwt.encode({"sub": A, "role": "authenticated"}, KEY, "ES256", headers={"kid": "key-1"}),
            "anon": make_token(A, role="anon"),
            "service": make_token(A, role="service_role"),
            "unknown key id": make_token(A, kid="key-2"),
            "no key id": make_token(A, kid=None),
            "shared secret": make_token(A, "x" * 32, "HS256"),
            "shared secret 2": make_token(A, "x" * 64, "HS512"),
            "no signature": make_token(A, None, "none"),
            "changed user": ".".join([good[0], make_token(B).split(".")[1], good[2]]),
            "cut": ".".join(good[:2]),
            "empty signature": ".".join([*good[:2], ""]),
            "garbage": "a.b.c",
            "user id": A,
        }.items():
            with self.subTest(name):
                refused(self.client(token).get("/foods"), 401, "Log in again")

    def test_login_server(self):
        def down(request):
            raise httpx.ConnectTimeout("slow")

        for reply in (down, lambda request: httpx.Response(500, json={"msg": "x"}), lambda request: httpx.Response(503)):
            self.db.login_reply = reply
            with redirect_stdout(io.StringIO()):
                refused(self.a.get("/foods"), 503, "Could not check your login. Try again")
        self.db.login_reply = None
        ok(self.a.get("/foods"))
        # the key is remembered, so a short break logs nobody out
        self.db.login_reply = down
        ok(self.a.get("/foods"))

    def test_limits(self):
        self.assertEqual({kind: most for kind, (most, _) in limits.LIMITS.items()}, {"ai": 20, "photo": 20, "search": 50, "chat": 20})
        limit_check(self.a, self.b)
        used = {(row["user_id"], row["kind"]): row["used"] for row in self.db.rows["daily_usage"]}
        self.assertEqual(used, {
            (A, "ai"): 20, (A, "photo"): 20, (A, "search"): 50, (A, "chat"): 20,
            (B, "ai"): 1, (B, "photo"): 1, (B, "search"): 1, (B, "chat"): 1,
        })
        self.assertEqual(len(self.db.photos), 21)

        self.db.today += timedelta(days=1)
        ok(self.a.post("/photos", files=PHOTO))

    def test_plan_limit(self):
        new = {"budget": 1500, "slots": ["lunch"], "variety": "low", "mode": "new"}
        refused(self.a.post("/meal-plans/generate", json=new), 409, "Set your goals first")
        ok(self.a.put("/settings", json=SETTINGS))
        self.assertEqual(self.db.rows["daily_usage"], [])
        self.db.insert("daily_usage", {"user_id": A, "day": self.db.today, "kind": "ai", "used": 20})
        with patch.object(meal_planning, "ask_gemini") as ai, patch.object(meal_planning, "search_web") as web:
            text = "You used your 20 AI requests for today. Try again tomorrow"
            refused(self.a.post("/meal-plans/generate", json=new), 429, text)
            ok(self.a.post("/meal-plans/generate", json={**new, "mode": "reshuffle", "last_plan": [PLAN_ITEM]}))
            # the whole week is locked, so there is nothing to ask the AI
            week = [{**PLAN_ITEM, "day": day} for day in range(1, 8)]
            ok(self.a.post("/meal-plans/generate", json={**new, "last_plan": week, "locks": list(range(7))}))
            ai.assert_not_called()
            web.assert_not_called()

    def test_wrong_requests_are_not_counted(self):
        self.a.post("/meals/analyze")
        self.a.post("/meals/analyze", data={"text": "x", "current_foods": "x"})
        self.a.post("/photos", files={"photo": ("a.gif", b"x", "image/gif")})
        self.a.get("/foods/search")
        self.assertEqual(self.a.get("/foods/search?query=%20").status_code, 400)
        self.assertEqual(self.a.post("/meals/analyze", data={"text": "  "}).status_code, 400)
        for path in ("/photos", "/meals/analyze"):
            self.assertEqual(self.a.post(path, files={"photo": ("a.png", b"", "image/png")}).status_code, 400)
        self.assertEqual(self.db.rows["daily_usage"], [])

    def test_no_ai_when_counting_fails(self):
        with (
            patch.object(limits, "count_use", side_effect=RuntimeError("db down")),
            patch("features.meal_logging.ask_gemini") as ai,
            redirect_stdout(io.StringIO()),
        ):
            self.assertEqual(self.a.post("/meals/analyze", data={"text": "x"}).status_code, 503)
        ai.assert_not_called()

    def fill(self):
        """Rows in every table and photos for both users."""
        for client, user_id in ((self.a, A), (self.b, B)):
            ok(client.put("/settings", json=SETTINGS))
            data_access.upsert_chat(user_id, [{"role": "user", "text": user_id}])
            ok(client.post("/foods", json=EGG))
            ok(client.post("/meal-plans", json=PLAN))
            for _ in range(5):
                photo = ok(client.post("/photos", files=PHOTO))["photo_path"]
            ok(client.post("/meals", json={"name": "x", "eaten_at": self.today(), "items": [RICE], "photo_path": photo}))
        # from before the accounts. One file is gone already
        for user_id, name in ((A, "old-a.png"), (A, "gone.png"), (B, "old-b.png")):
            self.db.insert("meals", {"user_id": user_id, "photo_path": name, "request_id": None})
        self.db.photos += ["old-a.png", "old-b.png", "nobody.png"]

    def test_delete_account(self):
        self.fill()
        b_rows = {name: [row for row in rows if row.get("user_id") == B] for name, rows in self.db.rows.items()}
        b_photos = [name for name in self.db.photos if name.startswith(B)]
        self.assertEqual(ok(self.a.delete(f"/account?user_id={B}")), {"deleted": 1})
        self.assertEqual(self.db.users, {B})
        self.assertEqual(self.db.photos, [*b_photos, "old-b.png", "nobody.png"])
        for name, rows in self.db.rows.items():
            if name in ("food_items", "plan_items"):
                self.assertEqual(len(rows), 1)
            else:
                self.assertEqual(rows, b_rows[name])
        # the reply was lost, so the app asks again
        gone = AuthApiError("User not found", 404, "user_not_found")
        with patch.object(self.db.auth.admin, "delete_user", side_effect=gone):
            self.assertEqual(ok(self.a.delete("/account")), {"deleted": 1})
        # the old token works for up to an hour, but there is nothing to see and nothing can be saved
        self.assertEqual(ok(self.a.get("/foods")), {"foods": []})
        with redirect_stdout(io.StringIO()):
            self.assertEqual(self.a.post("/foods", json=EGG).status_code, 502)

    def test_delete_account_again_after_an_error(self):
        self.fill()
        self.db.stuck_photo = next(name for name in self.db.photos if name.startswith(A))
        with redirect_stdout(io.StringIO()):
            refused(self.a.delete("/account"), 502, "Could not delete your account. Try again")
        self.assertEqual(self.db.users, {A, B})
        self.assertEqual(len(ok(self.a.get("/foods"))["foods"]), 1)
        self.db.stuck_photo = None
        ok(self.a.delete("/account"))
        self.assertEqual(self.db.users, {B})


if __name__ == "__main__":
    unittest.main()
