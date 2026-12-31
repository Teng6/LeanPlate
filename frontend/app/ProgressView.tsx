import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import {
  Api, GoalsNotice, Settings, SettingsData, Totals, format, formatCalories, fromKg, number, parseInput, toKg, weightError,
} from "./shared";

type Day = Totals & { date: string; spent: number };
type Weight = { weight_kg: number; logged_at: string };
type Result = { key: string; error?: string; days: Day[]; weights: Weight[] };

const macros = ["protein", "carbs", "fats"] as const;

function manila(value: string | Date, options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) {
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "Asia/Manila" }).format(new Date(value));
}

// A calendar date is read as Manila time, the same zone it is shown in.
const dayTime = (date: string, time = "12:00:00") => `${date}T${time}+08:00`;

function peso(value: number) {
  return value.toLocaleString("en-US", { style: "currency", currency: "PHP" });
}

// About three gridlines on round numbers.
function niceStep(range: number) {
  const size = 10 ** Math.floor(Math.log10(range / 3));
  return size * [1, 2, 5, 10].find((step) => step * size >= range / 3)!;
}

function Plot({ label, low, high, step, tick, days, children }: {
  label: string;
  low: number;
  high: number;
  step: number;
  tick: (value: number) => string;
  days: Day[];
  children: ReactNode;
}) {
  const ticks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => low + i * step);
  const dates = days.length <= 7 ? days : [days[0], days[Math.floor(days.length / 2)], days[days.length - 1]];
  return (
    <div className="plot" role="img" aria-label={label}>
      <div className="plot-ticks">
        {ticks.map((value) => (
          <span key={value} style={{ bottom: `${((value - low) / (high - low)) * 100}%` }}>{tick(value)}</span>
        ))}
      </div>
      <div className="plot-area">
        {ticks.map((value) => <i className="plot-grid" key={value} style={{ bottom: `${((value - low) / (high - low)) * 100}%` }} />)}
        {children}
      </div>
      <div className={`plot-dates${days.length <= 7 ? " plot-dates--each" : ""}`}>
        {dates.map(({ date }) => <span key={date}>{manila(dayTime(date), days.length <= 7 ? { weekday: "short" } : undefined)}</span>)}
      </div>
    </div>
  );
}

function NumbersTable({ title, column, rows }: { title: string; column: string; rows: [string, string][] }) {
  return (
    <details>
      <summary>{title}</summary>
      <table className="numbers">
        <thead><tr><th scope="col">Date</th><th scope="col">{column}</th></tr></thead>
        <tbody>{rows.map(([date, value], index) => <tr key={index}><th scope="row">{date}</th><td>{value}</td></tr>)}</tbody>
      </table>
    </details>
  );
}

function DayBars({ days, field, name, target, show, tick = show }: {
  days: Day[];
  field: "calories" | "spent";
  name: string;
  target?: number;
  show: (value: number) => string;
  tick?: (value: number) => string;
}) {
  const top = days.reduce((best, day) => (day[field] > best[field] ? day : best));
  const max = Math.max(top[field], target ?? 0, 1);
  const step = niceStep(max);
  const high = Math.ceil(max / step) * step;
  return (
    <>
      <Plot
        label={`${name} per day, last ${days.length} days. Highest: ${show(top[field])} on ${manila(dayTime(top.date))}.${target ? ` Target: ${show(target)}.` : ""} All numbers are in the table below.`}
        low={0}
        high={high}
        step={step}
        tick={tick}
        days={days}
      >
        <div className="plot-bars">
          {days.map((day) => (
            <span key={day.date} title={`${manila(dayTime(day.date))}: ${show(day[field])}`}>
              <i style={{ height: `${(day[field] / high) * 100}%` }} />
            </span>
          ))}
        </div>
        {target ? <i className="plot-target" style={{ bottom: `${(target / high) * 100}%` }} /> : null}
      </Plot>
      <NumbersTable title={`${name} by day`} column={name} rows={days.map((day) => [manila(dayTime(day.date)), show(day[field])])} />
    </>
  );
}

function WeightTrend({ weights, days, unit }: { weights: Weight[]; days: Day[]; unit: Settings["weight_unit"] }) {
  const values = weights.map((entry) => fromKg(number(entry.weight_kg), unit));
  const times = weights.map((entry) => Date.parse(entry.logged_at));
  const start = Math.min(Date.parse(dayTime(days[0].date, "00:00:00")), ...times);
  const end = Math.max(Date.parse(dayTime(days[days.length - 1].date, "23:59:59")), ...times);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const step = niceStep(Math.max(max - min, 1));
  let low = Math.floor(min / step) * step;
  let high = Math.ceil(max / step) * step;
  if (low === high) {
    low -= step;
    high += step;
  }
  const points = values.map((value, i) => ({
    x: ((times[i] - start) / (end - start)) * 100,
    y: ((value - low) / (high - low)) * 100,
  }));
  const last = values[values.length - 1];
  const change = Number(format(last - values[0]));
  const firstDay = manila(weights[0].logged_at);
  const since = firstDay === manila(new Date()) ? "today" : `since ${firstDay}`;
  const summary = values.length === 1
    ? "One weigh-in so far. Log another to see a trend."
    : change ? `${change > 0 ? "Up" : "Down"} ${format(Math.abs(change))} ${unit} ${since}` : `No change ${since}`;
  return (
    <>
      <p className="figure"><strong>{format(last)}</strong> {unit}</p>
      <p className="view-note">{summary}</p>
      <Plot
        label={`Weight trend. Latest: ${format(last)} ${unit} on ${manila(weights[weights.length - 1].logged_at)}. ${summary}. All numbers are in the table below.`}
        low={low}
        high={high}
        step={step}
        tick={format}
        days={days}
      >
        <svg className="plot-line" viewBox="0 0 100 100" preserveAspectRatio="none">
          <polyline points={points.map(({ x, y }) => `${x},${100 - y}`).join(" ")} />
        </svg>
        {points.map(({ x, y }, i) => (
          <i className="plot-dot" key={i} style={{ left: `${x}%`, bottom: `${y}%` }} title={`${manila(weights[i].logged_at)}: ${format(values[i])} ${unit}`} />
        ))}
      </Plot>
      <NumbersTable title="Weight by date" column={`Weight (${unit})`} rows={weights.map((entry, i) => [manila(entry.logged_at), format(values[i])])} />
    </>
  );
}

function WeightForm({ unit, onLog }: { unit: Settings["weight_unit"]; onLog: (weight_kg: number) => Promise<void> }) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const saveLock = useRef(false);

  const log = async (event: FormEvent) => {
    event.preventDefault();
    if (saveLock.current) return;
    const weight_kg = toKg(parseInput(draft), unit);
    const invalid = weightError(weight_kg, unit);
    setError(invalid);
    setSaved(false);
    if (invalid) return;
    saveLock.current = true;
    setSaving(true);
    try {
      await onLog(weight_kg);
      setDraft("");
      setSaved(true);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Could not save your weight");
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  return (
    <form className="field" onSubmit={log} noValidate>
      <label className="confirm-label" htmlFor="weight-today">Today&apos;s weight ({unit})</label>
      <div className="weight-form">
        <div className="price-input">
          <input
            id="weight-today"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={draft}
            readOnly={saving}
            onChange={(event) => {
              setDraft(event.target.value);
              setError("");
              setSaved(false);
            }}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "weight-today-error" : undefined}
          />
          <span>{unit}</span>
        </div>
        <button className="save" type="submit" disabled={saving}>{saving ? "Saving..." : "Log weight"}</button>
      </div>
      {error && <p className="field-error" id="weight-today-error" role="alert">{error}</p>}
      <p className="view-note" role="status">{saved ? "Weight saved." : ""}</p>
    </form>
  );
}

export default function ProgressView({ api, reloadKey, data, loading, error, onLogWeight, onReloadSettings, onOpenSettings }: {
  api: Api;
  reloadKey: number;
  data: SettingsData | null;
  loading: boolean;
  error: string;
  onLogWeight: (weight_kg: number) => Promise<void>;
  onReloadSettings: () => void;
  onOpenSettings: () => void;
}) {
  const [range, setRange] = useState<7 | 30>(7);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const key = `${range}-${attempt}-${reloadKey}`;
  const refreshing = result?.key !== key;

  useEffect(() => {
    let stale = false;
    Promise.all([
      api(`/history?days=${range}`, "Could not load your progress") as Promise<{ days: Day[] }>,
      api(`/weights?days=${range}`, "Could not load your weights") as Promise<{ weights: Weight[] }>,
    ]).then(([{ days }, { weights }]) => {
      if (!stale) setResult({ key, days, weights });
    }).catch((cause: unknown) => {
      if (!stale) setResult({ key, days: [], weights: [], error: cause instanceof Error ? cause.message : "Could not load your progress" });
    });
    return () => {
      stale = true;
    };
  }, [api, key, range]);

  const goals = error ? null : data?.daily;
  const unit = data?.settings?.weight_unit ?? "kg";
  const days = result?.days ?? [];
  const logged = days.filter((day) => day.calories || day.protein || day.carbs || day.fats || day.spent);
  const spent = days.reduce((sum, day) => sum + day.spent, 0);

  return (
    <div className="view">
      <div className="range" role="group" aria-label="Days to show">
        {([7, 30] as const).map((days) => (
          <button type="button" key={days} aria-pressed={range === days} onClick={() => setRange(days)}>{days} days</button>
        ))}
      </div>
      <GoalsNotice data={data} error={error} loading={loading} onRetry={onReloadSettings} onOpenSettings={onOpenSettings} />

      {/* The unit comes from settings, so wait for it before taking a weight. */}
      {(data || error) && (
        <section className="confirm-card">
          <h2>Weight</h2>
          <WeightForm
            key={unit}
            unit={unit}
            onLog={async (weight_kg) => {
              await onLogWeight(weight_kg);
              setAttempt((current) => current + 1);
            }}
          />
          {result && !result.error && (result.weights.length
            ? <WeightTrend weights={result.weights} days={days} unit={unit} />
            : <p className="view-note">No weigh-ins in the last {days.length} days.</p>)}
        </section>
      )}

      {refreshing && <p className={result && !result.error ? "sr-only" : "view-note"} role="status">Loading progress...</p>}
      {result?.error && !refreshing && (
        <div className="analysis-error" role="alert">
          <span>{result.error}</span>
          <button type="button" onClick={() => setAttempt(attempt + 1)}>Try again</button>
        </div>
      )}
      {result && !result.error && (
        <div className="view" aria-busy={refreshing} style={{ opacity: refreshing ? 0.6 : 1 }}>
          <section className="confirm-card">
            <h2>Calories per day</h2>
            {logged.length ? (
              <>
                {goals && <p className="view-note"><i className="target-key" />Target {formatCalories(goals.calories)} kcal</p>}
                <DayBars days={days} field="calories" name="Calories" target={goals?.calories} show={(value) => `${formatCalories(value)} kcal`} tick={formatCalories} />
              </>
            ) : <p className="view-note">No meals logged in the last {days.length} days.</p>}
          </section>

          {logged.length > 0 && (
            <section className="view-section">
              <h2>Daily average</h2>
              <p className="view-note">{logged.length} of {days.length} days logged. Only logged days count.</p>
              <div className="macro-summary">
                {macros.map((macro) => (
                  <article key={macro}>
                    <span>{macro[0].toUpperCase() + macro.slice(1)}</span>
                    <strong>{Math.round(logged.reduce((sum, day) => sum + day[macro], 0) / logged.length)}<small>g</small></strong>
                    {goals && <span>/ {format(goals[macro])}g</span>}
                  </article>
                ))}
              </div>
            </section>
          )}

          <section className="confirm-card">
            <h2>Money spent</h2>
            {spent > 0 ? (
              <>
                <p className="figure"><strong>{peso(spent)}</strong> total</p>
                <p className="view-note">{peso(spent / days.length)} per day on average, over {days.length} days</p>
                <DayBars days={days} field="spent" name="Spending" show={peso} tick={(value) => `₱${formatCalories(value)}`} />
              </>
            ) : <p className="view-note">No prices logged in the last {days.length} days.</p>}
          </section>
        </div>
      )}
    </div>
  );
}
