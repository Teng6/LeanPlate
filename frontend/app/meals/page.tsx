"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BentoCard, TabBar, VoltButton } from "@/components/ui";
import {
  fmtInt,
  formatMealTime,
  formatTodayHeader,
  loadTodayMeals,
  type LoggedMeal,
} from "@/lib/leanplate";

export default function MealsPage() {
  const router = useRouter();
  const [meals, setMeals] = useState<LoggedMeal[]>([]);
  const [dateLabel, setDateLabel] = useState("");

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      setDateLabel(formatTodayHeader());
      setMeals(loadTodayMeals());
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#0C0D10] text-[#F1F5F9] pb-24">
      <main className="w-full max-w-[390px] mx-auto px-5 pt-6 flex flex-col">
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

        <div className="mt-4 flex items-baseline justify-between">
          <h1 className="text-[45px] font-extrabold leading-[54px] tracking-[-2.205px]">
            Meals
          </h1>
          <span className="text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60 tabular-nums">
            {String(meals.length).padStart(2, "0")} ENTRIES
          </span>
        </div>

        {meals.length === 0 ? (
          <BentoCard className="mt-4 py-11 px-6 flex flex-col items-center text-center">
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
        ) : (
          <ul className="mt-4 flex flex-col gap-2.5">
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
                        {slotLabel} · {formatMealTime(meal.eaten_at)} ·{" "}
                        {meal.items_count} items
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

        <div className="mt-6">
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

      <TabBar active="meals" />
    </div>
  );
}
