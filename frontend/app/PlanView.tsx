import { FormEvent, useEffect, useRef, useState } from "react";
import {
  Api, ConfirmDialog, GoalsNotice, LoadNote, MAX_PESOS, NumberField, Panel, SavedFood, SettingsData, SwapIcon, ThreeChoices, Totals,
  errorText, format, formatCalories, mealSlots, parseAmount, peso, priceError, slotName, useLoad, useModal,
} from "./shared";

type PlanItem = Totals & { day: number; meal_slot: string; dish: string; name: string; grams: number; price: number };
type Variety = "low" | "medium" | "high";
type Inputs = { budget: number; slots: string[]; variety: Variety };
type Reply = { items: PlanItem[]; locks: number[]; targets: Totals; price: number };
type Draft = Reply & { inputs: Inputs; version: number };
type NewFood = Totals & { name: string; price_per_kg: number };
type Work = "make" | "remake" | "reshuffle" | "swap" | "save";
type Failure = { work: Work; message: string; swap?: [string, NewFood] };
type SavedPlan = {
  plan: { created_at: string; weekly_budget: number } & Record<`daily_${keyof Totals}`, number>;
  items: PlanItem[];
  shopping_list: { name: string; grams: number; price: number }[];
};

const slowText = "Making your plan. This can take a minute or two. You can leave this page and come back.";
const workText: Record<Work, string> = {
  make: slowText,
  remake: slowText,
  reshuffle: "Moving your meals...",
  swap: "Swapping the food...",
  save: "Saving your plan...",
};
const macros = ["protein", "carbs", "fats"] as const;

const whole = (value: number) => formatCalories(Math.round(value));
const total = (items: PlanItem[], key: keyof Totals | "price") => items.reduce((sum, item) => sum + item[key], 0);

function savedDate(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila",
  }).format(new Date(value));
}

function weight(grams: number) {
  return grams < 1000 ? `${Math.round(grams)} g` : `${Number((grams / 1000).toFixed(2))} kg`;
}

// The same rule as the backend: "Eggs" is the same food as "egg", but "eggplant" is not.
function words(name: string) {
  return (name.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []).map((word) => word.replace(/(es|s|e)$/, ""));
}

function findDisliked(foods: SavedFood[]) {
  const disliked = foods.filter((food) => food.preference === "disliked").map((food) => words(food.name));
  return (name: string) => {
    const mine = words(name);
    return disliked.some((food) => food.length > 0 && food.every((word) => mine.includes(word)));
  };
}

// The draft plan. page.tsx calls this, so leaving the plan page loses nothing.
export function usePlan({ api, onStatus, onSaved }: { api: Api; onStatus: (text: string) => void; onSaved: (id: number) => void }) {
  const [budget, setBudget] = useState("");
  const [slots, setSlots] = useState(["breakfast", "lunch", "dinner"]);
  const [variety, setVariety] = useState<Variety>("medium");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [day, setDay] = useState(1);
  const [working, setWorking] = useState<Work | "">("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const requestLock = useRef(false);

  const run = async (work: Work, path: string, fallback: string, body: object, done: (reply: unknown) => void, swap?: Failure["swap"]) => {
    if (requestLock.current) return;
    requestLock.current = true;
    setWorking(work);
    setFailure(null);
    onStatus(""); // An old message would cover the progress text.
    try {
      done(await api(path, fallback, body));
    } catch (cause: unknown) {
      const message = errorText(cause, fallback);
      setFailure({ work, message, swap });
      if (new URLSearchParams(window.location.search).get("view") !== "plan") onStatus(`Meal plan: ${message}`);
    } finally {
      requestLock.current = false;
      setWorking("");
    }
  };

  const generate = (work: "make" | "remake" | "reshuffle", inputs: Inputs, last?: Draft) => run(
    work,
    "/meal-plans/generate",
    "Could not make the plan",
    { ...inputs, mode: work === "reshuffle" ? "reshuffle" : "new", last_plan: last?.items ?? [], locks: last?.locks ?? [] },
    (reply) => {
      setDraft((current) => ({ ...(reply as Reply), inputs, version: (current?.version ?? 0) + 1 }));
      if (work === "make") setDay(1);
      onStatus(work === "reshuffle" ? "Meals moved." : "Your plan is ready.");
    },
  );

  const make = () => void generate("make", { budget: parseAmount(budget), slots: mealSlots.filter((slot) => slots.includes(slot)), variety });
  // These two use the inputs the plan was made with, not what the form says now.
  const remake = () => draft && void generate("remake", draft.inputs, draft);
  const reshuffle = () => draft && void generate("reshuffle", draft.inputs, draft);

  const swap = (old_food: string, new_food: NewFood) => draft && void run(
    "swap",
    "/meal-plans/swap",
    "Could not swap the food",
    { items: draft.items, targets: draft.targets, locks: draft.locks, old_food, new_food },
    (reply) => {
      setDraft({ ...draft, ...(reply as Reply) });
      onStatus(`${old_food} is now ${new_food.name}.`);
    },
    [old_food, new_food],
  );

  const save = () => draft && void run("save", "/meal-plans", "Could not save the plan", { ...draft.inputs, items: draft.items, targets: draft.targets }, (reply) => {
    setDraft(null);
    onStatus("Plan saved.");
    onSaved((reply as { plan_id: number }).plan_id);
  });

  const retry = () => {
    if (!failure) return;
    if (failure.swap) swap(...failure.swap);
    else ({ make, remake, reshuffle, save, swap: () => {} })[failure.work]();
  };

  const toggleLocks = (places: number[]) => {
    if (!draft) return;
    const allLocked = places.every((place) => draft.locks.includes(place));
    const others = draft.locks.filter((place) => !places.includes(place));
    setDraft({ ...draft, locks: allLocked ? others : [...others, ...places] });
  };

  return {
    budget, setBudget, slots, setSlots, variety, setVariety,
    draft, day, setDay, working, failure, clearFailure: () => setFailure(null),
    make, remake, reshuffle, swap, save, retry, toggleLocks,
  };
}

type Plan = ReturnType<typeof usePlan>;

function LockIcon({ locked }: { locked: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d={locked ? "M8 11V8a4 4 0 0 1 8 0v3" : "M8 11V7a4 4 0 0 1 7.8-1.2"} />
    </svg>
  );
}

// Sits by the button that was tapped: "make" is in the form, the others are in the bar.
function PlanStatus({ plan, inForm = false }: { plan: Plan; inForm?: boolean }) {
  const mine = ((plan.working || plan.failure?.work) === "make") === inForm;
  return (
    <>
      <p className="view-note" role="status">{mine && plan.working && workText[plan.working]}</p>
      {mine && plan.failure && !plan.working && (
        <div className="totals-error" role="alert">
          <span>{plan.failure.message}</span>
          <button type="button" onClick={plan.retry}>Try again</button>
        </div>
      )}
    </>
  );
}

function PriceOfBudget({ price, budget }: { price: number; budget: number }) {
  return (
    <>
      <p className="figure"><strong>{peso(price)}</strong> of {peso(budget)} for the week</p>
      {price > budget && <p className="field-error">Over budget by ₱{formatCalories(Math.max(1, Math.round(price) - Math.round(budget)))}.</p>}
    </>
  );
}

const estimateNote = "Prices you did not type in My foods are estimates.";

function Week({ items, targets, day, onDay, plan, onSwap }: {
  items: PlanItem[];
  targets: Totals;
  day: number;
  onDay: (day: number) => void;
  plan?: Plan;
  onSwap?: (name: string) => void;
}) {
  const locks = plan?.draft?.locks ?? [];
  const busy = Boolean(plan?.working);
  const today = items.map((item, place) => ({ ...item, place })).filter((item) => item.day === day);
  const meals = mealSlots.map((slot) => today.filter((item) => item.meal_slot === slot)).filter((meal) => meal.length);

  const lockButton = (name: string, places: number[]) => {
    const locked = places.every((place) => locks.includes(place));
    return (
      <button type="button" aria-label={`Lock ${name}`} aria-pressed={locked} onClick={() => plan?.toggleLocks(places)} disabled={busy}>
        <LockIcon locked={locked} />
      </button>
    );
  };

  return (
    <>
      <div className="day-picker" role="group" aria-label="Day to show">
        {[1, 2, 3, 4, 5, 6, 7].map((number) => (
          <button type="button" key={number} aria-pressed={day === number} onClick={() => onDay(number)}>
            <strong>Day {number}</strong>
            <span>{whole(total(items.filter((item) => item.day === number), "calories"))} kcal</span>
          </button>
        ))}
      </div>
      <section className="meal-card" aria-labelledby="day-title">
        <div className="day-total">
          <h2 id="day-title">Day {day}</h2>
          <p className="figure"><strong>{whole(total(today, "calories"))}</strong> / {whole(targets.calories)} kcal</p>
          <dl className="food-numbers">
            {macros.map((macro) => (
              <div key={macro}><dt>{slotName(macro)}</dt><dd>{whole(total(today, macro))} / {whole(targets[macro])}g</dd></div>
            ))}
          </dl>
        </div>
        {meals.map((meal) => (
          <section className="plan-meal" key={meal[0].meal_slot}>
            <div className="plan-row">
              <div>
                <span>{slotName(meal[0].meal_slot)}</span>
                <h3>{meal[0].dish}</h3>
                <span>{whole(total(meal, "calories"))} kcal · {peso(total(meal, "price"))}</span>
              </div>
              {plan && lockButton(`${slotName(meal[0].meal_slot)}: ${meal[0].dish}`, meal.map((item) => item.place))}
            </div>
            <ul>
              {meal.map((item, index) => (
                <li className="plan-row" key={index}>
                  <div>
                    <strong>{item.name}</strong>
                    <span className="plan-numbers">{whole(item.grams)} g · {whole(item.calories)} kcal · {peso(item.price)}</span>
                    <span>Protein {whole(item.protein)}g, carbs {whole(item.carbs)}g, fats {whole(item.fats)}g</span>
                  </div>
                  {plan && lockButton(item.name, [item.place])}
                  {onSwap && (
                    <button type="button" aria-label={`Swap ${item.name}`} onClick={() => onSwap(item.name)} disabled={busy || locks.includes(item.place)}>
                      <SwapIcon />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </section>
    </>
  );
}

function SwapPanel({ api, plan, draft, name, onClose }: { api: Api; plan: Plan; draft: Draft; name: string; onClose: () => void }) {
  const dialogRef = useModal();
  const foods = useLoad<{ foods: SavedFood[] }>(api, "/foods", "Could not load your foods");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<(Totals & { name: string })[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [chosen, setChosen] = useState<(Totals & { name: string; price_per_kg?: number | null }) | null>(null);
  const [price, setPrice] = useState("");
  const searchId = useRef(0);
  const firstItems = useRef(draft.items);

  // New items mean the swap worked. Waiting for them lets the focus go back to an enabled button.
  useEffect(() => {
    if (draft.items !== firstItems.current) dialogRef.current?.close();
  }, [draft.items, dialogRef]);

  const saved = foods.data?.foods ?? [];
  const isDisliked = findDisliked(saved);
  const mine = saved.filter((food): food is SavedFood & Totals => food.calories !== null && food.name !== name && !isDisliked(food.name));
  const found = results?.filter((food) => !isDisliked(food.name));
  const count = draft.items.filter((item, place) => item.name === name && !draft.locks.includes(place)).length;

  const search = async (event: FormEvent) => {
    event.preventDefault();
    if (!query.trim()) return;
    const id = ++searchId.current;
    setSearching(true);
    setError("");
    try {
      const data = await api(`/foods/search?query=${encodeURIComponent(query.trim())}`, "Could not search foods");
      if (id === searchId.current) setResults((data as { foods: (Totals & { name: string })[] }).foods);
    } catch (cause: unknown) {
      if (id === searchId.current) setError(errorText(cause, "Could not search foods"));
    } finally {
      if (id === searchId.current) setSearching(false);
    }
  };

  const choose = (food: typeof chosen) => {
    setChosen(food);
    setPrice("");
    setError("");
    plan.clearFailure();
    // The button that was tapped is gone, so the focus would be lost.
    document.getElementById("panel-title")?.focus();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!chosen) return;
    const invalid = chosen.price_per_kg == null && priceError(price);
    if (invalid) {
      setError(invalid);
      document.getElementById("swap-price")?.focus();
      return;
    }
    setError("");
    plan.swap(name, {
      name: chosen.name.slice(0, 100), // the longest name the server takes
      calories: chosen.calories,
      protein: chosen.protein,
      carbs: chosen.carbs,
      fats: chosen.fats,
      price_per_kg: chosen.price_per_kg ?? parseAmount(price),
    });
  };

  const foodButton = (food: NonNullable<typeof chosen>, key: number) => (
    <button type="button" key={key} onClick={() => choose(food)}>
      <strong>{food.name}</strong>
      <span>{format(food.calories)} kcal, {format(food.protein)}g protein per 100 g{food.price_per_kg != null && ` · ${peso(food.price_per_kg)} per kg`}</span>
    </button>
  );

  return (
    <Panel dialogRef={dialogRef} title={`Swap ${name}`} onClose={onClose}>
      <div className="view">
        <p className="view-note">This changes {name} in {count === 1 ? "1 meal" : `${count} meals`} this week, everywhere it is not locked. The grams change to fit your targets.</p>
        {chosen ? (
          <form className="confirm-card" onSubmit={submit} noValidate>
            <div className="add-food-selected-heading">
              <strong>{chosen.name}</strong>
              <span>{format(chosen.calories)} kcal per 100 g{chosen.price_per_kg != null && ` · ${peso(chosen.price_per_kg)} per kg`}</span>
            </div>
            <dl className="food-numbers">
              {macros.map((macro) => <div key={macro}><dt>{slotName(macro)}</dt><dd>{format(chosen[macro])}g</dd></div>)}
            </dl>
            {chosen.price_per_kg == null && (
              <NumberField id="swap-price" label="Price per kg" before="₱" value={price} error={error} onChange={setPrice} />
            )}
            {plan.failure && !plan.working && <p className="field-error" role="alert">{plan.failure.message}</p>}
            <button className="save" type="submit" disabled={Boolean(plan.working)}>{plan.working ? "Swapping..." : "Swap food"}</button>
            <button className="plain-button" type="button" onClick={() => choose(null)} disabled={Boolean(plan.working)}>Choose another food</button>
          </form>
        ) : !foods.data ? <LoadNote {...foods} text="Loading your foods..." /> : (
          <>
            <section>
              <h3>Search for a food</h3>
              <form className="add-food-search" onSubmit={search}>
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="e.g. tilapia raw" aria-label="Search for a food" enterKeyHint="search" />
                <button type="submit">{searching ? "Searching..." : "Search"}</button>
              </form>
              {error && <p className="field-error" role="alert">{error}</p>}
              <div className="add-food-results">{found?.map(foodButton)}</div>
              <p className="view-note" role="status">
                {found && !searching && (found.length
                  ? `${found.length} found. Pick a raw food, because grams are weighed raw.`
                  : "No foods to show. Try another name. Foods you dislike are hidden.")}
              </p>
            </section>
            {mine.length > 0 && (
              <section>
                <h3>My foods</h3>
                <div className="add-food-results">{mine.map(foodButton)}</div>
              </section>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}

function DraftPlan({ api, plan, draft }: { api: Api; plan: Plan; draft: Draft }) {
  const [swapping, setSwapping] = useState("");
  const { inputs } = draft;
  const busy = Boolean(plan.working);

  return (
    <div className="view">
      <section className="confirm-card">
        <h2 id="draft-title" tabIndex={-1}>Your plan is not saved yet</h2>
        <PriceOfBudget price={draft.price} budget={inputs.budget} />
        <p className="view-note">{inputs.slots.map(slotName).join(", ")}. {slotName(inputs.variety)} variety. {estimateNote}</p>
        <p className="view-note">Lock what you want to keep. Reshuffle moves the other meals to new days. Remake writes new ones.</p>
      </section>
      <div className="view" aria-busy={busy} style={{ opacity: busy ? 0.6 : 1 }}>
        <Week
          items={draft.items}
          targets={draft.targets}
          day={plan.day}
          onDay={plan.setDay}
          plan={plan}
          onSwap={(name) => {
            plan.clearFailure();
            setSwapping(name);
          }}
        />
      </div>
      <div className="plan-actions">
        <PlanStatus plan={plan} />
        <div>
          <button type="button" onClick={plan.reshuffle} disabled={busy}>Reshuffle</button>
          <button type="button" onClick={plan.remake} disabled={busy}>Remake</button>
          <button type="button" className="primary" onClick={plan.save} disabled={busy}>Save plan</button>
        </div>
      </div>
      {swapping && <SwapPanel api={api} plan={plan} draft={draft} name={swapping} onClose={() => setSwapping("")} />}
    </div>
  );
}

function PlanForm({ plan }: { plan: Plan }) {
  const [errors, setErrors] = useState({ budget: "", slots: "" });
  const [asking, setAsking] = useState(false);
  const making = plan.working === "make";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (plan.working) return;
    const budget = parseAmount(plan.budget);
    const found = {
      budget: budget > 0 && budget <= MAX_PESOS ? "" : `Budget must be above 0, up to ${formatCalories(MAX_PESOS)}. Type it like 1500 or 1,500`,
      slots: plan.slots.length ? "" : "Choose at least one meal",
    };
    setErrors(found);
    if (found.budget) document.getElementById("plan-budget")?.focus();
    else if (found.slots) document.getElementById("plan-slots")?.querySelector("button")?.focus();
    else if (plan.draft) setAsking(true);
    else plan.make();
  };

  return (
    <form className="confirm-card" onSubmit={submit} noValidate>
      <h2>{plan.draft ? "Make a different plan" : "Plan 7 days of meals"}</h2>
      <NumberField
        id="plan-budget"
        label="Budget for the week"
        before="₱"
        value={plan.budget}
        error={errors.budget}
        onChange={(value) => {
          plan.setBudget(value);
          setErrors({ ...errors, budget: "" });
        }}
      />
      <div className="field">
        <span className="confirm-label" id="plan-slots-label">Meals each day</span>
        <div className="meal-slot-group" id="plan-slots" role="group" aria-labelledby="plan-slots-label" aria-describedby={errors.slots ? "plan-slots-error" : undefined}>
          {mealSlots.map((slot) => {
            const selected = plan.slots.includes(slot);
            return (
              <button
                type="button"
                key={slot}
                aria-pressed={selected}
                className={selected ? "selected" : ""}
                onClick={() => {
                  plan.setSlots(selected ? plan.slots.filter((other) => other !== slot) : [...plan.slots, slot]);
                  setErrors({ ...errors, slots: "" });
                }}
              >
                {slotName(slot)}
              </button>
            );
          })}
        </div>
        {errors.slots && <p className="field-error" id="plan-slots-error" role="alert">{errors.slots}</p>}
      </div>
      <ThreeChoices
        name="variety"
        legend="Variety: different dishes for each meal"
        options={[{ value: "low", label: "Low", hint: "2 dishes" }, { value: "medium", label: "Medium", hint: "4 dishes" }, { value: "high", label: "High", hint: "7 dishes" }]}
        value={plan.variety}
        onChange={plan.setVariety}
      />
      <PlanStatus plan={plan} inForm />
      <button className="save" type="submit" disabled={Boolean(plan.working)}>{making ? "Making your plan..." : "Make my plan"}</button>
      {!plan.draft && making && (
        <div className="meal-loading-card" aria-hidden="true">
          <div className="meal-loading-total" />
          <div className="meal-loading-row"><i /><i /><i /></div>
          <div className="meal-loading-row"><i /><i /><i /></div>
        </div>
      )}
      {asking && (
        <ConfirmDialog
          title="Replace this plan?"
          text="Your plan is not saved. A new plan will take its place, and locks are not kept."
          action="Make a new plan"
          onConfirm={plan.make}
          onClose={() => setAsking(false)}
        />
      )}
    </form>
  );
}

export function PlanView({ api, plan, reloadKey, data, loading, error, onReloadSettings, onOpenSettings, onOpenFoods, onOpenPlan }: {
  api: Api;
  plan: Plan;
  reloadKey: number;
  data: SettingsData | null;
  loading: boolean;
  error: string;
  onReloadSettings: () => void;
  onOpenSettings: () => void;
  onOpenFoods: () => void;
  onOpenPlan: (id: number) => void;
}) {
  const saved = useLoad<{ plans: { id: number; created_at: string; weekly_budget: number; price: number }[] }>(
    api, "/meal-plans", "Could not load your plans", reloadKey,
  );
  const { draft } = plan;
  const version = draft?.version;
  const shownVersion = useRef(version);

  // A new week replaced the old one: start at its top.
  useEffect(() => {
    if (version === shownVersion.current) return;
    shownVersion.current = version;
    if (!version) return;
    window.scrollTo(0, 0);
    document.getElementById("draft-title")?.focus({ preventScroll: true });
  }, [version]);

  return (
    <div className="view">
      <button className="plain-button" type="button" onClick={onOpenFoods}>My foods</button>
      <GoalsNotice data={data} error={error} loading={loading} onRetry={onReloadSettings} onOpenSettings={onOpenSettings} />
      {!data && loading && <p className="view-note" role="status">Loading your goals...</p>}
      {draft && <DraftPlan api={api} plan={plan} draft={draft} />}
      {data?.daily && <PlanForm plan={plan} />}
      <section className="view-section">
        <h2>Saved plans</h2>
        <LoadNote loading={saved.loading && !saved.data} error={saved.error} text="Loading your plans..." reload={saved.reload} />
        {saved.data?.plans.length === 0 && <p className="view-note">No saved plans yet.</p>}
        {saved.data?.plans.map((entry) => (
          <button className="plan-link" type="button" key={entry.id} onClick={() => onOpenPlan(entry.id)}>
            <strong>{savedDate(entry.created_at)}</strong>
            <span>{peso(entry.price)} of {peso(entry.weekly_budget)}</span>
          </button>
        ))}
      </section>
    </div>
  );
}

export function SavedPlanView({ api, id, reloadKey, onDeleted }: { api: Api; id: number; reloadKey: number; onDeleted: () => void }) {
  const { data, ...load } = useLoad<SavedPlan>(api, `/meal-plans/${id}`, "Could not load the plan", reloadKey);
  const [showMeals, setShowMeals] = useState(false);
  const [day, setDay] = useState(1);
  const [asking, setAsking] = useState(false);

  if (!data) return <LoadNote {...load} text="Loading your plan..." />;
  const { plan, items, shopping_list } = data;

  return (
    <div className="view">
      <section className="confirm-card">
        <h2>Saved on {savedDate(plan.created_at)}</h2>
        <PriceOfBudget price={total(items, "price")} budget={plan.weekly_budget} />
        <p className="view-note">{estimateNote}</p>
      </section>
      <div className="range" role="group" aria-label="What to show">
        <button type="button" aria-pressed={!showMeals} onClick={() => setShowMeals(false)}>Shopping list</button>
        <button type="button" aria-pressed={showMeals} onClick={() => setShowMeals(true)}>Meals</button>
      </div>
      {showMeals ? (
        <Week
          items={items}
          day={day}
          onDay={setDay}
          targets={{ calories: plan.daily_calories, protein: plan.daily_protein, carbs: plan.daily_carbs, fats: plan.daily_fats }}
        />
      ) : (
        <section className="confirm-card">
          <h2>Shopping list</h2>
          <p className="view-note">For all 7 days. Weights are raw, as bought.</p>
          <table className="numbers shopping-list">
            <thead><tr><th scope="col">Food</th><th scope="col">Weight</th><th scope="col">Price</th></tr></thead>
            <tbody>
              {shopping_list.map((food) => (
                <tr key={food.name}><th scope="row">{food.name}</th><td>{weight(food.grams)}</td><td>{peso(food.price)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <button className="plain-button plain-button--danger" type="button" onClick={() => setAsking(true)}>Delete plan</button>
      {asking && (
        <ConfirmDialog
          title="Delete this plan?"
          text="The plan and its shopping list will be gone for good."
          action="Delete plan"
          onConfirm={async () => {
            await api(`/meal-plans/${id}`, "Could not delete the plan", undefined, "DELETE");
            onDeleted();
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </div>
  );
}
