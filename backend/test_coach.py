# Run: python -m unittest test_coach
# The real ADK and Gemini library run. Only the HTTP answers of Gemini and the database are fake.
import io
import json
import os
import unittest
from contextlib import redirect_stdout
from datetime import datetime
from unittest.mock import patch

# setUpModule blocks the network in this file too
from test_backend import DUMMY_ENV, main, setUpModule

import httpx2
from fastapi.testclient import TestClient

from check_accounts import PLAN, PLAN_ITEM, RICE, SETTINGS, ok, refused
from features import coach
from features.coach import MODELS
from helpers import data_access
from test_accounts import A, B, FakeSupabase, make_token

BUSY = "Coach is busy, try again"


def says(*parts):
    return httpx2.Response(200, json={"candidates": [
        {"content": {"role": "model", "parts": list(parts)}, "finishReason": "STOP", "index": 0}
    ]})


def text(words):
    return says({"text": words})


def call(name, **args):
    return says({"functionCall": {"name": name, "args": args}})


def fails(status):
    return httpx2.Response(status, json={"error": {"code": status, "message": "no dummy-gemini", "status": "X"}})


class CoachTest(unittest.TestCase):
    def setUp(self):
        self.db = FakeSupabase()
        self.answers, self.sent = [], []
        test = self

        async def answer(transport, request):
            body = json.loads(await request.aread())
            test.timeouts = request.extensions["timeout"]
            test.sent.append((request.url.path.split("/")[-1].split(":")[0], body))
            reply = test.answers.pop(0)
            if isinstance(reply, Exception):
                raise reply
            reply.request = request
            return reply

        for fake in (
            patch.dict(os.environ, DUMMY_ENV),
            patch.object(data_access, "db", self.db),
            patch.object(httpx2.AsyncHTTPTransport, "handle_async_request", answer),
        ):
            fake.start()
            self.addCleanup(fake.stop)
        self.a, self.b = [
            TestClient(main.app, headers={"Authorization": f"Bearer {make_token(user)}"}) for user in (A, B)
        ]

    def ask(self, *answers, client=None, message="Hi", **extra):
        self.answers[:], self.sent[:] = answers, []
        self.log = io.StringIO()
        with redirect_stdout(self.log):
            return (client or self.a).post("/chat", json={"message": message, **extra})

    def tool(self, name, client=None, **args):
        """What the model gets back from a tool."""
        self.assertEqual(ok(self.ask(call(name, **args), text("Done"), client=client)), {"reply": "Done"})
        part = self.sent[1][1]["contents"][-1]["parts"][0]["functionResponse"]
        self.assertEqual(part["name"], name)
        return part["response"]

    def models(self):
        return [model for model, _ in self.sent]

    def fill(self, client, name, weight):
        now = datetime.now(data_access.PH_TIME).isoformat()
        ok(client.put("/settings", json={**SETTINGS, "weight_kg": weight}))
        ok(client.post("/weights", json={"weight_kg": weight - 1.5}))
        food = {**RICE, "name": f"{name} rice"}
        ok(client.post("/meals", json={"name": f"{name} lunch", "eaten_at": now, "price": weight, "items": [food, food]}))
        ok(client.post("/meal-plans", json={**PLAN, "items": [{**PLAN_ITEM, "dish": f"{name} old"}]}))
        plan = [{**PLAN_ITEM, "dish": f"{name} adobo"}, {**PLAN_ITEM, "day": 2, "calories": 200}]
        ok(client.post("/meal-plans", json={**PLAN, "items": plan}))

    def test_todays_meals(self):
        self.assertEqual(self.tool("todays_meals")["meals"], [])
        self.fill(self.a, "Ana", 80)
        result = self.tool("todays_meals")
        meal = result["meals"][0]
        self.assertEqual(set(meal), {"name", "meal_slot", "eaten_at", "price", "foods"})
        self.assertEqual((meal["name"], meal["price"]), ("Ana lunch", 80))
        self.assertEqual(meal["eaten_at"][:10], datetime.now(data_access.PH_TIME).date().isoformat())
        self.assertEqual(meal["foods"], [{**RICE, "name": "Ana rice"}] * 2)
        self.assertEqual(result["totals"], ok(self.a.get("/today")))

    def test_daily_targets(self):
        self.assertEqual(self.tool("daily_targets"), {"error": "The user has not set goals yet"})
        self.fill(self.a, "Ana", 80)
        saved = ok(self.a.get("/settings"))
        # no age, sex or height
        self.assertEqual(self.tool("daily_targets"), {"goal": "cut", "daily": saved["daily"], "weekly": saved["weekly"]})

    def test_recent_history(self):
        self.fill(self.a, "Ana", 80)
        for days in (7, 30):
            for sent in (days, float(days)):
                self.assertEqual(self.tool("recent_history", days=sent), ok(self.a.get(f"/history?days={days}")))
        self.assertEqual(self.tool("recent_history", days=10**9), {"error": "days must be 7 or 30"})

    def test_weight_trend(self):
        self.assertEqual(self.tool("weight_trend", days=7), {"error": "No weigh-ins in the last 7 days"})
        self.fill(self.a, "Ana", 80)
        result = self.tool("weight_trend", days=30)
        self.assertEqual([row["weight_kg"] for row in result["weights"]], [80, 78.5])
        self.assertEqual(result["change_kg"], -1.5)
        self.assertEqual(self.tool("weight_trend", days=30.0), result)
        self.assertEqual(self.tool("weight_trend", days=365), {"error": "days must be 7 or 30"})

    def test_current_meal_plan(self):
        self.assertEqual(self.tool("current_meal_plan"), {"error": "The user has no saved meal plan"})
        self.fill(self.a, "Ana", 80)
        result = self.tool("current_meal_plan")
        self.assertEqual([item["dish"] for item in result["items"]], ["Ana adobo", "Adobo"])  # the newest plan
        self.assertEqual({day: row["calories"] for day, row in result["day_totals"].items()}, {"1": 130, "2": 200})
        self.assertEqual(result["price"], 10)
        self.assertNotIn("id", result["plan"])

    def test_model_cannot_see_or_set_the_user(self):
        self.fill(self.a, "Ana", 80)
        self.fill(self.b, "Ben", 60)
        ok(self.ask(text("Secret of Ben"), client=self.b, message="Ben asks"))
        for name in ("todays_meals", "daily_targets", "recent_history", "weight_trend", "current_meal_plan"):
            args = {"days": 7} if name in ("recent_history", "weight_trend") else {}
            with self.subTest(name):
                own = self.tool(name, **args)
                self.assertNotEqual(own, self.tool(name, client=self.b, **args))
                tricks = {"user_id": B, "tool_context": {"user_id": B}}
                self.assertEqual(self.tool(name, **args, **tricks), own)
                # the model wrote B's id itself. Everything else it got must be free of B
                sent = json.dumps([self.sent[0][1], self.sent[1][1]["contents"][-1]])
                for word in ("Ben", A, B, "user_id", "tool_context"):
                    self.assertNotIn(word, sent)
        tools = [tool["name"] for group in self.sent[0][1]["tools"] for tool in group["functionDeclarations"]]
        self.assertEqual(tools, [tool.__name__ for tool in coach.TOOLS])
        # an id in the body or the address is ignored
        ok(self.ask(call("todays_meals"), text("ok"), user_id=B))
        self.assertNotIn("Ben", json.dumps(self.sent))

    def test_memory(self):
        ok(self.ask(text("Ben's reply"), client=self.b, message="Ben's message"))
        ok(self.ask(text("Eat rice"), message="  First  "))
        ok(self.ask(call("todays_meals"), text("Sure"), message="Second"))
        seen = [(row["role"], row["parts"][0]["text"]) for row in self.sent[0][1]["contents"]]
        self.assertEqual(seen, [("user", "First"), ("model", "Eat rice"), ("user", "Second")])
        # only words are kept, no tool results
        self.assertEqual(data_access.select_chat(A), [
            {"role": "user", "text": "First"}, {"role": "coach", "text": "Eat rice"},
            {"role": "user", "text": "Second"}, {"role": "coach", "text": "Sure"},
        ])
        self.assertEqual(len(data_access.select_chat(B)), 2)

    def test_memory_limit(self):
        for i in range(12):
            ok(self.ask(text("x" * 3000), message=f"m{i}"))
        chat = data_access.select_chat(A)
        self.assertEqual((len(chat), chat[0]["text"], len(chat[-1]["text"])), (20, "m2", 2000))
        self.assertEqual(len(self.db.rows["chat_memory"]), 1)

    def test_reply_survives_a_memory_error(self):
        with patch.object(coach, "upsert_chat", side_effect=RuntimeError("dummy-gemini")):
            self.assertEqual(ok(self.ask(text("Hello"))), {"reply": "Hello"})
        self.assertIn("Could not save the chat RuntimeError [redacted]", self.log.getvalue())

    def test_next_model(self):
        for bad in (
            fails(429), fails(500), fails(503), fails(504), fails(529), fails(404), fails(408),
            httpx2.ReadTimeout("slow"), httpx2.ConnectError("down"), httpx2.RemoteProtocolError("cut"),
        ):
            with self.subTest(repr(bad)):
                self.db.rows["daily_usage"].clear()
                self.assertEqual(ok(self.ask(bad, text("Hello"))), {"reply": "Hello"})
                self.assertEqual(self.models(), MODELS[:2])
                self.assertNotIn("dummy-gemini", self.log.getvalue())

    def test_next_model_in_the_middle(self):
        reply = self.ask(call("todays_meals"), fails(503), fails(429), text("Nothing yet"))
        self.assertEqual(ok(reply), {"reply": "Nothing yet"})
        self.assertEqual(self.models(), [MODELS[0], *MODELS[:3]])
        for _, body in self.sent[1:]:
            self.assertIn("functionResponse", body["contents"][-1]["parts"][0])

    def test_no_next_model_for_our_own_mistakes(self):
        for status in (400, 401, 403):
            with self.subTest(status):
                refused(self.ask(fails(status)), 503, BUSY)
                self.assertEqual(self.models(), MODELS[:1])

    def test_all_models_fail(self):
        refused(self.ask(*[fails(503) for _ in MODELS]), 503, BUSY)
        self.assertEqual(self.models(), MODELS)
        self.assertNotIn("dummy-gemini", self.log.getvalue())
        refused(self.ask(*[httpx2.ReadTimeout("slow") for _ in MODELS]), 503, BUSY)
        self.assertEqual(data_access.select_chat(A), [])

    def test_empty_or_blocked_reply(self):
        blocked = httpx2.Response(200, json={"promptFeedback": {"blockReason": "SAFETY"}})
        cut = json.loads(text("Half a").text)
        cut["candidates"][0]["finishReason"] = "MAX_TOKENS"
        for reply in (text(" "), says(), blocked, httpx2.Response(200, json=cut), says({"text": "hm", "thought": True})):
            refused(self.ask(reply), 503, BUSY)
        self.assertEqual(data_access.select_chat(A), [])

    def test_step_limit(self):
        reply = self.ask(*[call("todays_meals") for _ in range(9)])
        refused(reply, 503, "That question needs too many steps. Ask something smaller")
        self.assertEqual(len(self.sent), 4)
        self.assertEqual(data_access.select_chat(A), [])

    def test_time_limit_per_model(self):
        ok(self.ask(text("Hello")))
        self.assertEqual(set(self.timeouts.values()), {20})

    def test_time_limit(self):
        with patch.object(coach, "MAX_SECONDS", 0):
            refused(self.ask(text("late")), 503, BUSY)

    def test_bad_input_is_not_counted(self):
        for body in ({}, {"message": ""}, {"message": "  \n "}, {"message": "x" * 1001}, {"message": 5}):
            self.assertEqual(self.a.post("/chat", json=body).status_code, 422)
        self.assertEqual(self.db.rows["daily_usage"], [])
        ok(self.ask(text("ok"), message="x" * 1000))

    def test_daily_limit_stops_before_the_ai(self):
        self.db.insert("daily_usage", {"user_id": A, "day": self.db.today, "kind": "chat", "used": 20})
        refused(self.ask(), 429, "You used your 20 coach messages for today. Try again tomorrow")
        self.assertEqual(self.sent, [])


if __name__ == "__main__":
    unittest.main()
