# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Filipino users who want to log meals quickly from a phone, either by photo or text, and review calories and protein. This audience description is inferred from the repository's LeanPlate requirements and UI copy.

## Product Purpose

LeanPlate makes mixed-meal logging fast by accepting a photo or meal description, returning foods with estimated calories and macros, and keeping those results editable before confirmation. Its success is a user being able to log a meal, fix any incorrect guesses, and see their daily totals update.

## Positioning

LeanPlate is focused on Filipino meals and photo/text logging, with editable AI-derived meal items and daily calorie/protein tracking. The positioning is inferred from the repository's requirements and architecture.

## Operating Context

The app is one mounted client page with a bottom tab bar for Home, Progress, Plan, Foods and Settings. The meal chat, saved plans and a saved plan open from these views and have a back arrow. Home shows today's calories and macros, a way back to an unsaved meal or plan, and the actions to log a meal. It never displays submitted messages or meal results. Sending text or a photo opens chat immediately and keeps that submission as the user's message.

The chat shows the user message immediately while a pulsing meal-card skeleton says “Checking your plate...”. If analysis fails, the chat shows a clear error and Try again; retry reuses the same submitted text and photo without adding a duplicate message. The back arrow and browser or phone Back return home through the native History API while keeping state and files mounted. The whole page scrolls, with no inner chat scroller; the composer stays fixed at least 24px above the bottom plus the device safe-area inset and is capped at 560px. Selected-photo preview is 56x56px above the text input with a small top-right remove control.

Settings holds sex, age, height, weight, activity, goal and units, and shows the daily and weekly targets the backend calculates. Home compares today with the daily targets; before settings are saved it shows totals only, with a “Set your goals” button. Progress shows 7 or 30 days of calories, average macros per logged day, weight and money spent, and logs today's weight. Plan makes a 7-day meal plan from a weekly budget, lets the user lock, swap and reshuffle foods, and saves it with a shopping list. Shopping list ticks are kept only in that phone's browser. Plan days are day 1 to day 7 shown as weekday names; a plan has no start date. Foods holds the user's own foods with price, numbers per 100 g, and liked or disliked. Opening any view keeps an unsaved meal.

Saving uses the existing photo upload, meal save, and today's totals requests. After the meal saves, today's totals are refreshed and the app returns home.

## Capabilities and Constraints

- Photo and text meal analysis.
- Editable food names, grams, calories, protein, carbs, and fats.
- Food search and replacement.
- Meal-slot selection: breakfast, lunch, dinner, snack, pre_workout, and post_workout.
- Optional peso price.
- Daily calorie, protein, carbs, and fats totals, compared with calculated targets.
- Settings with cm or ft/in and kg or lb.
- 7 and 30 day progress, and weight logging.
- 7-day meal plans within a budget, with a shopping list.
- Saved foods with prices and likes.
- Meals are not saved until the user confirms.
- Backend integrations remain authoritative for analysis, search, scaling, photo storage, saving, and daily totals.
- The existing Next.js frontend runs against a separate FastAPI backend.

## Brand Commitments

- LeanPlate is a phone-first, Filipino-focused meal logging app.
- The current interface uses a dark background, near-white text, and a bright yellow-green accent.
- The current typography uses Inter for all text.
- The meal-result reference is a binding visual input for the result card.

## Evidence on Hand

- Product requirements: `docs/REQUIREMENTS_1.md`
- Architecture and API contracts: `docs/ARCHITECTURE.md`
- Current frontend: `frontend/app/page.tsx`, `PlanView.tsx`, `FoodsView.tsx`, `ProgressView.tsx`, `SettingsView.tsx`
- Existing visual direction and styles: `frontend/app/globals.css`
- Meal-result reference: `Design/stitch_leanplate_nutrition_tracker/meal_result/code.html`
- Meal-result reference image: `Design/stitch_leanplate_nutrition_tracker/meal_result/screen.png`

## Product Principles

- Make meal logging fast enough for a phone-first workflow.
- Keep estimates editable and transparent before saving.
- Use real backend data rather than invented numbers or demo-only behavior.
- Preserve existing API shapes and workflows while refining the interface.
- Keep the chat composer available without covering result content.

## Accessibility & Inclusion

- The interface must remain usable at 320px, 390px, and desktop widths.
- Interactive controls require visible focus states and at least 44x44px tap targets.
- Inputs use at least 16px text.
- Text contrast must meet at least 4.5:1.
- Motion must respect `prefers-reduced-motion`.
