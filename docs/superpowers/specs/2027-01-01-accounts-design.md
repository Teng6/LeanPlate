# Accounts: design (approved 2027-01-01)

Accounts replace the shared passcode. Each user sees and changes only their own data.
Do one section at a time and stop after each. Do not push until section 4 passes.

## Rules
- Sign-up is public: Google, or email + password. Email must be confirmed. There is "Forgot password".
- The backend gets the user from the login token. It never trusts a `user_id` from the frontend.
- The backend uses the secret key, which skips Row Level Security, so every read, update and delete filters by `user_id`.
- No secret keys in the frontend. Only the Supabase URL and the publishable key.
- Existing data goes to the owner's account. Nothing is deleted.
- The user runs all SQL, and makes a backup first.

## 1. Login screens (frontend)
- Package: `@supabase/supabase-js`. The screens use it only for login. Data still goes through the backend.
- Signed out: log in, sign up, Google, forgot password. Signed in: the app. Log out is in Settings and logs out this device only.
- The reset link opens a "new password" form.
- Another user on the same browser never sees the last user's screen data.
- Implicit flow, the library's default: with PKCE, an email link fails when it opens in another browser than the one that asked for it.
- Requests send `Authorization: Bearer <token>`. They work after section 3.

## 2. Backup and SQL
- First: a read-only backup script. It saves every table to files on the computer, in a folder git ignores.
- Part 1, before deploy, `backend/migration.sql`. The live app keeps working.
  - `user_id` on meals, foods, settings, weight_logs, meal_plans. It points to `auth.users`, and deleting the user deletes the rows. food_items and plan_items belong to their meal or plan, and are deleted with it.
  - One settings row per user.
  - `request_id` is unique per user, so nobody can overwrite another user's meal or plan.
  - New `save_meal` and `save_plan` that take the user.
  - `daily_usage` table and `count_use` function for the limits.
  - Row Level Security on for every table. No direct access for the browser.
- Part 2, after deploy and the owner's first sign-in, `backend/claim_data.sql`. Gives rows without an owner to one email. Stops and changes nothing if the email is not found or has settings already. Then `user_id` is required and the old functions go.

## 3. Backend, limits, delete account
- `check_user` replaces `check_passcode` on every endpoint except `/cleanup`. Bad token: 401. Supabase down: 503.
- `/cleanup` needs only `CLEANUP_KEY`. The GitHub job stops sending the passcode.
- Deleting a plan checks the owner before it removes the foods.
- New photo names start with the user id. A meal cannot use another user's photo.
- Limits per user per day (Philippine time), three numbers in one place: 20 AI uses, 20 photo uploads, 50 food searches. Over the limit: 429 with a clear message.

| Limit | Endpoint | Calls |
|---|---|---|
| AI | POST /meals/analyze | Gemini, and Tavily for packaged food |
| AI | POST /meal-plans/generate, mode `new` | Gemini and Tavily |
| Photo uploads | POST /photos | Supabase Storage |
| Food searches | GET /foods/search | USDA |

  No other endpoint calls Gemini or Tavily. Reshuffle calls neither. One request is one use, also when it makes several calls inside or fails.
- `DELETE /account`: deletes the user's photos, then the user, which deletes the rows. The button is in Settings, with a confirm step.
- Privacy and Terms pages: accounts, Google and email login, limits, how to delete.
- Update `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `.env.example`.

## 4. Tests with two accounts
- Automatic: two users try to read, change and delete each other's data on every endpoint. Also bad tokens, reused `request_id`, photos, limits, delete account and cleanup.
- Real Supabase: a script makes two temporary users, runs the same checks, then deletes only those two users and their rows.
- By hand: two accounts in the browser.
