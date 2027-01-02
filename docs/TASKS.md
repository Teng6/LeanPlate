# TASKS: LeanPlate

Do one section at a time.

## A. Setup
- [x] GitHub repo and project folder
- [x] Backend: venv, packages, `main.py`
- [x] Docs in place
- [x] Frontend: Next.js in `frontend/`
- [x] Supabase project, tables, private photo bucket
- [x] Keys in `backend/.env`

## B. Meal logging (backend)
- [x] AI client and USDA client
- [x] POST /meals/analyze
- [x] GET /foods/search and POST /foods/scale
- [x] POST /photos and POST /meals
- [x] GET /today
- [x] Packaged-food nutrition lookup via Tavily

## C. Meal logging (screen)
- [x] Two-page home and chat: today's totals, upload or type, fix, confirm, save

## D. Put it online
- [x] Render and Vercel
- [x] POST /cleanup and the daily GitHub job

## E. Settings and progress
- [x] Targets and settings
- [x] History, weight, money spent
- [x] Screens

## F. Meal plan
- [x] Foods list
- [x] Generate and swap
- [x] Save, list, open, delete
- [x] Screens

## G. Accounts
Plan: `docs/superpowers/specs/2027-01-01-accounts-design.md`. Live since 2027-01-01.
- [x] Login screens: Google, email + password, forgot password, log out
- [x] Backup and SQL part 1
- [x] SQL part 2 (`backend/claim_data.sql`), run on 2027-01-01
- [x] Backend, daily limits, delete account, Privacy and Terms
- [x] Tests with two accounts
- [x] New design: account screens and settings

## H. Chat coach
- [x] Backend: POST /chat, read-only tools, memory, tests
- [x] SQL: the "Chat coach" part of `backend/migration.sql`, run on 2027-01-01
- [x] `check_accounts.py` on the real Supabase
- [x] Privacy page: saved chats, and meals, weight and targets sent to Google
- [x] Screen

## I. Voice typing
- [x] Mic button in the meal chat and the coach chat
- [x] Privacy page: the browser may send the audio to its maker

## J. New chat design
- [x] Two-row chat box in the meal chat and the coach chat
- [x] Loading screens: meal check and coach reply

## K. Saved meals
Plan: `docs/superpowers/specs/2027-01-02-saved-meals-design.md`
- [x] Backend: GET /meals, PUT and DELETE /meals/{id}, tests
- [x] Screen: past meals, edit, delete
- [x] Log a meal again
- [x] "I ate this" in a saved plan
- [x] Add to home screen

## L. Photo accuracy (you)
- [ ] Take photos of 10 to 20 real Filipino meals and write down what the app gets wrong
