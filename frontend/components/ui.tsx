"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { DAILY_CALORIE_GOAL, fmtInt } from "@/lib/leanplate";

export function BentoCard({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-[16px] bg-[#f1f5f9]/[0.04] border border-[#f1f5f9]/10 ${className}`}
    >
      {children}
    </div>
  );
}

export function IconButton({
  onClick,
  ariaLabel,
  disabled,
  children,
  className = "",
}: {
  onClick?: () => void;
  ariaLabel: string;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      className={`size-12 shrink-0 rounded-[16px] bg-[#f1f5f9]/[0.04] border border-[#f1f5f9]/10 flex items-center justify-center active:scale-[0.97] transition disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

export function VoltButton({
  onClick,
  disabled,
  type = "button",
  children,
  className = "",
}: {
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`h-[52px] w-full rounded-[16px] bg-[#D8FE01] text-[#0C0D10] font-bold text-[15px] leading-[18px] flex items-center justify-center gap-[9px] active:scale-[0.98] transition disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

export function CalorieRing({
  calories,
  goal = DAILY_CALORIE_GOAL,
}: {
  calories: number;
  goal?: number;
}) {
  const size = 180;
  const stroke = 9;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.min(Math.max(calories / goal, 0), 1);
  const dashOffset = circumference * (1 - pct);

  return (
    <div className="relative size-[180px] mx-auto flex items-center justify-center">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90 overflow-visible"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(241, 245, 249, 0.1)"
          strokeWidth={stroke}
        />
        {pct > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#D8FE01"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{
              filter: "drop-shadow(0 0 8px rgba(216, 254, 1, 0.4))",
              transition: "stroke-dashoffset 0.5s ease",
            }}
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-[45px] font-extrabold leading-[54px] tracking-[-1.485px] text-[#D8FE01] tabular-nums">
          {fmtInt(calories)}
        </span>
        <span className="text-[13px] font-semibold leading-[16px] text-[#F1F5F9]/60 tabular-nums">
          / {fmtInt(goal)} kcal
        </span>
      </div>
    </div>
  );
}

export function TabBar({ active }: { active: "today" | "log" | "meals" }) {
  const tabs: Array<{
    key: "today" | "log" | "meals";
    label: string;
    href: string;
    icon: string;
  }> = [
    { key: "today", label: "Today", href: "/", icon: "/figma/icon-home.svg" },
    { key: "log", label: "Log", href: "/log", icon: "/figma/icon-log.svg" },
    { key: "meals", label: "Meals", href: "/meals", icon: "/figma/icon-meals.svg" },
  ];

  return (
    <nav
      aria-label="Primary"
      className="fixed bottom-0 inset-x-0 z-30 bg-[#0C0D10]/95 backdrop-blur border-t border-[#f1f5f9]/10"
    >
      <div className="max-w-[390px] mx-auto grid grid-cols-3 h-[56px] items-center px-2">
        {tabs.map((tab) => {
          const isActive = active === tab.key;
          return (
            <Link
              key={tab.key}
              href={tab.href}
              className="flex items-center justify-center h-12"
            >
              <div
                className={`flex flex-col items-center justify-center gap-1 w-[72px] h-[40px] rounded-[16px] transition ${
                  isActive
                    ? "bg-[#f1f5f9]/[0.04]"
                    : "opacity-60 hover:opacity-90"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={tab.icon}
                  alt=""
                  width={18}
                  height={18}
                  className="size-[18px]"
                />
                <span
                  className={`text-[11px] leading-[14px] ${
                    isActive ? "font-bold text-[#F1F5F9]" : "font-medium text-[#F1F5F9]"
                  }`}
                >
                  {tab.label}
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
