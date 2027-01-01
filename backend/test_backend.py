# Run: python -m unittest test_backend
import hmac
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
    "DEMO_PASSCODE": "test-pass",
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

    def select_settings(self):
        return self.settings

    def upsert_settings(self, settings):
        self.calls.append("settings")
        if self.fail_upsert:
            raise RuntimeError("db down")
        self.settings = settings

    def select_weights(self, days):
        return self.weights

    def insert_weight(self, weight_kg):
        self.calls.append("weight")
        self.weights.append({"weight_kg": weight_kg, "logged_at": "2026-01-10T00:00:00+00:00"})


class SettingsTest(unittest.TestCase):
    def test_never_saved(self):
        FakeDb(self)
        self.assertEqual(settings_feature.get_settings(), NEVER_SAVED)

    def test_weight_used(self):
        db = FakeDb(self, SETTINGS)
        weekly = {"calories": 15813, "protein": 896, "carbs": 2065, "fats": 441}
        self.assertEqual(
            settings_feature.get_settings(),
            {"settings": SETTINGS, "calculated_calories": 2259, "daily": CUT, "weekly": weekly},
        )
        db.weights = [{"weight_kg": 85}, {"weight_kg": 95}]
        result = settings_feature.get_settings()
        self.assertEqual(result["daily"]["protein"], 144)  # 1.6 * 90
        self.assertEqual(result["settings"]["weight_kg"], 80)

    def test_custom_calories(self):
        db = FakeDb(self)
        custom = settings_feature.save_settings(Settings(**{**SETTINGS, "custom_calories": 2000}))
        self.assertEqual(custom, {
            "settings": {**SETTINGS, "custom_calories": 2000},
            "calculated_calories": 2259,
            "daily": CUSTOM,
            "weekly": {"calories": 14000, "protein": 896, "carbs": 1722, "fats": 392},
        })

        # a weigh-in keeps the number, only the calculated one and protein follow the weight
        db.weights = []
        progress.add_weight(90)
        self.assertEqual(db.settings, {**SETTINGS, "weight_kg": 90, "custom_calories": 2000})
        result = settings_feature.get_settings()
        self.assertEqual(
            (result["calculated_calories"], result["daily"]["calories"], result["daily"]["protein"]), (2414, 2000, 144)
        )

        cleared = settings_feature.save_settings(Settings(**{**SETTINGS, "weight_kg": 90}))
        self.assertIsNone(db.settings["custom_calories"])
        self.assertEqual((cleared["calculated_calories"], cleared["daily"]["calories"]), (2414, 2414))

    def test_save_adds_weigh_in_only_when_weight_changes(self):
        db = FakeDb(self)
        first = settings_feature.save_settings(Settings(**SETTINGS))
        self.assertEqual(db.calls, ["weight", "settings"])
        self.assertEqual((first["settings"], first["daily"]), (SETTINGS, CUT))

        db.calls.clear()
        settings_feature.save_settings(Settings(**{**SETTINGS, "goal": "bulk"}))
        self.assertEqual(db.calls, ["settings"])

        db.calls.clear()
        settings_feature.save_settings(Settings(**{**SETTINGS, "weight_kg": 82}))
        self.assertEqual(db.calls, ["weight", "settings"])
        self.assertEqual([row["weight_kg"] for row in db.weights], [80, 82])

    def test_retry_keeps_weigh_in(self):
        for save in (
            lambda: settings_feature.save_settings(Settings(**{**SETTINGS, "weight_kg": 82})),
            lambda: progress.add_weight(82),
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
        self.assertEqual(progress.add_weight(81), 81)
        self.assertEqual(db.calls, ["weight"])

        db.settings = SETTINGS
        db.calls.clear()
        self.assertEqual(progress.add_weight(82), 82)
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
            week = progress.get_history(7)
            select.assert_called_once_with(7)
            month = progress.get_history(30)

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

            data_access.select_meals(1)
            meals = table.select.return_value.gte
            meals.assert_called_once_with("eaten_at", "2026-01-11T00:00:00+08:00")
            # a meal dated tomorrow is not in today's totals
            meals.return_value.lt.assert_called_once_with("eaten_at", "2026-01-12T00:00:00+08:00")
            meals.reset_mock()

            data_access.select_weights(7)
            table.select.return_value.gte.assert_called_once_with("logged_at", "2026-01-05T00:00:00+08:00")
            table.select.return_value.gte.return_value.order.assert_called_once_with("logged_at")
            data_access.insert_weight(80)
            table.insert.assert_called_once_with({"weight_kg": 80})

            rows = table.select.return_value.eq.return_value.execute.return_value
            rows.data = []
            self.assertIsNone(data_access.select_settings())
            rows.data = [SETTINGS]
            self.assertEqual(data_access.select_settings(), SETTINGS)
            # every column is read, so a weigh-in does not lose one when it saves the row again
            self.assertEqual(table.select.call_args.args[0].split(", "), list(SETTINGS))
            data_access.upsert_settings(SETTINGS)
            table.upsert.assert_called_once_with({"id": 1, **SETTINGS})


class EndpointTest(unittest.TestCase):
    def setUp(self):
        env = patch.dict(os.environ, DUMMY_ENV)
        env.start()
        self.addCleanup(env.stop)
        fake = patch.object(main, "count_try", return_value=True)
        self.count_try = fake.start()
        self.addCleanup(fake.stop)
        self.client = TestClient(main.app, headers={"X-Passcode": "test-pass", "Origin": ORIGIN})

    def check(self, response, status, detail):
        self.assertEqual((response.status_code, response.json()["detail"]), (status, detail))
        self.assertEqual(response.headers["access-control-allow-origin"], ORIGIN)

    def test_passcode(self):
        scale = {"food": RICE, "grams": 50}
        self.assertEqual(self.client.post("/foods/scale", json=scale).status_code, 200)

        for route in main.app.routes:
            if getattr(route, "dependant", None):
                method = next(iter(route.methods))
                with self.subTest(route.path):
                    response = self.client.request(method, route.path, headers={"X-Passcode": "nope"})
                    self.check(response, 401, "Wrong passcode")

        self.check(TestClient(main.app).get("/today", headers={"Origin": ORIGIN}), 401, "Wrong passcode")

    def test_non_ascii_passcode(self):
        response = self.client.get("/today", headers={"X-Passcode": "p\u00e9".encode("latin-1")})
        self.check(response, 401, "Wrong passcode")

    def test_wrong_passcode_limit(self):
        def get(passcode, address="1.1.1.1", **headers):
            headers = {"X-Passcode": passcode, "CF-Connecting-IP": address, **headers}
            return self.client.get("/history?days=7", headers=headers)

        with patch.object(main, "get_history", return_value=[]):
            self.check(get(""), 401, "Wrong passcode")  # an empty passcode is not a try
            self.count_try.assert_not_called()

            for passcode in ("nope", "nope", "nope 2"):
                self.check(get(passcode), 401, "Wrong passcode")
            self.assertEqual(get("test-pass").status_code, 200)
            calls = [call.args for call in self.count_try.call_args_list]
            self.assertEqual([(address, *rest) for address, _, *rest in calls], [
                *[("1.1.1.1", True, 20, 900)] * 3, ("1.1.1.1", False, 20, 900),
            ])
            # the same wrong passcode has the same digest, so the database counts it once
            digests = [call[1] for call in calls]
            self.assertEqual((digests[0], len(set(digests))), (digests[1], 3))
            self.assertEqual(digests[0], hmac.new(b"dummy", b"nope", "sha256").hexdigest())

            self.count_try.return_value = False
            blocked = "Too many wrong passcode tries. Wait 15 minutes and try again"
            for passcode in ("nope", "test-pass"):
                self.check(get(passcode, **{"X-Forwarded-For": "3.3.3.3"}), 429, blocked)
                self.assertEqual(self.count_try.call_args.args[0], "1.1.1.1")
            self.check(get(""), 401, "Wrong passcode")

    def test_wrong_passcode_address(self):
        for address, group in (
            ("2001:db8:1:2:3::4", "2001:db8:1:2::"),
            ("2001:db8:1:2:ffff::1", "2001:db8:1:2::"),
            ("2001:db8:1:3::1", "2001:db8:1:3::"),
            ("::ffff:1.2.3.4", "1.2.3.4"),
            ("1.2.3.4", "1.2.3.4"),
            *((odd, odd) for odd in ("not an address", "1.2.3.4:80", "2001:db8::/64")),
            ("fe80::1%eth0", "fe80::"),
            (None, "testclient"),  # no Cloudflare in front
        ):
            with self.subTest(address):
                headers = {"X-Passcode": "nope", **({"CF-Connecting-IP": address} if address else {})}
                self.check(self.client.get("/today", headers=headers), 401, "Wrong passcode")
                self.assertEqual(self.count_try.call_args.args[0], group)

    def test_passcode_count_down(self):
        self.count_try.side_effect = RuntimeError("db down test-pass")
        for passcode in ("nope", "test-pass"):
            out = io.StringIO()
            with (
                self.subTest(passcode),
                patch.object(main, "get_today") as get_today,
                redirect_stdout(out),
            ):
                response = self.client.get("/today", headers={"X-Passcode": passcode})
                self.check(response, 503, "Could not check the passcode. Try again")
                get_today.assert_not_called()
            self.assertIn("RuntimeError db down [redacted]", out.getvalue())

    def test_count_try_call(self):
        for allowed in (True, False):
            with patch.object(data_access, "db") as db:
                db.rpc.return_value.execute.return_value.data = allowed
                self.assertIs(data_access.count_try("1.1.1.1", "abc", True, 20, 900), allowed)
            db.rpc.assert_called_once_with("count_try", {
                "p_address": "1.1.1.1", "p_digest": "abc", "p_wrong": True, "p_max": 20, "p_seconds": 900,
            })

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

    def test_passcode_not_set(self):
        for value in ("", None):
            with self.subTest(value), patch.dict(os.environ):
                del os.environ["DEMO_PASSCODE"]
                if value is not None:
                    os.environ["DEMO_PASSCODE"] = value
                self.check(
                    self.client.get("/today", headers={"X-Passcode": ""}),
                    503,
                    "DEMO_PASSCODE is not set on the server",
                )

    @patch.object(main, "cleanup_photos", return_value=3)
    def test_cleanup(self, cleanup_photos):
        key = {"X-Cleanup-Key": "test-cleanup"}
        self.check(self.client.post("/cleanup"), 401, "Wrong cleanup key")
        for wrong in ("nope", "test-pass", "p\u00e9".encode("latin-1")):
            with self.subTest(wrong):
                response = self.client.post("/cleanup", headers={"X-Cleanup-Key": wrong})
                self.check(response, 401, "Wrong cleanup key")
        for value in ({}, {"CLEANUP_KEY": ""}):
            with self.subTest(value), patch.dict(os.environ):
                del os.environ["CLEANUP_KEY"]
                os.environ.update(value)
                response = self.client.post("/cleanup", headers={"X-Cleanup-Key": ""})
                self.check(response, 503, "CLEANUP_KEY is not set on the server")
        no_passcode = TestClient(main.app).post("/cleanup", headers={**key, "Origin": ORIGIN})
        self.check(no_passcode, 401, "Wrong passcode")
        cleanup_photos.assert_not_called()

        response = self.client.post("/cleanup", headers=key)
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
                "Access-Control-Request-Headers": "x-passcode,content-type",
            },
        )
        self.assertEqual(response.status_code, 200)
        self.assertIn("x-passcode", response.headers["access-control-allow-headers"].lower())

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
                        function.assert_called_with(days)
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
            with patch.object(main, "search_food", side_effect=ValueError("bad test-pass")):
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
                db.rpc.assert_called_once_with("save_meal", {"p_meal": row, "p_items": items})
                db.table.assert_not_called()

    def test_bad_request_id(self):
        with patch.object(main, "save_meal") as save_meal:
            response = self.client.post("/meals", json={**MEAL, "request_id": "nope"})
        self.assertEqual(response.status_code, 422)
        save_meal.assert_not_called()


if __name__ == "__main__":
    unittest.main()
