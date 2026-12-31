# DECISIONS: LeanPlate

- **Web first.** Android Studio is too heavy for the laptop.
- **FastAPI backend, Next.js frontend.** Python does the AI work.
- **Free hosting:** Vercel, Render, Supabase.
- **Gemini free tier.** Keep AI calls in one place so the model can be swapped.
- **Food data:** saved foods, web search, then AI estimates. USDA remains for manual food search and meal plan numbers.
- **No logins and no `user_id` for the demo.**
- **One shared passcode for the demo.** It keeps strangers out without building accounts.
- **Cut order:** voice first. Keep photo logging and daily totals.
- **Photos deleted after 1 week** by a daily GitHub Actions job.
- **One chat screen** for typing or uploading meals.
- **Minimum calories: 1200 female, 1500 male.** A flat -500 can go too low for small people.
- **Meal plan:** Gemini makes whole meals and code does the math. This replaces the PuLP solver, which made tiny portions.
- **Meal plan over budget:** show it and say by how much. Do not shrink the food.
- **Chat coach:** discuss after the MVP.
