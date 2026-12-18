"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ErrorMessage, LoadingMessage, MealPlanShell, SectionCard, primaryButtonClass } from "@/components/meal-plan-ui";
import { API_URL } from "@/lib/leanplate";
import { fetchFoods, peso, quantity, responseError, type FoodRecord, type MealPlan, type PlanTotals } from "@/lib/meal-plans";

function Metric({ label, value, unit }: { label: string; value: number; unit: string }) {
  return <span className="text-[10px] font-semibold text-[#F1F5F9]/55">{label} <b className="text-[12px] text-[#F1F5F9]">{quantity(value)}{unit}</b></span>;
}

function Totals({ totals, week = false }: { totals: PlanTotals; week?: boolean }) {
  return (
    <div className={`grid grid-cols-2 gap-x-3 gap-y-2 rounded-[11px] bg-[#0C0D10]/70 p-3 sm:grid-cols-5 ${week ? "mt-4" : "mt-3"}`}>
      <Metric label={week ? "WEEK" : "DAY"} value={totals.calories} unit=" kcal" />
      <Metric label="PROTEIN" value={totals.proteins} unit=" g" />
      <Metric label="CARBS" value={totals.carbohydrates} unit=" g" />
      <Metric label="FATS" value={totals.fats} unit=" g" />
      <span className="text-[10px] font-semibold text-[#F1F5F9]/55">COST <b className="text-[12px] text-[#D8FE01]">{peso(totals.cost)}</b></span>
    </div>
  );
}

export default function PlanViewPage() {
  const params = useParams<{ id: string }>();
  const planId = Number(params.id);
  const [plan, setPlan] = useState<MealPlan | null>(null);
  const [foods, setFoods] = useState<FoodRecord[]>([]);
  const [choices, setChoices] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [swappingId, setSwappingId] = useState<number | null>(null);
  const [swapMessage, setSwapMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [planResponse, foodRows] = await Promise.all([
        fetch(`${API_URL}/plans/${planId}`),
        fetchFoods(),
      ]);
      if (!planResponse.ok) throw await responseError(planResponse);
      const planData = await planResponse.json();
      setPlan(planData);
      setFoods(foodRows);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load this plan.");
    } finally {
      setLoading(false);
    }
  }, [planId]);

  useEffect(() => { void load(); }, [load]);

  async function swap(itemId: number) {
    const newFoodId = Number(choices[itemId]);
    if (!newFoodId) return;
    setSwappingId(itemId);
    setError(null);
    setSwapMessage(null);
    try {
      const response = await fetch(`${API_URL}/plans/${planId}/swap`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan_item_id: itemId, new_food_id: newFoodId }),
      });
      if (!response.ok) throw await responseError(response);
      const updated = await response.json();
      setPlan(updated);
      setChoices({});
      setSwapMessage("Food swapped and plan totals updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not swap this food.");
    } finally {
      setSwappingId(null);
    }
  }

  return (
    <MealPlanShell title={plan ? `Plan #${plan.id}` : "Meal plan"} subtitle={plan ? `${new Date(plan.created_at).toLocaleDateString()} · ${plan.variety} variety · ${peso(plan.weekly_budget)} weekly budget` : "Your saved meals for the week."}>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {swapMessage && <p role="status" className="mt-3 text-[12px] font-semibold text-[#D8FE01]">{swapMessage}</p>}
      {loading ? <LoadingMessage>Loading plan…</LoadingMessage> : plan && (
        <>
          <SectionCard className="mt-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div><p className="text-[10px] font-bold tracking-[1px] text-[#F1F5F9]/50">WEEK TOTAL</p><p className="mt-1 text-[26px] font-extrabold tabular-nums text-[#D8FE01]">{peso(plan.total_cost)}</p></div>
              <Link href={`/plans/${plan.id}/shopping`} className={`${primaryButtonClass} min-h-10`}>Shopping list</Link>
            </div>
            <Totals totals={plan.totals} week />
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#F1F5F9]/55">
              <span>Budget {peso(plan.weekly_budget)}</span><span>Target {quantity(plan.targets.calories)} kcal/day</span><span>{plan.slots.length} meal slots</span>
            </div>
          </SectionCard>

          <section className="mt-6" aria-label="Seven day meal plan">
            <h2 className="mb-3 text-[20px] font-extrabold tracking-[-0.5px]">Your week</h2>
            <div className="flex flex-col gap-4">
              {plan.days.map((day) => (
                <SectionCard key={day.day}>
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-[18px] font-extrabold">Day {day.day}</h3>
                    <span className="text-[12px] font-bold tabular-nums text-[#D8FE01]">{peso(day.totals.cost)}</span>
                  </div>
                  <Totals totals={day.totals} />
                  <div className="mt-4 flex flex-col gap-3">
                    {day.slots.map((slot) => (
                      <section key={slot.slot} className="border-t border-[#F1F5F9]/10 pt-3">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-[13px] font-extrabold capitalize">{slot.slot}</h4>
                          <span className="text-[11px] font-semibold text-[#F1F5F9]/55">{peso(slot.totals.cost)}</span>
                        </div>
                        {slot.foods.length === 0 ? <p className="mt-2 text-[12px] text-[#F1F5F9]/45">No foods in this slot.</p> : (
                          <ul className="mt-2 flex flex-col gap-2">
                            {slot.foods.map((food) => (
                              <li key={food.id} className="rounded-[12px] border border-[#F1F5F9]/[0.08] bg-[#0C0D10]/50 p-3">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div className="min-w-0"><h5 className="break-words text-[13px] font-bold">{food.name}</h5><p className="mt-1 text-[11px] font-semibold text-[#D8FE01]">{quantity(food.grams)} g · {peso(food.cost)}</p></div>
                                </div>
                                <div className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-4">
                                  <Metric label="CALORIES" value={food.calories} unit=" kcal" />
                                  <Metric label="PROTEIN" value={food.proteins} unit=" g" />
                                  <Metric label="CARBS" value={food.carbohydrates} unit=" g" />
                                  <Metric label="FATS" value={food.fats} unit=" g" />
                                </div>
                                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                                  <label className="min-w-0 flex-1">
                                    <span className="sr-only">Choose replacement for {food.name}</span>
                                    <select value={choices[food.id] ?? ""} onChange={(event) => setChoices((current) => ({ ...current, [food.id]: event.target.value }))} className="h-11 w-full rounded-[10px] border border-[#F1F5F9]/10 bg-[#0C0D10] px-3 text-[12px] text-[#F1F5F9] outline-none focus:border-[#D8FE01]">
                                      <option value="" className="bg-[#0C0D10]">Choose food to swap in</option>
                                      {foods.map((option) => <option key={option.id} value={option.id} className="bg-[#0C0D10]">{option.name}</option>)}
                                    </select>
                                  </label>
                                  <button type="button" disabled={!choices[food.id] || swappingId !== null} onClick={() => void swap(food.id)} className={`${primaryButtonClass} min-h-11 sm:min-w-24`}>{swappingId === food.id ? "Swapping…" : "Swap"}</button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>
                    ))}
                  </div>
                </SectionCard>
              ))}
            </div>
          </section>
          <div className="mt-5"><Link href="/plans" className="text-[12px] font-bold text-[#F1F5F9]/60 hover:text-[#D8FE01]">← Saved plans</Link></div>
        </>
      )}
    </MealPlanShell>
  );
}

