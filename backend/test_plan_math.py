# Run: python -m unittest test_plan_math
import copy
import unittest

from helpers.food_numbers import add_up, fit_to_targets, make_shopping_list

TARGETS = {"calories": 2200, "protein": 120, "carbs": 275, "fats": 61}


def item(name, grams, calories, protein, carbs, fats, price=10, day=1):
    return {
        "day": day, "meal_slot": "lunch", "dish": "Dish", "name": name, "grams": grams,
        "calories": calories, "protein": protein, "carbs": carbs, "fats": fats, "price": price,
    }


class ShoppingListTest(unittest.TestCase):
    def test_adds_up_per_name_and_sorts(self):
        items = [
            item("rice", 80, 292, 5.7, 64, 0.5, price=4.1),
            item("Chicken", 150, 258, 28, 0, 15, price=30),
            item("rice", 60, 219, 4.3, 48, 0.4, price=3.2, day=2),
        ]

        self.assertEqual(make_shopping_list(items), [
            {"name": "Chicken", "grams": 150, "price": 30},
            {"name": "rice", "grams": 140, "price": 7.3},
        ])

    def test_sort_ignores_case(self):
        items = [item(name, 100, 0, 0, 0, 0) for name in ("cabbage", "Beef", "apple")]
        self.assertEqual([i["name"] for i in make_shopping_list(items)], ["apple", "Beef", "cabbage"])

    def test_empty(self):
        self.assertEqual(make_shopping_list([]), [])


def rice(grams=300, day=1):
    return item("rice", grams, 3.65 * grams, 0.071 * grams, 0.8 * grams, 0.007 * grams, 0.05 * grams, day)


def chicken(grams=400, day=1):
    return item("chicken", grams, 1.2 * grams, 0.225 * grams, 0, 0.026 * grams, 0.2 * grams, day)


def oil(grams=30, day=1):
    return item("oil", grams, 8.84 * grams, 0, 0, grams, 0.1 * grams, day)


def salt(grams=5, day=1):
    return item("salt", grams, 0, 0, 0, 0, 0.03 * grams, day)


def pork_belly(grams, day=1):
    return item("pork belly", grams, 5.2 * grams, 0.09 * grams, 0, 0.53 * grams, 0.38 * grams, day)


def pechay(grams, day=1):
    return item("pechay", grams, 0.2 * grams, 0.015 * grams, 0.03 * grams, 0.002 * grams, 0.09 * grams, day)


def garlic(grams, day=1):
    return item("garlic", grams, 1.49 * grams, 0.064 * grams, 0.33 * grams, 0.005 * grams, 0.15 * grams, day)


class FitToTargetsTest(unittest.TestCase):
    def assert_close_to_target(self, items):
        self.assertAlmostEqual(add_up(items)["calories"], 2200, delta=110)

    def test_day_far_over_target(self):
        items = [rice(600), chicken(800), oil(90)]
        before = copy.deepcopy(items)

        fitted = fit_to_targets(items, TARGETS)

        self.assert_close_to_target(fitted)
        self.assertGreater(add_up(fitted)["protein"], 100)
        self.assertEqual([i["name"] for i in fitted], ["rice", "chicken", "oil"])
        self.assertEqual(items, before)

    def test_numbers_and_price_follow_grams(self):
        items = [rice(600), chicken(800), oil(90)]

        for old, new in zip(items, fit_to_targets(items, TARGETS)):
            self.assertNotEqual(new["grams"], old["grams"])
            for key in ("calories", "protein", "carbs", "fats", "price"):
                self.assertAlmostEqual(new[key], old[key] / old["grams"] * new["grams"], places=2)

    def test_rounds_to_5_g_or_1_g_when_small(self):
        for new in fit_to_targets([rice(333), chicken(477), oil(23), salt(3)], TARGETS):
            self.assertEqual(new["grams"] % (5 if new["grams"] >= 20 else 1), 0)
            self.assertGreaterEqual(new["grams"], 1)

    def test_locked_food_does_not_change(self):
        items = [rice(100), chicken(300), oil(30), rice(150), pork_belly(50)]

        fitted = fit_to_targets(items, TARGETS, locks=[1])

        self.assertEqual(fitted[1], items[1])
        self.assertNotEqual(fitted[0]["grams"], 100)
        self.assert_close_to_target(fitted)

    def test_locked_foods_alone_over_target(self):
        items = [rice(900), chicken(900), oil(100), rice(100), oil(16), rice(400)]

        fitted = fit_to_targets(items, TARGETS, locks=[0, 1, 2])

        self.assertEqual(fitted[:3], items[:3])
        self.assertEqual([i["grams"] for i in fitted[3:]], [40, 5, 50])

    def test_only_locked_foods(self):
        items = [rice(), oil()]
        self.assertEqual(fit_to_targets(items, TARGETS, locks=[0, 1]), items)

    def test_zero_calories(self):
        fitted = fit_to_targets([rice(), chicken(), oil(), salt()], TARGETS)
        self.assert_close_to_target(fitted)
        self.assertGreaterEqual(fitted[3]["grams"], 1)

        # nothing to scale: the salt keeps its size
        self.assertEqual(fit_to_targets([salt()], TARGETS), [salt()])

    def test_zero_target(self):
        fitted = fit_to_targets([rice(), chicken(), oil()], {**TARGETS, "carbs": 0, "fats": 0})
        self.assert_close_to_target(fitted)

    def test_days_are_separate(self):
        one, two = [rice(), chicken(), oil()], [rice(90, day=2), chicken(120, day=2)]
        mixed = [one[0], two[0], one[1], two[1], one[2]]

        fitted = fit_to_targets(mixed, TARGETS)

        self.assertEqual([fitted[0], fitted[2], fitted[4]], fit_to_targets(one, TARGETS))
        self.assertEqual([fitted[1], fitted[3]], fit_to_targets(two, TARGETS))

    def test_empty(self):
        self.assertEqual(fit_to_targets([], TARGETS), [])

    def test_meat_stays_sensible_after_many_fits(self):
        meat = chicken(100)

        for turn in range(20):
            # others swing between far too much and almost nothing
            others = [rice(700), oil(90)] if turn % 2 else [salt()]
            meat = fit_to_targets([meat, *others], TARGETS)[0]
            self.assertTrue(40 <= meat["grams"] <= 400, meat["grams"])

        for _ in range(20):
            meat = fit_to_targets([meat, rice(900), oil(100)], TARGETS, locks=[1, 2])[0]
        self.assertEqual(meat["grams"], 40)
        self.assertAlmostEqual(meat["calories"], 48, delta=0.5)

    def test_small_foods_stay_small_after_many_fits(self):
        small = [garlic(5), oil(10), salt(2), garlic(39)]

        for turn in range(20):
            # others swing between almost nothing and far too much
            others, locks = ([rice(900), oil(100)], [4, 5]) if turn % 2 else ([pechay(50)], [])
            small = fit_to_targets([*small, *others], TARGETS, locks)[:4]
            for food, least in zip(small, (5, 5, 2, 5)):
                self.assertTrue(least <= food["grams"] <= 35, (food["name"], food["grams"]))

    def test_grows_at_most_3_times_then_2_times(self):
        self.assertEqual(fit_to_targets([rice(50)], TARGETS)[0]["grams"], 300)

    def test_never_below_1_g(self):
        self.assertEqual(fit_to_targets([salt(0.4)], TARGETS)[0]["grams"], 1)

    def test_foods_stay_near_their_start(self):
        # vegetables barely change the totals, so only the pull stops them from doubling
        fitted = fit_to_targets([rice(300), chicken(400), oil(30), pechay(100)], TARGETS)
        self.assertEqual([i["grams"] for i in fitted], [350, 400, 35, 185])

    def test_runs_until_the_grams_settle(self):
        # the same food twice settles slowly: 100 rounds still give other grams
        items = [rice(100), chicken(300), oil(30), rice(150), pork_belly(50)]
        fitted = fit_to_targets(items, TARGETS, locks=[1])
        self.assertEqual([i["grams"] for i in fitted], [140, 300, 18, 220, 65])
