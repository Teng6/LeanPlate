export type Totals = {
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
};

export type Settings = {
  sex: "male" | "female";
  age: number;
  height_cm: number;
  weight_kg: number;
  activity: "sedentary" | "light" | "moderate" | "heavy";
  goal: "cut" | "bulk";
  height_unit: "cm" | "ft";
  weight_unit: "kg" | "lb";
};

// All null until the user saves settings for the first time.
export type SettingsData = {
  settings: Settings | null;
  daily: Totals | null;
  weekly: Totals | null;
};

export type Api = (path: string, fallback: string, body?: object, method?: string) => Promise<unknown>;

export function number(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function format(value: unknown) {
  return number(value).toFixed(1).replace(".0", "");
}

export function formatCalories(value: unknown) {
  return number(value).toLocaleString("en-US", { maximumFractionDigits: 1 });
}

export function parseInput(value: string) {
  return value.trim() ? Number(value) : NaN;
}

const KG_PER_LB = 0.45359237;

export function fromKg(kg: number, unit: Settings["weight_unit"]) {
  return unit === "kg" ? kg : kg / KG_PER_LB;
}

export function toKg(weight: number, unit: Settings["weight_unit"]) {
  return unit === "kg" ? weight : Math.round(weight * KG_PER_LB * 100) / 100;
}

export function weightError(kg: number, unit: Settings["weight_unit"]) {
  if (kg >= 30 && kg <= 300) return "";
  return unit === "kg" ? "Enter a weight from 30 to 300 kg" : "Enter a weight from 67 to 661 lb";
}

export function GoalsNotice({ data, error, loading, onRetry, onOpenSettings }: {
  data: SettingsData | null;
  error: string;
  loading: boolean;
  onRetry: () => void;
  onOpenSettings: () => void;
}) {
  if (error) {
    return (
      <div className="totals-error" role="alert">
        <span>{error}</span>
        <button type="button" onClick={onRetry}>Try again</button>
      </div>
    );
  }
  if (loading || !data || data.daily) return null;
  return (
    <div className="totals-error">
      <span>No goals yet.</span>
      <button type="button" onClick={onOpenSettings}>Set your goals</button>
    </div>
  );
}
