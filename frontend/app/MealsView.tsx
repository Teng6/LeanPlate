import { ReactNode, useRef, useState } from "react";
import { DeleteIcon, EditIcon } from "./FoodsView";
import { Api, ConfirmDialog, LoadNote, Macros, PageHeader, SwapIcon, Totals, formatCalories, peso, slotName, useLoad } from "./shared";

export type SavedMeal = {
  id: number;
  name: string;
  meal_slot: string | null;
  eaten_at: string;
  price: number | null;
  items: (Totals & { name: string; grams: number })[];
};

function manila(value: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "Asia/Manila" }).format(new Date(value));
}

export const mealDay = (meal: SavedMeal) => manila(meal.eaten_at, { weekday: "short", month: "short", day: "numeric" });
export const mealTitle = (meal: SavedMeal) => (meal.meal_slot ? slotName(meal.meal_slot) : "Meal");

const add = (meal: SavedMeal, key: keyof Totals) => meal.items.reduce((sum, item) => sum + item[key], 0);

export default function MealsView({ api, reloadKey, resume, isBusy, onEdit, onLogAgain, onDeleted, onDeleteFailed, onBack }: {
  api: Api;
  reloadKey: number;
  resume: ReactNode;
  isBusy: () => boolean;
  onEdit: (meal: SavedMeal) => void;
  onLogAgain: (meal: SavedMeal) => void;
  onDeleted: (meal: SavedMeal) => void;
  onDeleteFailed: () => void; // The meal may be gone anyway, if only the reply was lost.
  onBack: () => void;
}) {
  const [range, setRange] = useState<7 | 30>(7);
  const { data, ...load } = useLoad<{ meals: SavedMeal[] }>(api, `/meals?days=${range}`, "Could not load your meals", reloadKey);
  const [deleting, setDeleting] = useState<SavedMeal | null>(null);
  const failed = useRef(false);
  // After an error the old list may be of another range, or still have a deleted meal.
  const meals = load.error ? undefined : data?.meals;
  const days = [...new Set(meals?.map(mealDay))];

  return (
    <div className="view">
      <PageHeader title="Past meals" onBack={onBack}>
        <div className="range" role="group" aria-label="Days to show">
          {([7, 30] as const).map((days) => (
            <button type="button" key={days} aria-pressed={range === days} onClick={() => setRange(days)}>{days} days</button>
          ))}
        </div>
      </PageHeader>
      {resume}
      <LoadNote {...load} text="Loading your meals..." />
      {meals?.length === 0 && !load.loading && <p className="view-note">No meals saved in the last {range} days.</p>}
      {days.map((day) => (
        <section className="view-section" key={day} aria-label={day} aria-busy={load.loading}>
          <h2 className="confirm-label">{day}</h2>
          <ul className="food-list">
            {meals?.filter((meal) => mealDay(meal) === day).map((meal) => {
              const time = manila(meal.eaten_at, { hour: "numeric", minute: "2-digit" });
              const label = `${mealTitle(meal)}, ${day}, ${time}`;
              return (
                <li className="food-card" key={meal.id}>
                  <div className="food-heading">
                    <div>
                      <h3>{mealTitle(meal)}</h3>
                      <span className="confirm-label">{time}{meal.price !== null && <> · <span className="food-price">{peso(meal.price)}</span></>}</span>
                    </div>
                    <span className="kcal"><b>{formatCalories(Math.round(add(meal, "calories")))}</b> kcal</span>
                  </div>
                  <p className="meal-foods">{meal.items.map((item) => `${item.name} ${formatCalories(item.grams)}g`).join(", ")}</p>
                  <Macros values={{ calories: 0, protein: add(meal, "protein"), carbs: add(meal, "carbs"), fats: add(meal, "fats") }} />
                  <div className="food-tools">
                    <button type="button" onClick={() => onEdit(meal)} disabled={load.loading} aria-label={`Edit ${label}`}><EditIcon /> Edit</button>
                    <button type="button" onClick={() => onLogAgain(meal)} disabled={load.loading} aria-label={`Log again: ${label}`}><SwapIcon /> Log again</button>
                    <button type="button" onClick={() => !isBusy() && setDeleting(meal)} disabled={load.loading} aria-label={`Delete ${label}`}><DeleteIcon /> Delete</button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {deleting && (
        <ConfirmDialog
          title="Delete this meal?"
          text={`${mealTitle(deleting)} of ${mealDay(deleting)} (${deleting.name}) will be gone for good, also from your totals.`}
          action="Delete meal"
          onConfirm={async () => {
            try {
              await api(`/meals/${deleting.id}`, "Could not delete the meal", undefined, "DELETE");
            } catch (cause: unknown) {
              // Gone already: an earlier try worked, but its reply was lost.
              if (!(cause instanceof Error && cause.cause === 404)) {
                failed.current = true;
                onDeleteFailed(); // Now, because browser Back leaves without closing the question.
                throw cause;
              }
            }
            failed.current = false;
            onDeleted(deleting);
            // Its card goes away, so the focus needs a new place.
            window.setTimeout(() => document.getElementById("page-title")?.focus(), 0);
          }}
          onClose={() => {
            setDeleting(null);
            if (failed.current) onDeleteFailed(); // Again, because a slow delete may have finished since.
            failed.current = false;
          }}
        />
      )}
    </div>
  );
}
