# Run: python -m unittest test_backend
import io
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
    from features import cleanup
    from helpers import USDA_client, ai_client, data_access, web_client

from fastapi.testclient import TestClient
from pydantic import BaseModel, ValidationError

from helpers.food_numbers import add_up, scale_food
from redact import redact
from schema import Food, Meal

RICE = {"name": "rice", "grams": 100, "calories": 130, "protein": 2.7, "carbs": 28, "fats": 0.3}
MEAL = {"name": "Lunch", "meal_slot": "lunch", "eaten_at": "2026-01-01T12:00:00+08:00", "items": [RICE]}
ORIGIN = "http://localhost:3000"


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
        for change in ({"grams": 0}, {"calories": -1}, {"fats": float("inf")}, {"protein": float("nan")}):
            with self.subTest(change), self.assertRaises(ValidationError):
                Food(**{**RICE, **change})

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


class EndpointTest(unittest.TestCase):
    def setUp(self):
        env = patch.dict(os.environ, DUMMY_ENV)
        env.start()
        self.addCleanup(env.stop)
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
        ]
        with patch.object(main, "save_meal") as save_meal:
            for path, body in bodies:
                with self.subTest(body):
                    response = self.client.post(path, content=body, headers={"Content-Type": "application/json"})
                    self.assertEqual(response.status_code, 422)
                    self.assertEqual(set(response.json()["detail"][0]), {"type", "loc", "msg"})
                    self.assertEqual(response.headers["access-control-allow-origin"], ORIGIN)
        save_meal.assert_not_called()

        too_big = {"food": {**RICE, "grams": 1}, "grams": 1e308}
        self.check(self.client.post("/foods/scale", json=too_big), 400, "These grams do not work for this food")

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

    def test_search_and_ai_failures(self):
        out = io.StringIO()
        with redirect_stdout(out):
            with patch.object(main, "search_food", side_effect=ValueError("bad test-pass")):
                self.check(self.client.get("/foods/search?query=x"), 502, "Food search failed")
            with patch.object(main, "analyze_meal", side_effect=RuntimeError("AI down")):
                self.check(self.client.post("/meals/analyze", data={"text": "x"}), 503, "AI is busy, try again")
        self.assertIn("Food search failed ValueError bad [redacted]", out.getvalue())

    def test_insert_meal_is_one_call(self):
        with patch.object(data_access, "db") as db:
            db.rpc.return_value.execute.return_value.data = 7
            self.assertEqual(data_access.insert_meal(Meal(**MEAL)), 7)

        row = {**MEAL, "photo_path": None, "price": None}
        items = row.pop("items")
        db.rpc.assert_called_once_with("save_meal", {"p_meal": row, "p_items": items})
        db.table.assert_not_called()


if __name__ == "__main__":
    unittest.main()
