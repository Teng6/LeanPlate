"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BentoCard } from "@/components/ui";
import { API_URL } from "@/lib/leanplate";

type DayTotals = {
  date: string;
  calories: number;
  protein: number;
  carbohydrates: number;
  fats: number;
};

type HistoryData = {
  targets: {
    calories: number;
    protein: number;
    carbohydrates: number;
    fats: number;
  };
  days: DayTotals[];
};

function formatDate(date: string, options: Intl.DateTimeFormatOptions) {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return date;
  return new Date(year, month - 1, day).toLocaleDateString("en-US", options);
}

function shortNumber(value: number) {
  return Math.round(value).toLocaleString("en-US");
}

function DailyChart({
  days,
  valueKey,
  target,
  title,
  unit,
}: {
  days: DayTotals[];
  valueKey: "calories" | "protein";
  target: number;
  title: string;
  unit: string;
}) {
  const width = 360;
  const height = 190;
  const left = 36;
  const right = 8;
  const top = 12;
  const bottom = 31;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const maxValue = Math.max(target, ...days.map((day) => day[valueKey]), 1);
  const maxScale = maxValue * 1.16;
  const y = (value: number) => top + plotHeight * (1 - value / maxScale);
  const slotWidth = days.length ? plotWidth / days.length : plotWidth;
  const barWidth = Math.max(2, Math.min(14, slotWidth * 0.58));
  const labelEvery = days.length > 14 ? 5 : 1;
  const targetPoints = `${left},${y(target)} ${width - right},${y(target)}`;

  return (
    <BentoCard className="mt-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[16px] font-extrabold">{title}</h3>
          <p className="mt-1 text-[11px] text-[#F1F5F9]/55">Daily total · {unit}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[10px] font-bold tracking-[1px] text-[#F1F5F9]/50">DAILY TARGET</p>
          <p className="mt-1 text-[15px] font-extrabold tabular-nums">{shortNumber(target)}{unit === "kcal" ? "" : ` ${unit}`}</p>
        </div>
      </div>
      <div className="mt-3 overflow-hidden">
        <svg viewBox={`0 0 ${width} ${height}`} className="block w-full" role="img" aria-label={`${title} by day, with a daily target of ${shortNumber(target)} ${unit}`}>
          {[0, 0.5, 1].map((fraction) => {
            const guideY = top + plotHeight * fraction;
            return <g key={fraction}>
              <line x1={left} y1={guideY} x2={width - right} y2={guideY} stroke="rgba(241,245,249,0.09)" strokeWidth="1" />
              <text x={left - 5} y={guideY + 3} textAnchor="end" fill="rgba(241,245,249,0.42)" fontSize="8">{shortNumber(maxScale * (1 - fraction))}</text>
            </g>;
          })}
          {days.map((day, index) => {
            const value = Math.max(0, day[valueKey] || 0);
            const barHeight = Math.max(0, top + plotHeight - y(value));
            const x = left + slotWidth * index + (slotWidth - barWidth) / 2;
            const showDate = index % labelEvery === 0 || index === days.length - 1;
            return <g key={day.date}>
              <rect x={x} y={y(value)} width={barWidth} height={barHeight} rx={Math.min(3, barWidth / 2)} fill="#D8FE01" opacity="0.88" />
              {showDate && <text x={left + slotWidth * (index + 0.5)} y={height - 9} textAnchor="middle" fill="rgba(241,245,249,0.5)" fontSize="8">{formatDate(day.date, { month: "numeric", day: "numeric" })}</text>}
            </g>;
          })}
          <polyline points={targetPoints} fill="none" stroke="#F1F5F9" strokeOpacity="0.75" strokeWidth="1.5" strokeDasharray="4 4" />
        </svg>
      </div>
      <div className="mt-1 flex items-center gap-4 text-[10px] font-semibold text-[#F1F5F9]/60">
        <span className="flex items-center gap-1.5"><i className="size-2 rounded-sm bg-[#D8FE01]" />Daily total</span>
        <span className="flex items-center gap-1.5"><i className="w-4 border-t border-dashed border-[#F1F5F9]/70" />Target</span>
      </div>
    </BentoCard>
  );
}

export default function HistoryPage() {
  const [period, setPeriod] = useState<7 | 30>(7);
  const [history, setHistory] = useState<HistoryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsSettings, setNeedsSettings] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadHistory() {
      setLoading(true);
      setError(null);
      setNeedsSettings(false);
      setHistory(null);
      try {
        const response = await fetch(`${API_URL}/history?days=${period}`);
        if (response.status === 404) {
          if (active) setNeedsSettings(true);
          return;
        }
        if (!response.ok) throw new Error(`Could not load history (${response.status}).`);
        const data = await response.json();
        if (active) setHistory(data);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Could not load history.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadHistory();
    return () => {
      active = false;
    };
  }, [period]);

  return (
    <div className="min-h-screen bg-[#0C0D10] pb-8 text-[#F1F5F9]">
      <main className="mx-auto flex w-full max-w-[430px] flex-col px-5 pb-8 pt-6">
        <header className="flex items-center justify-between">
          <Link href="/" className="text-[12px] font-bold text-[#F1F5F9]/60 hover:text-[#F1F5F9]">← Today</Link>
          <Link href="/settings" className="text-[11px] font-bold tracking-[1px] text-[#F1F5F9]/60 hover:text-[#D8FE01]">SETTINGS</Link>
        </header>
        <h1 className="mt-5 text-[42px] font-extrabold leading-[1.1] tracking-[-1.8px]">History</h1>
        <p className="mt-2 text-[14px] leading-5 text-[#F1F5F9]/60">Daily nutrition at a glance.</p>

        <div className="mt-5 grid grid-cols-2 rounded-[14px] border border-[#F1F5F9]/10 bg-[#F1F5F9]/[0.04] p-1" role="group" aria-label="History period">
          {([7, 30] as const).map((days) => (
            <button key={days} type="button" onClick={() => setPeriod(days)} aria-pressed={period === days} className={`h-10 rounded-[10px] text-[13px] font-bold transition ${period === days ? "bg-[#D8FE01] text-[#0C0D10]" : "text-[#F1F5F9]/60 hover:text-[#F1F5F9]"}`}>
              {days} days
            </button>
          ))}
        </div>

        {error && <div role="alert" className="mt-4 rounded-[12px] border border-red-400/30 bg-red-400/10 px-3 py-3 text-[13px] text-red-200">{error}</div>}
        {needsSettings && (
          <BentoCard className="mt-4 p-5 text-center">
            <h2 className="text-[18px] font-extrabold">Set your daily targets</h2>
            <p className="mt-2 text-[13px] leading-5 text-[#F1F5F9]/60">Add your settings first to see your nutrition history.</p>
            <Link href="/settings" className="mt-4 inline-flex h-11 items-center justify-center rounded-[12px] bg-[#D8FE01] px-5 text-[13px] font-bold text-[#0C0D10]">Go to settings</Link>
          </BentoCard>
        )}
        {loading && <p role="status" className="mt-6 text-center text-[13px] text-[#F1F5F9]/55">Loading history…</p>}

        {!loading && history && (
          <>
            <section className="mt-5" aria-label="Nutrition charts">
              <DailyChart days={history.days} valueKey="calories" target={history.targets.calories} title="Calories" unit="kcal" />
              <DailyChart days={history.days} valueKey="protein" target={history.targets.protein} title="Protein" unit="g" />
            </section>
            <section className="mt-6">
              <div className="flex items-end justify-between">
                <h2 className="text-[20px] font-extrabold tracking-[-0.5px]">Daily log</h2>
                <span className="text-[10px] font-bold tracking-[1px] text-[#F1F5F9]/45">{history.days.length} DAYS</span>
              </div>
              <ul className="mt-3 flex flex-col gap-2">
                {history.days.map((day) => (
                  <li key={day.date}>
                    <BentoCard className="p-3.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[13px] font-bold">{formatDate(day.date, { weekday: "short", month: "short", day: "numeric" })}</span>
                        <span className="text-[14px] font-extrabold tabular-nums text-[#D8FE01]">{shortNumber(day.calories)} kcal</span>
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-2 text-[10px] font-semibold text-[#F1F5F9]/55">
                        <span>Protein <b className="block pt-0.5 text-[12px] text-[#F1F5F9]">{shortNumber(day.protein)} g</b></span>
                        <span>Carbs <b className="block pt-0.5 text-[12px] text-[#F1F5F9]">{shortNumber(day.carbohydrates)} g</b></span>
                        <span>Fats <b className="block pt-0.5 text-[12px] text-[#F1F5F9]">{shortNumber(day.fats)} g</b></span>
                      </div>
                    </BentoCard>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
