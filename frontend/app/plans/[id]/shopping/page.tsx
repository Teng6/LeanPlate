"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ErrorMessage, LoadingMessage, MealPlanShell, SectionCard } from "@/components/meal-plan-ui";
import { API_URL } from "@/lib/leanplate";
import { peso, quantity, responseError, type MealPlan } from "@/lib/meal-plans";

export default function ShoppingListPage() {
  const params = useParams<{ id: string }>();
  const [plan, setPlan] = useState<MealPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch(`${API_URL}/plans/${Number(params.id)}`);
        if (!response.ok) throw await responseError(response);
        const data = await response.json();
        if (active) setPlan(data);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load this shopping list.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [params.id]);

  return (
    <MealPlanShell title="Shopping list" subtitle={`Everything for seven days${plan ? ` · Plan #${plan.id}` : ""}`}>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {loading ? <LoadingMessage>Loading shopping list…</LoadingMessage> : plan && (
        <>
          <SectionCard className="mt-5">
            <div className="flex items-end justify-between gap-2">
              <div><p className="text-[10px] font-bold tracking-[1px] text-[#F1F5F9]/50">ESTIMATED TOTAL</p><p className="mt-1 text-[27px] font-extrabold tabular-nums text-[#D8FE01]">{peso(plan.total_cost)}</p></div>
              <span className="text-right text-[11px] text-[#F1F5F9]/55">Budget<br /><b className="text-[12px] text-[#F1F5F9]">{peso(plan.weekly_budget)}</b></span>
            </div>
          </SectionCard>
          {plan.shopping_list.length === 0 ? (
            <SectionCard className="mt-3 text-[13px] text-[#F1F5F9]/60">This plan has no food items yet.</SectionCard>
          ) : (
            <ul className="mt-3 flex flex-col gap-2">
              {plan.shopping_list.map((food) => (
                <li key={food.food_id}>
                  <SectionCard className="flex items-center justify-between gap-3 py-4">
                    <div className="min-w-0"><h2 className="break-words text-[14px] font-extrabold">{food.name}</h2><p className="mt-1 text-[12px] text-[#F1F5F9]/55">{quantity(food.grams)} g total</p></div>
                    <p className="shrink-0 text-[14px] font-extrabold tabular-nums text-[#D8FE01]">{peso(food.price)}</p>
                  </SectionCard>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-5"><Link href={`/plans/${plan.id}`} className="text-[12px] font-bold text-[#F1F5F9]/60 hover:text-[#D8FE01]">← Back to plan</Link></div>
        </>
      )}
    </MealPlanShell>
  );
}

