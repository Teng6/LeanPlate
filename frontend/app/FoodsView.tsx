import { FormEvent, useRef, useState } from "react";
import {
  Api, ConfirmDialog, LoadNote, NumberField, Panel, SavedFood, ThreeChoices, errorText, format, nutritionError, parseAmount, peso, priceError, slotName, useLoad,
  useModal,
} from "./shared";

const nutrients = [
  { key: "calories", label: "Calories", unit: "kcal" },
  { key: "protein", label: "Protein", unit: "g" },
  { key: "carbs", label: "Carbs", unit: "g" },
  { key: "fats", label: "Fats", unit: "g" },
] as const;
const numberKeys = ["price_per_kg", "calories", "protein", "carbs", "fats"] as const;
type NumberKey = (typeof numberKeys)[number];
type Errors = Partial<Record<"name" | NumberKey, string>>;

function FoodForm({ api, food, onSaved, onClose }: { api: Api; food: SavedFood | null; onSaved: (name: string) => void; onClose: () => void }) {
  const dialogRef = useModal();
  const [name, setName] = useState(food?.name ?? "");
  const [preference, setPreference] = useState<"liked" | "disliked" | "neither">(food?.preference ?? "neither");
  const [numbers, setNumbers] = useState(() => (
    Object.fromEntries(numberKeys.map((key) => [key, String(food?.[key] ?? "")])) as Record<NumberKey, string>
  ));
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const saveLock = useRef(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saveLock.current) return;
    const found: Errors = {};
    if (!name.trim()) found.name = "Enter the food's name";
    if (numbers.price_per_kg.trim()) found.price_per_kg = priceError(numbers.price_per_kg) || undefined;
    if (nutrients.some(({ key }) => numbers[key].trim())) {
      for (const { key, label } of nutrients) {
        found[key] = numbers[key].trim() ? nutritionError(numbers[key], label) || undefined : "Fill in all four, or leave all four empty";
      }
    }
    setErrors(found);
    setSaveError("");
    const first = (["name", ...numberKeys] as const).find((key) => found[key]);
    if (first) {
      document.getElementById(`food-${first}`)?.focus();
      return;
    }
    saveLock.current = true;
    setSaving(true);
    try {
      await api(food ? `/foods/${food.id}` : "/foods", "Could not save the food", {
        name: name.trim(),
        preference: preference === "neither" ? null : preference,
        ...Object.fromEntries(numberKeys.map((key) => [key, numbers[key].trim() ? parseAmount(numbers[key]) : null])),
      }, food ? "PUT" : "POST");
      onSaved(name.trim());
      dialogRef.current?.close();
    } catch (cause: unknown) {
      setSaveError(errorText(cause, "Could not save the food"));
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  const numberField = (key: NumberKey, label: string, unit: string, before?: string) => (
    <NumberField
      key={key}
      id={`food-${key}`}
      label={label}
      before={before}
      unit={unit}
      value={numbers[key]}
      error={errors[key]}
      onChange={(value) => {
        setNumbers({ ...numbers, [key]: value });
        setErrors({ ...errors, [key]: undefined });
      }}
    />
  );

  return (
    <Panel dialogRef={dialogRef} title={food ? "Change food" : "Add a food"} busy={saving} onClose={onClose}>
      <form className="view" onSubmit={save} noValidate>
        <div className="field">
          <label className="confirm-label" htmlFor="food-name">Name</label>
          <div className="price-input">
            <input
              id="food-name"
              autoComplete="off"
              maxLength={100}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setErrors({ ...errors, name: undefined });
              }}
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? "food-name-error" : undefined}
            />
          </div>
          {errors.name && <p className="field-error" id="food-name-error">{errors.name}</p>}
        </div>
        {numberField("price_per_kg", "Price (optional)", "per kg", "₱")}
        <ThreeChoices
          name="preference"
          legend="Do you like it?"
          options={[{ value: "liked", label: "Liked", hint: "Use often" }, { value: "neither", label: "Neither", hint: "Can use" }, { value: "disliked", label: "Disliked", hint: "Never use" }]}
          value={preference}
          onChange={setPreference}
        />
        <section className="view-section">
          <h3>Nutrition per 100 g (optional)</h3>
          <p className="view-note">Use the numbers for the raw food. Fill in all four, or leave all four empty.</p>
          <div className="field-pair">{nutrients.map(({ key, label, unit }) => numberField(key, label, unit))}</div>
        </section>
        {saveError && <p className="field-error" role="alert">{saveError}</p>}
        <button className="save" type="submit" disabled={saving}>{saving ? "Saving..." : "Save food"}</button>
      </form>
    </Panel>
  );
}

export default function FoodsView({ api, reloadKey, onStatus }: { api: Api; reloadKey: number; onStatus: (text: string) => void }) {
  const { data, ...load } = useLoad<{ foods: SavedFood[] }>(api, "/foods", "Could not load your foods", reloadKey);
  const [editing, setEditing] = useState<SavedFood | "new" | null>(null);
  const [deleting, setDeleting] = useState<SavedFood | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  return (
    <div className="view">
      <p className="view-note">Meal plans use your prices and numbers first. Disliked foods are never used.</p>
      <button className="save" type="button" ref={addRef} onClick={() => setEditing("new")}>Add a food</button>
      <LoadNote {...load} loading={load.loading && !data} text="Loading your foods..." />
      {data?.foods.length === 0 && <p className="view-note">No foods yet. Add the foods you buy, with their price.</p>}
      {data && data.foods.length > 0 && (
        <ul className="meal-card food-list">
          {data.foods.map((food) => (
            <li className="food-row" key={food.id}>
              <div className="food-heading">
                <strong>{food.name}</strong>
                {food.preference && <span className="food-preference">{slotName(food.preference)}</span>}
              </div>
              <p className="view-note">
                {food.price_per_kg === null ? "No price" : `${peso(food.price_per_kg)} per kg`}
                {" · "}
                {food.calories === null
                  ? "No nutrition numbers"
                  : `Per 100 g: ${format(food.calories)} kcal, protein ${format(food.protein)}g, carbs ${format(food.carbs)}g, fats ${format(food.fats)}g`}
              </p>
              <div className="food-actions">
                <button type="button" onClick={() => setEditing(food)} aria-label={`Change ${food.name}`}>Change</button>
                <button type="button" className="remove" onClick={() => setDeleting(food)} aria-label={`Delete ${food.name}`}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <FoodForm
          api={api}
          food={editing === "new" ? null : editing}
          onSaved={(name) => {
            onStatus(`${name} saved.`);
            load.reload();
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete ${deleting.name}?`}
          text="New meal plans will not use its price or numbers. Saved plans stay the same."
          action="Delete food"
          onConfirm={async () => {
            await api(`/foods/${deleting.id}`, "Could not delete the food", undefined, "DELETE");
            onStatus(`${deleting.name} deleted.`);
            load.reload();
            // Its row and buttons go away, so give the focus back to this one.
            window.setTimeout(() => addRef.current?.focus(), 0);
          }}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}
