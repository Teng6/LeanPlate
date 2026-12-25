"use client";

import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { DAILY_GOALS } from "./dailyGoals";

function CameraIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8.5 5.5 10 3h4l1.5 2.5H18a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-8a3 3 0 0 1 3-3h2.5Z" />
      <circle cx="12" cy="12.5" r="3.5" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </svg>
  );
}

function ArrowUpIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" />
    </svg>
  );
}

type Food = {
  name: string;
  grams: number;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  [key: string]: unknown;
};

type Totals = {
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
};

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const mealSlots = ["breakfast", "lunch", "dinner", "snack", "pre_workout", "post_workout"];

function number(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeFood(food: Food): Food {
  return {
    ...food,
    grams: number(food.grams),
    calories: number(food.calories),
    protein: number(food.protein),
    carbs: number(food.carbs),
    fats: number(food.fats),
  };
}

function format(value: unknown) {
  return number(value).toFixed(1).replace(".0", "");
}

function formatCalories(value: unknown) {
  return number(value).toLocaleString("en-US", { maximumFractionDigits: 1 });
}

function PlateBar({ values, compact = false }: { values: Totals; compact?: boolean }) {
  const proteinCalories = number(values.protein) * 4;
  const carbsCalories = number(values.carbs) * 4;
  const fatsCalories = number(values.fats) * 9;
  const total = proteinCalories + carbsCalories + fatsCalories;
  const proteinWidth = total ? (proteinCalories / total) * 100 : 0;
  const carbsWidth = total ? (carbsCalories / total) * 100 : 0;
  const fatsWidth = total ? (fatsCalories / total) * 100 : 0;

  return (
    <div className={`plate-bar${compact ? " plate-bar--compact" : ""}`}>
      <div
        className="plate-bar-track"
        role="img"
        aria-label={`Plate split by estimated macro calories: protein ${format(proteinWidth)}%, carbs ${format(carbsWidth)}%, fats ${format(fatsWidth)}%`}
      >
        <span className="plate-bar-protein" style={{ width: `${proteinWidth}%` }} />
        <span className="plate-bar-carbs" style={{ width: `${carbsWidth}%` }} />
        <span className="plate-bar-fats" style={{ width: `${fatsWidth}%` }} />
      </div>
      <div className="plate-bar-legend">
        <span><i className="legend-protein" />Protein {format(values.protein)}g</span>
        <span><i className="legend-carbs" />Carbs {format(values.carbs)}g</span>
        <span><i className="legend-fats" />Fats {format(values.fats)}g</span>
      </div>
    </div>
  );
}

export default function Home() {
  const [foods, setFoods] = useState<Food[]>([]);
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [confirmPhoto, setConfirmPhoto] = useState<File | null>(null);
  const [photoName, setPhotoName] = useState("");
  const [messages, setMessages] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [totals, setTotals] = useState<Totals>({ calories: 0, protein: 0, carbs: 0, fats: 0 });
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [gramsDraft, setGramsDraft] = useState("");
  const [replaceIndex, setReplaceIndex] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Food[]>([]);
  const [searching, setSearching] = useState(false);
  const [addSearchOpen, setAddSearchOpen] = useState(false);
  const [addQuery, setAddQuery] = useState("");
  const [addResults, setAddResults] = useState<Food[]>([]);
  const [addCandidate, setAddCandidate] = useState<Food | null>(null);
  const [addGrams, setAddGrams] = useState("");
  const [mealSlot, setMealSlot] = useState("breakfast");
  const [price, setPrice] = useState("");
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    fetch(`${API_URL}/today`)
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load today's totals");
        return response.json();
      })
      .then((data) => {
        if (active) setTotals(data);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load today's totals");
      });
    return () => {
      active = false;
    };
  }, []);

  const choosePhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null;
    setPhoto(selected);
    setPhotoName(selected?.name ?? "");
  };

  const refreshToday = async () => {
    const response = await fetch(`${API_URL}/today`);
    if (!response.ok) throw new Error("Meal saved, but today's totals could not refresh");
    setTotals(await response.json());
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if ((!text.trim() && !photo) || loading) return;
    setLoading(true);
    setError("");
    setMessages((current) => [...current, text.trim() || `Photo: ${photoName}`]);
    const form = new FormData();
    if (text.trim()) form.append("text", text.trim());
    if (photo) form.append("photo", photo);
    form.append("current_foods", JSON.stringify(foods));
    try {
      const response = await fetch(`${API_URL}/meals/analyze`, { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail ?? "Could not analyze this meal");
      setFoods((data.foods as Food[]).map(normalizeFood));
      setText("");
      if (photo) setConfirmPhoto(photo);
      setPhoto(null);
      if (fileInput.current) fileInput.current.value = "";
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Could not analyze this meal");
    } finally {
      setLoading(false);
    }
  };

  const openGrams = (index: number) => {
    setEditIndex(index);
    setGramsDraft(String(foods[index].grams));
  };

  const saveGrams = async (index: number) => {
    const grams = Number(gramsDraft);
    if (!Number.isFinite(grams) || grams <= 0) {
      setError("Grams must be more than 0");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/foods/scale`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ food: foods[index], grams }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail ?? "Could not update grams");
      setFoods((current) => current.map((food, i) => (i === index ? normalizeFood(data as Food) : food)));
      setEditIndex(null);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Could not update grams");
    } finally {
      setLoading(false);
    }
  };

  const runSearch = async (query: string) => {
    if (!query.trim()) return;
    setSearching(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/foods/search?query=${encodeURIComponent(query.trim())}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail ?? "Could not search foods");
      setSearchResults((data.foods as Food[]).map(normalizeFood));
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Could not search foods");
    } finally {
      setSearching(false);
    }
  };

  const openReplace = (index: number) => {
    setReplaceIndex(index);
    setSearchQuery("");
    setSearchResults([]);
  };

  const replaceFood = async (candidate: Food) => {
    if (replaceIndex === null) return;
    const grams = foods[replaceIndex].grams;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/foods/scale`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ food: candidate, grams }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail ?? "Could not replace food");
      setFoods((current) => current.map((food, i) => (i === replaceIndex ? normalizeFood(data as Food) : food)));
      setReplaceIndex(null);
      setSearchResults([]);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Could not replace food");
    } finally {
      setLoading(false);
    }
  };

  const runAddSearch = async () => {
    if (!addQuery.trim()) return;
    setSearching(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/foods/search?query=${encodeURIComponent(addQuery.trim())}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail ?? "Could not search foods");
      setAddResults((data.foods as Food[]).map(normalizeFood));
      setAddCandidate(null);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Could not search foods");
    } finally {
      setSearching(false);
    }
  };

  const addFood = async () => {
    if (!addCandidate) return;
    const grams = Number(addGrams);
    if (!Number.isFinite(grams) || grams <= 0) {
      setError("Grams must be more than 0");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/foods/scale`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ food: addCandidate, grams }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail ?? "Could not add food");
      setFoods((current) => [...current, normalizeFood(data as Food)]);
      setAddSearchOpen(false);
      setAddQuery("");
      setAddResults([]);
      setAddCandidate(null);
      setAddGrams("");
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Could not add food");
    } finally {
      setLoading(false);
    }
  };

  const removeFood = (index: number) => {
    setFoods((current) => current.filter((_, i) => i !== index));
  };

  const confirmMeal = async () => {
    if (!foods.length || saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    setError("");
    try {
      let photoPath: string | null = null;
      if (confirmPhoto) {
        const photoForm = new FormData();
        photoForm.append("photo", confirmPhoto);
        const photoResponse = await fetch(`${API_URL}/photos`, { method: "POST", body: photoForm });
        const photoData = await photoResponse.json();
        if (!photoResponse.ok) throw new Error(photoData.detail ?? "Could not upload photo");
        photoPath = photoData.photo_path;
      }
      const mealResponse = await fetch(`${API_URL}/meals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: foods.map((food) => food.name).join(", "),
          meal_slot: mealSlot,
          eaten_at: new Date().toISOString(),
          photo_path: photoPath,
          price: price.trim() ? Number(price) : null,
          items: foods,
        }),
      });
      const mealData = await mealResponse.json();
      if (!mealResponse.ok) throw new Error(mealData.detail ?? "Could not save meal");
      await refreshToday();
      setMessages((current) => [...current, "Meal saved"]);
      setFoods([]);
      setPhoto(null);
      setConfirmPhoto(null);
      setPhotoName("");
      setPrice("");
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Could not save meal");
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  const mealTotals = foods.reduce(
    (sum, food) => ({
      calories: sum.calories + number(food.calories),
      protein: sum.protein + number(food.protein),
      carbs: sum.carbs + number(food.carbs),
      fats: sum.fats + number(food.fats),
    }),
    { calories: 0, protein: 0, carbs: 0, fats: 0 },
  );

  return (
    <main className="app-shell">
      <header className="totals">
        <div className="totals-heading">
          <span className="totals-brand">LeanPlate</span>
          <time className="totals-date">Fri, Dec 25</time>
        </div>
        <section aria-label="Today's nutrition summary" className="totals-summary">
          <article className="calorie-summary">
            <div className="calorie-summary-heading">
              <span>TODAY&apos;S CALORIES</span>
              <strong>{Math.round((number(totals.calories) / DAILY_GOALS.calories) * 100)}% of goal</strong>
            </div>
            <div className="calorie-summary-values">
              <strong>{formatCalories(totals.calories)}</strong>
              <small>/ {formatCalories(DAILY_GOALS.calories)} kcal</small>
            </div>
            <div className="calorie-goal-track" role="progressbar" aria-label="Calories toward daily goal" aria-valuemin={0} aria-valuemax={DAILY_GOALS.calories} aria-valuenow={number(totals.calories)}>
              <div style={{ width: `${Math.min(100, (number(totals.calories) / DAILY_GOALS.calories) * 100)}%` }} />
            </div>
          </article>
          <div className="macro-summary">
            <article>
              <span>Protein</span>
              <strong>{format(totals.protein)}<small>g</small></strong>
              <span>/ {DAILY_GOALS.protein}g</span>
            </article>
            <article>
              <span>Carbs</span>
              <strong>{format(totals.carbs)}<small>g</small></strong>
              <span>/ {DAILY_GOALS.carbs}g</span>
            </article>
            <article>
              <span>Fats</span>
              <strong>{format(totals.fats)}<small>g</small></strong>
              <span>/ {DAILY_GOALS.fats}g</span>
            </article>
          </div>
        </section>
      </header>

      {foods.length === 0 ? (
        <section className="welcome">
          <div className="welcome-copy">
            <h1>Log your next Filipino meal</h1>
            <p>Snap your plate or type what you ate to break down calories and macros.</p>
          </div>
          <div className="empty-actions">
            <button className="empty-action" type="button" onClick={() => fileInput.current?.click()}>
              <CameraIcon />
              <span>Upload meal photo</span>
            </button>
            <button className="empty-action" type="button" onClick={() => setAddSearchOpen(true)}>
              <SearchIcon />
              <span>Search food</span>
            </button>
          </div>
        </section>
      ) : (
        <section className="chat">
          {messages.map((message, index) => (
            <div className="message" key={`${message}-${index}`}>{message}</div>
          ))}

          <div className="meal-card">
            <h1>Meal foods</h1>
            <PlateBar values={mealTotals} />
            {foods.map((food, index) => (
              <article className="food-row" key={`${food.name}-${index}`}>
                <button className="food-main" type="button" onClick={() => openReplace(index)}>
                  <strong>{food.name}</strong>
                  <span>{format(food.grams)} g</span>
                </button>
                <div className="food-numbers">
                  <span>{format(food.calories)} cal</span>
                  <span>P {format(food.protein)}g</span>
                  <span>C {format(food.carbs)}g</span>
                  <span>F {format(food.fats)}g</span>
                </div>
                <div className="food-actions">
                  <button type="button" onClick={() => openGrams(index)}>Grams</button>
                  <button type="button" onClick={() => openReplace(index)}>Change food</button>
                  <button type="button" className="remove" onClick={() => removeFood(index)}>Remove</button>
                </div>
                {editIndex === index && (
                  <div className="inline-edit">
                    <input
                      type="number"
                      min="1"
                      value={gramsDraft}
                      onChange={(event) => setGramsDraft(event.target.value)}
                      aria-label={`${food.name} grams`}
                    />
                    <button type="button" onClick={() => saveGrams(index)}>Update</button>
                    <button type="button" onClick={() => setEditIndex(null)}>Cancel</button>
                  </div>
                )}
                {replaceIndex === index && (
                  <div className="replace-panel">
                    <input
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          runSearch(searchQuery);
                        }
                      }}
                      placeholder="Search foods"
                      aria-label="Search foods"
                    />
                    <button type="button" onClick={() => runSearch(searchQuery)}>{searching ? "Searching..." : "Search"}</button>
                    {searchResults.map((result, resultIndex) => (
                      <button className="search-result" type="button" key={`${result.name}-${resultIndex}`} onClick={() => replaceFood(result)}>
                        <strong>{result.name}</strong>
                        <span>per 100g · {format(result.calories)} cal</span>
                      </button>
                    ))}
                    <button type="button" onClick={() => setReplaceIndex(null)}>Close</button>
                  </div>
                )}
              </article>
            ))}
            <div className="meal-total">
              <strong>Meal total</strong>
              <span>{format(mealTotals.calories)} cal · P {format(mealTotals.protein)}g · C {format(mealTotals.carbs)}g · F {format(mealTotals.fats)}g</span>
            </div>
            <button className="search-food-button" type="button" onClick={() => setAddSearchOpen(true)}>Search food</button>
          </div>

          <div className="confirm-card">
            <h2>Confirm meal</h2>
            <label>
              Meal slot
              <select value={mealSlot} onChange={(event) => setMealSlot(event.target.value)}>
                {mealSlots.map((slot) => <option value={slot} key={slot}>{slot.replaceAll("_", " ")}</option>)}
              </select>
            </label>
            <label>
              Price (₱, optional)
              <input type="number" min="0" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} />
            </label>
            {photoName && <p className="photo-selected">Photo: {photoName}</p>}
            <button className="save" type="button" onClick={confirmMeal} disabled={saving || !foods.length}>
              {saving ? "Saving..." : "Save meal"}
            </button>
          </div>
        </section>
      )}

      {addSearchOpen && (
        <section className="add-food-panel" aria-label="Add food">
          <div className="add-food-heading">
            <h2>Search food</h2>
            <button type="button" onClick={() => setAddSearchOpen(false)}>Close</button>
          </div>
          <div className="add-food-search">
            <input
              value={addQuery}
              onChange={(event) => setAddQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  runAddSearch();
                }
              }}
              placeholder="Search foods"
              aria-label="Search foods"
            />
            <button type="button" onClick={runAddSearch}>{searching ? "Searching..." : "Search"}</button>
          </div>
          <div className="add-food-results">
            {addResults.map((result, index) => (
              <button
                type="button"
                className={addCandidate?.name === result.name ? "selected" : ""}
                key={`${result.name}-${index}`}
                onClick={() => {
                  setAddCandidate(result);
                  setAddGrams("100");
                }}
              >
                <strong>{result.name}</strong>
                <span>{format(result.calories)} cal per 100g</span>
              </button>
            ))}
          </div>
          {addCandidate && (
            <div className="add-food-grams">
              <label>
                Grams
                <input type="number" min="1" value={addGrams} onChange={(event) => setAddGrams(event.target.value)} />
              </label>
              <button type="button" onClick={addFood} disabled={loading}>Add to meal</button>
            </div>
          )}
        </section>
      )}

      {photoName && foods.length === 0 && <p className="selected-photo">Photo selected: {photoName}</p>}
      {error && <div className="error" role="alert">{error}</div>}
      {loading && <div className="loading">Working...</div>}
      <form className="bottom-input-bar" onSubmit={send}>
        <label className="sr-only" htmlFor="chat-meal-input">Describe your meal</label>
        <input
          id="chat-meal-input"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="e.g. 1 cup sinangag, chicken adobo..."
          aria-label="Meal text"
        />
        <button type="submit" aria-label="Send meal message" disabled={loading || (!text.trim() && !photo)}>
          <ArrowUpIcon />
        </button>
      </form>
      <input ref={fileInput} className="hidden-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} />
    </main>
  );
}
