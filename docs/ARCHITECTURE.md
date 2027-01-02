# ARCHITECTURE: LeanPlate

## System
| Part | Tool | Host |
|---|---|---|
| Screens | Next.js | Vercel |
| Backend | Python, FastAPI | Render |
| Database and photos | Supabase | Supabase |
| AI | Gemini API. The chat coach also uses Google ADK, inside the backend | Google |
| Food data | USDA FoodData Central, Tavily Search | USDA, Tavily |
| Daily cleanup | GitHub Actions | GitHub |

The screens talk only to the backend. Only the backend holds secret keys.

## Backend layout
- **Features:** meal logging, meal planning (with foods), progress, settings, chat coach, limits, account, cleanup.
- **Helpers:** AI client, USDA client, Web client, Food Numbers (math only), Targets, Data Access.
- Features call helpers directly. Helpers do not call each other.
- `redact(value)` in `backend/redact.py` takes keys out of text before it is printed to the server log.

## Rules
- AI models in order: `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-helium`, `gemini-4-hydrogen`, `gemini-3.8-flash`, `gemini-3.6-flash` (`MODELS` in `backend/helpers/ai_client.py`). Each call may take 20 seconds (40 for a meal plan), and all calls together 60 seconds. If all fail, show an error.
- Nothing is saved until the user confirms.
- A meal and its foods are saved together by the SQL function `save_meal`. If one part fails, nothing is saved.
- The app sends a `request_id` (a UUID) with a meal or plan, and the same one when it saves again. The second save replaces the user's first and returns the same id, even if it was changed. Without an id, every save adds a new row.
- Login is Supabase Auth: Google, or email and password. The screens use the Supabase library only for the login.
- Every endpoint needs `Authorization: Bearer <login token>`, except `/cleanup`. The backend checks the token's signature and takes the user id from it. A `user_id` sent by the app is ignored. Missing or bad token: 401. Supabase cannot be asked: 503.
- The backend uses the secret key, which skips Row Level Security. So every function in Data Access that touches user data takes `user_id` first, and filters every read, change and delete by it.
- Daily limits per user, in Philippine time. The numbers are in `backend/features/limits.py`. Over the limit: 429. One request counts once, also if it makes several calls inside or fails. A request with wrong input is not counted.

| Limit | Per day | Endpoints |
|---|---|---|
| AI | 20 | POST /meals/analyze (Gemini, Tavily), POST /meal-plans/generate with mode `new` (Gemini, Tavily) |
| Photo uploads | 20 | POST /photos |
| Food searches | 50 | GET /foods/search |
| Coach messages | 20 | POST /chat |

- Chat coach (`backend/features/coach.py`): it can only read, with five tools. The user id goes from the login token to ADK, and the tools read it there. The AI cannot see or set it.
- Chat coach models: the same list. A busy, slow, lost or removed model is skipped (429, 500, 502, 503, 504, 529, 404, 408, or no connection). One message: at most 4 AI answers, each on the first model that works, 20 seconds per model and 60 seconds in total for the AI. A slow database read can add to that. ADK's `FallbackModel` is experimental, so `google-adk` has a fixed version. Run `test_coach.py` before you change it.
- Chat memory: the last 20 messages per user, words only, a reply up to 2000 characters. Tool results are not kept, so the coach reads fresh numbers every time.
- A photo's name starts with the user id. A meal with another photo name: 400.
- Limits: a food in a meal may have at most 10000 g, 10000 kcal and 10000 g of each macro. A meal price may be at most 100000. Above that: 422. If `/foods/scale` goes above it: 400, and the message says why.
- Photos must be JPEG, PNG or WebP, and 10 MB or smaller.
- Packaged-food numbers use saved foods when available, then web search, then an AI estimate.
- Days follow Philippine time.
- Meal photos are kept for 1 week.
- Turn on Row Level Security on every Supabase table, with no policies. The browser key can open no table.

- Meal plan numbers: saved foods, then USDA if its calories are close to the AI guess, then the AI guess. Prices: saved prices, then the AI's price based on a web search.
- Food names match by whole words, without plural endings: "berry" matches "berries". A disliked food also blocks longer names with all its words: "Chicken" blocks "Chicken thigh". This rule is only in the backend.
- The AI must give numbers for raw food. Refused as cooked: rice with 15 g carbs or more and 80 to under 300 kcal (but not ready-made rice foods, such as rice cake or noodles), and chicken with more than 24 g protein and more than 29 g protein and fat together. Also any food with "cooked" in its USDA search words, except "fully cooked".
- A plan is a flat list of items. `locks` are positions in that list.
- A plan keeps the `targets` it was made for. Swap and save get them from the app, so a goal changed later does not matter. Generate and reshuffle use the current goals.

## Tables
| Table | Columns |
|---|---|
| meals | id, user_id, name, meal_slot, eaten_at, photo_path, price, request_id (unique per user, may be empty) |
| food_items | id, meal_id (to meals), name, grams, calories, protein, carbs, fats |
| foods | id, user_id, name (unique per user), calories, protein, carbs, fats, price_per_kg, preference |
| settings | id, user_id (unique), sex, age, height_cm, weight_kg, activity, goal, height_unit, weight_unit, custom_calories (whole number, may be empty) |
| weight_logs | id, user_id, weight_kg, logged_at |
| meal_plans | id, user_id, created_at, weekly_budget, meal_slots (list), variety, daily_calories, daily_protein, daily_carbs, daily_fats, request_id (unique per user, may be empty) |
| plan_items | id, plan_id (to meal_plans), day, meal_slot, dish, name, grams, calories, protein, carbs, fats, price |
| chat_memory | user_id (the key), messages (list of `role` and `text`, oldest first) |
| daily_usage | user_id, day, kind (`ai`, `photo`, `search`, `chat`), used (the first three are the key) |

`user_id` points to `auth.users`. Deleting a user deletes their rows. Deleting a meal or plan deletes its items.
The old table `wrong_tries` is not used any more.

`meal_slot`: breakfast, lunch, dinner, snack, pre_workout, post_workout.

## SQL functions
| Function | What it does |
|---|---|
| `save_meal(p_user_id uuid, p_meal jsonb, p_items jsonb)` | Adds one `meals` row and its `food_items` rows in one transaction. Returns the meal id. If the user already saved this `request_id`, it replaces that meal and its foods. Only the backend key may call it. The SQL is in `backend/migration.sql`. |
| `save_plan(p_user_id uuid, p_plan jsonb, p_items jsonb)` | The same for one `meal_plans` row and its `plan_items` rows. Returns the plan id. |
| `count_use(p_user_id uuid, p_kind text, p_max int)` | Counts one use today and returns true. Returns false if the user already has `p_max`. Only the backend key may call it. |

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
| GET /meals?days=7 or 30 | Saved meals with their foods, newest first. Other `days` values: 422. |
| PUT /meals/{id} | Change a saved meal. Keeps its date, and its photo if `photo_path` is empty. Not found: 404. |
| DELETE /meals/{id} | Delete a saved meal. Not found: 404. |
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

### Chat coach
| Endpoint | What it does |
|---|---|
| POST /chat | `message` (1 to 1000 characters). Returns `reply`. All models fail, or too many steps: 503. |

### Settings, progress, cleanup
| Endpoint | What it does |
|---|---|
| GET /settings | Info, `daily` and `weekly` targets in use, and `calculated_calories` (the calculated daily number, also when `custom_calories` is set). All null if never saved. |
| PUT /settings | Save info, goal, units, `custom_calories` (empty or left out clears it). Returns the same as GET. Adds a weigh-in on the first save or when the weight changes. |
| GET /history?days=7 or 30 | Calories, macros, money spent per day. One entry per day, oldest first, ending today. Empty days are 0. Other `days` values: 422. |
| GET /weights?days=7 or 30 | Weigh-ins, oldest first. Other `days` values: 422. |
| POST /weights | Add a weigh-in (30 to 300 kg). Also updates the weight in settings, if saved. |
| DELETE /account | Delete the user's photos, rows and login. If a step fails, trying again finishes it. |
| POST /cleanup | Delete photos older than 1 week. Needs only the cleanup key (`X-Cleanup-Key` header, must match `CLEANUP_KEY` on the server), no login. Returns how many were deleted. GitHub runs it daily. |

## Functions
`user_id` comes from `check_user` in `main.py`.

### Meal logging
`analyze_meal(user_id, photo, text, current_foods)`, `search_food(user_id, query, hide_disliked)`, `scale_food(food, grams)`, `store_photo(user_id, photo)`, `save_meal(user_id, meal)`, `list_meals(user_id, days)`, `update_meal(user_id, meal_id, meal)`, `delete_meal(user_id, meal_id)`, `get_today(user_id)`

### Meal planning
`generate_plan(user_id, budget, slots, variety, mode, locks, last_plan)`, `keep_locks(new_plan, last_plan, locks, disliked)`, `arrange_days(items, locks)`, `swap_food(plan, locks, old_food, new_food, targets)`, `save_plan(user_id, plan)`, `list_plans(user_id)`, `get_plan(user_id, plan_id)`, `delete_plan(user_id, plan_id)`, `list_foods(user_id, hide_disliked)`, `remove_disliked(foods, saved)`, `add_food(user_id, food)`, `update_food(user_id, food_id, food)`, `delete_food(user_id, food_id)`

### Settings and progress
`get_settings(user_id)`, `save_settings(user_id, settings)`, `get_history(user_id, days)`, `get_weights(user_id, days)`, `add_weight(user_id, weight_kg)`

### Chat coach
`ask_coach(user_id, message)`. Tools for the AI: `todays_meals()`, `daily_targets()`, `recent_history(days)`, `weight_trend(days)`, `current_meal_plan()`

### Limits and account
`check_limit(user_id, kind)`, `delete_account(user_id)`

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
| Data Access | `check_token(token)`, `delete_user(user_id)`, `count_use(user_id, kind, most)`, `upload_photo(user_id, photo)`, `select_user_photos(user_id)`, `select_unnamed_photos(user_id)`, `select_old_photos()`, `remove_photos(paths)`, `insert_meal(user_id, meal)`, `select_meals(user_id, days)`, `select_meal(user_id, meal_id)`, `update_meal_row(user_id, meal_id, changes)`, `delete_meal_row(user_id, meal_id)`, `select_settings(user_id)`, `upsert_settings(user_id, settings)`, `select_weights(user_id, days)`, `insert_weight(user_id, weight_kg)`, `select_chat(user_id)`, `upsert_chat(user_id, messages)`, `select_foods(user_id)`, `insert_food(user_id, food)`, `update_food_row(user_id, food_id, changes)`, `delete_food_row(user_id, food_id)`, `insert_plan(user_id, plan)`, `select_plans(user_id)`, `select_plan(user_id, plan_id)`, `delete_plan_row(user_id, plan_id)` |

## Tests
- `test_accounts.py`: two users on a fake Supabase, every endpoint.
- `test_coach.py`: the chat coach with the real ADK and fake Gemini answers.
- `check_accounts.py`: the same checks on the real Supabase, with two temporary users that it deletes.
- `backup.py`: saves every table to `backups/`, which git ignores.

## Risk
- A missing `user_id` filter in Data Access would show one user's data to another. Add every new function to `test_accounts.py`.
- All users share one free Gemini and Tavily limit. It can run out before a user reaches 20. One person can make several accounts.
- After a log out or a deleted account, a copied token still works for up to 1 hour. After a deletion there is nothing left to read, and nothing can be saved.
- `/docs` and `/openapi.json` open without a login. They show the list of endpoints, not data.
- If saving the meal fails after the photo was uploaded, the photo stays in the bucket until cleanup deletes it after 1 week.
