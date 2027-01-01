# DECISIONS: LeanPlate

- **Web first.** Android Studio is too heavy for the laptop.
- **FastAPI backend, Next.js frontend.** Python does the AI work.
- **Free hosting:** Vercel, Render, Supabase.
- **Gemini free tier.** Keep AI calls in one place so the model can be swapped.
- **Food data:** saved foods, web search, then AI estimates. USDA remains for manual food search and meal plan numbers.
- **Accounts with Supabase Auth: Google, or email and password.** They replace the shared passcode. Supabase keeps the passwords and sends the emails.
- **The backend filters by `user_id`.** The screens get no direct access to the tables, so there is one place to check.
- **Daily limits per user.** They protect the free AI, photo and food search limits.
- **No limit on wrong logins in our code.** Supabase has its own.
- **Cut order:** voice first. Keep photo logging and daily totals.
- **Photos deleted after 1 week** by a daily GitHub Actions job.
- **One chat screen** for typing or uploading meals.
- **Minimum calories: 1200 female, 1500 male.** A flat -500 can go too low for small people.
- **Meal plan:** Gemini makes whole meals and code does the math. This replaces the PuLP solver, which made tiny portions.
- **Meal plan over budget:** show it and say by how much. Do not shrink the food.
- **Chat coach with Google ADK, inside the backend.** It uses the same models as the rest and can only read.
- **Chat memory in Supabase,** one row per user. Memory on the server would be lost at every restart.
- **The coach has its own daily limit,** so chatting does not use up meal logging.
