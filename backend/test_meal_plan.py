# Run: python -m unittest test_meal_plan
import io
import json
import os
import unittest
from contextlib import redirect_stdout
from unittest.mock import patch

# setUpModule blocks the network in this file too
from test_backend import DUMMY_ENV, REQUEST_ID, USER, main, setUpModule

from fastapi.testclient import TestClient

from features import meal_logging, meal_planning
from helpers import data_access, web_client

EGG = {
    "name": "Egg", "calories": 143, "protein": 12.6, "carbs": 0.7, "fats": 9.5,
    "price_per_kg": 200, "preference": "liked",
}
NAME_ONLY = {
    "name": "Tofu", "calories": None, "protein": None, "carbs": None, "fats": None,
    "price_per_kg": None, "preference": None,
}
RICE = {
    "day": 1, "meal_slot": "lunch", "dish": "Chicken adobo", "name": "Rice",
    "grams": 80, "calories": 292, "protein": 5.7, "carbs": 64, "fats": 0.5, "price": 4.1,
}
CHICKEN = {
    "day": 1, "meal_slot": "lunch", "dish": "Chicken adobo", "name": "Chicken",
    "grams": 150, "calories": 258, "protein": 31, "carbs": 0, "fats": 14, "price": 30.2,
}
ITEMS = [RICE, CHICKEN, {**RICE, "day": 2, "meal_slot": "dinner"}]
DAILY = {"calories": 2200, "protein": 120, "carbs": 293, "fats": 61}
PLAN = {"budget": 1500, "slots": ["lunch", "dinner"], "variety": "low", "items": ITEMS, "targets": DAILY}
BAD_TARGETS = (
    None, {}, {**DAILY, "fats": None}, {**DAILY, "calories": -1}, {**DAILY, "protein": 100001},
    {**DAILY, "carbs": float("inf")}, {**DAILY, "carbs": float("nan")},
)
PLAN_ROW = {
    "weekly_budget": 1500, "meal_slots": ["lunch", "dinner"], "variety": "low",
    "daily_calories": 2200, "daily_protein": 120, "daily_carbs": 293, "daily_fats": 61,
}


class NetworkBlockTest(unittest.TestCase):
    def test_blocked(self):
        import socket

        with self.assertRaisesRegex(OSError, "network is blocked"):
            socket.create_connection(("localhost", 1))


class FakeFoods:
    """Stands in for the foods table."""

    def __init__(self, test):
        self.rows = {}
        self.last_id = 0
        for name in ("select_foods", "insert_food", "update_food_row", "delete_food_row"):
            fake = patch.object(meal_planning, name, getattr(self, name))
            fake.start()
            test.addCleanup(fake.stop)

    def select_foods(self, user_id):
        return list(self.rows.values())

    def insert_food(self, user_id, food):
        self.last_id += 1
        self.rows[self.last_id] = {"id": self.last_id, **food}
        return self.rows[self.last_id]

    def update_food_row(self, user_id, food_id, changes):
        if food_id not in self.rows:
            return None
        self.rows[food_id].update(changes)
        return self.rows[food_id]

    def delete_food_row(self, user_id, food_id):
        return self.rows.pop(food_id, None)


class ApiTest(unittest.TestCase):
    def setUp(self):
        env = patch.dict(os.environ, DUMMY_ENV)
        env.start()
        self.addCleanup(env.stop)
        fake = patch.object(main, "check_token", return_value=USER)
        fake.start()
        self.addCleanup(fake.stop)
        self.client = TestClient(main.app, headers={"Authorization": "Bearer good"})

    def check(self, response, status, body):
        self.assertEqual((response.status_code, response.json()), (status, body))


class FoodsTest(ApiTest):
    def test_add_list_change_delete(self):
        FakeFoods(self)
        self.check(self.client.get("/foods"), 200, {"foods": []})
        self.check(self.client.post("/foods", json=EGG), 200, {"id": 1, **EGG})
        self.check(self.client.post("/foods", json={"name": "  Tofu "}), 200, {"id": 2, **NAME_ONLY})
        self.check(self.client.get("/foods"), 200, {"foods": [{"id": 1, **EGG}, {"id": 2, **NAME_ONLY}]})

        # same name is fine, and a field left out becomes empty
        cheaper = {**EGG, "price_per_kg": 150}
        del cheaper["preference"]
        changed = {"id": 1, **cheaper, "preference": None}
        self.check(self.client.put("/foods/1", json=cheaper), 200, changed)
        self.check(self.client.delete("/foods/2"), 200, {"deleted": 1})
        self.check(self.client.get("/foods"), 200, {"foods": [changed]})

    def test_same_name(self):
        db = FakeFoods(self)
        self.client.post("/foods", json=EGG)
        self.client.post("/foods", json=NAME_ONLY)
        error = {"detail": "You already have this food"}
        self.check(self.client.post("/foods", json={"name": " eGG "}), 409, error)
        self.check(self.client.put("/foods/2", json={"name": "EGG"}), 409, error)
        self.assertEqual([row["name"] for row in db.select_foods(USER)], ["Egg", "Tofu"])

    def test_unknown_id(self):
        FakeFoods(self)
        self.check(self.client.put("/foods/9", json=EGG), 404, {"detail": "Food not found"})
        self.check(self.client.delete("/foods/9"), 404, {"detail": "Food not found"})

    def test_bad_foods(self):
        db = FakeFoods(self)
        self.client.post("/foods", json=EGG)
        for change in (
            {"name": ""}, {"name": "  "}, {"name": "x" * 101}, {"name": None},
            {"calories": None}, {"fats": None}, {"protein": -1}, {"price_per_kg": -1},
            {"price_per_kg": 100001}, {"calories": 1001}, {"protein": 1001}, {"carbs": 1001}, {"fats": 1001},
            {"calories": float("nan")}, {"price_per_kg": float("nan")}, {"carbs": float("inf")},
            {"preference": "x"},
        ):
            for method, path in (("POST", "/foods"), ("PUT", "/foods/1")):
                with self.subTest(change, method=method):
                    response = self.client.request(
                        method,
                        path,
                        content=json.dumps({**EGG, **change}),
                        headers={"Content-Type": "application/json"},
                    )
                    self.assertEqual(response.status_code, 422)
        self.assertEqual(self.client.put("/foods/x", json=EGG).status_code, 422)
        self.assertEqual(db.select_foods(USER), [{"id": 1, **EGG}])

    def test_database_down(self):
        for method, path, body, function, detail in (
            ("GET", "/foods", None, "list_foods", "Could not load your foods"),
            ("POST", "/foods", EGG, "add_food", "Could not save the food"),
            ("PUT", "/foods/1", EGG, "update_food", "Could not save the food"),
            ("DELETE", "/foods/1", None, "delete_food", "Could not delete the food"),
        ):
            with (
                self.subTest(method),
                patch.object(main, function, side_effect=RuntimeError("db down")),
                redirect_stdout(io.StringIO()),
            ):
                self.check(self.client.request(method, path, json=body), 502, {"detail": detail})

    def test_search_still_works(self):
        with patch.object(main, "search_food", return_value=[]) as search_food:
            self.check(self.client.get("/foods/search?query=egg"), 200, {"foods": []})
        search_food.assert_called_once_with(USER, "egg", False)

    def test_hide_disliked(self):
        db = FakeFoods(self)
        for name, preference in (("Chicken", "disliked"), ("Chicken thigh", "liked"), ("Tofu", None)):
            db.insert_food(USER, {**NAME_ONLY, "name": name, "preference": preference})
        found = [
            {"name": name, "calories": 1, "protein": 1, "carbs": 1, "fats": 1}
            for name in ("Chickens, raw", "Chickpeas, raw")
        ]

        def names(path):
            response = self.client.get(path)
            self.assertEqual(response.status_code, 200)
            return [food["name"] for food in response.json()["foods"]]

        self.assertEqual(names("/foods"), ["Chicken", "Chicken thigh", "Tofu"])
        self.assertEqual(names("/foods?hide_disliked=true"), ["Tofu"])
        with (
            patch.object(meal_logging, "search_usda", return_value=found),
            patch.object(meal_logging, "select_foods", side_effect=db.select_foods) as select_foods,
        ):
            self.assertEqual(names("/foods/search?query=chick"), ["Chickens, raw", "Chickpeas, raw"])
            select_foods.assert_not_called()
            self.assertEqual(names("/foods/search?query=chick&hide_disliked=true"), ["Chickpeas, raw"])
        for path in ("/foods?hide_disliked=x", "/foods/search?query=chick&hide_disliked=x"):
            self.assertEqual(self.client.get(path).status_code, 422)

    def test_database_calls(self):
        row = {"id": 1, **EGG}
        with patch.object(data_access, "db") as db:
            table = db.table.return_value

            table.select.return_value.eq.return_value.order.return_value.execute.return_value.data = [row]
            self.assertEqual(data_access.select_foods(USER), [row])
            table.select.return_value.eq.assert_called_once_with("user_id", USER)
            table.select.return_value.eq.return_value.order.assert_called_once_with("name")

            table.insert.return_value.execute.return_value.data = [row]
            self.assertEqual(data_access.insert_food(USER, EGG), row)
            table.insert.assert_called_once_with({**EGG, "user_id": USER})

            for call, query in (
                (lambda: data_access.update_food_row(USER, 1, EGG), table.update),
                (lambda: data_access.delete_food_row(USER, 1), table.delete),
            ):
                result = query.return_value.eq.return_value.eq.return_value.execute.return_value
                result.data = [row]
                self.assertEqual(call(), row)
                query.return_value.eq.assert_called_with("id", 1)
                query.return_value.eq.return_value.eq.assert_called_with("user_id", USER)
                result.data = []
                self.assertIsNone(call())
            table.update.assert_called_with(EGG)
        self.assertEqual({call.args for call in db.table.call_args_list}, {("foods",)})


class PlansTest(ApiTest):
    def test_save(self):
        with (
            # the plan keeps the targets it was made for, even if the goals changed
            patch.object(meal_planning, "get_settings", return_value={"daily": {**DAILY, "calories": 1500}}),
            patch.object(data_access, "db") as db,
        ):
            db.rpc.return_value.execute.return_value.data = 7
            for request_id in (REQUEST_ID, None):  # an older app sends no id
                body = {**PLAN, "request_id": request_id} if request_id else PLAN
                self.check(self.client.post("/meal-plans", json=body), 200, {"plan_id": 7})
                row = {**PLAN_ROW, "request_id": request_id}
                db.rpc.assert_called_with("save_plan", {"p_user_id": USER, "p_plan": row, "p_items": ITEMS})
        self.assertEqual(db.rpc.call_count, 2)
        # 2200.0 would not fit a whole number column
        self.assertIs(type(db.rpc.call_args.args[1]["p_plan"]["daily_calories"]), int)

    def test_bad_plans(self):
        plans = [{**PLAN, **change} for change in (
            {"budget": 0}, {"budget": float("inf")}, {"budget": None}, {"budget": 100001},
            {"slots": []}, {"slots": ["lunch", "lunch"]}, {"slots": ["brunch"]},
            {"variety": "x"}, {"request_id": "nope"}, {"items": []}, {"items": [RICE] * 1001},
            *({"targets": targets} for targets in BAD_TARGETS),
        )]
        plans.append({key: value for key, value in PLAN.items() if key != "targets"})
        plans += [{**PLAN, "items": [{**RICE, **change}]} for change in (
            {"day": 0}, {"day": 8}, {"day": 1.5}, {"meal_slot": None}, {"meal_slot": "brunch"},
            {"dish": None}, {"name": None}, {"grams": 0}, {"calories": -1}, {"protein": -1},
            {"carbs": -1}, {"fats": float("nan")}, {"price": -1}, {"price": float("inf")}, {"price": None},
            *({key: 1e308} for key in ("grams", "calories", "protein", "carbs", "fats", "price")),
        )]
        with patch.object(main, "save_plan", return_value=1) as save_plan:
            for plan in plans:
                with self.subTest(str(plan)[:300]):
                    response = self.client.post(
                        "/meal-plans", content=json.dumps(plan), headers={"Content-Type": "application/json"}
                    )
                    self.assertEqual(response.status_code, 422)
            save_plan.assert_not_called()
            self.check(self.client.post("/meal-plans", json={**PLAN, "items": [RICE] * 1000}), 200, {"plan_id": 1})

    def test_list(self):
        rows = [
            {"id": 2, "created_at": "2026-12-31T01:00:00+00:00", "weekly_budget": 1500,
             "meal_slots": ["lunch"], "variety": "low", "plan_items": [{"price": 4.1}, {"price": 30.2}]},
            {"id": 1, "created_at": "2026-12-30T01:00:00+00:00", "weekly_budget": 900,
             "meal_slots": ["dinner"], "variety": "high", "plan_items": []},
        ]
        with patch.object(data_access, "db") as db:
            mine = db.table.return_value.select.return_value.eq
            order = mine.return_value.order
            order.return_value.execute.return_value.data = rows
            self.check(self.client.get("/meal-plans"), 200, {"plans": [
                {"id": 2, "created_at": "2026-12-31T01:00:00+00:00", "weekly_budget": 1500,
                 "meal_slots": ["lunch"], "variety": "low", "price": 34.3},
                {"id": 1, "created_at": "2026-12-30T01:00:00+00:00", "weekly_budget": 900,
                 "meal_slots": ["dinner"], "variety": "high", "price": 0},
            ]})
        db.table.assert_called_once_with("meal_plans")
        db.table.return_value.select.assert_called_once_with(
            "id, created_at, weekly_budget, meal_slots, variety, plan_items(price)"
        )
        mine.assert_called_once_with("user_id", USER)
        order.assert_called_once_with("created_at", desc=True)

    def test_open(self):
        plan = {"id": 7, "created_at": "2026-12-31T01:00:00+00:00", **PLAN_ROW}
        with patch.object(data_access, "db") as db:
            query = db.table.return_value.select.return_value.eq
            order = query.return_value.eq.return_value.order
            order.return_value.order.return_value.execute.return_value.data = [{**plan, "plan_items": ITEMS}]
            self.check(self.client.get("/meal-plans/7"), 200, {
                "plan": plan,
                "items": ITEMS,
                "shopping_list": [
                    {"name": "Chicken", "grams": 150, "price": 30.2},
                    {"name": "Rice", "grams": 160, "price": 8.2},
                ],
            })
            query.assert_called_once_with("id", 7)
            query.return_value.eq.assert_called_once_with("user_id", USER)
            order.assert_called_once_with("day", foreign_table="plan_items")
            order.return_value.order.assert_called_once_with("id", foreign_table="plan_items")

            order.return_value.order.return_value.execute.return_value.data = []
            self.check(self.client.get("/meal-plans/9"), 404, {"detail": "Plan not found"})
        self.assertEqual(self.client.get("/meal-plans/x").status_code, 422)

    def test_delete(self):
        with patch.object(data_access, "db") as db:
            query = db.table.return_value.delete.return_value.eq
            result = query.return_value.eq.return_value.execute.return_value
            result.data = [{"id": 7}]
            self.check(self.client.delete("/meal-plans/7"), 200, {"deleted": 1})
            query.assert_called_once_with("id", 7)
            query.return_value.eq.assert_called_once_with("user_id", USER)
            # only the plan: a second query for its foods could hit another user's plan
            db.table.assert_called_once_with("meal_plans")
            result.data = []
            self.check(self.client.delete("/meal-plans/9"), 404, {"detail": "Plan not found"})

    def test_database_down(self):
        for method, path, body, function, detail in (
            ("POST", "/meal-plans", PLAN, "save_plan", "Could not save the plan"),
            ("GET", "/meal-plans", None, "list_plans", "Could not load your plans"),
            ("GET", "/meal-plans/7", None, "get_plan", "Could not load the plan"),
            ("DELETE", "/meal-plans/7", None, "delete_plan", "Could not delete the plan"),
        ):
            with (
                self.subTest(detail),
                patch.object(main, function, side_effect=RuntimeError("db down")),
                redirect_stdout(io.StringIO()),
            ):
                self.check(self.client.request(method, path, json=body), 502, {"detail": detail})


def ai_food(name, calories, protein, carbs, fats, price, usda_search=None):
    return {
        "name": name, "usda_search": usda_search or name, "calories": calories, "protein": protein,
        "carbs": carbs, "fats": fats, "price_per_kg": price,
    }


AI_FOODS = [
    ai_food("Rice", 360, 7, 80, 0.6, 50),
    ai_food("Chicken thigh", 120, 20, 0, 4, 200, "chicken thigh raw"),
    ai_food("Cooking oil", 884, 0, 0, 100, 120),
    ai_food("Kangkong", 20, 3, 3, 0.2, 80),
]


def ai_items(chicken=150):
    return [
        {"name": "Rice", "grams": 80}, {"name": "Chicken thigh", "grams": chicken},
        {"name": "Cooking oil", "grams": 10}, {"name": "Kangkong", "grams": 100},
    ]


def ai_plan(count, slots=("lunch", "dinner"), foods=AI_FOODS, extra=()):
    """An AI answer. Meals have different sizes of chicken, so the order of the days matters."""
    meals = [
        {"meal_slot": slot, "dish": f"{slot} {i}", "items": ai_items(100 + 20 * i), "keep": None}
        for slot in slots for i in range(count)
    ]
    return {"foods": foods, "meals": [*meals, *extra]}


def dishes(items):
    """{(slot, day): dish}. Fails if one meal has two dish names."""
    found = {}
    for item in items:
        assert found.setdefault((item["meal_slot"], item["day"]), item["dish"]) == item["dish"]
    return found


class GenerateTest(ApiTest):
    REQUEST = {"budget": 1500, "slots": ["lunch", "dinner"], "variety": "low", "mode": "new"}

    def setUp(self):
        super().setUp()
        self.fakes = {}
        for name, value in (
            ("get_settings", {"daily": DAILY}), ("select_foods", []),
            ("search_usda", []), ("search_web", []),
        ):
            fake = patch.object(meal_planning, name, return_value=value)
            self.fakes[name] = fake.start()
            self.addCleanup(fake.stop)
        fake = patch.object(meal_planning, "ask_gemini")
        self.ai = fake.start()
        self.addCleanup(fake.stop)
        output = redirect_stdout(io.StringIO())
        output.__enter__()
        self.addCleanup(output.__exit__, None, None, None)

    def answer(self, *answers):
        self.ai.reset_mock()
        self.ai.side_effect = [meal_planning.AiPlan.model_validate(answer) for answer in answers]

    def save_foods(self, *foods):
        self.fakes["select_foods"].return_value = [{**NAME_ONLY, **food} for food in foods]

    def post(self, path="generate", **change):
        return self.client.post(f"/meal-plans/{path}", json={**self.REQUEST, **change})

    def plan(self, **change):
        response = self.post(**change)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def input_text(self):
        return " ".join(part["text"] for part in self.ai.call_args.args[0])

    def test_week(self):
        for variety, count in (("low", 2), ("medium", 4), ("high", 7)):
            with self.subTest(variety):
                self.answer(ai_plan(count))
                plan = self.plan(variety=variety)
                found = dishes(plan["items"])
                self.assertEqual(set(found), {(s, d) for s in ("lunch", "dinner") for d in range(1, 8)})
                for slot in ("lunch", "dinner"):
                    self.assertEqual(len({dish for (s, _), dish in found.items() if s == slot}), count)
                self.assertEqual((plan["locks"], plan["targets"]), ([], DAILY))
                self.assertAlmostEqual(plan["price"], sum(item["price"] for item in plan["items"]), 2)
                self.assertEqual([i["day"] for i in plan["items"]], sorted(i["day"] for i in plan["items"]))
                for day in range(1, 8):
                    calories = sum(i["calories"] for i in plan["items"] if i["day"] == day)
                    self.assertAlmostEqual(calories, 2200, delta=220)
                self.assertIn(f"lunch {count}, dinner {count}", self.input_text())

    def test_saved_then_usda_then_guess(self):
        self.save_foods({**EGG, "name": "RICE", "calories": 300, "price_per_kg": 60},
                        {"name": "Kangkong", "price_per_kg": 0})
        usda = {
            "chicken thigh raw": [
                {"name": "Chicken, thighs, fried", "calories": 280, "protein": 1, "carbs": 1, "fats": 1},
                {"name": "Chicken thigh in sauce", "calories": 119, "protein": 5, "carbs": 20, "fats": 1},
                {"name": "Pheasant, raw", "calories": 120, "protein": 20, "carbs": 0, "fats": 4},
                {"name": "Chicken, broilers, thigh, meat only", "calories": 121, "protein": 21, "carbs": 0, "fats": 4},
            ],
            "Cooking oil": [{"name": "Oil, cooking", "calories": 400, "protein": 9, "carbs": 9, "fats": 9}],
            "Kangkong": [{"name": "Cabbage, raw", "calories": 25, "protein": 1.3, "carbs": 5.8, "fats": 0.1}],
        }
        self.fakes["search_usda"].side_effect = lambda query: usda.get(query, [])
        self.answer(ai_plan(2))
        for item in self.plan()["items"]:
            calories, price = {
                "RICE": (300, 60), "Chicken thigh": (121, 200), "Cooking oil": (884, 120), "Kangkong": (20, 0),
            }[item["name"]]
            self.assertAlmostEqual(item["calories"], calories * item["grams"] / 100, 1)
            self.assertAlmostEqual(item["price"], price * item["grams"] / 1000, 1)
            if item["name"] == "Chicken thigh":
                self.assertEqual(item["carbs"], 0)
        searched = {call.args[0] for call in self.fakes["search_usda"].call_args_list}
        self.assertEqual(searched, {"chicken thigh raw", "Cooking oil", "Kangkong"})

    def test_usda_and_web_down(self):
        self.fakes["search_usda"].side_effect = RuntimeError("down")
        self.answer(ai_plan(2))
        with (
            patch.object(meal_planning, "search_web", web_client.search_web),
            patch.object(web_client.httpx, "post", side_effect=RuntimeError("down")) as search,
        ):
            self.assertEqual(len(dishes(self.plan()["items"])), 14)
        self.assertLessEqual(search.call_count, 2)

    def test_web_text_is_only_in_the_input(self):
        self.fakes["search_web"].return_value = [{"title": "", "url": "", "content": "Eggs 251 a tray"}]
        self.answer(ai_plan(2))
        self.plan()
        self.assertEqual(self.fakes["search_web"].call_count, 2)
        self.assertIn("Eggs 251 a tray", self.input_text())
        self.assertNotIn("Eggs 251", self.ai.call_args.args[1])

    def test_disliked_words(self):
        for disliked, name, refused in (
            ("egg", "Egg", True), ("egg", "Salted eggs", True), ("Eggs", "egg", True), ("tomato", "Tomatoes", True),
            ("pork belly", "Pork, belly", True), ("egg", "Eggplant", False), ("pork belly", "Pork loin", False),
            ("anchovy", "Anchovies", True), ("Berries", "berry", True), ("turkey", "Turkeys", True),
            ("cookies", "Cookie", True), ("berry", "Bell pepper", False),
            ("??", "Egg", False),
        ):
            with self.subTest(f"{disliked}, {name}"):
                self.save_foods({"name": disliked, "preference": "disliked"})
                plan = ai_plan(2, foods=[*AI_FOODS, ai_food(name, 30, 1, 5, 0, 90)])
                plan["meals"][0]["items"].append({"name": name, "grams": 50})
                self.answer(plan, plan)
                items = self.plan()["items"]
                self.assertEqual(self.ai.call_count, 2 if refused else 1)
                self.assertEqual(name in {item["name"] for item in items}, not refused)

    def test_broken_answers(self):
        def change(**changes):
            plan = ai_plan(2)
            plan["meals"][0] = {**plan["meals"][0], **changes}
            return plan

        good = ai_plan(2)
        one, both = {"lunch 1"}, {"lunch 0", "lunch 1"}
        for name, bad, lunches in (
            ("one meal short", {**good, "meals": good["meals"][1:]}, one),
            ("one meal too many", {**good, "meals": [*good["meals"], {**good["meals"][0], "dish": "new"}]}, both),
            ("same dish twice", change(dish="Lunch 1"), {"Lunch 1"}),
            ("no foods", change(items=[]), one),
            ("unknown food", change(items=[*ai_items(), {"name": "Tofu", "grams": 20}]), one),
            ("only foods without grams",
             change(items=[{"name": "Rice", "grams": 0}, {"name": "Tofu", "grams": -5}]), one),
            ("no good lunch", {**good, "meals": good["meals"][2:]}, None),
            ("cooked food", {**good, "foods": [{**AI_FOODS[0], "usda_search": "rice cooked"}, *AI_FOODS[1:]]}, None),
            ("cooked numbers", {**good, "foods": [{**AI_FOODS[0], "calories": 179}, *AI_FOODS[1:]]}, None),
        ):
            with self.subTest(name):
                # the first answer must be right
                self.answer(bad, good)
                found = dishes(self.plan()["items"])
                self.assertEqual(self.ai.call_count, 2)
                self.assertEqual({dish for (slot, _), dish in found.items() if slot == "lunch"}, both)
                # from the second one, the good meals are repeated
                self.answer(bad, bad)
                if lunches:
                    found = dishes(self.plan()["items"])
                    self.assertEqual(len(found), 14)
                    self.assertEqual({dish for (slot, _), dish in found.items() if slot == "lunch"}, lunches)
                else:
                    self.check(self.post(), 503, {"detail": "AI is busy, try again"})

    def test_disliked_food_in_a_new_dish_name(self):
        self.save_foods({"name": "Egg", "preference": "disliked"})
        old = [{**RICE, "dish": "Egg and rice"}, {**CHICKEN, "name": "Egg", "dish": "Egg and rice"}]
        rebuilt = {"meal_slot": "lunch", "dish": "Egg and rice", "keep": 1, "items": [
            {"name": "Cooking oil", "grams": 10}, {"name": "Chicken thigh", "grams": 100},
        ]}
        self.answer(ai_plan(1, slots=["lunch"], extra=[rebuilt]))
        found = dishes(self.plan(slots=["lunch"], last_plan=old, locks=[0])["items"])
        self.assertEqual(found["lunch", 1], "Chicken thigh and Rice")
        self.assertNotIn("Egg and rice", found.values())

    def test_ai_error_is_not_asked_again(self):
        self.ai.side_effect = RuntimeError("down")
        self.check(self.post(), 503, {"detail": "AI is busy, try again"})
        self.assertEqual(self.ai.call_count, 1)

    def test_ai_request(self):
        self.answer(ai_plan(2))
        self.plan()
        self.assertEqual(self.ai.call_args.kwargs, {"seconds": 40})
        # the food list is written after the meals, so it can hold every food in them
        self.assertEqual(list(meal_planning.AiPlan.model_json_schema()["properties"]), ["meals", "foods"])

    def test_foods_with_rice_in_the_name(self):
        for name, calories, carbs in (("Rice noodles", 364, 80), ("Rice vinegar", 18, 0), ("Brown rice", 367, 76)):
            plan = ai_plan(2, foods=[*AI_FOODS, ai_food(name, calories, 2, carbs, 0, 90)])
            plan["meals"][0]["items"].append({"name": name, "grams": 50})
            self.answer(plan)
            with self.subTest(name):
                self.assertEqual(self.post().status_code, 200)

    def test_is_cooked(self):
        for cooked, name, calories, protein, carbs, search, *fats in (
            (True, "Rice", 130, 2.7, 28, "rice white"),
            (True, "Rice (white)", 130, 2.7, 28, "white, long-grain"),
            (True, "Sinandomeng", 130, 2.7, 28, "rice white long-grain raw"),
            (True, "Garlic rice", 168, 3, 30, "rice"),
            (True, "Malagkit", 97, 2, 21, "rice glutinous"),
            (True, "Rice", 80, 2, 15, "rice"),
            (True, "Rice", 180, 7, 66, "rice"),
            (True, "Sinangag", 299, 5, 45, "rice fried", 12),
            (True, "Java rice", 220, 4, 34, "rice", 8),
            (True, "Chicken breast", 165, 31, 0, "chicken breast", 3.6),
            (True, "Chicken thigh", 179, 24.8, 0, "chicken thigh raw", 8),
            (True, "Pork loin", 200, 27, 0, "pork loin cooked"),
            (True, "Kanin", 130, 2.7, 28, "white long-grain"),
            (True, "Bigas", 130, 2.7, 28, "white long-grain"),
            (True, "Dinorado", 130, 2.7, 28, "white long-grain"),
            (True, "Jasmine", 130, 2.7, 28, "white long-grain"),
            (True, "Sinandomeng", 130, 2.7, 28, "white long-grain"),
            (True, "Manok", 165, 31, 0, "breast meat"),
            (True, "Pecho", 165, 31, 0, "chicken breast"),
            (False, "Bigas", 365, 7, 80, "rice white raw"),
            (False, "Jasmine rice", 356, 7, 79, "rice jasmine raw"),
            (False, "Jasmine tea", 1, 0, 0.2, "tea jasmine"),
            (False, "Manok", 120, 22.5, 0, "chicken breast raw"),
            (False, "Itlog", 143, 12.6, 0.7, "egg chicken whole raw"),
            (False, "Rice", 365, 7, 80, "rice white raw"),
            (False, "Rice", 300, 7, 66, "rice"),
            (False, "Rice cake", 150, 3, 33, "rice"),
            (False, "Rice noodles", 108, 1.8, 24, "rice noodles"),
            (False, "Puto", 230, 4, 50, "rice cake"),
            (False, "Suman", 220, 4, 48, "rice cake"),
            (False, "Bibingka", 280, 5, 45, "rice cake"),
            (False, "Kutsinta", 190, 2, 45, "rice cake"),
            (False, "Malagkit", 370, 6.8, 82, "rice glutinous raw"),
            (False, "Rice flour", 366, 6, 80, "rice flour white"),
            (False, "Bihon", 364, 6, 80, "rice noodles dry"),
            (False, "Rice vinegar", 18, 0, 0, "vinegar rice"),
            (False, "Rice wine", 134, 0.5, 5, "rice wine"),
            (False, "Cauliflower rice", 25, 1.9, 5, "cauliflower raw"),
            (False, "Shirataki rice", 10, 0, 3, "shirataki"),
            (False, "Licorice", 200, 0, 50, "licorice"),
            (False, "Chicken breast", 120, 23, 0, "chicken breast raw"),
            (False, "Chicken breast", 125, 25, 0, "chicken breast raw", 2.5),
            (False, "Chicken wing", 191, 18, 0, "chicken wing raw", 13),
            (False, "Chicken liver", 119, 17, 0.7, "chicken liver raw"),
            (False, "Chicken cubes", 198, 15, 23, "bouillon chicken"),
            (False, "Tuna", 130, 29, 0, "tuna raw"),
            (False, "Ham", 145, 21, 1.5, "ham fully cooked"),
            (False, "Ham", 145, 21, 1.5, "ham, fully-cooked"),
            (False, "Ham", 145, 21, 1.5, "ham raw"),
        ):
            with self.subTest(f"{name}, {calories}, {search}"):
                food = meal_planning.AiFood(**ai_food(name, calories, protein, carbs, *(fats or [0]), 90, search))
                self.assertEqual(bool(meal_planning.is_cooked(food)), cooked)

    def test_own_cooked_food(self):
        for name, search, calories in (("Garlic rice", "rice", 168), ("Cooked rice", "rice white cooked", 130)):
            with self.subTest(name):
                self.save_foods({**EGG, "name": name, "calories": calories})
                plan = ai_plan(2, foods=[*AI_FOODS, ai_food(name, 150, 3, 30, 1, 60, search)])
                plan["meals"][0]["items"][0]["name"] = name
                self.answer(plan)
                item = next(item for item in self.plan()["items"] if item["name"] == name)
                self.assertAlmostEqual(item["calories"], calories * item["grams"] / 100, 1)
                # without saved numbers it is still refused
                self.save_foods({"name": name, "price_per_kg": 60})
                self.answer(plan, ai_plan(2))
                self.plan()
                self.assertEqual(self.ai.call_count, 2)

    def test_not_cooked(self):
        unused = ai_food("Pasta", 130, 5, 25, 1, 90, "pasta cooked")
        for search in ("rice uncooked", "rice precooked dry", "rice pre-cooked dry", "rice, not cooked"):
            with self.subTest(search):
                self.answer(ai_plan(2, foods=[{**AI_FOODS[0], "usda_search": search}, *AI_FOODS[1:], unused]))
                self.plan()

    def test_seasonings(self):
        plan = ai_plan(1, slots=["lunch"], foods=[*AI_FOODS, ai_food("Vinegar", 18, 0, 0, 0, 40)])
        plan["meals"][0]["items"] += [{"name": "vinegar", "grams": 10}, {"name": "Soy sauce", "grams": 15}]
        plan["meals"].append({**plan["meals"][0], "dish": "Paksiw"})
        self.answer(plan)
        with redirect_stdout(io.StringIO()) as out:
            items = self.plan(slots=["lunch"])["items"]
        self.assertEqual(len([i for i in items if i["name"] == "Vinegar" and 1 <= i["grams"] <= 60]), 7)
        # a small food that is not in foods is left out, and the log says so
        self.assertNotIn("Soy sauce", {i["name"] for i in items})
        self.assertIn("Left out of Paksiw: Soy sauce", out.getvalue())

    def test_absurd_ai_numbers(self):
        # ask_gemini tries the next model when the answer does not fit AiPlan
        for key, value in (("price_per_kg", 100001), ("calories", 1001), ("protein", 1001), ("grams", 100001)):
            plan = ai_plan(1, foods=[dict(food) for food in AI_FOODS])
            target = plan["meals"][0]["items"][0] if key == "grams" else plan["foods"][0]
            meal_planning.AiPlan.model_validate(plan)
            target[key] = value
            with self.subTest(key), self.assertRaises(ValueError):
                meal_planning.AiPlan.model_validate(plan)

    def test_highest_numbers_can_be_saved(self):
        limits = [ai_food(name, 1000, 1000, 1000, 1000, 100000) for name in ("Rice", "Cooking oil", "Kangkong")]
        limits.append(ai_food("Chicken thigh", 1000, 24, 1000, 1000, 100000))  # more protein is cooked chicken
        self.answer(ai_plan(2, foods=limits))
        items = self.plan()["items"]
        with (
            patch.object(meal_planning, "select_plans", return_value=[]),
            patch.object(meal_planning, "insert_plan", return_value=1),
        ):
            self.check(self.client.post("/meal-plans", json={**PLAN, "items": items}), 200, {"plan_id": 1})

    def test_small_mistakes_are_fixed(self):
        plan = ai_plan(2, extra=[{"meal_slot": "snack", "dish": "x", "items": ai_items(), "keep": None}])
        plan["meals"][0].update(dish=" ", keep=0, items=[
            {"name": "rice", "grams": 40}, {"name": "RICE ", "grams": 40}, {"name": "Chicken thighs", "grams": 150},
            {"name": "Ginger", "grams": 19}, {"name": "Cooking oil", "grams": 0}, {"name": "Tofu", "grams": -50},
        ])
        self.answer(plan)
        items = self.plan()["items"]
        self.assertEqual({item["meal_slot"] for item in items}, {"lunch", "dinner"})
        meal = [i for i in items if i["dish"] == "Chicken thigh and Rice"]
        day = [i["name"] for i in meal if i["day"] == meal[0]["day"]]
        self.assertEqual(day, ["Rice", "Chicken thigh"])

    def lock(self, plan, slot, day, names=None):
        return [
            i for i, item in enumerate(plan["items"])
            if (item["meal_slot"], item["day"]) == (slot, day) and (not names or item["name"] in names)
        ]

    def test_full_lock(self):
        self.answer(ai_plan(4))
        old = self.plan(variety="medium")
        locks = self.lock(old, "lunch", 3)
        locked = [old["items"][i] for i in locks]
        new = ai_plan(4)
        new["meals"] = new["meals"][1:]  # 3 new lunches and the locked one
        for meal in new["meals"]:
            meal["dish"] = "new " + meal["dish"]
        self.answer(new)
        plan = self.plan(variety="medium", last_plan=old["items"], locks=locks)
        self.assertEqual([plan["items"][i] for i in plan["locks"]], locked)
        lunches = [dish for (slot, _), dish in dishes(plan["items"]).items() if slot == "lunch"]
        self.assertEqual(len(set(lunches)), 4)
        self.assertGreater(lunches.count(locked[0]["dish"]), 1)
        self.assertIn("lunch 3, dinner 4", self.input_text())

    def test_food_lock(self):
        self.answer(ai_plan(2))
        old = self.plan()
        # Tofu is not in the AI's foods
        locks = self.lock(old, "lunch", 2, ["Chicken thigh"])
        old["items"][locks[0]]["name"] = "Tofu"
        locked = old["items"][locks[0]]
        rebuilt = {
            "meal_slot": "lunch", "dish": "Tofu sisig", "keep": 1,
            "items": [{"name": "tofu", "grams": 500}, {"name": "Rice", "grams": 70}],
        }
        new = ai_plan(2, extra=[rebuilt])
        new["meals"] = new["meals"][1:]
        self.answer(new)
        plan = self.plan(last_plan=old["items"], locks=locks)
        self.assertEqual([plan["items"][i] for i in plan["locks"]], [{**locked, "dish": "Tofu sisig"}])
        meal = [i["name"] for i in plan["items"] if (i["meal_slot"], i["day"]) == ("lunch", 2)]
        self.assertEqual(meal, ["Tofu", "Rice"])
        self.assertIn('"old_dish"', self.input_text())
        self.assertIn("new dish name", self.input_text())
        # the AI once put "Lock" in a dish name
        for text in (self.input_text(), self.ai.call_args.args[1], json.dumps(meal_planning.AiPlan.model_json_schema())):
            self.assertNotIn("lock", text.lower())
        # the meal for the lock is missing
        new = {**new, "meals": new["meals"][:-1]}
        self.answer(new, new)
        self.assertEqual(self.post(last_plan=old["items"], locks=locks).status_code, 503)

    def test_equal_locks_share_a_number(self):
        old = [{**CHICKEN, "day": day} for day in (1, 2)] + [{**RICE, "day": day} for day in (1, 2)]
        rebuilt = {"meal_slot": "lunch", "dish": "", "keep": 1, "items": [{"name": "Rice", "grams": 70}]}
        self.answer(ai_plan(1, slots=["lunch"], extra=[rebuilt]))
        plan = self.plan(slots=["lunch"], last_plan=old, locks=[0, 1])
        kept = [{**item, "dish": "Chicken and Rice"} for item in old[:2]]
        self.assertEqual([plan["items"][i] for i in plan["locks"]], kept)

    def test_disliked_locked_food_is_kept_but_not_repeated(self):
        self.save_foods({"name": "Chicken", "preference": "disliked"})
        foods = [ai_food("Pork", 140, 21, 0, 6, 300), AI_FOODS[0]]
        meal = {"meal_slot": "lunch", "dish": "Pork", "keep": None,
                "items": [{"name": "Pork", "grams": 150}, {"name": "Rice", "grams": 80}]}
        self.answer({"foods": foods, "meals": [meal]})
        plan = self.plan(slots=["lunch"], last_plan=[RICE, CHICKEN], locks=[0, 1])
        self.assertEqual([i["day"] for i in plan["items"] if i["name"] == "Chicken"], [1])
        # the same if only the dish name has the disliked word
        self.answer({"foods": foods, "meals": [meal]})
        plan = self.plan(slots=["lunch"], last_plan=[RICE], locks=[0])
        self.assertEqual([i["day"] for i in plan["items"] if i["dish"] == "Chicken adobo"], [1])

    def test_locked_slot_not_chosen_and_all_locked(self):
        self.answer(ai_plan(2, slots=["dinner"]))
        plan = self.plan(slots=["dinner"], last_plan=[RICE], locks=[0])
        self.assertEqual((plan["locks"], {i["meal_slot"] for i in plan["items"]}), ([], {"dinner"}))
        self.answer()
        week = [{**CHICKEN, "day": day} for day in range(1, 8)]
        plan = self.plan(slots=["lunch"], last_plan=week, locks=list(range(7)))
        self.assertEqual((plan["items"], plan["locks"]), (week, list(range(7))))
        self.ai.assert_not_called()

    def test_reshuffle(self):
        self.answer(ai_plan(7))
        old = self.plan(variety="high")
        locks = self.lock(old, "lunch", 3, ["Rice"])
        self.answer()
        for _ in range(3):
            new = self.plan(mode="reshuffle", last_plan=old["items"], locks=locks)
            before, after = dishes(old["items"]), dishes(new["items"])
            self.assertNotEqual(before, after)
            for slot in ("lunch", "dinner"):
                self.assertEqual(
                    sorted(dish for (s, _), dish in before.items() if s == slot),
                    sorted(dish for (s, _), dish in after.items() if s == slot),
                )
            self.assertEqual(before["lunch", 3], after["lunch", 3])
            self.assertEqual([new["items"][i] for i in new["locks"]], [old["items"][i] for i in locks])
            old, locks = new, new["locks"]
        self.ai.assert_not_called()

    def test_arrange_spreads_protein(self):
        def meal(slot, day, protein):
            return {**CHICKEN, "meal_slot": slot, "day": day, "dish": f"{slot} {protein}", "protein": protein}

        items = [meal("lunch", 1, 40), meal("dinner", 1, 40), meal("lunch", 2, 10), meal("dinner", 2, 10)]
        new = meal_planning.arrange_days(items, [0])
        self.assertEqual(new[0], items[0])
        self.assertEqual([item["day"] for item in new], [1, 2, 2, 1])

    def test_reshuffle_disliked(self):
        self.save_foods({"name": "chicken", "preference": "disliked"})
        change = {"mode": "reshuffle", "last_plan": ITEMS}
        self.check(self.post(**change), 400, {"detail": "You dislike Chicken. Swap it or remake the plan"})
        self.assertEqual(self.post(**change, locks=[1]).status_code, 200)

    def test_no_goals(self):
        self.fakes["get_settings"].return_value = {"daily": None}
        self.check(self.post(), 409, {"detail": "Set your goals first"})
        self.ai.assert_not_called()

    def test_database_down(self):
        self.fakes["select_foods"].side_effect = RuntimeError("db down")
        self.check(self.post(), 502, {"detail": "Could not make the plan"})
        with patch.object(main, "swap_food", side_effect=RuntimeError("broken")):
            response = self.post("swap", items=ITEMS, locks=[], old_food="Rice", new_food=SWAP, targets=DAILY)
        self.check(response, 502, {"detail": "Could not swap the food"})

    def test_bad_requests(self):
        for change in (
            {"budget": 0}, {"budget": None}, {"slots": []}, {"slots": ["lunch", "lunch"]}, {"variety": "x"},
            {"mode": "x"}, {"mode": "reshuffle"}, {"locks": [0]}, {"last_plan": ITEMS, "locks": [3]},
            {"last_plan": ITEMS, "locks": [-1]}, {"last_plan": [RICE] * 1001}, {"last_plan": [{**RICE, "day": 8}]},
        ):
            with self.subTest(str(change)[:200]):
                self.assertEqual(self.post(**change).status_code, 422)
        good = {"items": ITEMS, "locks": [], "old_food": "Rice", "new_food": SWAP, "targets": DAILY}
        self.assertEqual(self.post("swap", **good).status_code, 200)
        del good["targets"]
        self.assertEqual(self.post("swap", **good).status_code, 422)
        good["targets"] = DAILY
        for change in (
            {"items": []}, {"locks": [3]}, {"old_food": None}, {"new_food": {**SWAP, "name": " "}},
            {"new_food": {**SWAP, "price_per_kg": None}}, {"new_food": {**SWAP, "calories": -1}},
            {"new_food": {**SWAP, "price_per_kg": 100001}}, {"new_food": {**SWAP, "calories": 1001}},
            *({"targets": targets} for targets in BAD_TARGETS),
        ):
            with self.subTest(str(change)[:200]):
                response = self.client.post(
                    "/meal-plans/swap", content=json.dumps({**good, **change}),
                    headers={"Content-Type": "application/json"},
                )
                self.assertEqual(response.status_code, 422)
        self.ai.assert_not_called()


SWAP = {"name": "Pasta", "calories": 365, "protein": 12, "carbs": 75, "fats": 1.5, "price_per_kg": 100}


class SwapTest(ApiTest):
    def swap(self, new_food=SWAP, items=ITEMS, locks=(), old_food="Rice", fit=False, targets=DAILY):
        """Without fit, the reply shows the sizes before the day is fitted."""
        fake = {} if fit else {"side_effect": lambda items, daily, locks: items}
        with (
            patch.object(meal_planning, "get_settings", return_value={"daily": {**DAILY, "calories": 1500}}),
            patch.object(meal_planning, "fit_to_targets", wraps=meal_planning.fit_to_targets, **fake),
        ):
            return self.client.post("/meal-plans/swap", json={
                "items": items, "locks": list(locks), "old_food": old_food, "new_food": new_food, "targets": targets,
            })

    def test_unlocked_places_only(self):
        plan = self.swap(locks=[0]).json()
        self.assertEqual(plan["items"][:2], ITEMS[:2])
        self.assertEqual(plan["items"][2], {
            "day": 2, "meal_slot": "dinner", "dish": "Chicken adobo", "name": "Pasta",
            "grams": 80, "calories": 292, "protein": 9.6, "carbs": 60, "fats": 1.2, "price": 8,
        })
        self.assertEqual((plan["locks"], plan["targets"], plan["price"]), ([0], DAILY, 42.3))

    def test_sizes(self):
        for new, old, grams in (
            ({"calories": 20}, {}, 300),  # would need 1460 g
            ({"calories": 0}, {}, 80),
            ({}, {"calories": 0}, 80),
        ):
            with self.subTest(str((new, old))):
                plan = self.swap({**SWAP, **new}, [{**RICE, **old}]).json()
                self.assertEqual(plan["items"][0]["grams"], grams)

    def test_only_changed_days_are_fitted(self):
        items = [*ITEMS, {**CHICKEN, "day": 3}]
        plan = self.swap(items=items, locks=[1], fit=True).json()
        self.assertEqual([plan["items"][1], plan["items"][3]], [CHICKEN, items[3]])
        self.assertNotEqual(plan["items"][0]["grams"], 80)
        self.assertEqual(plan["locks"], [1])

    def test_draft_targets_are_used(self):
        big, small = (
            self.swap(fit=True, targets={**DAILY, "calories": calories}).json() for calories in (3000, 500)
        )
        self.assertEqual((big["targets"]["calories"], small["targets"]["calories"]), (3000, 500))
        self.assertGreater(big["items"][0]["grams"], small["items"][0]["grams"])

    def test_not_found(self):
        error = {"detail": "That food is locked or not in the plan"}
        self.check(self.swap(old_food="Tofu"), 400, error)
        self.check(self.swap(locks=[0, 2]), 400, error)


if __name__ == "__main__":
    unittest.main()
