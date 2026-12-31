# AGENTS.md

LeanPlate: a web app to log meals from a photo or text, and see daily calories and protein.

## Read first
- `docs/TASKS.md`: what to do now
- `docs/REQUIREMENTS_1.md`: what to build
- `docs/ARCHITECTURE.md`: tables, endpoints, functions
- `docs/DECISIONS.md`: why things were chosen

## Stack
- Backend: Python, FastAPI (`backend/`)
- Frontend: Next.js (`frontend/`)
- Database and photos: Supabase
- AI: Gemini API (free tier)
- Food numbers: USDA FoodData Central

## Run
Windows PowerShell.

    cd backend
    venv\Scripts\Activate.ps1
    fastapi dev main.py

## Workflow
The main agent is the **orchestrator**. It does not write code. It does this:
1. Take one section of `docs/TASKS.md`.
2. Split it into small jobs. Say what "done" looks like for each.
3. Give each job to a **builder** subagent. Run builders at the same time only if they edit different files.
4. Give the result to a **checker** subagent. The checker did not write the code and does not edit it.
5. Send problems back to a builder. After 3 failed tries, stop and tell me.
6. Report to me, mark finished tasks in `docs/TASKS.md`, and stop.

Work without asking about small steps. Stop for decisions and for things only I can do (accounts, keys, running SQL). Give me simple steps for those.

If you cannot start subagents, tell me. Then do the same steps yourself, one by one.

Subagents: read this file, do only your job, and do not start more subagents.

## Code rules
- Use only the tables, endpoints and functions in `docs/ARCHITECTURE.md`. Ask before adding or changing one.
- Keep the code small and simple. Add no extra features.
- Packages needed for the stack above are allowed. Ask before adding others. Update `backend/requirements.txt`.
- Database changes: write the SQL in `backend/migration.sql`. Do not run it.
- Photos go in a private bucket named `meal-photos`.
- Do not create a new git repo inside this one.

## Check before saying "done"
1. Run the code.
2. Call each new endpoint, including one bad input.
3. For screens, open the page and try it.
4. Show the command and the real output.
5. If something could not be run, say so.

## Report
Short, simple words: what was done, how it was checked, what I need to do.

## Never
- Never print, copy or commit secret keys or `.env`.
- Never put secret keys in `frontend/`.
- Never use my personal passwords or accounts.
- Never commit or push. I do that.
- Never delete data.
