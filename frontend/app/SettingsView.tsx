import { Dispatch, FormEvent, SetStateAction, useState } from "react";
import {
  Api, LoadNote, PageHeader, Settings, SettingsData, format, formatCalories, fromKg, macros, parseInput, slotName, toKg, weightError,
} from "./shared";

type Field = "sex" | "age" | "height" | "weight" | "activity" | "goal" | "calories";

// height_cm and weight_kg only change when the user types, so switching units never rounds them.
// The form is the saved settings with the user's edits on top.
export type Form = {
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
  calories: string;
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
    height_unit: "cm" as const, weight_unit: "kg" as const, custom_calories: null,
  };
  return {
    ...base,
    age: String(base.age),
    ...heightText(base.height_cm),
    weight: weightText(base.weight_kg, edits.weight_unit ?? base.weight_unit),
    calories: String(base.custom_calories ?? ""),
    ...edits,
  };
}

// The same limits as the backend.
function caloriesError(value: string, sex: Form["sex"]) {
  const calories = parseInput(value);
  const least = sex === "male" ? 1500 : 1200;
  if (!value.trim() || (Number.isInteger(calories) && calories >= least && calories <= 10000)) return undefined;
  return `Enter a whole number from ${least} to 10000${sex && ` for ${sex}`}, without a comma, or leave it empty`;
}

function findErrors(form: Form) {
  const errors: Partial<Record<Field, string>> = {};
  const age = parseInput(form.age);
  if (!form.sex) errors.sex = "Choose male or female";
  if (!Number.isInteger(age) || age < 18 || age > 100) errors.age = "Enter an age from 18 to 100, as a whole number";
  if (!(form.height_cm >= 100 && form.height_cm <= 250)) {
    errors.height = form.height_unit === "cm"
      ? "Enter a height from 100 to 250 cm"
      : "Enter a height from 3 ft 4 in to 8 ft 2 in, with inches below 12";
  }
  const weight = weightError(form.weight_kg, form.weight_unit);
  if (weight) errors.weight = weight;
  if (!form.activity) errors.activity = "Choose how active you are";
  if (!form.goal) errors.goal = "Choose a goal";
  const calories = caloriesError(form.calories, form.sex);
  if (calories) errors.calories = calories;
  return errors;
}

function Choices<T extends string>({ name, legend, options, value, error, onChange }: {
  name: string;
  legend: string;
  options: { value: T; label: string; hint?: string }[];
  value: T | "";
  error?: string;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="choices">
      <legend className="confirm-label">{legend}</legend>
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

// Shows the unit in use. A tap changes to the other one.
function UnitButton({ name, unit, other, onClick }: { name: string; unit: string; other: string; onClick: () => void }) {
  return <button className="unit-button" type="button" onClick={onClick} aria-label={`${name} unit: ${unit}. Change to ${other}`}>{unit}</button>;
}

function NumberInput({ id, label, unit, value, error, onChange }: {
  id: string;
  label: string;
  unit?: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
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
      {unit && <span>{unit}</span>}
    </div>
  );
}

export default function SettingsView({ api, data, loading, weighing, error, edits, setEdits, saving, saveError, onSaving, onSaveFailed, onRetry, onSaved }: {
  api: Api;
  data: SettingsData | null;
  loading: boolean;
  weighing: boolean;
  error: string;
  edits: Partial<Form>;
  setEdits: Dispatch<SetStateAction<Partial<Form>>>;
  saving: boolean;
  saveError: string;
  onSaving: (saving: boolean) => void;
  onSaveFailed: (message: string) => void;
  onRetry: () => void;
  onSaved: (data: SettingsData) => void;
}) {
  const [ready, setReady] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [saved, setSaved] = useState(false);

  // Wait for fresh settings once. A later reload keeps the form open.
  if (!ready && data && !loading && !error) setReady(true);

  if (!ready || !data) {
    return (
      <div className="view">
        <PageHeader title="Settings" />
        <LoadNote loading error={error} text="Loading settings..." reload={onRetry} />
      </div>
    );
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
    if (saving || outdated) return;
    const found = findErrors(form);
    setErrors(found);
    onSaving(false);
    setSaved(false);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(`settings-${first}`)?.focus();
      return;
    }
    onSaving(true);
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
        custom_calories: form.calories.trim() ? Number(form.calories) : null,
      }, "PUT") as SettingsData);
      setEdits((current) => (current === edits ? {} : current)); // Keep what was typed while saving.
      setSaved(true);
      onSaving(false);
    } catch (cause: unknown) {
      onSaveFailed(cause instanceof Error ? cause.message : "Could not save settings");
    }
  };

  const { daily, weekly } = data;

  return (
    <form className="view" onSubmit={save} noValidate>
      <PageHeader title="Settings"><span className="confirm-label">Profile &amp; targets</span></PageHeader>
      <section className="confirm-card" aria-label="Your profile">
        <Choices
          name="sex"
          legend="Sex"
          options={[{ value: "male", label: "Male" }, { value: "female", label: "Female" }]}
          value={form.sex}
          error={errors.sex}
          onChange={(sex) => {
            change({ sex }, "sex");
            // The minimum depends on the sex, so a number that was fine can be too low now.
            setErrors({ ...errors, sex: undefined, calories: caloriesError(form.calories, sex) });
          }}
        />

        <div>
          <div className={`body-fields${form.height_unit === "ft" ? " body-fields--ft" : ""}`}>
            <div>
              <div className="field-heading"><span className="confirm-label">Age</span></div>
              <NumberInput id="age" label="Age in years" value={form.age} error={errors.age} onChange={(age) => change({ age }, "age")} />
            </div>
            <div>
              <div className="field-heading">
                <span className="confirm-label">Height</span>
                <UnitButton
                  name="Height"
                  unit={form.height_unit === "cm" ? "cm" : "ft / in"}
                  other={form.height_unit === "cm" ? "feet and inches" : "cm"}
                  onClick={() => change({ height_unit: form.height_unit === "cm" ? "ft" : "cm", ...("height_cm" in edits && heightText(form.height_cm)) }, "height")}
                />
              </div>
              {form.height_unit === "cm" ? (
                <NumberInput id="height" label="Height in centimeters" value={form.cm} error={errors.height} onChange={(cm) => change({ cm, height_cm: parseInput(cm) }, "height")} />
              ) : (
                <div className="field-pair">
                  <NumberInput id="height" label="Height, feet" unit="ft" value={form.ft} error={errors.height} onChange={(ft) => change({ ft, height_cm: feetToCm(ft, form.inches) }, "height")} />
                  <NumberInput id="height-inches" label="Height, inches" unit="in" value={form.inches} error={errors.height} onChange={(inches) => change({ inches, height_cm: feetToCm(form.ft, inches) }, "height")} />
                </div>
              )}
            </div>
            <div>
              <div className="field-heading">
                <span className="confirm-label">Weight</span>
                <UnitButton
                  name="Weight"
                  unit={form.weight_unit}
                  other={form.weight_unit === "kg" ? "lb" : "kg"}
                  onClick={() => {
                    const weight_unit = form.weight_unit === "kg" ? "lb" : "kg";
                    change({ weight_unit, ...("weight_kg" in edits && { weight: weightText(form.weight_kg, weight_unit) }) }, "weight");
                  }}
                />
              </div>
              <NumberInput
                id="weight"
                label={form.weight_unit === "kg" ? "Weight in kilograms" : "Weight in pounds"}
                value={form.weight}
                error={errors.weight}
                onChange={(weight) => change({ weight, weight_kg: toKg(parseInput(weight), form.weight_unit) }, "weight")}
              />
            </div>
          </div>
          <FieldError name="age" error={errors.age} />
          <FieldError name="height" error={errors.height} />
          <FieldError name="weight" error={errors.weight} />
        </div>

        <Choices
          name="activity"
          legend="Activity"
          options={[
            { value: "sedentary", label: "Sedentary", hint: "Mostly sitting, little or no exercise" },
            { value: "light", label: "Light", hint: "Mostly sitting, plus some walking or workouts" },
            { value: "moderate", label: "Moderate", hint: "On your feet a lot, or hard workouts most days" },
            { value: "heavy", label: "Heavy", hint: "Physical job, or very hard training almost daily" },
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
        <div className="field">
          <span className="confirm-label">Your own daily calories (optional)</span>
          <NumberInput id="calories" label="Your own daily calories, optional" unit="kcal" value={form.calories} error={errors.calories} onChange={(calories) => change({ calories }, "calories")} />
          <FieldError name="calories" error={errors.calories} />
          <p className="view-note">
            Leave empty to use the calculated number{data.calculated_calories === null ? "." : `. For your saved profile: ${formatCalories(data.calculated_calories)} kcal`}
          </p>
        </div>
      </section>

      {daily && weekly && (
        <section className="view-section">
          <h2 className="confirm-label">{data.settings?.custom_calories ? "Your targets" : "Calculated targets"}</h2>
          <div className="field-pair">
            {([["Daily", daily], ["Weekly", weekly]] as const).map(([name, target]) => (
              <article className="confirm-card target-card" key={name}>
                <h3 className="confirm-label">{name}</h3>
                <p className="figure"><strong>{formatCalories(target.calories)}</strong> kcal</p>
                <div>
                  {macros.map((macro) => (
                    <p className="total-row" key={macro}><span>{slotName(macro)}</span> <b>{formatCalories(target[macro])}g</b></p>
                  ))}
                </div>
              </article>
            ))}
          </div>
          <p className="view-note">This is an estimate. Check your weight for 2–3 weeks, then adjust.</p>
        </section>
      )}

      {error && (
        <div className="totals-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={onRetry}>Try again</button>
        </div>
      )}
      {saveError && <p className="field-error" role="alert">{saveError}</p>}
      <p className="view-note" role="status">{saved ? "Saved. Your targets are up to date." : ""}</p>
      <button className="save" type="submit" disabled={saving || outdated}>{saving ? "Saving..." : loading || weighing ? "Updating..." : "Save settings"}</button>
    </form>
  );
}
