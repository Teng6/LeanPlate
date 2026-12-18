"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { ErrorMessage, FormLabel, LoadingMessage, MealPlanShell, SectionCard, TextField, primaryButtonClass, secondaryButtonClass } from "@/components/meal-plan-ui";
import { API_URL } from "@/lib/leanplate";
import { fetchFoods, peso, quantity, responseError, type FoodRecord } from "@/lib/meal-plans";

type FoodForm = {
  name: string;
  price: string;
  price_grams: string;
  calories: string;
  proteins: string;
  carbohydrates: string;
  fats: string;
};

type ProfileSettings = {
  sex: string;
  age: number;
  height_cm: number;
  weight_kg: number;
  activity: string;
  goal: string;
  liked_food_ids: number[];
  disliked_food_ids: number[];
};

const blankFood: FoodForm = {
  name: "", price: "", price_grams: "", calories: "", proteins: "", carbohydrates: "", fats: "",
};

function foodPayload(food: FoodForm) {
  return {
    name: food.name.trim().toLowerCase(),
    price: Number(food.price),
    price_grams: Number(food.price_grams),
    calories: Number(food.calories),
    proteins: Number(food.proteins),
    carbohydrates: Number(food.carbohydrates),
    fats: Number(food.fats),
  };
}

export default function FoodsPage() {
  const [foods, setFoods] = useState<FoodRecord[]>([]);
  const [preferences, setPreferences] = useState<Record<number, "liked" | "disliked" | "neither">>({});
  const [settings, setSettings] = useState<ProfileSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingFood, setSavingFood] = useState(false);
  const [savingLikes, setSavingLikes] = useState(false);
  const [savedLikes, setSavedLikes] = useState(false);
  const [newFood, setNewFood] = useState<FoodForm>(blankFood);
  const [editId, setEditId] = useState<number | null>(null);
  const [priceDraft, setPriceDraft] = useState("");
  const [savingPrice, setSavingPrice] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [foodRows, settingsResponse] = await Promise.all([
        fetchFoods(),
        fetch(`${API_URL}/settings`),
      ]);
      if (!settingsResponse.ok) throw await responseError(settingsResponse);
      const settingsData = await settingsResponse.json();
      setFoods(foodRows);
      if (settingsData.settings) {
        const current = settingsData.settings as ProfileSettings;
        setSettings(current);
        const next: Record<number, "liked" | "disliked" | "neither"> = {};
        current.liked_food_ids.forEach((id) => { next[id] = "liked"; });
        current.disliked_food_ids.forEach((id) => { next[id] = "disliked"; });
        setPreferences(next);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load foods and settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function addFood(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingFood(true);
    setError(null);
    try {
      const response = await fetch(`${API_URL}/foods`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...foodPayload(newFood), source: "typed" }),
      });
      if (!response.ok) throw await responseError(response);
      const created = await response.json();
      setFoods((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name)));
      setNewFood(blankFood);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not add this food.");
    } finally {
      setSavingFood(false);
    }
  }

  function choosePreference(id: number, value: "liked" | "disliked" | "neither") {
    setPreferences((current) => ({ ...current, [id]: value }));
    setSavedLikes(false);
    setError(null);
  }

  async function savePreferences() {
    if (!settings) {
      setError("Save your profile in Settings before saving food preferences.");
      return;
    }
    setSavingLikes(true);
    setError(null);
    setSavedLikes(false);
    const liked_food_ids = Object.entries(preferences).filter(([, value]) => value === "liked").map(([id]) => Number(id));
    const disliked_food_ids = Object.entries(preferences).filter(([, value]) => value === "disliked").map(([id]) => Number(id));
    try {
      const response = await fetch(`${API_URL}/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...settings, liked_food_ids, disliked_food_ids }),
      });
      if (!response.ok) throw await responseError(response);
      const data = await response.json();
      setSettings(data.settings ?? { ...settings, liked_food_ids, disliked_food_ids });
      setSavedLikes(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save food preferences.");
    } finally {
      setSavingLikes(false);
    }
  }

  async function savePrice(food: FoodRecord) {
    setSavingPrice(true);
    setError(null);
    try {
      const response = await fetch(`${API_URL}/foods/${food.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: food.name,
          price: Number(priceDraft),
          price_grams: food.price_grams,
          calories: food.calories,
          proteins: food.proteins,
          carbohydrates: food.carbohydrates,
          fats: food.fats,
        }),
      });
      if (!response.ok) throw await responseError(response);
      const updated = await response.json();
      setFoods((current) => current.map((row) => row.id === food.id ? updated : row));
      setEditId(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update this price.");
    } finally {
      setSavingPrice(false);
    }
  }

  const selectedClass = "border-[#D8FE01] bg-[#D8FE01]/10 text-[#D8FE01]";
  return (
    <MealPlanShell title="Your foods" subtitle="Track prices and choose the foods you want the planner to use.">
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {loading ? <LoadingMessage>Loading foods…</LoadingMessage> : (
        <>
          <section className="mt-5" aria-label="Food list">
            <div className="mb-3 flex items-end justify-between gap-3">
              <h2 className="text-[20px] font-extrabold tracking-[-0.5px]">Food list</h2>
              <span className="text-[10px] font-bold tracking-[1px] text-[#F1F5F9]/45">{foods.length} FOODS</span>
            </div>
            {foods.length === 0 ? (
              <SectionCard className="text-[13px] text-[#F1F5F9]/60">No foods yet. Add one below.</SectionCard>
            ) : (
              <ul className="flex flex-col gap-3">
                {foods.map((food) => {
                  const preference = preferences[food.id] ?? "neither";
                  return (
                    <li key={food.id}>
                      <SectionCard>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="break-words text-[16px] font-extrabold">{food.name}</h3>
                            <p className="mt-1 text-[12px] text-[#F1F5F9]/55">{quantity(food.price_grams)} g for {peso(food.price)} · {food.source === "ai_guess" ? "AI estimate" : "Typed"}</p>
                          </div>
                          {editId === food.id ? (
                            <div className="flex items-end gap-2">
                              <TextField label="NEW PRICE (₱)" type="number" min="0" step="0.01" value={priceDraft} onChange={(event) => setPriceDraft(event.target.value)} />
                              <button type="button" disabled={savingPrice || !priceDraft} onClick={() => void savePrice(food)} className={primaryButtonClass}>{savingPrice ? "Saving…" : "Save"}</button>
                              <button type="button" onClick={() => setEditId(null)} className={secondaryButtonClass}>Cancel</button>
                            </div>
                          ) : (
                            <button type="button" onClick={() => { setEditId(food.id); setPriceDraft(String(food.price)); }} className={secondaryButtonClass}>Edit price</button>
                          )}
                        </div>
                        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                          {(["Calories", "Protein", "Carbs", "Fats"] as const).map((label, index) => {
                            const value = [food.calories, food.proteins, food.carbohydrates, food.fats][index];
                            return <div key={label} className="rounded-[10px] bg-[#0C0D10]/70 px-2.5 py-2">
                              <p className="text-[9px] font-bold tracking-[1px] text-[#F1F5F9]/45">{label.toUpperCase()}</p>
                              <p className="mt-1 text-[12px] font-bold tabular-nums">{quantity(value)} {index === 0 ? "kcal" : "g"} / 100 g</p>
                            </div>;
                          })}
                        </div>
                        <div className="mt-4">
                          <FormLabel>PLANNER PREFERENCE</FormLabel>
                          <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label={`Preference for ${food.name}`}>
                            {(["liked", "disliked", "neither"] as const).map((value) => (
                              <button key={value} type="button" aria-pressed={preference === value} onClick={() => choosePreference(food.id, value)} className={`min-h-10 rounded-[10px] border text-[11px] font-bold capitalize transition ${preference === value ? selectedClass : "border-[#F1F5F9]/10 bg-[#F1F5F9]/[0.03] text-[#F1F5F9]/55"}`}>{value}</button>
                            ))}
                          </div>
                        </div>
                      </SectionCard>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => void savePreferences()} disabled={savingLikes || loading} className={primaryButtonClass}>{savingLikes ? "Saving…" : "Save preferences"}</button>
              {savedLikes && <span role="status" className="text-[12px] font-semibold text-[#D8FE01]">Preferences saved.</span>}
              {!settings && <Link href="/settings" className="text-[12px] font-bold text-[#F1F5F9]/60 hover:text-[#D8FE01]">Set up your profile</Link>}
            </div>
          </section>

          <section className="mt-8" aria-label="Add a food">
            <h2 className="mb-3 text-[20px] font-extrabold tracking-[-0.5px]">Add a food</h2>
            <SectionCard>
              <form onSubmit={addFood} className="grid grid-cols-2 gap-3">
                <div className="col-span-2"><TextField label="NAME" required maxLength={120} value={newFood.name} onChange={(event) => setNewFood({ ...newFood, name: event.target.value })} placeholder="e.g. grilled chicken" /></div>
                <TextField label="PRICE (₱)" type="number" min="0" step="0.01" required value={newFood.price} onChange={(event) => setNewFood({ ...newFood, price: event.target.value })} />
                <TextField label="GRAMS FOR PRICE" type="number" min="0.01" step="any" required value={newFood.price_grams} onChange={(event) => setNewFood({ ...newFood, price_grams: event.target.value })} />
                <TextField label="CALORIES / 100 G" type="number" min="0" step="any" required value={newFood.calories} onChange={(event) => setNewFood({ ...newFood, calories: event.target.value })} />
                <TextField label="PROTEIN / 100 G" type="number" min="0" step="any" required value={newFood.proteins} onChange={(event) => setNewFood({ ...newFood, proteins: event.target.value })} />
                <TextField label="CARBS / 100 G" type="number" min="0" step="any" required value={newFood.carbohydrates} onChange={(event) => setNewFood({ ...newFood, carbohydrates: event.target.value })} />
                <TextField label="FATS / 100 G" type="number" min="0" step="any" required value={newFood.fats} onChange={(event) => setNewFood({ ...newFood, fats: event.target.value })} />
                <div className="col-span-2 pt-1"><button type="submit" disabled={savingFood} className={`${primaryButtonClass} w-full`}>{savingFood ? "Adding food…" : "Add food"}</button></div>
              </form>
            </SectionCard>
          </section>
        </>
      )}
    </MealPlanShell>
  );
}

