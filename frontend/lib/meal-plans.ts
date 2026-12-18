import { API_URL } from "@/lib/leanplate";

export type FoodRecord = {
  id: number;
  name: string;
  price: number;
  price_grams: number;
  calories: number;
  proteins: number;
  carbohydrates: number;
  fats: number;
  source: "typed" | "ai_guess";
  created_at?: string;
};

export type PlanFood = {
  id: number;
  food_id: number;
  name: string;
  grams: number;
  calories: number;
  proteins: number;
  carbohydrates: number;
  fats: number;
  cost: number;
};

export type PlanTotals = {
  calories: number;
  proteins: number;
  carbohydrates: number;
  fats: number;
  cost: number;
};

export type MealPlan = {
  id: number;
  name: string;
  created_at: string;
  weekly_budget: number;
  variety: "low" | "medium" | "high";
  slots: string[];
  targets: Omit<PlanTotals, "cost">;
  days: Array<{
    day: number;
    slots: Array<{ slot: string; foods: PlanFood[]; totals: PlanTotals }>;
    totals: PlanTotals;
  }>;
  shopping_list: Array<{
    food_id: number;
    name: string;
    grams: number;
    price: number;
  }>;
  totals: PlanTotals;
  total_cost: number;
};

export type PlanProposal = {
  change: string;
  explanation: string;
  result: { feasible: boolean; total_cost: number | null };
};

export async function responseError(response: Response): Promise<Error> {
  const body = await response.json().catch(() => null);
  const detail = body?.detail;
  if (Array.isArray(detail)) {
    return new Error(detail.map((item) => item.msg ?? String(item)).join(" "));
  }
  if (typeof detail === "string") return new Error(detail);
  return new Error(`Request failed (${response.status}).`);
}

export async function fetchFoods(): Promise<FoodRecord[]> {
  const response = await fetch(`${API_URL}/foods`);
  if (!response.ok) throw await responseError(response);
  const data = await response.json();
  return data.foods ?? [];
}

export function peso(value: number): string {
  return `₱${Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function quantity(value: number): string {
  return Number(value || 0).toLocaleString("en-US", {
    maximumFractionDigits: 1,
  });
}

export const mealSlots = [
  "pre-workout",
  "post-workout",
  "breakfast",
  "lunch",
  "dinner",
] as const;

