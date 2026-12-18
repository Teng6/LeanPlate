"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { ErrorMessage, FormLabel, LoadingMessage, MealPlanShell, SectionCard, TextField, primaryButtonClass, secondaryButtonClass } from "@/components/meal-plan-ui";
import { API_URL } from "@/lib/leanplate";
import { mealSlots, peso, responseError, type MealPlan, type PlanProposal } from "@/lib/meal-plans";

type MakeResponse = { feasible: boolean; plan?: MealPlan; proposed_changes?: PlanProposal[] };

export default function MakePlanPage() {
  const router = useRouter();
  const [budget, setBudget] = useState("");
  const [slots, setSlots] = useState<string[]>(["breakfast", "lunch", "dinner"]);
  const [variety, setVariety] = useState<"low" | "medium" | "high">("medium");
  const [proposals, setProposals] = useState<PlanProposal[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleSlot(slot: string) {
    setSlots((current) => current.includes(slot) ? current.filter((item) => item !== slot) : [...current, slot]);
  }

  async function requestPlan(event?: FormEvent<HTMLFormElement>, acceptedChange?: string) {
    event?.preventDefault();
    if (!slots.length) {
      setError("Choose at least one meal slot.");
      return;
    }
    setLoading(true);
    setError(null);
    setProposals([]);
    try {
      const body = {
        weekly_budget: Number(budget),
        slots,
        variety,
        ...(acceptedChange ? { accepted_change: acceptedChange } : {}),
      };
      const response = await fetch(`${API_URL}/plans/make`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw await responseError(response);
      const result = await response.json() as MakeResponse;
      if (result.feasible && result.plan) {
        router.push(`/plans/${result.plan.id}`);
        return;
      }
      setProposals(result.proposed_changes ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not make this plan.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <MealPlanShell title="Make a plan" subtitle="Choose a weekly budget, meal slots, and how much variety you want.">
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <form onSubmit={(event) => void requestPlan(event)} className="mt-5 flex flex-col gap-3">
        <SectionCard>
          <TextField label="WEEKLY BUDGET (₱)" type="number" min="0" step="0.01" required value={budget} onChange={(event) => setBudget(event.target.value)} placeholder="e.g. 2500" />
          <div className="mt-5">
            <FormLabel>MEAL SLOTS</FormLabel>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {mealSlots.map((slot) => {
                const selected = slots.includes(slot);
                return <button key={slot} type="button" aria-pressed={selected} onClick={() => toggleSlot(slot)} className={`min-h-11 rounded-[11px] border px-2 text-[12px] font-bold capitalize transition ${selected ? "border-[#D8FE01] bg-[#D8FE01]/10 text-[#D8FE01]" : "border-[#F1F5F9]/10 bg-[#F1F5F9]/[0.03] text-[#F1F5F9]/60"}`}>{slot}</button>;
              })}
            </div>
          </div>
          <div className="mt-5">
            <FormLabel htmlFor="variety">VARIETY</FormLabel>
            <select id="variety" value={variety} onChange={(event) => setVariety(event.target.value as typeof variety)} className="mt-2 h-12 w-full rounded-[12px] border border-[#F1F5F9]/10 bg-[#0C0D10] px-3 text-[14px] font-semibold capitalize text-[#F1F5F9] outline-none focus:border-[#D8FE01]">
              {(["low", "medium", "high"] as const).map((level) => <option key={level} value={level} className="bg-[#0C0D10]">{level}</option>)}
            </select>
          </div>
        </SectionCard>
        <button type="submit" disabled={loading || !budget || !slots.length} className={`${primaryButtonClass} w-full`}>{loading ? "Building your plan…" : "Make plan"}</button>
      </form>

      {loading && <LoadingMessage>Checking your foods and targets. Gemini may take a minute.</LoadingMessage>}

      {!loading && proposals.length > 0 && (
        <section className="mt-6" aria-label="Suggested plan changes">
          <h2 className="text-[20px] font-extrabold tracking-[-0.5px]">A change may help</h2>
          <p className="mt-1 text-[12px] leading-5 text-[#F1F5F9]/55">The current plan does not fit the budget and targets. You can accept one suggestion or cancel.</p>
          <ul className="mt-3 flex flex-col gap-3">
            {proposals.map((proposal) => (
              <li key={proposal.change}>
                <SectionCard>
                  <h3 className="text-[14px] font-extrabold">{proposal.change}</h3>
                  <p className="mt-2 text-[13px] leading-5 text-[#F1F5F9]/65">{proposal.explanation}</p>
                  {proposal.result.total_cost !== null && <p className="mt-2 text-[12px] font-semibold text-[#D8FE01]">Estimated total: {peso(proposal.result.total_cost)}</p>}
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <button type="button" disabled={loading || !proposal.result.feasible} onClick={() => void requestPlan(undefined, proposal.change)} className={primaryButtonClass}>Accept</button>
                    <button type="button" disabled={loading} onClick={() => setProposals([])} className={secondaryButtonClass}>Cancel</button>
                  </div>
                </SectionCard>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!loading && proposals.length === 0 && <div className="mt-5 flex gap-4"><Link href="/foods" className="text-[12px] font-bold text-[#F1F5F9]/60 hover:text-[#D8FE01]">Manage foods</Link><Link href="/plans" className="text-[12px] font-bold text-[#F1F5F9]/60 hover:text-[#D8FE01]">Saved plans</Link></div>}
    </MealPlanShell>
  );
}

