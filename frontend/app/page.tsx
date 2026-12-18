"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BentoCard, CalorieRing, TabBar, VoltButton } from "@/components/ui";
import {
  DAILY_CALORIE_GOAL,
  DAILY_PROTEIN_GOAL,
  fmtInt,
  formatMealTime,
  formatTodayHeader,
  loadTodayMeals,
  loadTodayTotals,
  type LoggedMeal,
  type TodayTotals,
} from "@/lib/leanplate";

export default function TodayPage() {
  const router = useRouter();
  const [totals, setTotals] = useState<TodayTotals | null>(null);
  const [meals, setMeals] = useState<LoggedMeal[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [dateLabel, setDateLabel] = useState("");

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setDateLabel(formatTodayHeader());
      setMeals(loadTodayMeals());
    });
    loadTodayTotals().then((data) => {
      if (!active) return;
      setTotals(data ?? { calories: 0, protein: 0 });
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const calories = totals?.calories ?? 0;
  const protein = totals?.protein ?? 0;
  const caloriePct = Math.round((calories / DAILY_CALORIE_GOAL) * 100);
  const proteinPct = Math.round((protein / DAILY_PROTEIN_GOAL) * 100);
  const proteinBarPct = Math.min(Math.max(proteinPct, 0), 100);
  const remainingCalories = Math.max(DAILY_CALORIE_GOAL - calories, 0);
  const isEmpty = loaded && calories === 0 && meals.length === 0;

  return (
    <div className="min-h-screen bg-[#0C0D10] text-[#F1F5F9] pb-24">
      <main className="w-full max-w-[390px] mx-auto px-5 pt-6 flex flex-col">
        {/* Brand & Date Header */}
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-[5px]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/figma/icon-logo.svg"
              alt=""
              width={24}
              height={24}
              className="size-6"
            />
            <span className="text-[17px] font-extrabold leading-[21px] tracking-[0.4px]">
              LEANPLATE
            </span>
          </div>
          <span className="text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60">
            {dateLabel}
          </span>
        </header>

        {/* Page Title */}
        <h1 className="mt-4 text-[45px] font-extrabold leading-[54px] tracking-[-2.205px]">
          Today
        </h1>

        {isEmpty ? (
          <>
            {/* Empty Today Summary Cards */}
            <section className="mt-3 grid grid-cols-2 gap-3">
              <BentoCard className="p-[14px] flex flex-col justify-between min-h-[112px]">
                <span className="text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60">
                  CALORIES
                </span>
                <span className="text-[35px] font-extrabold leading-[42px] tracking-[-0.155px] text-[#D8FE01] tabular-nums">
                  0
                </span>
                <span className="text-[12px] font-medium leading-[15px] text-[#F1F5F9]/60 tabular-nums">
                  / {fmtInt(DAILY_CALORIE_GOAL)} kcal
                </span>
              </BentoCard>
              <BentoCard className="p-[14px] flex flex-col justify-between min-h-[112px]">
                <span className="text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60">
                  PROTEIN
                </span>
                <span className="text-[35px] font-extrabold leading-[42px] tracking-[-0.155px] text-[#F1F5F9] tabular-nums">
                  0 g
                </span>
                <span className="text-[12px] font-medium leading-[15px] text-[#F1F5F9]/60 tabular-nums">
                  / {DAILY_PROTEIN_GOAL} g
                </span>
              </BentoCard>
            </section>

            {/* Empty Meal Log */}
            <section className="mt-6">
              <h2 className="text-[23px] font-extrabold leading-[29px] tracking-[-1.127px]">
                Meal log
              </h2>
              <BentoCard className="mt-3 py-11 px-6 flex flex-col items-center text-center">
                <BentoCard className="size-[76px] flex items-center justify-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/figma/icon-plate.svg"
                    alt=""
                    width={46}
                    height={46}
                    className="size-[46px]"
                  />
                </BentoCard>
                <p className="mt-5 text-[27px] font-extrabold leading-[33px] tracking-[-0.8px]">
                  No meals yet.
                </p>
                <p className="mt-1 text-[17px] font-medium leading-[21px] text-[#F1F5F9]/60">
                  Log your first one.
                </p>
                <p className="mt-5 text-[13px] font-medium leading-[16px] text-[#F1F5F9]/60">
                  Take a photo or type your meal.
                </p>
              </BentoCard>
            </section>
          </>
        ) : (
          <>
            {/* Calories Bento */}
            <BentoCard className="mt-3 p-[15px]">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold leading-[12px] tracking-[1.55px]">
                  CALORIES
                </span>
                <span className="text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60 tabular-nums">
                  {caloriePct}% OF GOAL
                </span>
              </div>

              <div className="mt-3 mb-2">
                <CalorieRing calories={calories} goal={DAILY_CALORIE_GOAL} />
              </div>

              <p className="text-center text-[12px] font-medium leading-[15px] text-[#F1F5F9]/60 tabular-nums">
                {calories >= DAILY_CALORIE_GOAL
                  ? `${fmtInt(calories - DAILY_CALORIE_GOAL)} kcal over goal`
                  : `${fmtInt(remainingCalories)} kcal remaining`}
              </p>
            </BentoCard>

            {/* Protein Bento */}
            <BentoCard className="mt-3 p-[15px]">
              <span className="block text-[10px] font-bold leading-[12px] tracking-[1.55px]">
                PROTEIN
              </span>
              <div className="mt-2 flex items-baseline justify-between">
                <div className="flex items-baseline gap-2">
                  <span className="text-[29px] font-extrabold leading-[35px] tabular-nums">
                    {fmtInt(protein)}
                  </span>
                  <span className="text-[13px] font-semibold leading-[16px] text-[#F1F5F9]/60 tabular-nums">
                    / {DAILY_PROTEIN_GOAL} g
                  </span>
                </div>
                <span className="text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60 tabular-nums">
                  {proteinPct}% OF GOAL
                </span>
              </div>
              <div className="mt-3 h-[7px] w-full rounded-full bg-[#F1F5F9]/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#D8FE01] transition-all duration-500"
                  style={{ width: `${proteinBarPct}%` }}
                />
              </div>
            </BentoCard>

            {/* Meal Log Section */}
            <section className="mt-4">
              <div className="flex items-baseline justify-between">
                <h2 className="text-[23px] font-extrabold leading-[28px] tracking-[-1.127px]">
                  Meal log
                </h2>
                <span className="text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60 tabular-nums">
                  {String(meals.length).padStart(2, "0")} ENTRIES
                </span>
              </div>

              {meals.length === 0 ? (
                <BentoCard className="mt-3 p-4 text-center">
                  <p className="text-[13px] font-medium text-[#F1F5F9]/60">
                    Meals logged from this device will appear here.
                  </p>
                </BentoCard>
              ) : (
                <ul className="mt-3 flex flex-col gap-2">
                  {meals.map((meal) => {
                    const slotLabel =
                      meal.meal_slot.charAt(0).toUpperCase() +
                      meal.meal_slot.slice(1);
                    return (
                      <li key={meal.id}>
                        <BentoCard className="p-[6px] pr-3.5 min-h-[58px] flex items-center gap-3">
                          <div className="size-[46px] shrink-0 rounded-[12px] overflow-hidden bg-[#F1F5F9]/[0.06] flex items-center justify-center">
                            {meal.thumbnail ? (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={meal.thumbnail}
                                alt={meal.name}
                                className="size-full object-cover"
                              />
                            ) : (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src="/figma/icon-plate.svg"
                                alt=""
                                width={24}
                                height={24}
                                className="size-6 opacity-70"
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[14px] font-bold leading-[17px] truncate">
                              {meal.name}
                            </p>
                            <p className="text-[12px] font-normal leading-[15px] text-[#F1F5F9]/60 mt-0.5 tabular-nums">
                              {slotLabel} · {formatMealTime(meal.eaten_at)}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-[15px] font-extrabold leading-[18px] tracking-[-0.495px] text-[#D8FE01] tabular-nums">
                              {fmtInt(meal.calories)} kcal
                            </p>
                            <p className="text-[11px] font-medium leading-[14px] text-[#F1F5F9]/60 mt-0.5 tabular-nums">
                              {fmtInt(meal.protein)} g protein
                            </p>
                          </div>
                        </BentoCard>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}

        {/* Primary CTA */}
        <nav aria-label="Account and history" className="mt-5 grid grid-cols-2 gap-3">
          <Link href="/settings" className="rounded-[14px] border border-[#F1F5F9]/10 bg-[#F1F5F9]/[0.04] px-3 py-3 text-center text-[12px] font-bold text-[#F1F5F9]/75 transition hover:border-[#D8FE01]/50 hover:text-[#D8FE01]">
            Settings
          </Link>
          <Link href="/history" className="rounded-[14px] border border-[#F1F5F9]/10 bg-[#F1F5F9]/[0.04] px-3 py-3 text-center text-[12px] font-bold text-[#F1F5F9]/75 transition hover:border-[#D8FE01]/50 hover:text-[#D8FE01]">
            History
          </Link>
        </nav>
        <nav aria-label="Meal planning" className="mt-3 grid grid-cols-3 gap-2">
          <Link href="/foods" className="rounded-[14px] border border-[#F1F5F9]/10 bg-[#F1F5F9]/[0.04] px-2 py-3 text-center text-[11px] font-bold text-[#F1F5F9]/75 transition hover:border-[#D8FE01]/50 hover:text-[#D8FE01]">
            Foods
          </Link>
          <Link href="/plans/make" className="rounded-[14px] border border-[#F1F5F9]/10 bg-[#F1F5F9]/[0.04] px-2 py-3 text-center text-[11px] font-bold text-[#F1F5F9]/75 transition hover:border-[#D8FE01]/50 hover:text-[#D8FE01]">
            Make plan
          </Link>
          <Link href="/plans" className="rounded-[14px] border border-[#F1F5F9]/10 bg-[#F1F5F9]/[0.04] px-2 py-3 text-center text-[11px] font-bold text-[#F1F5F9]/75 transition hover:border-[#D8FE01]/50 hover:text-[#D8FE01]">
            Saved plans
          </Link>
        </nav>
        <div className="mt-5">
          <VoltButton onClick={() => router.push("/log")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/figma/icon-camera-dark.svg"
              alt=""
              width={20}
              height={20}
              className="size-5"
            />
            <span>Log a meal</span>
          </VoltButton>
        </div>
      </main>

      <TabBar active="today" />
    </div>
  );
}
