<div align="center">

# 🍚 LeanPlate

**Snap your meal. Fix the guess. Track your calories and protein.**

Made for mixed Filipino dishes.

![Status](https://img.shields.io/badge/status-in%20development-orange)
![Python](https://img.shields.io/badge/Python-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-3FCF8E?logo=supabase&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini_API-8E75B2?logo=googlegemini&logoColor=white)

</div>

---

## 🔄 How it works

```mermaid
flowchart LR
    A[📸 Photo or ⌨️ text] --> B[🤖 Gemini guesses foods]
    B --> C[🥗 USDA lookup]
    C --> D[✏️ You fix it]
    D --> E[💾 Save]
    E --> F[📊 Daily totals]
```

## ✨ Features

- 📸 Guess foods from a meal photo
- ⌨️ Guess foods from typed words
- 🥗 Look up common foods in USDA FoodData Central
- 💾 Save meals and photos
- 📊 Daily calorie and protein totals

## 🚧 Status

The backend is being built first. The frontend comes later.

## 🛠️ Tech

| Part | Tool |
|---|---|
| Backend | Python, FastAPI |
| Frontend | Next.js |
| AI | Gemini API |
| Database and photos | Supabase |

## 🚀 Run the backend

Windows PowerShell:

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload
```

Open http://localhost:8000/docs to try the API.

## 🔑 Environment variables

Create `backend/.env`. Never commit it.

```
GEMINI_API_KEY=
USDA_API_KEY=
SUPABASE_URL=
SUPABASE_SECRET_KEY=
```

## 📡 API

| Method | Route | What it does |
|---|---|---|
| POST | `/upload` | Photo to list of foods |
| POST | `/text` | Typed words to list of foods |
| POST | `/photos` | Save a photo |
| POST | `/meals` | Save a meal |
| GET | `/today` | Today's totals |
