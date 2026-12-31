from schema import Food

NUTRIENTS = ("calories", "protein", "carbs", "fats")


def scale_food(food, grams):
    factor = grams / food.grams

    return Food(
        name=food.name,
        grams=grams,
        calories=round(food.calories * factor, 1),
        protein=round(food.protein * factor, 1),
        carbs=round(food.carbs * factor, 1),
        fats=round(food.fats * factor, 1),
    )


def add_up(items):
    totals = {"calories": 0, "protein": 0, "carbs": 0, "fats": 0}

    for item in items:
        for key in totals:
            totals[key] += item[key]

    return {key: round(value, 1) for key, value in totals.items()}


def make_shopping_list(items):
    foods = {}

    for item in items:
        food = foods.setdefault(item["name"], {"name": item["name"], "grams": 0, "price": 0})
        food["grams"] += item["grams"]
        food["price"] += item["price"]

    return [
        {"name": food["name"], "grams": round(food["grams"], 1), "price": round(food["price"], 2)}
        for food in sorted(foods.values(), key=lambda food: food["name"].lower())
    ]


def resize_item(item, grams):
    factor = grams / item["grams"]
    # 2 decimals: a plan is fitted many times, so rounding errors would add up
    return {
        **item,
        "grams": grams,
        **{key: round(item[key] * factor, 2) for key in (*NUTRIENTS, "price")},
    }


def round_grams(grams):
    return max(1, round(grams)) if grams < 20 else round(grams / 5) * 5


def fit_day(free, locked, targets):
    """Return the new grams of each free food of one day."""
    keys = [key for key in NUTRIENTS if targets[key] > 0]
    left = targets["calories"] - sum(item["calories"] for item in locked)
    calories = sum(item["calories"] for item in free)
    factor = min(3, max(0.25, left / calories)) if calories else 1

    starts, limits, shares = [], [], []
    for item in free:
        start = item["grams"] * factor
        least, most = (40, 400) if item["grams"] >= 40 else (min(5, item["grams"]), 35)
        start = min(most, max(least, start))
        low, high = max(0.5, least / start), min(2, most / start)
        starts.append(start)
        limits.append((low, high))
        # part of each target that this food gives at its start size
        shares.append([item[key] * start / item["grams"] / targets[key] for key in keys])

    # how far the day is over (+) or under (-) each target, as a part of the target
    gaps = [
        sum(item[key] for item in locked) / targets[key] - 1 + sum(share[k] for share in shares)
        for k, key in enumerate(keys)
    ]
    # sizes are multiples of the start size. Each step sets one food to its best size
    # while the others stay. The small pull keeps sizes near the start.
    pull = 0.002
    sizes = [1] * len(free)
    for _ in range(200):
        moved = 0
        for i, share in enumerate(shares):
            best = pull + sum(s * (s * sizes[i] - gap) for s, gap in zip(share, gaps))
            best /= pull + sum(s * s for s in share)
            low, high = limits[i]
            best = min(high, max(low, best))
            gaps = [gap + s * (best - sizes[i]) for s, gap in zip(share, gaps)]
            moved = max(moved, abs(best - sizes[i]))
            sizes[i] = best
        if moved < 0.00001:  # settled, more rounds give the same grams
            break

    return [round_grams(start * size) for start, size in zip(starts, sizes)]


def fit_to_targets(items, targets, locks=()):
    locks = set(locks)
    fitted = [dict(item) for item in items]

    for day in {item["day"] for item in items}:
        places = [i for i, item in enumerate(items) if item["day"] == day]
        free = [i for i in places if i not in locks]
        locked = [items[i] for i in places if i in locks]

        for i, grams in zip(free, fit_day([items[i] for i in free], locked, targets)):
            fitted[i] = resize_item(items[i], grams)

    return fitted
