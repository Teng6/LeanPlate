import { FormEvent, useEffect, useRef, useState } from "react";
import {
  Api, ConfirmDialog, LoadNote, Macros, NumberField, PageHeader, Panel, SavedFood, ThreeChoices, Totals, errorText, formatCalories, nutritionError, parseAmount,
  peso, priceError, useLoad, useModal,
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

function FoodForm({ food, onSave, onStatus, onClose }: { food: SavedFood | null; onSave: (body: object) => Promise<void>; onStatus: (text: string) => void; onClose: () => void }) {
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
      await onSave({
        name: name.trim(),
        preference: preference === "neither" ? null : preference,
        ...Object.fromEntries(numberKeys.map((key) => [key, numbers[key].trim() ? parseAmount(numbers[key]) : null])),
      });
      onStatus(`${name.trim()} saved.`);
      dialogRef.current?.close();
    } catch (cause: unknown) {
      const reason = errorText(cause, "Could not save the food");
      if (dialogRef.current) setSaveError(reason);
      else onStatus(`${name.trim()} was not saved. ${reason}`); // The user left with Back, so the form cannot show it.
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
    <Panel dialogRef={dialogRef} title={food ? "Edit food" : "Add food"} busy={saving} onClose={onClose}>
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

function ThumbIcon({ down = false }: { down?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" style={down ? { rotate: "180deg" } : undefined}>
      <path d="M8 11v9H4v-9ZM8 11l4-8a2.5 2.5 0 0 1 2.5 2.5V9H19a2 2 0 0 1 2 2.3l-1.2 7a2 2 0 0 1-2 1.7H8" />
    </svg>
  );
}

export function EditIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 20v-4L16 4l4 4L8 20ZM13.5 6.5l4 4" />
    </svg>
  );
}

export function DeleteIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 7h16M9 7V4h6v3M6 7v13h12V7M10 11v5M14 11v5" />
    </svg>
  );
}

const thumbs = [{ value: "liked", verb: "Like" }, { value: "disliked", verb: "Dislike" }] as const;

// Lives in page.tsx, so taps and edits that are still saving are known after leaving Foods and coming back.
export function useThumbs(api: Api, onStatus: (text: string) => void) {
  // What a thumb was last set to, by food id. It shows while it saves (no base), and after that until base is loaded anew.
  const [taps, setTaps] = useState(new Map<number, { preference: SavedFood["preference"]; base?: SavedFood }>());
  const [thumbError, setThumbError] = useState<{ id: number; message: string } | null>(null);
  const [version, setVersion] = useState(0);
  // Edited foods: null while one saves, then the list that is old since then. Their rows wait for a new list, or old values could be sent back.
  const [edits, setEdits] = useState(new Map<number, { foods: SavedFood[] } | null>());
  const wanted = useRef(new Map<number, SavedFood["preference"]>());
  const listRef = useRef<{ foods: SavedFood[] } | undefined>(undefined); // The list on screen, if Foods is open.

  // One request at a time for each food. A tap while it saves is sent next, so the last tap wins.
  const setPreference = async (food: SavedFood, shown: SavedFood["preference"], preference: SavedFood["preference"]) => {
    const { id } = food;
    const saving = wanted.current.has(id);
    wanted.current.set(id, preference);
    setTaps((current) => new Map(current).set(id, { preference }));
    setThumbError((current) => (current?.id === id ? null : current));
    if (saving) return;
    let onServer = shown;
    let sent;
    do {
      sent = wanted.current.get(id)!;
      try {
        // The PUT sends the whole food, and another device may have changed it since this list was loaded.
        // shortcut: a change made between this GET and the PUT is lost, upgrade when the backend can save only the preference.
        const { foods } = await api("/foods", "Could not save. Try again") as { foods: SavedFood[] };
        const fresh = foods.find((other) => other.id === id);
        if (fresh) {
          const { name, calories, protein, carbs, fats, price_per_kg } = fresh;
          await api(`/foods/${id}`, "Could not save. Try again", { name, calories, protein, carbs, fats, price_per_kg, preference: sent }, "PUT");
          onServer = sent;
        } else {
          onStatus(`Not saved. ${food.name} is no longer in your foods.`); // Not in its row: the new list has no such row.
        }
      } catch (cause: unknown) {
        if (wanted.current.get(id) === sent) setThumbError({ id, message: errorText(cause, "Could not save. Try again") });
      }
    } while (wanted.current.get(id) !== sent);
    wanted.current.delete(id);
    const base = listRef.current?.foods.find((other) => other.id === id);
    setTaps((current) => {
      const next = new Map(current);
      if (base) next.set(id, { preference: onServer, base });
      else next.delete(id);
      return next;
    });
    setVersion((current) => current + 1); // Loads the list again. Also after an error: a lost reply may have been saved.
  };

  const saveFood = async (id: number | undefined, body: object) => {
    if (id) setEdits((current) => new Map(current).set(id, null));
    try {
      await api(id ? `/foods/${id}` : "/foods", "Could not save the food", body, id ? "PUT" : "POST");
    } finally {
      const list = listRef.current;
      if (id) {
        setEdits((current) => {
          const next = new Map(current);
          if (list) next.set(id, list);
          else next.delete(id);
          return next;
        });
      }
      setVersion((current) => current + 1); // Also after an error, as above.
    }
  };

  return { taps, thumbError, edits, version, listRef, setPreference, saveFood };
}

export default function FoodsView({ api, reloadKey, thumbQueue, onStatus }: {
  api: Api;
  reloadKey: number;
  thumbQueue: ReturnType<typeof useThumbs>;
  onStatus: (text: string) => void;
}) {
  const { data, ...load } = useLoad<{ foods: SavedFood[] }>(api, "/foods", "Could not load your foods", reloadKey + thumbQueue.version);
  const [editing, setEditing] = useState<SavedFood | "new" | null>(null);
  const [deleting, setDeleting] = useState<SavedFood | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const { taps, thumbError, edits, listRef, setPreference, saveFood } = thumbQueue;
  useEffect(() => {
    listRef.current = data;
    return () => {
      listRef.current = undefined;
    };
  }, [data, listRef]);

  return (
    <div className="view">
      <PageHeader title="Foods">
        <button className="save save--small" type="button" ref={addRef} onClick={() => setEditing("new")}>Add food</button>
      </PageHeader>
      <LoadNote {...load} loading={load.loading && !data} text="Loading your foods..." />
      {data?.foods.length === 0 && <p className="view-note">No foods yet. Add the foods you buy, with their price.</p>}
      {data && data.foods.length > 0 && (
        <ul className="food-list">
          {data.foods.map((saved) => {
            const tap = taps.get(saved.id);
            const saving = Boolean(tap && !tap.base);
            const edit = edits.get(saved.id);
            const outdated = edit === null || edit === data;
            const food = tap && (saving || tap.base === saved) ? { ...saved, preference: tap.preference } : saved;
            return (
              <li className="food-card" key={food.id}>
                <div className="food-heading">
                  <div>
                    <h2>{food.name}</h2>
                    {food.price_per_kg === null ? <span className="confirm-label">No price</span> : <span className="food-price">{peso(food.price_per_kg)} / kg</span>}
                  </div>
                  {food.calories !== null && <span className="kcal"><b>{formatCalories(food.calories)}</b> kcal</span>}
                </div>
                {food.calories === null ? <p className="view-note">No nutrition numbers</p> : <Macros values={food as Totals} />}
                <div className="food-tools">
                  {thumbs.map(({ value, verb }) => (
                    <button
                      className={`thumb thumb--${value}`}
                      type="button"
                      key={value}
                      aria-label={`${verb} ${food.name}`}
                      aria-pressed={food.preference === value}
                      aria-disabled={outdated}
                      onClick={() => !outdated && void setPreference(saved, food.preference, food.preference === value ? null : value)}
                    >
                      <ThumbIcon down={value === "disliked"} />
                    </button>
                  ))}
                  <button type="button" onClick={() => !saving && !outdated && setEditing(food)} aria-disabled={saving || outdated} aria-label={`Edit ${food.name}`}><EditIcon /> Edit</button>
                  <button type="button" onClick={() => !saving && !outdated && setDeleting(food)} aria-disabled={saving || outdated} aria-label={`Delete ${food.name}`}><DeleteIcon /> Delete</button>
                </div>
                {thumbError?.id === food.id && <p className="field-error" role="alert">{thumbError.message}</p>}
              </li>
            );
          })}
        </ul>
      )}
      <p className="view-note">Numbers are per 100 g. Meal plans use your prices and numbers first. Disliked foods are never used.</p>
      {editing && (
        <FoodForm
          food={editing === "new" ? null : editing}
          onSave={(body) => saveFood(editing === "new" ? undefined : editing.id, body)}
          onStatus={onStatus}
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
