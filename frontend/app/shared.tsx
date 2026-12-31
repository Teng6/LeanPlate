import { ReactNode, RefObject, useEffect, useRef, useState } from "react";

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

// The same limits as backend/schema.py.
export const MAX_PESOS = 100000;
const MAX_GRAMS = 10000;
const MAX_PER_100_G = 1000;

// Plans, foods and the meal price also take "₱1,500", "1 500" and "12,500.50". Settings and Progress keep parseInput.
export function parseAmount(value: string) {
  const text = value.trim().replace(/^₱\s*/, "");
  return /^(\d+|[1-9]\d{0,2}([,\s]\d{3})+)(\.\d*)?$|^\.\d+$/.test(text) ? Number(text.replace(/[,\s]/g, "")) : NaN;
}

export function priceError(value: string, label = "Price per kg") {
  const price = parseAmount(value);
  return price >= 0 && price <= MAX_PESOS ? "" : `${label} must be from 0 to ${formatCalories(MAX_PESOS)}. Type it like 250 or 1,250.50`;
}

export function nutritionError(value: string, label: string) {
  // Per 100 g, "1,000" is more likely a mistyped 1.000 than one thousand.
  const amount = value.includes(",") ? NaN : parseAmount(value);
  return amount >= 0 && amount <= MAX_PER_100_G ? "" : `${label} must be from 0 to ${MAX_PER_100_G} per 100 g. Type it like 20 or 2.5`;
}

export function gramsError(grams: number) {
  return grams > 0 && grams <= MAX_GRAMS ? "" : `Grams must be more than 0 and at most ${formatCalories(MAX_GRAMS)}`;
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

export const mealSlots = ["breakfast", "lunch", "dinner", "snack", "pre_workout", "post_workout"];

export function slotName(slot: string) {
  return slot.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function peso(value: number) {
  return value > 0 && value < 1 ? "under ₱1" : `₱${Math.round(value).toLocaleString("en-US")}`;
}

export function errorText(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}

// Numbers are per 100 g. The four are empty together.
export type SavedFood = {
  id: number;
  name: string;
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fats: number | null;
  price_per_kg: number | null;
  preference: "liked" | "disliked" | null;
};

export function SwapIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

// Loads when shown, and again after reload() or a new reloadKey. Old data stays while it reloads.
export function useLoad<T>(api: Api, path: string, fallback: string, reloadKey = 0) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: T; error?: string } | null>(null);
  const key = `${path}-${attempt}-${reloadKey}`;

  useEffect(() => {
    let stale = false;
    api(path, fallback).then((data) => {
      if (!stale) setResult({ key, data: data as T });
    }, (cause: unknown) => {
      if (!stale) setResult((current) => ({ key, data: current?.data, error: errorText(cause, fallback) }));
    });
    return () => {
      stale = true;
    };
  }, [api, path, fallback, key]);

  const loading = result?.key !== key;
  return { data: result?.data, loading, error: loading ? "" : result.error, reload: () => setAttempt((current) => current + 1) };
}

export function LoadNote({ loading, error, text, reload }: { loading: boolean; error?: string; text: string; reload: () => void }) {
  if (error) {
    return (
      <div className="analysis-error" role="alert">
        <span>{error}</span>
        <button type="button" onClick={reload}>Try again</button>
      </div>
    );
  }
  return loading ? <p className="view-note" role="status">{text}</p> : null;
}

export function NumberField({ id, label, before, unit, value, error, onChange }: {
  id: string;
  label: string;
  before?: string;
  unit?: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="field">
      <label className="confirm-label" htmlFor={id}>{label}</label>
      <div className="price-input">
        {before && <span>{before}</span>}
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
        />
        {unit && <span>{unit}</span>}
      </div>
      {error && <p className="field-error" id={`${id}-error`}>{error}</p>}
    </div>
  );
}

export function ThreeChoices<T extends string>({ name, legend, options, value, onChange }: {
  name: string;
  legend: string;
  options: { value: T; label: string; hint: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="choices choices--three">
      <legend className="confirm-label">{legend}</legend>
      <div>
        {options.map((option) => (
          <label key={option.value}>
            <input type="radio" name={name} checked={value === option.value} onChange={() => onChange(option.value)} />
            <strong>{option.label}</strong>
            <span>{option.hint}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// A native dialog keeps focus inside, closes on Escape and gives focus back.
export function useModal() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialogRef.current?.open) dialogRef.current?.showModal();
  }, []);
  return dialogRef;
}

// A full-screen dialog with a title and a close button.
export function Panel({ dialogRef, title, busy = false, onClose, children }: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  title: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <dialog
      ref={dialogRef}
      className="add-food-panel"
      aria-labelledby="panel-title"
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
      onClose={onClose}
    >
      <div className="add-food-heading">
        <h2 id="panel-title" tabIndex={-1}>{title}</h2>
        <button type="button" onClick={() => dialogRef.current?.close()} disabled={busy}>
          <CloseIcon />
          <span className="sr-only">Close</span>
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function ConfirmDialog({ title, text, action, onConfirm, onClose }: {
  title: string;
  text: string;
  action: string;
  onConfirm: () => Promise<unknown> | void;
  onClose: () => void;
}) {
  const dialogRef = useModal();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  const confirm = async () => {
    setWorking(true);
    setError("");
    try {
      await onConfirm();
      dialogRef.current?.close();
    } catch (cause: unknown) {
      setError(errorText(cause, "That did not work. Try again."));
      setWorking(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="passcode-dialog"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-text"
      onCancel={(event) => {
        if (working) event.preventDefault();
      }}
      onClose={onClose}
    >
      <form method="dialog">
        <h2 id="confirm-title">{title}</h2>
        <p className="view-note" id="confirm-text">{text}</p>
        {error && <p role="alert">{error}</p>}
        <button type="button" onClick={() => void confirm()} disabled={working}>{working ? "Working..." : action}</button>
        <button className="secondary" type="submit" disabled={working}>Cancel</button>
      </form>
    </dialog>
  );
}
