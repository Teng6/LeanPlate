# Run: python -m unittest test_backend
import io
import json
import os
import unittest
from contextlib import redirect_stdout
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

DUMMY_ENV = {
    "SUPABASE_URL": "http://localhost",
    "SUPABASE_SECRET_KEY": "dummy",
    "GEMINI_API_KEY": "dummy-gemini",
    "CLEANUP_KEY": "test-cleanup",
    "ALLOWED_ORIGINS": "http://localhost:3000",
}

# no real .env and no real database
with (
    patch.dict(os.environ, DUMMY_ENV),
    patch("dotenv.load_dotenv"),
    patch("supabase.create_client"),
):
    import main
    from features import cleanup, progress, settings as settings_feature
    from helpers import USDA_client, ai_client, data_access, web_client

from fastapi.testclient import TestClient
from pydantic import BaseModel, ValidationError

from helpers.food_numbers import add_up, scale_food
from helpers.targets import average_weight, calc_targets
from redact import redact
from schema import Food, Settings

RICE = {"name": "rice", "grams": 100, "calories": 130, "protein": 2.7, "carbs": 28, "fats": 0.3}
MEAL = {"name": "Lunch", "meal_slot": "lunch", "eaten_at": "2026-01-01T12:00:00+08:00", "items": [RICE]}
SETTINGS = {
    "sex": "male", "age": 30, "height_cm": 180, "weight_kg": 80,
    "activity": "moderate", "goal": "cut", "height_unit": "cm", "weight_unit": "kg",
    "custom_calories": None,
}
CUT = {"calories": 2259, "protein": 128, "carbs": 295, "fats": 63}
CUSTOM = {"calories": 2000, "protein": 128, "carbs": 246, "fats": 56}
NEVER_SAVED = {"settings": None, "calculated_calories": None, "daily": None, "weekly": None}
ORIGIN = "http://localhost:3000"
USER = "11111111-1111-4111-8111-111111111111"
REQUEST_ID = "3f2b8c1e-6d4a-4f7b-9a55-0c1d2e3f4a5b"


def setUpModule():
    # any real network call fails at once
    for name in ("socket.create_connection", "socket.getaddrinfo"):
        block = patch(name, side_effect=OSError("network is blocked in tests"))
        block.start()
        unittest.addModuleCleanup(block.stop)


class NetworkBlockTest(unittest.TestCase):
    def test_blocked(self):
        with self.assertRaisesRegex(Exception, "network is blocked"):
            USDA_client.search_usda("rice")


class RedactTest(unittest.TestCase):
    def test_odd_keys(self):
        for key in ("abc123\n", "abc\n123", "abc\u20b1123"):
            with self.subTest(key), patch.dict(os.environ, {"USDA_API_KEY": key}):
                for shown in (key, repr(key), ascii(key), repr(key.encode())):
                    text = redact(f"Illegal header value {shown}")
                    self.assertIn("[redacted]", text)
                    self.assertNotIn("abc", text)
                    self.assertNotIn("123", text)

    def test_empty_key_skipped(self):
        with patch.dict(os.environ, {"USDA_API_KEY": " "}):
            self.assertEqual(redact("a b \u20b1"), "a b \\u20b1")

    def test_web_search_error(self):
        out = io.StringIO()
        with (
            patch.dict(os.environ, {"TAVILY_API_KEY": "tav-key\n"}),
            patch.object(web_client.httpx, "post", side_effect=ValueError("bad b'Bearer tav-key\\n'")),
            redirect_stdout(out),
        ):
            self.assertEqual(web_client.search_web("x"), [])
        self.assertIn("Tavily search failed: bad b'Bearer [redacted]", out.getvalue())


class GeminiTest(unittest.TestCase):
    def test_timeout(self):
        class Reply(BaseModel):
            text: str

        with patch.object(ai_client, "client") as client:
            client.interactions.create.return_value = MagicMock(steps=[], output_text='{"text": "hi"}')
            ai_client.ask_gemini("x", "x", Reply)
            self.assertEqual(client.interactions.create.call_args.kwargs.get("timeout"), 20)
            ai_client.ask_gemini("x", "x", Reply, seconds=40)
            self.assertEqual(client.interactions.create.call_args.kwargs.get("timeout"), 40)
            ai_client.ask_gemini("x", "x", Reply, seconds=90)  # 60 in total stays
            self.assertLessEqual(client.interactions.create.call_args.kwargs.get("timeout"), 60)

    def test_total_time_limit(self):
        now = 0
        timeouts = []
        call = MagicMock(type="function_call", id="1", arguments={})
        call.name = "search_web"

        def create(**kwargs):
            nonlocal now
            timeouts.append(kwargs.get("timeout"))
            if len(timeouts) == 1:  # a 5-second search round, then every call times out
                now += 5
                return MagicMock(id="first", steps=[call])
            now += timeouts[-1] or 20
            raise TimeoutError("too slow")

        with patch.object(ai_client, "client") as client, patch("time.monotonic", lambda: now):
            client.interactions.create.side_effect = create
            with self.assertRaisesRegex(TimeoutError, "too slow"):
                ai_client.ask_gemini([], "x", Food, ["tool"], {"search_web": lambda: []})
        self.assertEqual(timeouts, [20, 20, 20, 15])

    def test_next_model_used_and_key_hidden(self):
        class Reply(BaseModel):
            text: str

        raw = io.BytesIO()
        out = io.TextIOWrapper(raw, encoding="cp1252")  # like a Windows console
        reply = MagicMock(steps=[], output_text='{"text": "hi"}')
        with (
            patch.dict(os.environ, {"GEMINI_API_KEY": "gem-key"}),
            patch.object(ai_client, "client") as client,
            redirect_stdout(out),
        ):
            client.interactions.create.side_effect = [RuntimeError("\u20b1 gem-key"), reply]
            self.assertEqual(ai_client.ask_gemini("x", "x", Reply).text, "hi")
        out.flush()
        self.assertIn(b"RuntimeError \\u20b1 [redacted]", raw.getvalue())

    def test_reminder_and_last_search(self):
        class Reply(BaseModel):
            text: str

        photo = {"type": "image", "data": "abc", "mime_type": "image/png"}
        call = MagicMock(type="function_call", id="1", arguments={"query": "oats"})
        call.name = "search_web"
        search = MagicMock(id="first", steps=[call])
        done = MagicMock(steps=[], output_text='{"text": "hi"}')
        with patch.object(ai_client, "client") as client:
            client.interactions.create.side_effect = [search, search, search, done]
            ai_client.ask_gemini([photo], "x", Reply, ["tool"], {"search_web": lambda query: []})
        tools = [call.kwargs["tools"] for call in client.interactions.create.call_args_list]
        self.assertEqual(tools, [["tool"], ["tool"], ["tool"], []])
        result, reminder = client.interactions.create.call_args.kwargs["input"]
        self.assertEqual(result["type"], "function_result")
        self.assertEqual(reminder["type"], "user_input")
        self.assertEqual(reminder["content"], [photo, {"type": "text", "text": ai_client.REMINDER}])


class NumbersTest(unittest.TestCase):
    def test_scale_food(self):
        food = scale_food(Food(**RICE), 200)
        self.assertEqual(
            food.model_dump(),
            {"name": "rice", "grams": 200, "calories": 260, "protein": 5.4, "carbs": 56, "fats": 0.6},
        )

    def test_add_up(self):
        self.assertEqual(add_up([RICE, RICE]), {"calories": 260, "protein": 5.4, "carbs": 56, "fats": 0.6})
        self.assertEqual(add_up([]), {"calories": 0, "protein": 0, "carbs": 0, "fats": 0})

    def test_bad_numbers_rejected(self):
        for change in (
            {"grams": 0}, {"calories": -1}, {"fats": float("inf")}, {"protein": float("nan")},
            *({key: 10001} for key in ("grams", "calories", "protein", "carbs", "fats")),
        ):
            with self.subTest(change), self.assertRaises(ValidationError):
                Food(**{**RICE, **change})
        Food(name="most", **dict.fromkeys(("grams", "calories", "protein", "carbs", "fats"), 10000))

    def test_usda_values_clamped(self):
        nutrients = [
            {"nutrientName": "Protein", "unitName": "G", "value": -1},
            {"nutrientName": "Total lipid (fat)", "unitName": "G"},
        ]
        reply = MagicMock()
        reply.json.return_value = {"foods": [{"description": "x", "foodNutrients": nutrients}]}
        with patch.object(USDA_client.httpx, "get", return_value=reply) as get:
            food = USDA_client.search_usda("x")[0]
        self.assertEqual((food["protein"], food["fats"]), (0, 0))
        self.assertEqual(get.call_args.kwargs["params"]["pageSize"], 10)


class CleanupTest(unittest.TestCase):
    def test_select_old_photos(self):
        photos = [
            {"name": "folder", "created_at": None},
            {"name": "no-date"},
            {"name": "old.png", "created_at": "2026-01-01T00:00:00.000Z"},
            {"name": "just-over.png", "created_at": "2026-01-03T11:59:59.999Z"},
            {"name": "exactly-7-days.png", "created_at": "2026-01-03T12:00:00.000Z"},
            {"name": "new.png", "created_at": "2026-01-10T11:00:00.000Z"},
        ]
        now = datetime(2026, 1, 10, 12, tzinfo=timezone.utc)
        with (
            patch.object(data_access, "db") as db,
            patch.object(data_access, "datetime", wraps=datetime) as clock,
        ):
            clock.now.side_effect = now.astimezone
            bucket = db.storage.from_.return_value
            bucket.list.return_value = photos
            self.assertEqual(data_access.select_old_photos(), ["old.png", "just-over.png"])
        db.storage.from_.assert_called_once_with("meal-photos")
        options = {"limit": 1000, "sortBy": {"column": "created_at", "order": "asc"}}
        bucket.list.assert_called_once_with(options=options)

    def test_remove_photos(self):
        with patch.object(data_access, "db") as db:
            bucket = db.storage.from_.return_value
            bucket.remove.return_value = [{"name": "a.png"}]
            self.assertEqual(data_access.remove_photos(["a.png"]), [{"name": "a.png"}])
        db.storage.from_.assert_called_once_with("meal-photos")
        bucket.remove.assert_called_once_with(["a.png"])

    @patch.object(cleanup, "remove_photos")
    @patch.object(cleanup, "select_old_photos")
    def test_cleanup_photos(self, select, remove):
        select.return_value = []
        self.assertEqual(cleanup.cleanup_photos(), 0)
        remove.assert_not_called()

        select.return_value = ["a.png", "b.png"]
        remove.return_value = [{"name": "a.png"}, {"name": "b.png"}]
        self.assertEqual(cleanup.cleanup_photos(), 2)
        remove.assert_called_once_with(["a.png", "b.png"])

        remove.return_value = [{"name": "a.png"}]
        with self.assertRaisesRegex(RuntimeError, "Deleted 1 of 2 photos"):
            cleanup.cleanup_photos()


class TargetsTest(unittest.TestCase):
    def test_calc_targets(self):
        woman = {**SETTINGS, "sex": "female", "age": 25, "height_cm": 160, "weight_kg": 60, "activity": "light"}
        small = {**woman, "age": 60, "height_cm": 150, "weight_kg": 45, "activity": "sedentary"}
        cases = [
            # (800 + 1125 - 150 + 5) * 1.55 = 2759
            (SETTINGS, (2259, 128, 295, 63)),
            ({**SETTINGS, "goal": "bulk"}, (3059, 128, 446, 85)),
            # (600 + 1000 - 125 - 161) * 1.375 = 1806.75
            (woman, (1307, 96, 150, 36)),
            ({**woman, "goal": "bulk"}, (2107, 96, 298, 59)),
            # (450 + 937.5 - 300 - 161) * 1.2 = 1111.8, so a cut is 612: use the minimum
            (small, (1200, 72, 154, 33)),
            # (450 + 937.5 - 300 + 5) * 1.2 = 1311, so a cut is 811: use the minimum
            ({**small, "sex": "male"}, (1500, 72, 208, 42)),
            ({**small, "sex": "male", "goal": "bulk"}, (1611, 72, 230, 45)),
            # (300 + 625 - 500 - 161) * 1.2 = 316.8, so even a bulk is 617
            ({**small, "age": 100, "height_cm": 100, "weight_kg": 30, "goal": "bulk"}, (1200, 48, 178, 33)),
            # the user's own number replaces the calculated one, protein stays
            ({**SETTINGS, "custom_calories": 2000}, (2000, 128, 246, 56)),
            ({**SETTINGS, "custom_calories": 10000}, (10000, 128, 1746, 278)),
        ]
        for person, numbers in cases:
            with self.subTest(person):
                targets = calc_targets(person)
                self.assertEqual(targets, dict(zip(("calories", "protein", "carbs", "fats"), numbers)))
                self.assertTrue(all(type(value) is int for value in targets.values()))

    def test_average_weight(self):
        self.assertEqual(average_weight([{"weight_kg": 80}, {"weight_kg": 81}]), 80.5)
        self.assertIsNone(average_weight([]))


class FakeDb:
    """Stands in for the data access functions and remembers the calls."""

    def __init__(self, test, settings=None, weights=()):
        self.settings = settings
        self.weights = list(weights)
        self.calls = []
        self.fail_upsert = False
        for name in ("select_settings", "upsert_settings", "select_weights", "insert_weight"):
            for module in (settings_feature, progress):
                fake = patch.object(module, name, getattr(self, name))
                fake.start()
                test.addCleanup(fake.stop)

    def select_settings(self, user_id):
        return self.settings

    def upsert_settings(self, user_id, settings):
        self.calls.append("settings")
        if self.fail_upsert:
            raise RuntimeError("db down")
        self.settings = settings

    def select_weights(self, user_id, days):
        return self.weights

    def insert_weight(self, user_id, weight_kg):
        self.calls.append("weight")
        self.weights.append({"weight_kg": weight_kg, "logged_at": "2026-01-10T00:00:00+00:00"})


class SettingsTest(unittest.TestCase):
    def test_never_saved(self):
        FakeDb(self)
        self.assertEqual(settings_feature.get_settings(USER), NEVER_SAVED)

    def test_weight_used(self):
        db = FakeDb(self, SETTINGS)
        weekly = {"calories": 15813, "protein": 896, "carbs": 2065, "fats": 441}
        self.assertEqual(
            settings_feature.get_settings(USER),
            {"settings": SETTINGS, "calculated_calories": 2259, "daily": CUT, "weekly": weekly},
        )
        db.weights = [{"weight_kg": 85}, {"weight_kg": 95}]
        result = settings_feature.get_settings(USER)
        self.assertEqual(result["daily"]["protein"], 144)  # 1.6 * 90
        self.assertEqual(result["settings"]["weight_kg"], 80)

    def test_custom_calories(self):
        db = FakeDb(self)
        custom = settings_feature.save_settings(USER, Settings(**{**SETTINGS, "custom_calories": 2000}))
        self.assertEqual(custom, {
            "settings": {**SETTINGS, "custom_calories": 2000},
            "calculated_calories": 2259,
            "daily": CUSTOM,
            "weekly": {"calories": 14000, "protein": 896, "carbs": 1722, "fats": 392},
        })

        # a weigh-in keeps the number, only the calculated one and protein follow the weight
        db.weights = []
        progress.add_weight(USER, 90)
        self.assertEqual(db.settings, {**SETTINGS, "weight_kg": 90, "custom_calories": 2000})
        result = settings_feature.get_settings(USER)
        self.assertEqual(
            (result["calculated_calories"], result["daily"]["calories"], result["daily"]["protein"]), (2414, 2000, 144)
        )

        cleared = settings_feature.save_settings(USER, Settings(**{**SETTINGS, "weight_kg": 90}))
        self.assertIsNone(db.settings["custom_calories"])
        self.assertEqual((cleared["calculated_calories"], cleared["daily"]["calories"]), (2414, 2414))

    def test_save_adds_weigh_in_only_when_weight_changes(self):
        db = FakeDb(self)
        first = settings_feature.save_settings(USER, Settings(**SETTINGS))
        self.assertEqual(db.calls, ["weight", "settings"])
        self.assertEqual((first["settings"], first["daily"]), (SETTINGS, CUT))

        db.calls.clear()
        settings_feature.save_settings(USER, Settings(**{**SETTINGS, "goal": "bulk"}))
        self.assertEqual(db.calls, ["settings"])

        db.calls.clear()
        settings_feature.save_settings(USER, Settings(**{**SETTINGS, "weight_kg": 82}))
        self.assertEqual(db.calls, ["weight", "settings"])
        self.assertEqual([row["weight_kg"] for row in db.weights], [80, 82])

    def test_retry_keeps_weigh_in(self):
        for save in (
            lambda: settings_feature.save_settings(USER, Settings(**{**SETTINGS, "weight_kg": 82})),
            lambda: progress.add_weight(USER, 82),
        ):
            db = FakeDb(self, SETTINGS)
            db.fail_upsert = True
            with self.assertRaisesRegex(RuntimeError, "db down"):
                save()
            self.assertEqual(db.weights[-1]["weight_kg"], 82)
            self.assertEqual(db.settings["weight_kg"], 80)
            db.fail_upsert = False
            save()
            self.assertEqual(db.weights[-1]["weight_kg"], 82)
            self.assertEqual(db.settings["weight_kg"], 82)


class ProgressTest(unittest.TestCase):
    def test_add_weight(self):
        db = FakeDb(self)
        self.assertEqual(progress.add_weight(USER, 81), 81)
        self.assertEqual(db.calls, ["weight"])

        db.settings = SETTINGS
        db.calls.clear()
        self.assertEqual(progress.add_weight(USER, 82), 82)
        self.assertEqual(db.calls, ["weight", "settings"])
        self.assertEqual(db.settings, {**SETTINGS, "weight_kg": 82})

    def test_get_history(self):
        meals = [
            {"eaten_at": "2026-01-04T15:59:59+00:00", "price": 999, "food_items": [RICE]},  # Jan 4, too old
            {"eaten_at": "2026-01-04T16:00:00+00:00", "price": 50.1, "food_items": [RICE]},  # Jan 5
            {"eaten_at": "2026-01-09T15:30:00+00:00", "price": 10.1, "food_items": [RICE]},  # Jan 9
            {"eaten_at": "2026-01-09T16:30:00+00:00", "price": 20.2, "food_items": [RICE, RICE]},  # Jan 10
            {"eaten_at": "2026-01-10T16:30:00+00:00", "price": None, "food_items": [RICE]},  # Jan 11
            {"eaten_at": "2026-01-11T03:00:00+00:00", "price": 0.1, "food_items": [RICE]},  # Jan 11
            {"eaten_at": "2026-01-11T16:00:00+00:00", "price": 999, "food_items": [RICE]},  # Jan 12, future
        ]
        now = datetime(2026, 1, 10, 17, tzinfo=timezone.utc)  # Jan 11 in the Philippines
        with (
            patch.object(progress, "select_meals", return_value=meals) as select,
            patch.object(progress, "datetime", wraps=datetime) as clock,
        ):
            clock.now.side_effect = now.astimezone
            week = progress.get_history(USER, 7)
            select.assert_called_once_with(USER, 7)
            month = progress.get_history(USER, 30)

        self.assertEqual([day["date"] for day in week], [f"2026-01-{day:02}" for day in range(5, 12)])
        self.assertEqual([day["spent"] for day in week], [50.1, 0, 0, 0, 10.1, 20.2, 0.1])
        self.assertEqual([day["calories"] for day in week], [130, 0, 0, 0, 130, 260, 260])
        self.assertEqual(
            week[1], {"date": "2026-01-06", "calories": 0, "protein": 0, "carbs": 0, "fats": 0, "spent": 0}
        )
        self.assertEqual((len(month), month[0]["date"], month[-1]["date"]), (30, "2025-12-13", "2026-01-11"))

    def test_database_calls(self):
        now = datetime(2026, 1, 10, 17, tzinfo=timezone.utc)
        with (
            patch.object(data_access, "db") as db,
            patch.object(data_access, "datetime", wraps=datetime) as clock,
        ):
            clock.now.side_effect = now.astimezone
            table = db.table.return_value

            data_access.select_meals(USER, 1)
            mine = table.select.return_value.eq
            meals = mine.return_value.gte
            meals.assert_called_once_with("eaten_at", "2026-01-11T00:00:00+08:00")
            # a meal dated tomorrow is not in today's totals
            meals.return_value.lt.assert_called_once_with("eaten_at", "2026-01-12T00:00:00+08:00")
            meals.reset_mock()

            data_access.select_weights(USER, 7)
            meals.assert_called_once_with("logged_at", "2026-01-05T00:00:00+08:00")
            meals.return_value.order.assert_called_once_with("logged_at")
            data_access.insert_weight(USER, 80)
            table.insert.assert_called_once_with({"user_id": USER, "weight_kg": 80})

            rows = table.select.return_value.eq.return_value.execute.return_value
            rows.data = []
            self.assertIsNone(data_access.select_settings(USER))
            rows.data = [SETTINGS]
            self.assertEqual(data_access.select_settings(USER), SETTINGS)
            # every column is read, so a weigh-in does not lose one when it saves the row again
            self.assertEqual(table.select.call_args.args[0].split(", "), list(SETTINGS))
            data_access.upsert_settings(USER, SETTINGS)
            table.upsert.assert_called_once_with({**SETTINGS, "user_id": USER}, on_conflict="user_id")
            self.assertEqual({call.args for call in mine.call_args_list}, {("user_id", USER)})


class EndpointTest(unittest.TestCase):
    def setUp(self):
        env = patch.dict(os.environ, DUMMY_ENV)
        env.start()
        self.addCleanup(env.stop)
        fake = patch.object(main, "check_token", return_value=USER)
        self.check_token = fake.start()
        self.addCleanup(fake.stop)
        self.client = TestClient(main.app, headers={"Authorization": "Bearer good", "Origin": ORIGIN})

    def check(self, response, status, detail):
        self.assertEqual((response.status_code, response.json()["detail"]), (status, detail))
        self.assertEqual(response.headers["access-control-allow-origin"], ORIGIN)

    def test_login_needed(self):
        scale = {"food": RICE, "grams": 50}
        self.assertEqual(self.client.post("/foods/scale", json=scale).status_code, 200)
        self.check_token.assert_called_once_with("good")

        self.check_token.return_value = None
        for headers in ({}, {"Authorization": "Bearer nope"}):
            self.check(self.client.get("/today", headers=headers), 401, "Log in again")
        self.check_token.reset_mock()
        for value in ("", "Bearer", "Bearer ", "good", "Basic good"):
            with self.subTest(value):
                self.check(self.client.get("/today", headers={"Authorization": value}), 401, "Log in again")
        self.check_token.assert_not_called()

    def test_login_server_down(self):
        self.check_token.side_effect = RuntimeError("down dummy-gemini")
        out = io.StringIO()
        with patch.object(main, "get_today") as get_today, redirect_stdout(out):
            self.check(self.client.get("/today"), 503, "Could not check your login. Try again")
        get_today.assert_not_called()
        self.assertIn("RuntimeError down [redacted]", out.getvalue())

    def test_infinite_numbers(self):
        rice = '{"name": "rice", "grams": %s, "calories": %s, "protein": 1, "carbs": 1, "fats": 1}'
        good = rice % (1, 1)
        meal = '{"name": "x", "eaten_at": "2026-01-01T12:00:00Z", "price": %s, "items": [%s]}'
        bodies = [
            ("/foods/scale", '{"food": %s, "grams": 1e999}' % good),
            ("/foods/scale", '{"food": %s, "grams": NaN}' % good),
            ("/foods/scale", '{"food": %s, "grams": 1}' % (rice % ("1e999", 1))),
            ("/meals", meal % ("1e999", good)),
            ("/meals", meal % (1, rice % (1, "1e999"))),
            ("/foods/scale", '{"food": %s, "grams": 10001}' % good),
            ("/meals", meal % (100001, good)),
            ("/meals", meal % (1, rice % (1, 10001))),
        ]
        with patch.object(main, "save_meal") as save_meal:
            for path, body in bodies:
                with self.subTest(body):
                    response = self.client.post(path, content=body, headers={"Content-Type": "application/json"})
                    self.assertEqual(response.status_code, 422)
                    self.assertEqual(set(response.json()["detail"][0]), {"type", "loc", "msg"})
                    self.assertEqual(response.headers["access-control-allow-origin"], ORIGIN)
        save_meal.assert_not_called()

        detail = "With these grams this food goes over 10,000 kcal or 10,000 g of a nutrient. Use fewer grams"
        too_big = {"food": {**RICE, "grams": 1}, "grams": 10000}  # 1300000 kcal
        self.check(self.client.post("/foods/scale", json=too_big), 400, detail)

    @patch.object(main, "cleanup_photos", return_value=3)
    def test_cleanup(self, cleanup_photos):
        key = {"X-Cleanup-Key": "test-cleanup"}
        self.check(self.client.post("/cleanup"), 401, "Wrong cleanup key")
        for wrong in ("nope", "p\u00e9".encode("latin-1")):
            with self.subTest(wrong):
                response = self.client.post("/cleanup", headers={"X-Cleanup-Key": wrong})
                self.check(response, 401, "Wrong cleanup key")
        for value in ({}, {"CLEANUP_KEY": ""}):
            with self.subTest(value), patch.dict(os.environ):
                del os.environ["CLEANUP_KEY"]
                os.environ.update(value)
                response = self.client.post("/cleanup", headers={"X-Cleanup-Key": ""})
                self.check(response, 503, "CLEANUP_KEY is not set on the server")
        cleanup_photos.assert_not_called()

        # the daily job has no login
        response = TestClient(main.app).post("/cleanup", headers=key)
        self.assertEqual((response.status_code, response.json()), (200, {"deleted": 3}))

        out = io.StringIO()
        cleanup_photos.side_effect = RuntimeError("storage down test-cleanup")
        with redirect_stdout(out):
            self.check(self.client.post("/cleanup", headers=key), 502, "Could not clean up photos")
        self.assertIn("storage down [redacted]", out.getvalue())

    def test_preflight(self):
        response = TestClient(main.app).options(
            "/meals",
            headers={
                "Origin": ORIGIN,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type",
            },
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn("authorization", response.headers["access-control-allow-headers"].lower())

    def test_bad_current_foods(self):
        for foods in ("not json", '[{"name": "rice"}]'):
            with self.subTest(foods):
                response = self.client.post("/meals/analyze", data={"text": "hi", "current_foods": foods})
                self.check(response, 400, "Food list is not valid")

    @patch.object(main, "analyze_meal", return_value=[])
    @patch.object(main, "store_photo", return_value="a.png")
    def test_photo_checks(self, store_photo, analyze_meal):
        limit = main.MAX_PHOTO_BYTES
        for path in ("/photos", "/meals/analyze"):
            with self.subTest(path):
                ok = self.client.post(path, files={"photo": ("a.png", b"x" * limit, "image/png")})
                self.assertEqual(ok.status_code, 200)
                wrong_type = self.client.post(path, files={"photo": ("a.gif", b"x", "image/gif")})
                self.check(wrong_type, 400, "Use a JPEG, PNG or WebP photo")
                too_big = self.client.post(path, files={"photo": ("a.png", b"x" * (limit + 1), "image/png")})
                self.check(too_big, 413, "Photo must be 10 MB or smaller")
        store_photo.assert_called_once()
        analyze_meal.assert_called_once()

    def test_database_failures(self):
        with patch.object(main, "save_meal", side_effect=RuntimeError("db down")):
            self.check(self.client.post("/meals", json=MEAL), 502, "Could not save the meal")
        with patch.object(main, "get_today", side_effect=RuntimeError("db down")):
            self.check(self.client.get("/today"), 502, "Could not load today's totals")
        with patch.object(main, "store_photo", side_effect=RuntimeError("storage down")):
            response = self.client.post("/photos", files={"photo": ("a.png", b"x", "image/png")})
            self.check(response, 502, "Could not save the photo")

        for method, path, body, function, detail in (
            ("GET", "/settings", None, "get_settings", "Could not load your settings"),
            ("PUT", "/settings", SETTINGS, "save_settings", "Could not save your settings"),
            ("GET", "/history?days=7", None, "get_history", "Could not load your history"),
            ("GET", "/meals?days=7", None, "list_meals", "Could not load your meals"),
            ("PUT", "/meals/1", MEAL, "update_meal", "Could not save the meal"),
            ("DELETE", "/meals/1", None, "delete_meal", "Could not delete the meal"),
            ("GET", "/weights?days=7", None, "get_weights", "Could not load your weigh-ins"),
            ("POST", "/weights", {"weight_kg": 80}, "add_weight", "Could not save your weigh-in"),
        ):
            with self.subTest(detail), patch.object(main, function, side_effect=RuntimeError("db down")):
                self.check(self.client.request(method, path, json=body), 502, detail)

    def test_settings(self):
        FakeDb(self)
        empty = self.client.get("/settings")
        self.assertEqual((empty.status_code, empty.json()), (200, NEVER_SAVED))
        saved = self.client.put("/settings", json=SETTINGS)
        self.assertEqual((saved.status_code, saved.json()["settings"], saved.json()["daily"]), (200, SETTINGS, CUT))
        self.assertEqual(self.client.get("/settings").json(), saved.json())

        for sex, calories in (("male", 1500), ("female", 1200), ("male", 10000)):
            with self.subTest(sex=sex, calories=calories):
                body = {**SETTINGS, "sex": sex, "custom_calories": calories}
                custom = self.client.put("/settings", json=body)
                self.assertEqual((custom.status_code, custom.json()["daily"]["calories"]), (200, calories))
                self.assertEqual(self.client.get("/settings").json(), custom.json())
        cleared = self.client.put("/settings", json=SETTINGS)
        self.assertEqual(cleared.json(), saved.json())

    def test_low_custom_calories(self):
        with patch.object(main, "save_settings") as save_settings:
            for sex, calories, least in (("male", 1499, 1500), ("female", 1199, 1200), ("male", 0, 1500)):
                with self.subTest(sex=sex, calories=calories):
                    response = self.client.put(
                        "/settings", json={**SETTINGS, "sex": sex, "custom_calories": calories}
                    )
                    self.assertEqual(response.status_code, 422)
                    error = response.json()["detail"][0]
                    self.assertEqual(error["loc"], ["body", "custom_calories"])
                    self.assertIn(f"Daily calories must be at least {least} for {sex}", error["msg"])
        save_settings.assert_not_called()

    def test_bad_settings(self):
        with patch.object(main, "save_settings") as save_settings:
            for change in (
                {"sex": "x"}, {"age": 17}, {"age": 101}, {"age": 20.5}, {"height_cm": 99}, {"height_cm": 251},
                {"weight_kg": 29}, {"weight_kg": 301}, {"weight_kg": None}, {"activity": "x"}, {"goal": "x"},
                {"height_unit": "in"}, {"weight_unit": "g"}, {"weight_kg": float("nan")}, {"height_cm": float("inf")},
                {"custom_calories": 2000.5}, {"custom_calories": "x"}, {"custom_calories": 10001},
                {"sex": "x", "custom_calories": -1},
            ):
                with self.subTest(change):
                    response = self.client.put(
                        "/settings",
                        content=json.dumps({**SETTINGS, **change}),
                        headers={"Content-Type": "application/json"},
                    )
                    self.assertEqual(response.status_code, 422)
            self.assertEqual(self.client.put("/settings", json={}).status_code, 422)
        save_settings.assert_not_called()

    def test_days(self):
        with (
            patch.object(main, "get_history", return_value=[]) as get_history,
            patch.object(main, "get_weights", return_value=[]) as get_weights,
        ):
            for path, key, function in (
                ("/history", "days", get_history),
                ("/weights", "weights", get_weights),
            ):
                for days in (7, 30):
                    with self.subTest(path=path, days=days):
                        response = self.client.get(f"{path}?days={days}")
                        self.assertEqual((response.status_code, response.json()), (200, {key: []}))
                        function.assert_called_with(USER, days)
                for query in ("", "?days=", "?days=8", "?days=x", "?days=7.5", "?days=-7"):
                    with self.subTest(path=path, query=query):
                        self.assertEqual(self.client.get(path + query).status_code, 422)
                self.assertEqual(function.call_count, 2)

    def test_add_weight(self):
        db = FakeDb(self)
        response = self.client.post("/weights", json={"weight_kg": 80.5})
        self.assertEqual((response.status_code, response.json()), (200, {"weight_kg": 80.5}))
        for body in ('{"weight_kg": 29}', '{"weight_kg": 301}', '{"weight_kg": NaN}', '{"weight_kg": 1e999}', "{}"):
            with self.subTest(body):
                response = self.client.post("/weights", content=body, headers={"Content-Type": "application/json"})
                self.assertEqual(response.status_code, 422)
        self.assertEqual(db.calls, ["weight"])

    def test_search_and_ai_failures(self):
        out = io.StringIO()
        with redirect_stdout(out):
            with patch.object(main, "search_food", side_effect=ValueError("bad dummy-gemini")):
                self.check(self.client.get("/foods/search?query=x"), 502, "Food search failed")
            with patch.object(main, "analyze_meal", side_effect=RuntimeError("AI down")):
                self.check(self.client.post("/meals/analyze", data={"text": "x"}), 503, "AI is busy, try again")
        self.assertIn("Food search failed ValueError bad [redacted]", out.getvalue())

    def test_save_meal_is_one_call(self):
        for request_id in (REQUEST_ID, None):  # an older app sends no id
            with self.subTest(request_id), patch.object(data_access, "db") as db:
                db.rpc.return_value.execute.return_value.data = 7
                body = {**MEAL, "request_id": request_id} if request_id else MEAL
                self.assertEqual(self.client.post("/meals", json=body).json(), {"meal_id": 7})

                row = {**MEAL, "photo_path": None, "price": None, "request_id": request_id}
                items = row.pop("items")
                db.rpc.assert_called_once_with("save_meal", {"p_user_id": USER, "p_meal": row, "p_items": items})
                db.table.assert_not_called()

    def test_bad_request_id(self):
        with patch.object(main, "save_meal") as save_meal:
            response = self.client.post("/meals", json={**MEAL, "request_id": "nope"})
        self.assertEqual(response.status_code, 422)
        save_meal.assert_not_called()


if __name__ == "__main__":
    unittest.main()
