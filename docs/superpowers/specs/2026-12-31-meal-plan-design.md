# Meal plan design (Section F)

Status: approved 2026-12-31. The user then asked to fix the known limits (fat, prices, repeated dishes, no second reviewer). Those fixes are included below.

## Why
Plan a week of home-cooked Filipino meals that fits a peso budget and the targets in Settings, and know what to buy.

## Goals
- Pick budget, meal slots and variety. Get a 7-day plan.
- Each meal has a dish name and its ingredients: grams, calories, protein, carbs, fats, price.
- Swap, lock, reshuffle or remake until confirm. Nothing is saved before that.
- Confirm saves the plan. A saved plan shows its shopping list and can be deleted.
- Foods list: add, change, delete. Typed prices win. Disliked foods are never used. Liked foods are used more.

## Not included
Editing a saved plan, logging a planned meal as eaten, real calendar dates (days are Day 1 to Day 7), recipes, ticking off the shopping list.

## It fails if
- Portions are tiny or silly.
- A disliked food appears.
- The plan goes over budget and does not say so.

## Approaches
- **A. One AI call for the week. Picked by the user.** Fast, few calls, same numbers for a food all week. A broken answer means the whole week is retried.
- **B. One AI call per day.** A failure loses only one day, but it uses 7 times the calls and budget and variety are hard to control.
- **C. Code picks the foods.** Rejected earlier in `docs/DECISIONS.md`: tiny portions.

## Tested on real AI plans (target 2200 kcal, 120 g protein)
- A week took 10 to 14 seconds, plus 4 to 8 seconds for USDA.
- Without portion rules in the prompt, one plan was about double the calories. The prompt must give portion sizes and ask for a protein food in each main meal.
- With them, 14 of 14 days ended at 2006 to 2179 kcal and 115 to 133 g protein. Fat was sometimes low (39 g of 61 g).
- USDA's first match was wrong at times ("sweet potato leaves" for sweet potato). The calorie check below caught it.
- Asking for 5 to 15 g cooking oil per main meal fixed the fat: 61 to 76 g in the last three weeks tested.
- Asking for exactly 2, 4 or 7 meals per slot, spread over the week by code, worked every time.
- Without real prices the AI guessed low (bangus 180 to 200 pesos; Metro Manila average 244 to 269). With two web searches (3 seconds) in the prompt it used real ones. It once used the price of a tray of eggs as a price per kg.
- Protein was 85 to 109 g on 3 of 14 different days when fatty meals met on one day. Pairing them with lean meals is the fix, still to be tested.
- One answer used an ingredient (ginger) that was missing from its own food list.
- The AI did not follow "4 dishes per slot". It returned 28 different dish names.

## Data
One plan item, everywhere (AI result, screen, database):
`day` 1 to 7, `meal_slot`, `dish`, `name`, `grams`, `calories`, `protein`, `carbs`, `fats`, `price`.
A plan is a flat list of items. A meal is the items with the same day and slot. Grams are raw, as bought.

Saved foods hold numbers per 100 g and `price_per_kg`. Only the name is required. The four nutrition numbers are given together or not at all. `preference` is `liked`, `disliked` or empty.

## SQL (user runs it, added to `backend/migration.sql`)
- `plan_items`: add column `dish text not null default ''`.
- New function `save_plan(p_plan jsonb, p_items jsonb)`, same style and permissions as `save_meal`.
- Turn on Row Level Security on `foods`, `meal_plans`, `plan_items` (safe to run again).

## Generate
`POST /meal-plans/generate`: `budget`, `slots`, `variety` (`low`, `medium`, `high`), `mode` (`new` or `reshuffle`), `last_plan` (items), `locks` (positions in `last_plan`).
Returns items, daily targets, total price.

1. Load targets and saved foods. No settings: 409 "Set your goals first".
2. Search the web twice for this month's Metro Manila prices (meat, fish, rice, eggs; then vegetables, fruit, oil). If it fails, go on without them.
   Ask the AI for `foods` (each ingredient once: per 100 g raw, price per kg, USDA search words) and `meals` (slot, dish, ingredient names and grams). The prompt has the targets, budget, slots, variety, liked and disliked foods, saved food names, locked items, web prices and portion rules: a lean protein food of 100 to 200 g and 5 to 15 g oil in each main meal, 60 to 90 g raw rice, fatty cuts in at most one meal in four, 30 eggs weigh about 1.7 kg. Each AI call may take 40 seconds, and one request with its fallbacks 60.
3. Put the locked foods in, then check the answer: the right number of meals per slot, every ingredient is in `foods` (one under 20 g is just left out), no disliked food. Match disliked foods by whole words, so "egg" does not block "eggplant". The first answer must be fully right, else ask once more. From the second answer, leave out bad, repeated and extra meals and repeat the good ones. It is only an error if a slot has no good meal, a meal around a locked food is missing, or a food in the meals has cooked numbers. Locked foods do not need to be in `foods`.
   A dish with an empty name, or with a disliked food in its name, is named after its two biggest foods.
4. Numbers per food: saved food, then USDA, then the AI guess. Use USDA only if the result's name has every word of the search (except "raw"), its calories are within 25% (or 20 kcal) of the guess, and protein, carbs and fat are each within 12 g. If USDA is down, use the guess.
   All grams, numbers and prices are for raw food as bought. Refuse a food in the meals that is searched as "cooked", and rice under 300 kcal per 100 g, unless the user saved numbers for it.
   Price: the saved price, otherwise the AI's price, based on the web prices.
5. `keep_locks`: a fully locked meal stays the same. In a partly locked meal, the locked foods stay and the AI builds around them.
6. `fit_to_targets`, per day: scale unlocked foods so the day meets the calories, then adjust each food between half and double to get close to all four targets. Locked grams never change. A food of 40 g or more stays between 40 and 400 g, and a smaller one (oil, garlic, soy sauce) between 5 g (or its own size, if less) and 35 g, so portions stay sensible after many reshuffles. Round to 5 g (1 g for foods under 20 g).

**Reshuffle** makes no AI call. It moves unlocked meals to other days in the same slot, then fits the grams again. Code tries 200 random orders and keeps the one whose weakest day has the most protein per calorie, and that differs from the current plan if possible. If an unlocked food is now disliked, it asks the user to swap or remake. A meal with any lock does not move. **Remake** is `new` with the last plan and locks.

**Variety** is different dishes per slot in the week: low 2, medium 4, high 7. The AI writes only that many meals per slot and code spreads them over the 7 days with the same 200-order search as Reshuffle. Locked dishes count toward the number, with at least 1 new dish per slot. Locked meals keep their day.

**Slots:** the chosen slots together cover the full daily target.

**Over budget:** show the plan and the amount over. Do not shrink food.

## Swap
`POST /meal-plans/swap`: items, locks, old food name, new food (per 100 g, price per kg).
Replaces the food in all unlocked places in the week. It starts at the same calories as the old food, but at most 300 g (same grams if the new food has 0 calories), then fits those days again. Disliked foods are not offered. The new food comes from the foods list or USDA search. A food with no price asks for one. The dish name stays the same.

## Save, list, open, delete
- `POST /meal-plans`: budget, slots, variety, items. The server adds the daily targets. Saved in one database call.
- `GET /meal-plans`: newest first: date, budget, total price.
- `GET /meal-plans/{id}`: items and shopping list. The list is added up from the items (grams and price per food), not stored. Unknown id: 404.
- `DELETE /meal-plans/{id}`: deletes the items, then the plan. If the second step fails, trying again finishes it.

## Screens
A "Meal plan" button on Home. Same look as the other pages (`DESIGN.md`).

    Meal plan                      My foods
    Budget  ₱1500
    [x] Breakfast [x] Lunch [x] Dinner [ ] Snack ...
    Variety  Low | Medium | High
    [ Make my plan ]
    Saved plans:  Dec 31  ₱1,040  >

    Day 1 | 2 | 3 | 4 | 5 | 6 | 7
    ₱1,040 of ₱1,500      2,150 / 2,200 kcal
    Lunch: Chicken adobo               [lock]
      Chicken  150 g  258 kcal  ₱30    [lock] [swap]
      Rice      80 g  292 kcal  ₱4     [lock] [swap]
    [ Reshuffle ] [ Remake ] [ Save plan ]

- While waiting: "Making your plan. This can take a minute."
- An unsaved plan stays while the app is open. Reloading the page loses it.
- Prices not typed by the user are estimates. The page says so once.
- Deleting a plan or a food asks first.

## Changes to `docs/ARCHITECTURE.md` (approved with this design)
The `dish` column, the `save_plan` SQL function, and the `mode` field on generate.

## Order of work
1. Foods list (backend). 2. Generate, reshuffle, swap. 3. SQL, save, list, open, delete. 4. Screens. Each job goes to a builder, then a checker.

## Left to the builder
File names inside the existing layout, prompt wording, exact error text, small layout choices.
