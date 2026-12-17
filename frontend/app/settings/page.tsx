"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { BentoCard, VoltButton } from "@/components/ui";
import { API_URL } from "@/lib/leanplate";

type SettingsValues = {
  sex: "" | "male" | "female";
  age: string;
  height_cm: string;
  weight_kg: string;
  activity: "" | "sedentary" | "light" | "moderate" | "heavy";
  goal: "" | "cut" | "bulk";
};

type Targets = {
  calories?: number;
  protein?: number;
  carbohydrates?: number;
  fats?: number;
};

const EMPTY_SETTINGS: SettingsValues = {
  sex: "",
  age: "",
  height_cm: "",
  weight_kg: "",
  activity: "",
  goal: "",
};

const ACTIVITY_OPTIONS = [
  ["sedentary", "Sedentary"],
  ["light", "Light · 1–3 days a week"],
  ["moderate", "Moderate · 3–5 days a week"],
  ["heavy", "Heavy · 6–7 days a week"],
] as const;

function numberLabel(value: number | undefined, unit = "") {
  return typeof value === "number" && Number.isFinite(value)
    ? `${Math.round(value).toLocaleString("en-US")}${unit}`
    : "—";
}

export default function SettingsPage() {
  const [values, setValues] = useState<SettingsValues>(EMPTY_SETTINGS);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadSettings() {
      try {
        const response = await fetch(`${API_URL}/settings`);
        if (!response.ok) throw new Error(`Could not load settings (${response.status}).`);
        const data = await response.json();
        if (!active) return;
        if (data.settings) {
          setValues({
            sex: data.settings.sex,
            age: String(data.settings.age),
            height_cm: String(data.settings.height_cm),
            weight_kg: String(data.settings.weight_kg),
            activity: data.settings.activity,
            goal: data.settings.goal,
          });
        }
        setTargets(data.targets ?? null);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load settings.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadSettings();
    return () => {
      active = false;
    };
  }, []);

  function update<K extends keyof SettingsValues>(key: K, value: SettingsValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    setSaved(false);
    setError(null);
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!values.sex || !values.activity || !values.goal) {
      setError("Choose your sex, activity level, and goal.");
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const response = await fetch(`${API_URL}/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sex: values.sex,
          age: Number(values.age),
          height_cm: Number(values.height_cm),
          weight_kg: Number(values.weight_kg),
          activity: values.activity,
          goal: values.goal,
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.detail ? "Check the values and try again." : `Could not save settings (${response.status}).`);
      }
      const data = await response.json();
      setTargets(data.targets ?? null);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save settings.");
    } finally {
      setSaving(false);
    }
  }

  const inputClass = "mt-2 h-12 w-full rounded-[12px] border border-[#F1F5F9]/10 bg-[#F1F5F9]/[0.04] px-3 text-[15px] font-semibold text-[#F1F5F9] outline-none focus:border-[#D8FE01]";
  const labelClass = "block text-[10px] font-bold tracking-[1.4px] text-[#F1F5F9]/60";

  return (
    <div className="min-h-screen bg-[#0C0D10] pb-8 text-[#F1F5F9]">
      <main className="mx-auto flex w-full max-w-[430px] flex-col px-5 pb-8 pt-6">
        <header className="flex items-center justify-between">
          <Link href="/" className="text-[12px] font-bold text-[#F1F5F9]/60 hover:text-[#F1F5F9]">← Today</Link>
          <span className="text-[10px] font-bold tracking-[1.55px] text-[#F1F5F9]/50">PROFILE</span>
        </header>
        <h1 className="mt-5 text-[42px] font-extrabold leading-[1.1] tracking-[-1.8px]">Settings</h1>
        <p className="mt-2 text-[14px] leading-5 text-[#F1F5F9]/60">Set your details to calculate daily nutrition targets.</p>

        {error && <div role="alert" className="mt-4 rounded-[12px] border border-red-400/30 bg-red-400/10 px-3 py-3 text-[13px] text-red-200">{error}</div>}

        <form onSubmit={saveSettings} className="mt-5 flex flex-col gap-3">
          <BentoCard className="p-4">
            <span className={labelClass}>SEX</span>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(["male", "female"] as const).map((sex) => (
                <button key={sex} type="button" onClick={() => update("sex", sex)} aria-pressed={values.sex === sex} className={`h-11 rounded-[12px] border text-[14px] font-bold capitalize transition ${values.sex === sex ? "border-[#D8FE01] bg-[#D8FE01]/10 text-[#D8FE01]" : "border-[#F1F5F9]/10 bg-[#F1F5F9]/[0.03] text-[#F1F5F9]/60"}`}>
                  {sex}
                </button>
              ))}
            </div>
          </BentoCard>

          <div className="grid grid-cols-2 gap-3">
            <BentoCard className="p-4">
              <label className={labelClass} htmlFor="age">AGE</label>
              <input className={inputClass} id="age" type="number" min="13" max="120" required value={values.age} onChange={(event) => update("age", event.target.value)} placeholder="Years" />
            </BentoCard>
            <BentoCard className="p-4">
              <label className={labelClass} htmlFor="height">HEIGHT</label>
              <input className={inputClass} id="height" type="number" min="1" max="300" step="any" required value={values.height_cm} onChange={(event) => update("height_cm", event.target.value)} placeholder="cm" />
            </BentoCard>
          </div>

          <BentoCard className="p-4">
            <label className={labelClass} htmlFor="weight">WEIGHT</label>
            <div className="relative">
              <input className={`${inputClass} pr-12`} id="weight" type="number" min="1" max="500" step="any" required value={values.weight_kg} onChange={(event) => update("weight_kg", event.target.value)} placeholder="Enter your weight" />
              <span className="absolute right-3 top-[23px] text-[12px] font-semibold text-[#F1F5F9]/45">kg</span>
            </div>
          </BentoCard>

          <BentoCard className="p-4">
            <label className={labelClass} htmlFor="activity">ACTIVITY</label>
            <select className={inputClass} id="activity" required value={values.activity} onChange={(event) => update("activity", event.target.value as SettingsValues["activity"])}>
              <option value="" disabled className="bg-[#0C0D10]">Choose an activity level</option>
              {ACTIVITY_OPTIONS.map(([value, label]) => <option key={value} value={value} className="bg-[#0C0D10]">{label}</option>)}
            </select>
          </BentoCard>

          <BentoCard className="p-4">
            <span className={labelClass}>GOAL</span>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(["cut", "bulk"] as const).map((goal) => (
                <button key={goal} type="button" onClick={() => update("goal", goal)} aria-pressed={values.goal === goal} className={`h-11 rounded-[12px] border text-[14px] font-bold capitalize transition ${values.goal === goal ? "border-[#D8FE01] bg-[#D8FE01]/10 text-[#D8FE01]" : "border-[#F1F5F9]/10 bg-[#F1F5F9]/[0.03] text-[#F1F5F9]/60"}`}>
                  {goal}
                </button>
              ))}
            </div>
          </BentoCard>

          <div className="mt-1">
          <VoltButton type="submit" disabled={loading || saving}>{saving ? "Saving…" : loading ? "Loading…" : "Save settings"}</VoltButton>
          </div>
        </form>

        {saved && <p role="status" className="mt-3 text-center text-[13px] font-semibold text-[#D8FE01]">Settings saved.</p>}

        {targets && (
          <section aria-label="Daily targets" className="mt-6">
            <h2 className="text-[20px] font-extrabold tracking-[-0.5px]">Daily targets</h2>
            <div className="mt-3 grid grid-cols-2 gap-3">
              {([
                ["CALORIES", numberLabel(targets.calories, " kcal")],
                ["PROTEIN", numberLabel(targets.protein, " g")],
                ["CARBS", numberLabel(targets.carbohydrates, " g")],
                ["FATS", numberLabel(targets.fats, " g")],
              ] as const).map(([label, value]) => (
                <BentoCard key={label} className="p-4">
                  <span className="text-[10px] font-bold tracking-[1.4px] text-[#F1F5F9]/55">{label}</span>
                  <p className="mt-2 text-[22px] font-extrabold tabular-nums text-[#D8FE01]">{value}</p>
                </BentoCard>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
