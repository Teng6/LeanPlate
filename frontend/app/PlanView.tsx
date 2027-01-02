import { FormEvent, useEffect, useRef, useState } from "react";
import {
  Api, CalendarIcon, ConfirmDialog, FoodResult, GoalsNotice, LoadNote, MAX_PESOS, Macros, NumberField, PageHeader, Panel, SavedFood, SearchBox,
  SettingsData, SwapIcon, ThreeChoices, Totals, errorText, formatCalories, mealSlots, newId, parseAmount, peso, priceError, slotName, useLoad, useModal,
} from "./shared";

export type PlanItem = Totals & { day: number; meal_slot: string; dish: string; name: string; grams: number; price: number };
type Variety = "low" | "medium" | "high";
type Inputs = { budget: number; slots: string[]; variety: Variety };
type Reply = { items: PlanItem[]; locks: number[]; targets: Totals; price: number };
type Draft = Reply & { inputs: Inputs; version: number; request_id: string };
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
const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const whole = (value: number) => formatCalories(Math.round(value));
const total = (items: PlanItem[], key: keyof Totals | "price") => items.reduce((sum, item) => sum + item[key], 0);

function savedDate(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila",
  }).format(new Date(value));
}

// The foods ticked on a plan's shopping list. Kept on this phone only.
const ticksKey = (planId: number) => `leanplate-ticks-${planId}`;

function readTicks(planId: number): string[] {
  try {
    const ticks = JSON.parse(window.localStorage.getItem(ticksKey(planId)) ?? "[]");
    return Array.isArray(ticks) ? ticks : [];
  } catch {
    return [];
  }
}

function storeTicks(planId: number, ticks: string[]) {
  try {
    if (ticks.length) window.localStorage.setItem(ticksKey(planId), JSON.stringify(ticks));
    else window.localStorage.removeItem(ticksKey(planId));
  } catch {
    // Storage is blocked: the ticks last until the page is left.
  }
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
      // A plan keeps its id through swaps and reshuffles, so saving it again replaces an earlier try.
      const request_id = (work === "reshuffle" && last?.request_id) || newId();
      setDraft((current) => ({ ...(reply as Reply), inputs, version: (current?.version ?? 0) + 1, request_id }));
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

  const save = () => draft && void run("save", "/meal-plans", "Could not save the plan", { ...draft.inputs, items: draft.items, targets: draft.targets, request_id: draft.request_id }, (reply) => {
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

// Sits by the button that was tapped: "make" is in the form, the others are under the draft.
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

const estimateNote = "Prices you did not type in Foods are estimates.";

function Week({ items, targets, budget, day, onDay, plan, onSwap, onEat }: {
  items: PlanItem[];
  targets: Totals;
  budget: number;
  day: number;
  onDay: (day: number) => void;
  plan?: Plan;
  onSwap?: (name: string) => void;
  onEat?: (meal: PlanItem[]) => void; // Only a saved plan has it.
}) {
  const [chosenSlot, setChosenSlot] = useState("");
  const locks = plan?.draft?.locks ?? [];
  const busy = Boolean(plan?.working);
  const today = items.map((item, place) => ({ ...item, place })).filter((item) => item.day === day);
  const slots = mealSlots.filter((slot) => today.some((item) => item.meal_slot === slot));
  const slot = slots.includes(chosenSlot) ? chosenSlot : slots[0];
  const meal = today.filter((item) => item.meal_slot === slot);
  const price = total(items, "price");

  const lockButton = (name: string, places: number[], text = "Lock") => {
    const locked = places.every((place) => locks.includes(place));
    return (
      <button className="pill" type="button" aria-label={`Lock ${name}`} aria-pressed={locked} onClick={() => plan?.toggleLocks(places)} disabled={busy}>
        <LockIcon locked={locked} /> {locked ? "Locked" : text}
      </button>
    );
  };

  return (
    <>
      <div className="day-picker" role="group" aria-label="Day to show">
        {dayNames.map((name, index) => (
          <button type="button" key={name} aria-label={name} aria-pressed={day === index + 1} onClick={() => onDay(index + 1)}>{name.slice(0, 3)}</button>
        ))}
      </div>
      <div className="slot-picker" role="group" aria-label="Meal to show">
        {slots.map((name) => (
          <button className="pill" type="button" key={name} aria-pressed={slot === name} onClick={() => setChosenSlot(name)}>{slotName(name)}</button>
        ))}
      </div>
      {slot && (
        <section className="plan-meal" aria-labelledby="meal-title">
          <div className="meal-heading">
            <h2 id="meal-title">{dayNames[day - 1]} · {slotName(slot)}</h2>
            <span>{whole(total(meal, "calories"))} kcal · {peso(total(meal, "price"))}</span>
          </div>
          <div className="meal-heading">
            <p className="view-note">{meal[0].dish}</p>
            {plan && lockButton(`${slotName(slot)}: ${meal[0].dish}`, meal.map((item) => item.place), "Lock meal")}
          </div>
          <ul>
            {meal.map((item) => (
              <li className="food-card" key={item.place}>
                <div className="plan-food">
                  <div>
                    <strong>{item.name}</strong>
                    <span>{whole(item.grams)}g · {whole(item.calories)} kcal · {peso(item.price)}</span>
                  </div>
                  {plan && lockButton(item.name, [item.place])}
                  {onSwap && (
                    <button className="pill" type="button" aria-label={`Swap ${item.name}`} onClick={() => onSwap(item.name)} disabled={busy || locks.includes(item.place)}>
                      <SwapIcon /> Swap
                    </button>
                  )}
                </div>
                <Macros values={item} show={whole} className="macros--ruled" />
              </li>
            ))}
          </ul>
          {onEat && <button className="secondary-button" type="button" onClick={() => onEat(meal)}>I ate this</button>}
        </section>
      )}
      <section className="confirm-card" aria-label="Plan totals">
        <div className="field">
          <div className="total-row">
            <span className="confirm-label">Day total</span>
            <strong>{whole(total(today, "calories"))} / {whole(targets.calories)} kcal · {peso(total(today, "price"))}</strong>
          </div>
          <Macros
            values={{ calories: 0, protein: total(today, "protein"), carbs: total(today, "carbs"), fats: total(today, "fats") }}
            targets={targets}
            show={whole}
          />
        </div>
        <div className="field week-cost">
          <div className="total-row">
            <span className="confirm-label">Week cost vs budget</span>
            <strong>{peso(price)} / {peso(budget)}</strong>
          </div>
          <div className="bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (price / budget) * 100)}%` }} /></div>
          {price > budget && <p className="field-error">Over budget by ₱{formatCalories(Math.max(1, Math.round(price) - Math.round(budget)))}.</p>}
          <p className="view-note">{estimateNote}</p>
        </div>
      </section>
    </>
  );
}

function SwapPanel({ api, plan, draft, name, onClose }: { api: Api; plan: Plan; draft: Draft; name: string; onClose: () => void }) {
  const dialogRef = useModal();
  const foods = useLoad<{ foods: SavedFood[] }>(api, "/foods?hide_disliked=true", "Could not load your foods");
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

  const mine = (foods.data?.foods ?? []).filter((food): food is SavedFood & Totals => food.calories !== null && food.name !== name);
  const count = draft.items.filter((item, place) => item.name === name && !draft.locks.includes(place)).length;

  const search = async () => {
    if (!query.trim()) return;
    const id = ++searchId.current;
    setSearching(true);
    setError("");
    try {
      const data = await api(`/foods/search?query=${encodeURIComponent(query.trim())}&hide_disliked=true`, "Could not search foods");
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
    <FoodResult key={key} food={food} note={food.price_per_kg == null ? undefined : `${peso(food.price_per_kg)} / kg`} onClick={() => choose(food)} />
  );

  return (
    <Panel dialogRef={dialogRef} title={`Swap ${name}`} onClose={onClose}>
      <div className="view">
        <p className="view-note">This changes {name} in {count === 1 ? "1 meal" : `${count} meals`} this week, everywhere it is not locked. The grams change to fit your targets.</p>
        {chosen ? (
          <form className="food-selected" onSubmit={submit} noValidate>
            <div className="food-heading">
              <div>
                <span className="selected-label">Selected</span>
                <h3>{chosen.name}</h3>
                {chosen.price_per_kg != null && <span className="food-price">{peso(chosen.price_per_kg)} / kg</span>}
              </div>
              <span className="kcal"><b>{formatCalories(chosen.calories)}</b> kcal per 100g</span>
            </div>
            <Macros values={chosen} className="macros--tiles" />
            {chosen.price_per_kg == null && (
              <NumberField id="swap-price" label="Price per kg" before="₱" value={price} error={error} onChange={setPrice} />
            )}
            {plan.failure && !plan.working && <p className="field-error" role="alert">{plan.failure.message}</p>}
            <button className="save" type="submit" disabled={Boolean(plan.working)}>{plan.working ? "Swapping..." : "Swap food"}</button>
            <button className="plain-button" type="button" onClick={() => choose(null)} disabled={Boolean(plan.working)}>Choose another food</button>
          </form>
        ) : !foods.data ? <LoadNote {...foods} text="Loading your foods..." /> : (
          <>
            <section className="view-section">
              <SearchBox value={query} placeholder="e.g. tilapia raw" searching={searching} onChange={setQuery} onSearch={() => void search()} />
              {error && <p className="field-error" role="alert">{error}</p>}
              {results && results.length > 0 && (
                <div className="food-results">
                  <span className="confirm-label">Results (per 100g)</span>
                  {results.map(foodButton)}
                </div>
              )}
              <p className="view-note" role="status">
                {results && !searching && (results.length
                  ? `${results.length} found. Pick a raw food, because grams are weighed raw.`
                  : "No foods to show. Try another name. Foods you dislike are hidden.")}
              </p>
            </section>
            {mine.length > 0 && (
              <section className="food-results">
                <span className="confirm-label">My foods (per 100g)</span>
                {mine.map(foodButton)}
              </section>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}

function DraftPlan({ api, plan, draft, onNew }: { api: Api; plan: Plan; draft: Draft; onNew: () => void }) {
  const [swapping, setSwapping] = useState("");
  const { inputs } = draft;
  const busy = Boolean(plan.working);

  return (
    <div className="view">
      <PageHeader title="7-day meal plan">
        <button className="link-button" type="button" onClick={onNew} disabled={busy}>New plan</button>
      </PageHeader>
      <div className="view" aria-busy={busy} style={{ opacity: busy ? 0.6 : 1 }}>
        <Week
          items={draft.items}
          targets={draft.targets}
          budget={inputs.budget}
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
        <p className="view-note">Not saved yet. Lock what you want to keep. Reshuffle moves the other meals to new days. Remake writes new ones.</p>
        <div>
          <button className="secondary-button" type="button" onClick={plan.reshuffle} disabled={busy}>Reshuffle</button>
          <button className="secondary-button" type="button" onClick={plan.remake} disabled={busy}>Remake</button>
        </div>
        <button className="save" type="button" onClick={plan.save} disabled={busy}>Save plan</button>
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
    <>
    <form className="view" onSubmit={submit} noValidate>
      <section className="confirm-card plan-budget">
      <NumberField
        id="plan-budget"
        label="Weekly budget (pesos)"
        before="₱"
        value={plan.budget}
        error={errors.budget}
        onChange={(value) => {
          plan.setBudget(value);
          setErrors({ ...errors, budget: "" });
        }}
      />
      </section>
      <section className="confirm-card field">
        <span className="confirm-label" id="plan-slots-label">Meal slots</span>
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
      </section>
      <section className="confirm-card">
      <ThreeChoices
        name="variety"
        legend="Variety"
        options={[{ value: "low", label: "Low", hint: "2 dishes" }, { value: "medium", label: "Medium", hint: "4 dishes" }, { value: "high", label: "High", hint: "7 dishes" }]}
        value={plan.variety}
        onChange={plan.setVariety}
      />
      </section>
      <PlanStatus plan={plan} inForm />
      <button className="save" type="submit" disabled={Boolean(plan.working)}>{making ? "Making your plan..." : "Generate plan"}</button>
      {!plan.draft && making && (
        <div className="meal-loading-card" aria-hidden="true">
          <div className="meal-loading-total" />
          <div className="meal-loading-row"><i /><i /><i /></div>
          <div className="meal-loading-row"><i /><i /><i /></div>
        </div>
      )}
    </form>
      {asking && (
        <ConfirmDialog
          title="Replace this plan?"
          text="Your plan is not saved. A new plan will take its place, and locks are not kept."
          action="Make a new plan"
          onConfirm={plan.make}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}

export function PlanView({ api, plan, data, loading, error, onReloadSettings, onOpenSettings, onOpenSaved }: {
  api: Api;
  plan: Plan;
  data: SettingsData | null;
  loading: boolean;
  error: string;
  onReloadSettings: () => void;
  onOpenSettings: () => void;
  onOpenSaved: () => void;
}) {
  // The draft that was set aside to fill in the form. A newer draft shows itself.
  const [hiddenVersion, setHiddenVersion] = useState(0);
  const { draft } = plan;
  const making = (plan.working || plan.failure?.work) === "make";

  // The key starts a new week at its top.
  if (draft && !making && draft.version !== hiddenVersion) {
    return <DraftPlan key={draft.version} api={api} plan={plan} draft={draft} onNew={() => setHiddenVersion(draft.version)} />;
  }
  return (
    <div className="view">
      <PageHeader title="New meal plan">
        <button className="link-button" type="button" onClick={onOpenSaved}>Saved plans</button>
      </PageHeader>
      {draft && !plan.working && (
        <button
          className="resume"
          type="button"
          onClick={() => {
            plan.clearFailure();
            setHiddenVersion(0);
          }}
        >
          <strong>Your plan is not saved yet</strong>
          <span>Open</span>
        </button>
      )}
      <GoalsNotice data={data} error={error} loading={loading} onRetry={onReloadSettings} onOpenSettings={onOpenSettings} />
      {!data && loading && <p className="view-note" role="status">Loading your goals...</p>}
      {data?.daily && <PlanForm plan={plan} />}
    </div>
  );
}

// variety and meal_slots are missing until the backend is updated too.
type PlanEntry = { id: number; created_at: string; weekly_budget: number; price: number; variety?: Variety; meal_slots?: string[] };

export function SavedPlansView({ api, reloadKey, onStatus, onOpen, onNew, onBack }: {
  api: Api;
  reloadKey: number;
  onStatus: (text: string) => void;
  onOpen: (id: number) => void;
  onNew: () => void;
  onBack: () => void;
}) {
  const { data, ...load } = useLoad<{ plans: PlanEntry[] }>(api, "/meal-plans", "Could not load your plans", reloadKey);
  const [deleting, setDeleting] = useState<PlanEntry | null>(null);

  return (
    <div className="view">
      <PageHeader title="Saved plans" onBack={onBack}>
        <button className="link-button" type="button" onClick={onNew}>New plan</button>
      </PageHeader>
      <LoadNote {...load} loading={load.loading && !data} text="Loading your plans..." />
      {data?.plans.map((entry) => (
        <article className="confirm-card" key={entry.id}>
          <div className="saved-heading">
            <div>
              <h2 className="confirm-label">{savedDate(entry.created_at)}</h2>
              <p className="figure"><strong>{peso(entry.price)}</strong> of {peso(entry.weekly_budget)}</p>
            </div>
            {entry.variety && <span className="tag">{slotName(entry.variety)} variety</span>}
          </div>
          {entry.meal_slots && (
            <div>
              <span className="confirm-label">Meal slots</span>
              <p>{entry.meal_slots.map(slotName).join(" · ")}</p>
            </div>
          )}
          <div className="field-pair">
            <button className="save" type="button" onClick={() => onOpen(entry.id)} aria-label={`Open plan of ${savedDate(entry.created_at)}`}>Open</button>
            <button className="secondary-button" type="button" onClick={() => setDeleting(entry)} aria-label={`Delete plan of ${savedDate(entry.created_at)}`}>Delete</button>
          </div>
        </article>
      ))}
      {data?.plans.length === 0 && (
        <section className="confirm-card empty-card">
          <CalendarIcon />
          <h2>No saved plans yet</h2>
          <p className="view-note">Generate a 7-day meal plan and save it to open it here anytime.</p>
          <button className="save" type="button" onClick={onNew}>Create meal plan</button>
        </section>
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete this plan?"
          text={`The plan of ${savedDate(deleting.created_at)} and its shopping list will be gone for good.`}
          action="Delete plan"
          onConfirm={async () => {
            await api(`/meal-plans/${deleting.id}`, "Could not delete the plan", undefined, "DELETE");
            storeTicks(deleting.id, []);
            onStatus("Plan deleted.");
            load.reload();
            // Its card goes away, so the focus needs a new place.
            window.setTimeout(() => document.getElementById("page-title")?.focus(), 0);
          }}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}

function ShoppingList({ planId, foods }: { planId: number; foods: SavedPlan["shopping_list"] }) {
  const [ticks, setTicks] = useState(() => readTicks(planId));

  const toggle = (name: string) => {
    const next = ticks.includes(name) ? ticks.filter((other) => other !== name) : [...ticks, name];
    setTicks(next);
    storeTicks(planId, next);
  };

  return (
    <>
      <ul className="shopping-list">
        {foods.map((food) => (
          <li key={food.name}>
            <label>
              <input type="checkbox" checked={ticks.includes(food.name)} onChange={() => toggle(food.name)} />
              <span><strong>{food.name}</strong> <span>{whole(food.grams)}g</span></span>
              <b>{peso(food.price)}</b>
            </label>
          </li>
        ))}
      </ul>
      <section className="confirm-card total-cost" aria-label="Total cost">
        <div>
          <span className="confirm-label">Total cost</span>
          <p className="view-note">{foods.length} {foods.length === 1 ? "item" : "items"} · {whole(foods.reduce((sum, food) => sum + food.grams, 0))}g</p>
        </div>
        <strong>{peso(foods.reduce((sum, food) => sum + food.price, 0))}</strong>
      </section>
    </>
  );
}

export function SavedPlanView({ api, id, reloadKey, onEat, onBack }: {
  api: Api;
  id: number;
  reloadKey: number;
  onEat: (meal: PlanItem[]) => void;
  onBack: () => void;
}) {
  const { data, ...load } = useLoad<SavedPlan>(api, `/meal-plans/${id}`, "Could not load the plan", reloadKey);
  const [showMeals, setShowMeals] = useState(false);
  const [day, setDay] = useState(1);
  const plan = data?.plan;

  return (
    <div className="view">
      <PageHeader title={showMeals ? "7-day meal plan" : "Shopping list"} onBack={onBack}>
        {data && <button className="link-button" type="button" onClick={() => setShowMeals(!showMeals)}>{showMeals ? "Shopping list" : "Meal plan"}</button>}
      </PageHeader>
      <LoadNote {...load} loading={load.loading && !data} text="Loading your plan..." />
      {plan && <p className="view-note">Saved {savedDate(plan.created_at)}. {showMeals ? "" : `For all 7 days. Weights are raw, as bought. ${estimateNote}`}</p>}
      {data && plan && (showMeals ? (
        <Week
          items={data.items}
          budget={plan.weekly_budget}
          day={day}
          onDay={setDay}
          onEat={onEat}
          targets={{ calories: plan.daily_calories, protein: plan.daily_protein, carbs: plan.daily_carbs, fats: plan.daily_fats }}
        />
      ) : <ShoppingList planId={id} foods={data.shopping_list} />)}
    </div>
  );
}
