import { FormEvent, ReactNode, useRef, useState } from "react";
import {
  Api, Settings, SettingsData, format, formatCalories, fromKg, parseInput, toKg, weightError,
} from "./shared";

type Field = "sex" | "age" | "height" | "weight" | "activity" | "goal";

// height_cm and weight_kg only change when the user types, so switching units never rounds them.
// The form is the saved settings with the user's edits on top.
type Form = {
  sex: Settings["sex"] | "";
  age: string;
  height_cm: number;
  weight_kg: number;
  activity: Settings["activity"] | "";
  goal: Settings["goal"] | "";
  height_unit: Settings["height_unit"];
  weight_unit: Settings["weight_unit"];
  cm: string;
  ft: string;
  inches: string;
  weight: string;
};

function heightText(height: number) {
  if (Number.isNaN(height)) return { cm: "", ft: "", inches: "" };
  const total = Math.round((height / 2.54) * 10) / 10;
  const ft = Math.floor(total / 12);
  return { cm: format(height), ft: String(ft), inches: format(total - ft * 12) };
}

function weightText(kg: number, unit: Settings["weight_unit"]) {
  return Number.isNaN(kg) ? "" : format(fromKg(kg, unit));
}

function feetToCm(ft: string, inches: string) {
  const extra = inches.trim() ? Number(inches) : 0;
  return extra >= 0 && extra < 12 ? Math.round((parseInput(ft) * 12 + extra) * 254) / 100 : NaN;
}

function toForm(saved: Settings | null, edits: Partial<Form>): Form {
  const base = saved ?? {
    sex: "" as const, age: "", height_cm: NaN, weight_kg: NaN, activity: "" as const, goal: "" as const,
    height_unit: "cm" as const, weight_unit: "kg" as const,
  };
  return {
    ...base,
    age: String(base.age),
    ...heightText(base.height_cm),
    weight: weightText(base.weight_kg, edits.weight_unit ?? base.weight_unit),
    ...edits,
  };
}

function findErrors(form: Form) {
  const errors: Partial<Record<Field, string>> = {};
  const age = parseInput(form.age);
  if (!form.sex) errors.sex = "Choose male or female";
  if (!Number.isInteger(age) || age < 18 || age > 100) errors.age = "Enter a whole number from 18 to 100";
  if (!(form.height_cm >= 100 && form.height_cm <= 250)) {
    errors.height = form.height_unit === "cm"
      ? "Enter a height from 100 to 250 cm"
      : "Enter a height from 3 ft 4 in to 8 ft 2 in, with inches below 12";
  }
  const weight = weightError(form.weight_kg, form.weight_unit);
  if (weight) errors.weight = weight;
  if (!form.activity) errors.activity = "Choose how active you are";
  if (!form.goal) errors.goal = "Choose a goal";
  return errors;
}

function Choices<T extends string>({ name, legend, hideLegend, options, value, error, className = "", onChange }: {
  name: string;
  legend: string;
  hideLegend?: boolean;
  options: { value: T; label: string; hint?: string }[];
  value: T | "";
  error?: string;
  className?: string;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className={`choices ${className}`}>
      <legend className={hideLegend ? "sr-only" : "confirm-label"}>{legend}</legend>
      <div>
        {options.map((option, index) => (
          <label key={option.value}>
            <input
              id={index ? undefined : `settings-${name}`}
              type="radio"
              name={name}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              aria-describedby={error ? `settings-${name}-error` : undefined}
            />
            <strong>{option.label}</strong>
            {option.hint && <span>{option.hint}</span>}
          </label>
        ))}
      </div>
      <FieldError name={name} error={error} />
    </fieldset>
  );
}

function FieldError({ name, error }: { name: string; error?: string }) {
  return error ? <p className="field-error" id={`settings-${name}-error`}>{error}</p> : null;
}

function NumberInput({ id, label, unit, value, error, onChange, children }: {
  id: string;
  label: string;
  unit: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  children?: ReactNode;
}) {
  return (
    <div className="price-input">
      <input
        id={`settings-${id}`}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        aria-label={label}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `settings-${id.replace("-inches", "")}-error` : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <span>{unit}</span>
      {children}
    </div>
  );
}

export default function SettingsView({ api, data, loading, weighing, error, onRetry, onSaved }: {
  api: Api;
  data: SettingsData | null;
  loading: boolean;
  weighing: boolean;
  error: string;
  onRetry: () => void;
  onSaved: (data: SettingsData) => void;
}) {
  const [ready, setReady] = useState(false);
  const [edits, setEdits] = useState<Partial<Form>>({});
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved] = useState(false);
  const saveLock = useRef(false);

  // Wait for fresh settings once. A later reload keeps the form open.
  if (!ready && data && !loading && !error) setReady(true);

  if (!ready || !data) {
    return error ? (
      <div className="analysis-error" role="alert">
        <span>{error}</span>
        <button type="button" onClick={onRetry}>Try again</button>
      </div>
    ) : <p className="view-note" role="status">Loading settings...</p>;
  }

  const form = toForm(data.settings, edits);
  // Saving now could send back an old weight.
  const outdated = loading || weighing || Boolean(error);

  const change = (values: Partial<Form>, field?: Field) => {
    setEdits({ ...edits, ...values });
    setSaved(false);
    if (field) setErrors({ ...errors, [field]: undefined });
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saveLock.current || outdated) return;
    const found = findErrors(form);
    setErrors(found);
    setSaveError("");
    setSaved(false);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(`settings-${first}`)?.focus();
      return;
    }
    saveLock.current = true;
    setSaving(true);
    try {
      onSaved(await api("/settings", "Could not save settings. Check the values and try again.", {
        sex: form.sex,
        age: Number(form.age),
        height_cm: form.height_cm,
        weight_kg: form.weight_kg,
        activity: form.activity,
        goal: form.goal,
        height_unit: form.height_unit,
        weight_unit: form.weight_unit,
      }, "PUT") as SettingsData);
      setEdits((current) => (current === edits ? {} : current)); // Keep what was typed while saving.
      setSaved(true);
    } catch (cause: unknown) {
      setSaveError(cause instanceof Error ? cause.message : "Could not save settings");
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  const { daily, weekly } = data;

  return (
    <div className="view">
      <form className="confirm-card" onSubmit={save} noValidate>
        <Choices
          name="sex"
          legend="Sex"
          options={[{ value: "male", label: "Male" }, { value: "female", label: "Female" }]}
          value={form.sex}
          error={errors.sex}
          onChange={(sex) => change({ sex }, "sex")}
        />

        <div className="field">
          <span className="confirm-label">Age</span>
          <NumberInput id="age" label="Age in years" unit="years" value={form.age} error={errors.age} onChange={(age) => change({ age }, "age")} />
          <FieldError name="age" error={errors.age} />
        </div>

        <div className="field">
          <div className="field-heading">
            <span className="confirm-label">Height</span>
            <Choices
              name="height-unit"
              legend="Height unit"
              hideLegend
              options={[{ value: "cm", label: "cm" }, { value: "ft", label: "ft / in" }]}
              value={form.height_unit}
              onChange={(height_unit) => change({ height_unit, ...("height_cm" in edits && heightText(form.height_cm)) }, "height")}
            />
          </div>
          {form.height_unit === "cm" ? (
            <NumberInput id="height" label="Height in centimeters" unit="cm" value={form.cm} error={errors.height} onChange={(cm) => change({ cm, height_cm: parseInput(cm) }, "height")} />
          ) : (
            <div className="field-pair">
              <NumberInput id="height" label="Height, feet" unit="ft" value={form.ft} error={errors.height} onChange={(ft) => change({ ft, height_cm: feetToCm(ft, form.inches) }, "height")} />
              <NumberInput id="height-inches" label="Height, inches" unit="in" value={form.inches} error={errors.height} onChange={(inches) => change({ inches, height_cm: feetToCm(form.ft, inches) }, "height")} />
            </div>
          )}
          <FieldError name="height" error={errors.height} />
        </div>

        <div className="field">
          <div className="field-heading">
            <span className="confirm-label">Weight</span>
            <Choices
              name="weight-unit"
              legend="Weight unit"
              hideLegend
              options={[{ value: "kg", label: "kg" }, { value: "lb", label: "lb" }]}
              value={form.weight_unit}
              onChange={(weight_unit) => change({ weight_unit, ...("weight_kg" in edits && { weight: weightText(form.weight_kg, weight_unit) }) }, "weight")}
            />
          </div>
          <NumberInput
            id="weight"
            label={form.weight_unit === "kg" ? "Weight in kilograms" : "Weight in pounds"}
            unit={form.weight_unit}
            value={form.weight}
            error={errors.weight}
            onChange={(weight) => change({ weight, weight_kg: toKg(parseInput(weight), form.weight_unit) }, "weight")}
          />
          <FieldError name="weight" error={errors.weight} />
        </div>

        <Choices
          name="activity"
          legend="Activity"
          className="choices--list"
          options={[
            { value: "sedentary", label: "Sedentary", hint: "Mostly sitting, little or no exercise" },
            { value: "light", label: "Light", hint: "Easy exercise 1 to 3 days a week" },
            { value: "moderate", label: "Moderate", hint: "Exercise 3 to 5 days a week" },
            { value: "heavy", label: "Heavy", hint: "Hard exercise 6 to 7 days a week" },
          ]}
          value={form.activity}
          error={errors.activity}
          onChange={(activity) => change({ activity }, "activity")}
        />
        <Choices
          name="goal"
          legend="Goal"
          options={[{ value: "cut", label: "Cut", hint: "Lose fat" }, { value: "bulk", label: "Bulk", hint: "Gain muscle" }]}
          value={form.goal}
          error={errors.goal}
          onChange={(goal) => change({ goal }, "goal")}
        />

        {error && (
          <div className="totals-error" role="alert">
            <span>{error}</span>
            <button type="button" onClick={onRetry}>Try again</button>
          </div>
        )}
        {saveError && <p className="field-error" role="alert">{saveError}</p>}
        <button className="save" type="submit" disabled={saving || outdated}>{saving ? "Saving..." : loading || weighing ? "Updating..." : "Save settings"}</button>
        <p className="view-note" role="status">{saved ? "Saved. Your targets are below." : ""}</p>
      </form>

      {daily && weekly && (
        <section className="confirm-card">
          <h2>Your targets</h2>
          <table className="numbers">
            <thead><tr><th scope="col">Target</th><th scope="col">Per day</th><th scope="col">Per week</th></tr></thead>
            <tbody>
              <tr><th scope="row">Calories</th><td>{formatCalories(daily.calories)}</td><td>{formatCalories(weekly.calories)}</td></tr>
              {(["protein", "carbs", "fats"] as const).map((macro) => (
                <tr key={macro}>
                  <th scope="row">{macro[0].toUpperCase() + macro.slice(1)}</th>
                  <td>{formatCalories(daily[macro])}g</td>
                  <td>{formatCalories(weekly[macro])}g</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
