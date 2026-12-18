"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ErrorMessage, LoadingMessage, MealPlanShell, SectionCard, primaryButtonClass, secondaryButtonClass } from "@/components/meal-plan-ui";
import { API_URL } from "@/lib/leanplate";
import { peso, responseError } from "@/lib/meal-plans";

type SavedPlan = { id: number; created_at: string; weekly_budget: number; total_cost: number };

export default function SavedPlansPage() {
  const [plans, setPlans] = useState<SavedPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch(`${API_URL}/plans`);
        if (!response.ok) throw await responseError(response);
        const data = await response.json();
        if (active) setPlans(data.plans ?? []);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load saved plans.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  return (
    <MealPlanShell title="Saved plans" subtitle="Open a plan to see each day, swap foods, or view its shopping list.">
      <div className="mt-5"><Link href="/plans/make" className={primaryButtonClass}>Make a new plan</Link></div>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {loading ? <LoadingMessage>Loading saved plans…</LoadingMessage> : plans.length === 0 ? (
        <SectionCard className="mt-4 text-[13px] leading-5 text-[#F1F5F9]/60">No saved plans yet. Make a plan to see it here.</SectionCard>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {plans.map((plan) => (
            <li key={plan.id}>
              <SectionCard className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-[15px] font-extrabold">Meal plan #{plan.id}</h2>
                  <p className="mt-1 text-[12px] text-[#F1F5F9]/55">{new Date(plan.created_at).toLocaleString()}</p>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
                    <span>Budget <b>{peso(plan.weekly_budget)}</b></span>
                    <span>Total <b className="text-[#D8FE01]">{peso(plan.total_cost)}</b></span>
                  </div>
                </div>
                <Link href={`/plans/${plan.id}`} className={secondaryButtonClass}>Open plan</Link>
              </SectionCard>
            </li>
          ))}
        </ul>
      )}
    </MealPlanShell>
  );
}

