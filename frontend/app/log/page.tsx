"use client";

import { useEffect, useRef, useState } from "react";

// Read backend URL from env, defaulting to local FastAPI server
const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// Matches Food model in backend/gemini.py
type Food = {
  name: string;
  grams: number;
  calories: number;
  proteins: number;
  carbohydrates: number;
  fats: number;
};

// Matches MealSlot enum in backend/gemini.py
type MealSlot = "breakfast" | "lunch" | "dinner" | "snack";

const MEAL_SLOTS: MealSlot[] = ["breakfast", "lunch", "dinner", "snack"];

// Shape returned by GET /foods/search (nutrients are per 100g)
type SearchMatch = {
  name: string;
  calories?: number;
  proteins?: number;
  carbohydrates?: number;
  fats?: number;
};

// Matches get_today() in backend/db.py
type TodayTotals = {
  calories: number;
  protein: number;
};

// Format numbers cleanly (at most 1 decimal place)
const fmt = (n: number) => Math.round(n * 10) / 10;

// Fetch today's totals from GET /today
async function loadTodayTotals(): Promise<TodayTotals | null> {
  try {
    const res = await fetch(`${API_URL}/today`);
    if (!res.ok) return null;
    const data = await res.json();
    return {
      calories: Number(data.calories) || 0,
      protein: Number(data.protein) || 0,
    };
  } catch {
    return null;
  }
}

export default function LogPage() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [foods, setFoods] = useState<Food[] | null>(null);

  // Meal metadata for POST /meals
  const [mealSlot, setMealSlot] = useState<MealSlot>("lunch");
  const [mealName, setMealName] = useState("");
  const [todayTotals, setTodayTotals] = useState<TodayTotals | null>(null);

  // Editing state for the currently tapped food card
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [gramsInput, setGramsInput] = useState("");
  const [scaling, setScaling] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchMatch[]>([]);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  // Load today's totals on initial render
  useEffect(() => {
    let active = true;
    loadTodayTotals().then((totals) => {
      if (active && totals) setTodayTotals(totals);
    });
    return () => {
      active = false;
    };
  }, []);

  // Clean up object URL when preview changes or component unmounts
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Reset input so the same file can be picked again if needed
    e.target.value = "";
    if (!file) return;

    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setSaved(false);
    setError(null);
    setFoods(null);
    setEditingIndex(null);
    setSearchResults([]);
    setLoading(true);

    try {
      // Field name must match FastAPI's `file: UploadFile = File(...)`
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch(`${API_URL}/upload`, {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.detail || `Upload failed (${res.status})`);
      }

      const data = await res.json();
      setFoods(Array.isArray(data.foods) ? data.foods : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  function openEditor(index: number) {
    if (!foods) return;
    if (editingIndex === index) {
      setEditingIndex(null);
      return;
    }
    setEditingIndex(index);
    setGramsInput(String(foods[index].grams));
    setSearchQuery(foods[index].name);
    setSearchResults([]);
  }

  async function handleScaleGrams(index: number) {
    if (!foods) return;
    const newGrams = parseFloat(gramsInput);
    if (!Number.isFinite(newGrams) || newGrams <= 0) {
      setError("Please enter a valid number of grams.");
      return;
    }

    setScaling(true);
    setError(null);
    try {
      // FastAPI expects `food` in JSON body and `new_grams` as query param
      const res = await fetch(
        `${API_URL}/foods/scale?new_grams=${encodeURIComponent(newGrams)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(foods[index]),
        }
      );

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.detail || `Scale failed (${res.status})`);
      }

      const scaledFood: Food = await res.json();
      setFoods((prev) =>
        prev ? prev.map((item, i) => (i === index ? scaledFood : item)) : prev
      );
      setGramsInput(String(scaledFood.grams));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to scale food.");
    } finally {
      setScaling(false);
    }
  }

  async function handleSearchFood() {
    const q = searchQuery.trim();
    if (!q) return;

    setSearching(true);
    setError(null);
    try {
      const res = await fetch(
        `${API_URL}/foods/search?q=${encodeURIComponent(q)}`
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.detail || `Search failed (${res.status})`);
      }
      const data = await res.json();
      const matches: SearchMatch[] = Array.isArray(data.foods) ? data.foods : [];
      setSearchResults(matches.slice(0, 5));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Food search failed.");
    } finally {
      setSearching(false);
    }
  }

  function handlePickSearchMatch(index: number, match: SearchMatch) {
    if (!foods) return;
    const grams = foods[index].grams || 100;
    const factor = grams / 100;

    // USDA search results are per 100g, so scale to the item's grams
    const updated: Food = {
      name: match.name,
      grams,
      calories: fmt((match.calories ?? 0) * factor),
      proteins: fmt((match.proteins ?? 0) * factor),
      carbohydrates: fmt((match.carbohydrates ?? 0) * factor),
      fats: fmt((match.fats ?? 0) * factor),
    };

    setFoods((prev) =>
      prev ? prev.map((item, i) => (i === index ? updated : item)) : prev
    );
    setSearchResults([]);
    setSearchQuery(updated.name);
  }

  function handleRemoveFood(index: number) {
    setFoods((prev) => (prev ? prev.filter((_, i) => i !== index) : prev));
    if (editingIndex === index) {
      setEditingIndex(null);
      setSearchResults([]);
    } else if (editingIndex !== null && editingIndex > index) {
      setEditingIndex(editingIndex - 1);
    }
  }

  async function handleConfirm() {
    if (!selectedFile || !foods || foods.length === 0) return;

    setSaving(true);
    setError(null);

    try {
      // 1. Upload the photo first to get photo_path
      const formData = new FormData();
      formData.append("file", selectedFile);

      const photoRes = await fetch(`${API_URL}/photos`, {
        method: "POST",
        body: formData,
      });

      if (!photoRes.ok) {
        const errData = await photoRes.json().catch(() => null);
        throw new Error(
          errData?.detail || `Photo upload failed (${photoRes.status})`
        );
      }

      const { photo_path } = await photoRes.json();

      // 2. Save the meal using the exact Meal shape in backend/gemini.py
      const fallbackName =
        mealSlot.charAt(0).toUpperCase() + mealSlot.slice(1);
      const mealPayload = {
        name: mealName.trim() || fallbackName,
        meal_slot: mealSlot,
        items: foods,
        photo_path,
        eaten_at: new Date().toISOString(),
      };

      const mealRes = await fetch(`${API_URL}/meals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mealPayload),
      });

      if (!mealRes.ok) {
        const errData = await mealRes.json().catch(() => null);
        throw new Error(
          errData?.detail || `Save meal failed (${mealRes.status})`
        );
      }

      // Refresh today's totals and clear the screen for the next meal
      const updatedTotals = await loadTodayTotals();
      if (updatedTotals) setTodayTotals(updatedTotals);
      setSelectedFile(null);
      setPreviewUrl(null);
      setFoods(null);
      setEditingIndex(null);
      setSearchResults([]);
      setMealName("");
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save meal.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="min-h-screen w-full max-w-md mx-auto px-4 py-6 flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">Log a Meal</h1>
        <p className="text-sm text-neutral-500 mt-1">
          Take a photo or upload one from your device.
        </p>
      </header>

      {/* Today's totals from GET /today */}
      <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 p-4 grid grid-cols-2 gap-3">
        <div>
          <p className="text-xs font-medium text-neutral-500 uppercase tracking-wide">
            Today&apos;s Calories
          </p>
          <p className="text-xl font-bold mt-0.5">
            {todayTotals ? `${fmt(todayTotals.calories)} kcal` : "—"}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs font-medium text-neutral-500 uppercase tracking-wide">
            Today&apos;s Protein
          </p>
          <p className="text-xl font-bold mt-0.5">
            {todayTotals ? `${fmt(todayTotals.protein)} g` : "—"}
          </p>
        </div>
      </section>

      {/* Hidden file inputs: one forces camera on mobile, one opens file picker */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileSelect}
        className="hidden"
      />
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileSelect}
        className="hidden"
      />

      {/* Mobile-friendly action buttons */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          disabled={loading || saving}
          onClick={() => cameraInputRef.current?.click()}
          className="min-h-12 px-4 py-3 rounded-xl bg-emerald-600 text-white font-medium text-sm active:scale-[0.98] transition disabled:opacity-50"
        >
          Take photo
        </button>
        <button
          type="button"
          disabled={loading || saving}
          onClick={() => uploadInputRef.current?.click()}
          className="min-h-12 px-4 py-3 rounded-xl border border-neutral-300 dark:border-neutral-700 font-medium text-sm active:scale-[0.98] transition disabled:opacity-50"
        >
          Upload photo
        </button>
      </div>

      {/* Saved confirmation */}
      {saved && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 px-4 py-3 text-sm font-medium text-center">
          Saved
        </div>
      )}

      {/* Selected photo preview */}
      {previewUrl && (
        <div className="rounded-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-900">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewUrl}
            alt="Selected meal"
            className="w-full max-h-72 object-cover"
          />
        </div>
      )}

      {/* Loading state */}
      {loading && (
        <div className="rounded-xl bg-neutral-100 dark:bg-neutral-900 px-4 py-3 text-sm font-medium text-center">
          Reading your meal...
        </div>
      )}

      {/* Error message */}
      {error && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 px-4 py-3 text-sm"
        >
          {error}
        </div>
      )}

      {/* Food list with meal total and confirm controls */}
      {foods !== null && (
        <section className="flex flex-col gap-3">
          {/* Meal total at the top */}
          <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300 uppercase tracking-wide">
                Meal Total
              </p>
              <p className="text-2xl font-bold text-emerald-950 dark:text-emerald-50">
                {fmt(foods.reduce((sum, f) => sum + f.calories, 0))} kcal
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300 uppercase tracking-wide">
                Protein
              </p>
              <p className="text-2xl font-bold text-emerald-950 dark:text-emerald-50">
                {fmt(foods.reduce((sum, f) => sum + f.proteins, 0))} g
              </p>
            </div>
          </div>

          {foods.length === 0 ? (
            <p className="text-sm text-neutral-500 text-center py-4">
              No foods detected.
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {foods.map((food, index) => {
                const isEditing = editingIndex === index;
                return (
                  <li
                    key={`${food.name}-${index}`}
                    className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex flex-col gap-3"
                  >
                    {/* Tap card header to toggle edit mode */}
                    <button
                      type="button"
                      onClick={() => openEditor(index)}
                      className="w-full text-left flex items-baseline justify-between gap-2"
                    >
                      <h2 className="font-semibold text-base leading-snug">
                        {food.name}
                      </h2>
                      <span className="text-sm font-medium text-neutral-500 shrink-0">
                        {fmt(food.grams)} g · {isEditing ? "Done" : "Edit"}
                      </span>
                    </button>

                    {/* Macros grid */}
                    <div className="grid grid-cols-4 gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800 text-center">
                      <div>
                        <p className="text-[11px] text-neutral-500">Calories</p>
                        <p className="text-sm font-semibold">
                          {fmt(food.calories)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-neutral-500">Protein</p>
                        <p className="text-sm font-semibold">
                          {fmt(food.proteins)}g
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-neutral-500">Carbs</p>
                        <p className="text-sm font-semibold">
                          {fmt(food.carbohydrates)}g
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-neutral-500">Fat</p>
                        <p className="text-sm font-semibold">
                          {fmt(food.fats)}g
                        </p>
                      </div>
                    </div>

                    {/* Inline editor for grams, food search, and removal */}
                    {isEditing && (
                      <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 flex flex-col gap-3">
                        {/* Grams editor */}
                        <div className="flex gap-2">
                          <input
                            type="number"
                            inputMode="decimal"
                            min="1"
                            step="any"
                            value={gramsInput}
                            onChange={(e) => setGramsInput(e.target.value)}
                            placeholder="Grams"
                            className="flex-1 min-h-10 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-transparent px-3 text-sm"
                          />
                          <button
                            type="button"
                            disabled={scaling}
                            onClick={() => handleScaleGrams(index)}
                            className="min-h-10 px-4 rounded-xl bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 text-sm font-medium disabled:opacity-50"
                          >
                            {scaling ? "Scaling..." : "Update g"}
                          </button>
                        </div>

                        {/* Food name search */}
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search food name..."
                            className="flex-1 min-h-10 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-transparent px-3 text-sm"
                          />
                          <button
                            type="button"
                            disabled={searching}
                            onClick={handleSearchFood}
                            className="min-h-10 px-4 rounded-xl border border-neutral-300 dark:border-neutral-700 text-sm font-medium disabled:opacity-50"
                          >
                            {searching ? "..." : "Search"}
                          </button>
                        </div>

                        {/* Up to 5 search matches */}
                        {searchResults.length > 0 && (
                          <ul className="rounded-xl border border-neutral-200 dark:border-neutral-800 divide-y divide-neutral-200 dark:divide-neutral-800 overflow-hidden">
                            {searchResults.map((match, mIdx) => (
                              <li key={`${match.name}-${mIdx}`}>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handlePickSearchMatch(index, match)
                                  }
                                  className="w-full text-left px-3 py-2.5 text-xs hover:bg-neutral-100 dark:hover:bg-neutral-800 flex justify-between gap-2"
                                >
                                  <span className="font-medium">
                                    {match.name}
                                  </span>
                                  <span className="text-neutral-500 shrink-0">
                                    {fmt(match.calories ?? 0)} kcal/100g
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}

                        <button
                          type="button"
                          onClick={() => handleRemoveFood(index)}
                          className="min-h-10 rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 text-sm font-medium"
                        >
                          Remove food
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {/* Meal slot picker & Confirm button */}
          {foods.length > 0 && (
            <div className="flex flex-col gap-3 pt-2">
              <div className="grid grid-cols-4 gap-2">
                {MEAL_SLOTS.map((slot) => (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => setMealSlot(slot)}
                    className={`min-h-10 rounded-xl text-xs font-medium capitalize border transition ${
                      mealSlot === slot
                        ? "bg-emerald-600 border-emerald-600 text-white"
                        : "border-neutral-300 dark:border-neutral-700"
                    }`}
                  >
                    {slot}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={mealName}
                onChange={(e) => setMealName(e.target.value)}
                placeholder="Meal name (optional)"
                className="min-h-11 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-transparent px-3 text-sm"
              />

              <button
                type="button"
                disabled={saving}
                onClick={handleConfirm}
                className="min-h-12 w-full rounded-xl bg-emerald-600 text-white font-semibold text-base active:scale-[0.98] transition disabled:opacity-50"
              >
                {saving ? "Saving..." : "Confirm"}
              </button>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
