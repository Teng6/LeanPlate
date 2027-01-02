# Saved meals, log again, log from plan, home screen app

No SQL and no new packages.

## 1. Fix or delete a saved meal
- New screen "Past meals", opened from Home. 7 or 30 days, newest first, grouped by Philippine day.
- Each meal shows its slot, time, foods, calories, macros and price. Buttons: Edit, Log again, Delete.
- **Edit** opens the meal in the normal meal screen: grams, swap, add, remove, slot, price, AI corrections. Nothing changes until "Save changes". a cancel button leaves the saved meal as it was.
- The meal keeps its date. Its photo stays unless a new one is sent.
- **Delete** asks first. The photo stays in the bucket until the weekly cleanup.

| Endpoint | What it does |
|---|---|
| GET /meals?days=7 or 30 | Saved meals with their foods, newest first. Other `days` values: 422. |
| PUT /meals/{id} | Body as POST /meals. Replaces the name, slot, price and foods. Keeps the saved `eaten_at` and `request_id`, and the photo if `photo_path` is empty. Returns `meal_id`. Not found: 404. |
| DELETE /meals/{id} | Returns `{"deleted": 1}`. Not found: 404. |

- PUT uses the SQL function `save_meal`, which replaces a meal with the same `request_id`. An old meal without one gets one first.
- Another user's meal is "not found".

## 2. Log a meal again
- Copies the foods, slot and price into a new, unsaved meal. Not the photo. The user taps "Save meal".

## 3. Log a meal from a plan
- Each meal in a saved plan has "I ate this". It makes a new, unsaved meal from the foods, slot and total price.

Sending a new meal from Home while an edit is open also asks first, so the saved meal is not overwritten.

If an unsaved meal is open, Edit, Log again and "I ate this" ask before they replace it.

## 4. Home screen app
- A web manifest and icons. Opens full screen. No offline mode.
