export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export const DAILY_CALORIE_GOAL = 2000;
export const DAILY_PROTEIN_GOAL = 161;

export type Food = {
  name: string;
  grams: number;
  calories: number;
  proteins: number;
  carbohydrates: number;
  fats: number;
};

export type MealSlot = "breakfast" | "lunch" | "dinner" | "snack";

export const MEAL_SLOTS: MealSlot[] = ["breakfast", "lunch", "dinner", "snack"];

export type SearchMatch = {
  name: string;
  calories?: number;
  proteins?: number;
  carbohydrates?: number;
  fats?: number;
};

export type TodayTotals = {
  calories: number;
  protein: number;
  carbohydrates?: number;
  fats?: number;
};

export type LoggedMeal = {
  id: string;
  name: string;
  meal_slot: MealSlot;
  calories: number;
  protein: number;
  eaten_at: string;
  items_count: number;
  thumbnail?: string | null;
};

export const fmt = (n: number) => Math.round(n * 10) / 10;

export const fmtInt = (n: number) =>
  Math.round(n).toLocaleString("en-US");

export function formatTodayHeader(date = new Date()): string {
  return date
    .toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    })
    .toUpperCase();
}

export function formatMealTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export async function loadTodayTotals(): Promise<TodayTotals | null> {
  try {
    const res = await fetch(`${API_URL}/today`);
    if (!res.ok) return null;
    const data = await res.json();
    return {
      calories: Number(data.calories) || 0,
      protein: Number(data.protein) || 0,
      carbohydrates: Number(data.carbohydrates) || 0,
      fats: Number(data.fats) || 0,
    };
  } catch {
    return null;
  }
}

function getTodayStorageKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `leanplate_meals_${y}-${m}-${day}`;
}

export function loadTodayMeals(): LoggedMeal[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(getTodayStorageKey());
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveTodayMeal(meal: LoggedMeal): void {
  if (typeof window === "undefined") return;
  try {
    const existing = loadTodayMeals();
    const updated = [meal, ...existing];
    window.localStorage.setItem(getTodayStorageKey(), JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
}
