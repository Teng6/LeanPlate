# ARCHITECTURE: LeanPlate

## System
| Part | Tool | Host |
|---|---|---|
| Screens | Next.js | Vercel |
| Backend | Python, FastAPI | Render |
| Database and photos | Supabase | Supabase |
| AI | Gemini API | Google |
| Food data | USDA FoodData Central, Tavily Search | USDA, Tavily |
| Daily cleanup | GitHub Actions | GitHub |

The screens talk only to the backend. Only the backend holds secret keys.

## Backend layout
- **Features:** meal logging, meal planning (with foods), progress, settings, cleanup.
- **Helpers:** AI client, USDA client, Web client, Food Numbers (math only), Targets, Data Access.
- Features call helpers directly. Helpers do not call each other.
- `redact(value)` in `backend/redact.py` takes keys out of text before it is printed to the server log.

## Rules
- AI models in order: `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-helium`, `gemini-4-hydrogen`, `gemini-3.8-flash`, `gemini-3.6-flash` (`MODELS` in `backend/helpers/ai_client.py`). Each call may take 20 seconds (40 for a meal plan), and all calls together 60 seconds. If all fail, show an error.
- Nothing is saved until the user confirms.
- A meal and its foods are saved together by the SQL function `save_meal`. If one part fails, nothing is saved.
- The app sends a `request_id` (a UUID) with a meal or plan, and the same one when it saves again. The second save replaces the first and returns the same id, even if it was changed. Without an id, every save adds a new row.
- Every endpoint needs the shared passcode in the `X-Passcode` header. It must match `DEMO_PASSCODE` on the server. Wrong or missing: 401. Not set on the server: 503.
- After 20 different wrong passcodes in 15 minutes from one address: 429, even for the right passcode, until the old tries are 15 minutes old. IPv6 addresses with the same first 64 bits count as one. The same wrong passcode counts once, and an empty one is not counted. The tries are in the `wrong_tries` table, as a hash made with `SUPABASE_SECRET_KEY`, never the passcode. If the database cannot be asked: 503.
- Limits: a food in a meal may have at most 10000 g, 10000 kcal and 10000 g of each macro. A meal price may be at most 100000. Above that: 422. If `/foods/scale` goes above it: 400, and the message says why.
- Photos must be JPEG, PNG or WebP, and 10 MB or smaller.
- Packaged-food numbers use saved foods when available, then web search, then an AI estimate.
- Days follow Philippine time.
- Meal photos are kept for 1 week.
- Turn on Row Level Security on every Supabase table.

- Meal plan numbers: saved foods, then USDA if its calories are close to the AI guess, then the AI guess. Prices: saved prices, then the AI's price based on a web search.
- Food names match by whole words, without plural endings: "berry" matches "berries". A disliked food also blocks longer names with all its words: "Chicken" blocks "Chicken thigh". This rule is only in the backend.
- The AI must give numbers for raw food. Refused as cooked: rice with 15 g carbs or more and 80 to under 300 kcal (but not ready-made rice foods, such as rice cake or noodles), and chicken with more than 24 g protein and more than 29 g protein and fat together. Also any food with "cooked" in its USDA search words, except "fully cooked".
- A plan is a flat list of items. `locks` are positions in that list.
- A plan keeps the `targets` it was made for. Swap and save get them from the app, so a goal changed later does not matter. Generate and reshuffle use the current goals.

## Tables
| Table | Columns |
|---|---|
| meals | id, name, meal_slot, eaten_at, photo_path, price, request_id (unique, may be empty) |
| food_items | id, meal_id (to meals), name, grams, calories, protein, carbs, fats |
| foods | id, name, calories, protein, carbs, fats, price_per_kg, preference |
| settings | id, sex, age, height_cm, weight_kg, activity, goal, height_unit, weight_unit, custom_calories (whole number, may be empty) |
| weight_logs | id, weight_kg, logged_at |
| meal_plans | id, created_at, weekly_budget, meal_slots (list), variety, daily_calories, daily_protein, daily_carbs, daily_fats, request_id (unique, may be empty) |
| plan_items | id, plan_id (to meal_plans), day, meal_slot, dish, name, grams, calories, protein, carbs, fats, price |
| wrong_tries | address, digest, tried_at (address and digest are the key) |

`meal_slot`: breakfast, lunch, dinner, snack, pre_workout, post_workout.

## SQL functions
| Function | What it does |
|---|---|
| `save_meal(p_meal jsonb, p_items jsonb)` | Adds one `meals` row and its `food_items` rows in one transaction. Returns the meal id. If the `request_id` is already saved, it replaces that meal and its foods. Only the backend key may call it. The SQL is in `backend/migration.sql`. |
| `save_plan(p_plan jsonb, p_items jsonb)` | The same for one `meal_plans` row and its `plan_items` rows. Returns the plan id. |
| `count_try(p_address text, p_digest text, p_wrong boolean, p_max int, p_seconds int)` | Deletes wrong tries older than `p_seconds`. Returns false if the address still has `p_max` or more. Otherwise saves a wrong try and returns true. Only the backend key may call it. |

## Targets
- Maintenance: Mifflin-St Jeor, times activity (sedentary 1.2, light 1.375, moderate 1.55, heavy 1.725).
- Cut: minus 500. Bulk: plus 300.
- Protein: 1.6 g per kg. Fat: 25% of calories. Carbs: the rest.
- Weight used: average of weigh-ins from the last 7 days. If there are none, the weight in settings.
- Minimum calories, for both goals: 1200 female, 1500 male. Fat and carbs use the final calories.
- `custom_calories` in settings is the user's own daily number. If set, it replaces the calculated calories, also for fat, carbs and the weekly target. Protein stays 1.6 g per kg. Empty means use the calculated number. It must be a whole number from the minimum above to 10,000. Other values: 422.
- Results are whole numbers. Carbs never go below 0.
- Weekly target is daily times 7. It is calculated, not saved.
- `weight_kg` in settings is always the latest weight. The weigh-in is saved before the settings, so trying again after an error cannot lose it.

## Endpoints
### Meal logging
| Endpoint | What it does |
|---|---|
| POST /meals/analyze | Photo, text or both, plus current food list. Returns the updated list. Saves nothing. |
| GET /foods/search | Find a food in USDA. `hide_disliked=true` leaves out disliked foods. |
| POST /foods/scale | Food and grams. Returns new numbers. Over the limits: 400. |
| POST /photos | Save the photo on confirm. |
| POST /meals | Save the confirmed meal. `request_id` is optional. The same one again replaces the meal and returns its id. |
| GET /today | Today's totals. Meals dated after today are not counted. |

### Meal plan and foods
| Endpoint | What it does |
|---|---|
| POST /meal-plans/generate | Budget, slots, variety, mode (`new` or `reshuffle`), locks, last plan. Returns a 7-day plan. Reshuffle makes no AI call. Saves nothing. |
| POST /meal-plans/swap | Swap a food, get new numbers. Needs the plan's `targets`. Saves nothing. |
| POST /meal-plans | Confirm and save. Needs the plan's `targets`. `request_id` is optional. The same one again replaces the plan and returns its id. |
| GET /meal-plans | List saved plans: id, date, budget, meal slots, variety, price. |
| GET /meal-plans/{id} | Plan and shopping list. |
| DELETE /meal-plans/{id} | Delete a plan. |
| GET /foods | List saved foods. `hide_disliked=true` leaves out disliked foods. |
| POST /foods | Add a food. |
| PUT /foods/{id} | Change a food or its price. |
| DELETE /foods/{id} | Delete a food. |

### Settings, progress, cleanup
| Endpoint | What it does |
|---|---|
| GET /settings | Info, `daily` and `weekly` targets in use, and `calculated_calories` (the calculated daily number, also when `custom_calories` is set). All null if never saved. |
| PUT /settings | Save info, goal, units, `custom_calories` (empty or left out clears it). Returns the same as GET. Adds a weigh-in on the first save or when the weight changes. |
| GET /history?days=7 or 30 | Calories, macros, money spent per day. One entry per day, oldest first, ending today. Empty days are 0. Other `days` values: 422. |
| GET /weights?days=7 or 30 | Weigh-ins, oldest first. Other `days` values: 422. |
| POST /weights | Add a weigh-in (30 to 300 kg). Also updates the weight in settings, if saved. |
| POST /cleanup | Delete photos older than 1 week. Needs the passcode and the cleanup key (`X-Cleanup-Key` header, must match `CLEANUP_KEY` on the server). Returns how many were deleted. GitHub runs it daily. |

## Functions
### Meal logging
`analyze_meal(photo, text, current_foods)`, `search_food(query, hide_disliked)`, `scale_food(food, grams)`, `store_photo(photo)`, `save_meal(meal)`, `get_today()`

### Meal planning
`generate_plan(budget, slots, variety, mode, locks, last_plan)`, `keep_locks(new_plan, last_plan, locks, disliked)`, `arrange_days(items, locks)`, `swap_food(plan, locks, old_food, new_food, targets)`, `save_plan(plan)`, `list_plans()`, `get_plan(plan_id)`, `delete_plan(plan_id)`, `list_foods(hide_disliked)`, `remove_disliked(foods, saved)`, `add_food(food)`, `update_food(food_id, food)`, `delete_food(food_id)`

### Settings and progress
`get_settings()`, `save_settings(settings)`, `get_history(days)`, `get_weights(days)`, `add_weight(weight_kg)`

### Cleanup
`check_cleanup_key(key)`, `cleanup_photos()`

### Helpers
| Helper | Functions |
|---|---|
| AI client | `ask_gemini(input, prompt, schema, tools, functions, seconds)` |
| USDA client | `search_usda(query)` |
| Web client | `search_web(query)` |
| Food Numbers | `scale_food(food, grams)`, `add_up(items)`, `fit_to_targets(items, targets, locks)`, `make_shopping_list(items)` |
| Targets | `calc_targets(settings)`, `average_weight(weights)` |
| Data Access | `count_try(address, digest, wrong, max_tries, seconds)`, `upload_photo(photo)`, `insert_meal(meal)`, `select_meals(days)`, `select_old_photos()`, `remove_photos(paths)`, `select_settings()`, `upsert_settings(settings)`, `select_weights(days)`, `insert_weight(weight_kg)`, `select_foods()`, `insert_food(food)`, `update_food_row(food_id, changes)`, `delete_food_row(food_id)`, `insert_plan(plan)`, `select_plans()`, `select_plan(plan_id)`, `delete_plan_row(plan_id)` |

## Risk
- No logins yet, only one shared passcode. Anyone who has it can see and add all meals and use up the Gemini limit.
- The limit on wrong tries is per address, and someone can use many addresses, so still use a long, random passcode. Change it if it leaks.
- Every request with a passcode asks the database first. If the database is down, nobody gets in.
- `/docs` and `/openapi.json` open without the passcode. They show the list of endpoints, not data.
- If saving the meal fails after the photo was uploaded, the photo stays in the bucket until cleanup deletes it after 1 week.
