"use client";

import Image from "next/image";
import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { DAILY_GOALS } from "./dailyGoals";

function CameraIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8.5 5.5 10 3h4l1.5 2.5H18a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-8a3 3 0 0 1 3-3h2.5Z" />
      <circle cx="12" cy="12.5" r="3.5" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </svg>
  );
}

function ArrowUpIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" />
    </svg>
  );
}

function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m15 18-6-6 6-6M9 12h12" />
    </svg>
  );
}

function SwapIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

function ImageIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9" r="1.5" />
      <path d="m21 15-5-5-8 8" />
    </svg>
  );
}

type Food = {
  name: string;
  grams: number;
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
  [key: string]: unknown;
};

type Totals = {
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
};

type ChatMessage = {
  id: string;
  text: string;
  photoUrl?: string;
  photoName?: string;
};

type MealPayload = ChatMessage & {
  photo: File | null;
  currentFoods: Food[];
};

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const mealSlots = ["breakfast", "lunch", "dinner", "snack", "pre_workout", "post_workout"];

function number(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeFood(food: Food): Food {
  return {
    ...food,
    grams: number(food.grams),
    calories: number(food.calories),
    protein: number(food.protein),
    carbs: number(food.carbs),
    fats: number(food.fats),
  };
}

function format(value: unknown) {
  return number(value).toFixed(1).replace(".0", "");
}

function formatCalories(value: unknown) {
  return number(value).toLocaleString("en-US", { maximumFractionDigits: 1 });
}

function PlateBar({ values, compact = false }: { values: Totals; compact?: boolean }) {
  const proteinCalories = number(values.protein) * 4;
  const carbsCalories = number(values.carbs) * 4;
  const fatsCalories = number(values.fats) * 9;
  const total = proteinCalories + carbsCalories + fatsCalories;
  const proteinWidth = total ? (proteinCalories / total) * 100 : 0;
  const carbsWidth = total ? (carbsCalories / total) * 100 : 0;
  const fatsWidth = total ? (fatsCalories / total) * 100 : 0;

  return (
    <div className={`plate-bar${compact ? " plate-bar--compact" : ""}`}>
      <div
        className="plate-bar-track"
        role="img"
        aria-label={`Plate split by estimated macro calories: protein ${format(proteinWidth)}%, carbs ${format(carbsWidth)}%, fats ${format(fatsWidth)}%`}
      >
        <span className="plate-bar-protein" style={{ width: `${proteinWidth}%` }} />
        <span className="plate-bar-carbs" style={{ width: `${carbsWidth}%` }} />
        <span className="plate-bar-fats" style={{ width: `${fatsWidth}%` }} />
      </div>
      <div className="plate-bar-legend">
        <span><i className="legend-protein" />Protein {format(values.protein)}g</span>
        <span><i className="legend-carbs" />Carbs {format(values.carbs)}g</span>
        <span><i className="legend-fats" />Fats {format(values.fats)}g</span>
      </div>
    </div>
  );
}

export default function Home() {
  const [isChat, setIsChat] = useState(
    () => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "chat",
  );
  const [foods, setFoods] = useState<Food[]>([]);
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [confirmPhoto, setConfirmPhoto] = useState<File | null>(null);
  const [photoName, setPhotoName] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [resultPhotoUrl, setResultPhotoUrl] = useState("");
  const [resultPhotoName, setResultPhotoName] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [retryPayload, setRetryPayload] = useState<MealPayload | null>(null);
  const [analysisError, setAnalysisError] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [totals, setTotals] = useState<Totals>({ calories: 0, protein: 0, carbs: 0, fats: 0 });
  const [totalsLoading, setTotalsLoading] = useState(true);
  const [totalsError, setTotalsError] = useState("");
  const [todayLabel, setTodayLabel] = useState("Today");
  const [todayDateTime, setTodayDateTime] = useState("");
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [gramsDraft, setGramsDraft] = useState("");
  const [removedFood, setRemovedFood] = useState<{ food: Food; index: number } | null>(null);
  const [replaceIndex, setReplaceIndex] = useState<number | null>(null);
  const [searching, setSearching] = useState(false);
  const [addSearchOpen, setAddSearchOpen] = useState(false);
  const [addQuery, setAddQuery] = useState("");
  const [addResults, setAddResults] = useState<Food[]>([]);
  const [addCandidate, setAddCandidate] = useState<Food | null>(null);
  const [addGrams, setAddGrams] = useState("");
  const [addSearchAttempted, setAddSearchAttempted] = useState(false);
  const [mealSlot, setMealSlot] = useState("breakfast");
  const [price, setPrice] = useState("");
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const photoUrlRef = useRef("");
  const messagePhotoUrlsRef = useRef<string[]>([]);
  const messageIdRef = useRef(0);
  const chatEntryCreatedRef = useRef(false);
  const addPanelRef = useRef<HTMLElement>(null);
  const addCloseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const syncViewFromHistory = () => {
      const nextIsChat = new URLSearchParams(window.location.search).get("view") === "chat";
      setIsChat(nextIsChat);
      if (!nextIsChat) chatEntryCreatedRef.current = false;
    };
    window.addEventListener("popstate", syncViewFromHistory);
    return () => window.removeEventListener("popstate", syncViewFromHistory);
  }, []);

  const loadToday = useCallback(async () => {
    setTotalsLoading(true);
    setTotalsError("");
    try {
      const response = await fetch(`${API_URL}/today`);
      if (!response.ok) throw new Error("Could not load today's totals");
      setTotals(await response.json());
    } catch (cause: unknown) {
      setTotalsError(cause instanceof Error ? cause.message : "Could not load today's totals");
    } finally {
      setTotalsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadToday();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadToday]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const now = new Date();
      setTodayLabel(new Intl.DateTimeFormat("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
      }).format(now));
      setTodayDateTime(now.toISOString().slice(0, 10));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!addSearchOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = addPanelRef.current;
    addCloseRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAddSearchOpen(false);
        setReplaceIndex(null);
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'),
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [addSearchOpen]);

  useEffect(() => {
    if (!removedFood) return;
    const timeout = window.setTimeout(() => setRemovedFood(null), 6000);
    return () => window.clearTimeout(timeout);
  }, [removedFood]);

  useEffect(() => {
    if (!status) return;
    const timeout = window.setTimeout(() => setStatus(""), 3000);
    return () => window.clearTimeout(timeout);
  }, [status]);

  useEffect(() => () => {
    if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    messagePhotoUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const openChat = () => {
    if (!isChat) {
      const url = new URL(window.location.href);
      url.searchParams.set("view", "chat");
      window.history.pushState({ leanPlateView: "chat" }, "", url);
      chatEntryCreatedRef.current = true;
    }
    setIsChat(true);
  };

  const returnHome = () => {
    if (chatEntryCreatedRef.current) {
      chatEntryCreatedRef.current = false;
      window.history.back();
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete("view");
    window.history.replaceState({ leanPlateView: "home" }, "", url);
    setIsChat(false);
  };

  const choosePhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null;
    if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    const url = selected ? URL.createObjectURL(selected) : "";
    photoUrlRef.current = url;
    setPhoto(selected);
    setPhotoName(selected?.name ?? "");
    setPhotoUrl(url);
  };

  const removeSelectedPhoto = () => {
    if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    photoUrlRef.current = "";
    setPhoto(null);
    setPhotoName("");
    setPhotoUrl("");
    if (fileInput.current) fileInput.current.value = "";
  };

  const refreshToday = async () => {
    const response = await fetch(`${API_URL}/today`);
    if (!response.ok) throw new Error("Meal saved, but today's totals could not refresh");
    setTotals(await response.json());
  };

  const analyzeMeal = async (payload: MealPayload) => {
    setLoading(true);
    setAnalyzing(true);
    setError("");
    setAnalysisError("");
    const form = new FormData();
    if (payload.text) form.append("text", payload.text);
    if (payload.photo) form.append("photo", payload.photo);
    form.append("current_foods", JSON.stringify(payload.currentFoods));
    try {
      const response = await fetch(`${API_URL}/meals/analyze`, { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail ?? "Could not analyze this meal");
      setFoods((data.foods as Food[]).map(normalizeFood));
      setConfirmPhoto(payload.photo);
      setResultPhotoUrl(payload.photoUrl ?? "");
      setResultPhotoName(payload.photoName ?? "");
      setRetryPayload(null);
    } catch (cause: unknown) {
      const message = cause instanceof Error ? cause.message : "Could not analyze this meal";
      setAnalysisError(`Analysis failed: ${message}`);
    } finally {
      setLoading(false);
      setAnalyzing(false);
    }
  };

  const send = (event: FormEvent) => {
    event.preventDefault();
    if ((!text.trim() && !photo && !foods.length) || loading) return;
    const sentPhotoUrl = photo ? URL.createObjectURL(photo) : "";
    if (sentPhotoUrl) messagePhotoUrlsRef.current.push(sentPhotoUrl);
    const payload: MealPayload = {
      id: String(++messageIdRef.current),
      text: text.trim(),
      photo,
      photoUrl: sentPhotoUrl || undefined,
      photoName: photoName || undefined,
      currentFoods: foods,
    };
    if (!payload.text && !payload.photo && payload.currentFoods.length) {
      openChat();
      setMessages((current) => [...current, {
        id: payload.id,
        text: payload.currentFoods.map((food) => food.name).join(", "),
      }]);
      setRetryPayload(null);
      setAnalysisError("");
      setError("");
      setText("");
      return;
    }
    openChat();
    setMessages((current) => [...current, {
      id: payload.id,
      text: payload.text,
      photoUrl: payload.photoUrl,
      photoName: payload.photoName,
    }]);
    setRetryPayload(payload);
    setFoods([]);
    setConfirmPhoto(null);
    setResultPhotoUrl("");
    setResultPhotoName("");
    setAnalysisError("");
    setText("");
    setPhoto(null);
    setPhotoName("");
    setPhotoUrl("");
    if (photoUrlRef.current) {
      URL.revokeObjectURL(photoUrlRef.current);
      photoUrlRef.current = "";
    }
    if (fileInput.current) fileInput.current.value = "";
    void analyzeMeal(payload);
  };

  const openGrams = (index: number) => {
    setEditIndex(index);
    setGramsDraft(String(foods[index].grams));
  };

  const saveGrams = async (index: number) => {
    const grams = Number(gramsDraft);
    if (!Number.isFinite(grams) || grams <= 0) {
      setError("Grams must be more than 0");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/foods/scale`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ food: foods[index], grams }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail ?? "Could not update grams");
      setFoods((current) => current.map((food, i) => (i === index ? normalizeFood(data as Food) : food)));
      setEditIndex(null);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Could not update grams");
    } finally {
      setLoading(false);
    }
  };

  const openReplace = (index: number) => {
    setReplaceIndex(index);
    setAddQuery("");
    setAddResults([]);
    setAddCandidate(null);
    setAddGrams(String(foods[index].grams));
    setAddSearchAttempted(false);
    setAddSearchOpen(true);
  };

  const runAddSearch = async () => {
    if (!addQuery.trim()) return;
    setSearching(true);
    setAddSearchAttempted(false);
    setError("");
    try {
      const response = await fetch(`${API_URL}/foods/search?query=${encodeURIComponent(addQuery.trim())}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail ?? "Could not search foods");
      setAddResults((data.foods as Food[]).map(normalizeFood));
      setAddCandidate(null);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Could not search foods");
    } finally {
      setSearching(false);
      setAddSearchAttempted(true);
    }
  };

  const addFood = async () => {
    if (!addCandidate) return;
    const grams = Number(addGrams);
    if (!Number.isFinite(grams) || grams <= 0) {
      setError("Grams must be more than 0");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/foods/scale`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ food: addCandidate, grams }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail ?? "Could not add food");
      if (replaceIndex === null) {
        setFoods((current) => [...current, normalizeFood(data as Food)]);
      } else {
        setFoods((current) => current.map((food, index) => (
          index === replaceIndex ? normalizeFood(data as Food) : food
        )));
      }
      setAddSearchOpen(false);
      setReplaceIndex(null);
      setAddQuery("");
      setAddResults([]);
      setAddCandidate(null);
      setAddGrams("");
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Could not add food");
    } finally {
      setLoading(false);
    }
  };

  const removeFood = (index: number) => {
    setRemovedFood({ food: foods[index], index });
    setFoods((current) => current.filter((_, i) => i !== index));
  };

  const undoRemove = () => {
    if (!removedFood) return;
    setFoods((current) => {
      const restored = [...current];
      restored.splice(Math.min(removedFood.index, restored.length), 0, removedFood.food);
      return restored;
    });
    setRemovedFood(null);
  };

  const confirmMeal = async () => {
    if (!foods.length || saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    setError("");
    try {
      let photoPath: string | null = null;
      if (confirmPhoto) {
        const photoForm = new FormData();
        photoForm.append("photo", confirmPhoto);
        const photoResponse = await fetch(`${API_URL}/photos`, { method: "POST", body: photoForm });
        const photoData = await photoResponse.json();
        if (!photoResponse.ok) throw new Error(photoData.detail ?? "Could not upload photo");
        photoPath = photoData.photo_path;
      }
      const mealResponse = await fetch(`${API_URL}/meals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: foods.map((food) => food.name).join(", "),
          meal_slot: mealSlot,
          eaten_at: new Date().toISOString(),
          photo_path: photoPath,
          price: price.trim() ? Number(price) : null,
          items: foods,
        }),
      });
      const mealData = await mealResponse.json();
      if (!mealResponse.ok) throw new Error(mealData.detail ?? "Could not save meal");
      let refreshError = "";
      try {
        await refreshToday();
        setTotalsError("");
      } catch (cause: unknown) {
        refreshError = cause instanceof Error ? cause.message : "Meal saved, but today's totals could not refresh";
        setTotalsError(refreshError);
      }
      setStatus("Meal saved.");
      if (refreshError) setError(refreshError);
      setFoods([]);
      setConfirmPhoto(null);
      setMessages([]);
      setRetryPayload(null);
      setAnalysisError("");
      setResultPhotoUrl("");
      setResultPhotoName("");
      messagePhotoUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      messagePhotoUrlsRef.current = [];
      setPrice("");
      returnHome();
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Could not save meal");
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  const mealTotals = foods.reduce(
    (sum, food) => ({
      calories: sum.calories + number(food.calories),
      protein: sum.protein + number(food.protein),
      carbs: sum.carbs + number(food.carbs),
      fats: sum.fats + number(food.fats),
    }),
    { calories: 0, protein: 0, carbs: 0, fats: 0 },
  );
  return (
    <main className="app-shell">
      {!isChat ? (
        <header className="totals">
          <div className="totals-heading">
            <span className="totals-brand">LeanPlate</span>
            <time className="totals-date" dateTime={todayDateTime}>{todayLabel}</time>
          </div>
          <section aria-label="Today's nutrition summary" className="totals-summary">
            <article className="calorie-summary" aria-busy={totalsLoading}>
              <div className="calorie-summary-heading">
                <span>TODAY&apos;S CALORIES</span>
                <strong>{totalsLoading ? "Loading" : totalsError ? "Unavailable" : `${Math.round((number(totals.calories) / DAILY_GOALS.calories) * 100)}% of goal`}</strong>
              </div>
              <div className="calorie-summary-values">
                <strong>{totalsLoading ? "—" : totalsError ? "—" : formatCalories(totals.calories)}</strong>
                <small>/ {formatCalories(DAILY_GOALS.calories)} kcal</small>
              </div>
              <div className="calorie-goal-track" role="progressbar" aria-label="Calories toward daily goal" aria-valuemin={0} aria-valuemax={DAILY_GOALS.calories} aria-valuenow={number(totals.calories)}>
                <div style={{ width: totalsLoading || totalsError ? "0%" : `${Math.min(100, (number(totals.calories) / DAILY_GOALS.calories) * 100)}%` }} />
              </div>
              {totalsError && (
                <div className="totals-error" role="alert">
                  <span>{totalsError}</span>
                  <button type="button" onClick={() => void loadToday()}>Try again</button>
                </div>
              )}
            </article>
            <div className="macro-summary">
              <article>
                <span>Protein</span>
                <strong>{totalsLoading || totalsError ? "—" : format(totals.protein)}<small>{totalsLoading || totalsError ? "" : "g"}</small></strong>
                <span>/ {DAILY_GOALS.protein}g</span>
              </article>
              <article>
                <span>Carbs</span>
                <strong>{totalsLoading || totalsError ? "—" : format(totals.carbs)}<small>{totalsLoading || totalsError ? "" : "g"}</small></strong>
                <span>/ {DAILY_GOALS.carbs}g</span>
              </article>
              <article>
                <span>Fats</span>
                <strong>{totalsLoading || totalsError ? "—" : format(totals.fats)}<small>{totalsLoading || totalsError ? "" : "g"}</small></strong>
                <span>/ {DAILY_GOALS.fats}g</span>
              </article>
            </div>
          </section>
        </header>
      ) : (
        <header className="chat-header">
          <button type="button" onClick={returnHome} aria-label="Back to home">
            <BackIcon />
          </button>
          <span>Meal chat</span>
        </header>
      )}

      {!isChat ? (
        <section className="welcome">
          <div className="welcome-copy">
            <h1>Start a chat</h1>
            <p>Snap your plate or type what you ate to break down calories and macros.</p>
          </div>
          <div className="empty-actions">
            <button className="empty-action" type="button" onClick={() => fileInput.current?.click()}>
              <CameraIcon />
              <span>Upload meal photo</span>
            </button>
            <button className="empty-action" type="button" onClick={() => setAddSearchOpen(true)}>
              <SearchIcon />
              <span>Search food</span>
            </button>
          </div>
          <p className="empty-input-help">or type it below</p>
        </section>
      ) : (
        <section className="chat">
          {messages.map((message) => (
            <article className="message" key={message.id}>
              {message.photoUrl && (
                <Image
                  className="message-photo"
                  src={message.photoUrl}
                  alt={message.photoName ? `My uploaded meal photo: ${message.photoName}` : "My uploaded meal photo"}
                  width={320}
                  height={180}
                  unoptimized
                />
              )}
              {message.text && <span>{message.text}</span>}
            </article>
          ))}
          {analyzing && (
            <div className="meal-loading" role="status" aria-label="Meal analysis in progress">
              <span>Checking your plate...</span>
              <div className="meal-loading-card" aria-hidden="true">
                <div className="meal-loading-total" />
                <div className="meal-loading-bar" />
                <div className="meal-loading-row"><i /><i /><i /></div>
                <div className="meal-loading-row"><i /><i /><i /></div>
              </div>
            </div>
          )}
          {analysisError && retryPayload && (
            <div className="analysis-error" role="alert">
              <span>{analysisError}</span>
              <button type="button" onClick={() => void analyzeMeal(retryPayload)} disabled={loading}>
                Try again
              </button>
            </div>
          )}

          {foods.length > 0 && (
            <>
              <div className="meal-result-heading">
            <h1>Meal result</h1>
            <span>Review and edit before saving</span>
              </div>

              {resultPhotoUrl ? (
                <div className="meal-photo">
                  <Image src={resultPhotoUrl} alt={`Uploaded meal photo: ${resultPhotoName}`} width={520} height={192} unoptimized />
                </div>
              ) : (
                <div className="meal-photo-label">
                  <ImageIcon />
                  <span>No photo attached</span>
                </div>
              )}

              <div className="meal-card">
            <div className="meal-card-total">
              <div>
                <span>Meal total</span>
                <div className="meal-card-calories">
                  <strong>{formatCalories(mealTotals.calories)}</strong>
                  <small>kcal</small>
                </div>
              </div>
              <PlateBar values={mealTotals} compact />
            </div>
            {foods.map((food, index) => (
              <article className="food-row" key={`${food.name}-${index}`}>
                <div className="food-heading">
                  <strong>{food.name}</strong>
                  <span>{formatCalories(food.calories)} <small>kcal</small></span>
                </div>
                <dl className="food-numbers">
                  <div><dt>Protein</dt><dd>{format(food.protein)}g</dd></div>
                  <div><dt>Carbs</dt><dd>{format(food.carbs)}g</dd></div>
                  <div><dt>Fats</dt><dd>{format(food.fats)}g</dd></div>
                </dl>
                <div className="food-actions">
                  <label className="grams-control">
                    <input
                      type="number"
                      min="1"
                      value={editIndex === index ? gramsDraft : food.grams}
                      onFocus={() => openGrams(index)}
                      onChange={(event) => setGramsDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") saveGrams(index);
                      }}
                      aria-label={`${food.name} grams`}
                    />
                    <span>g</span>
                  </label>
                  {editIndex === index && (
                    <button type="button" className="change-grams" onClick={() => saveGrams(index)}>Change grams</button>
                  )}
                  <button type="button" className="swap" onClick={() => openReplace(index)}>
                    <SwapIcon /> Swap
                  </button>
                  <button type="button" className="remove" onClick={() => removeFood(index)}>
                    <CloseIcon /> Remove
                  </button>
                </div>
              </article>
            ))}
            <button className="add-food-button" type="button" onClick={() => setAddSearchOpen(true)}>
              <span aria-hidden="true">+</span> Add food
            </button>
          </div>

          <div className="confirm-card">
            <span className="confirm-label">Meal slot</span>
            <div className="meal-slot-group" role="group" aria-label="Meal slot">
              {mealSlots.map((slot) => (
                <button
                  type="button"
                  key={slot}
                  aria-pressed={mealSlot === slot}
                  className={mealSlot === slot ? "selected" : ""}
                  onClick={() => setMealSlot(slot)}
                >
                  {slot.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase())}
                </button>
              ))}
            </div>
            <label className="price-field">
              <span>Price (optional)</span>
              <span className="price-input">
                <span>₱</span>
                <input type="number" min="0" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} aria-label="Price in pesos" placeholder="0" />
              </span>
            </label>
            <button className="save" type="button" onClick={confirmMeal} disabled={saving || !foods.length}>
              {saving ? "Saving..." : "Save meal"}
            </button>
          </div>
            </>
          )}
        </section>
      )}

      {addSearchOpen && (
        <section
          ref={addPanelRef}
          className="add-food-panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-food-title"
        >
          <div className="add-food-heading">
            <h2 id="add-food-title">Search food</h2>
            <button
              ref={addCloseRef}
              type="button"
              onClick={() => {
                setAddSearchOpen(false);
                setReplaceIndex(null);
              }}
            >
              <CloseIcon />
              <span className="sr-only">Close search</span>
            </button>
          </div>
          <div className="add-food-search">
            <input
              value={addQuery}
              onChange={(event) => setAddQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  runAddSearch();
                }
              }}
              placeholder="Search foods"
              aria-label="Search foods"
            />
            <button type="button" onClick={runAddSearch}>{searching ? "Searching..." : "Search"}</button>
          </div>
          <div className="add-food-results">
            {addResults.map((result, index) => (
              <button
                type="button"
                className={addCandidate?.name === result.name ? "selected" : ""}
                key={`${result.name}-${index}`}
                onClick={() => {
                  setAddCandidate(result);
                  setAddGrams("100");
                }}
              >
                <strong>{result.name}</strong>
                <span>{format(result.calories)} cal per 100g</span>
              </button>
            ))}
            {addSearchAttempted && !searching && addResults.length === 0 && (
              <p className="search-empty" role="status">No matching foods. Try a shorter name or another spelling.</p>
            )}
          </div>
          {addCandidate && (
          <div className="add-food-selected">
            <div className="add-food-selected-heading">
              <strong>{addCandidate.name}</strong>
              <span>{format(addCandidate.calories)} cal per 100g</span>
            </div>
            <dl className="add-food-selected-macros">
              <div><dt>Protein</dt><dd>{format(addCandidate.protein)}g</dd></div>
              <div><dt>Carbs</dt><dd>{format(addCandidate.carbs)}g</dd></div>
              <div><dt>Fats</dt><dd>{format(addCandidate.fats)}g</dd></div>
            </dl>
            <div className="add-food-grams">
              <label>
                Grams
                <input type="number" min="1" value={addGrams} onChange={(event) => setAddGrams(event.target.value)} />
              </label>
              <button type="button" onClick={addFood} disabled={loading}>
                {replaceIndex === null ? "Add to meal" : "Replace food"}
              </button>
            </div>
          </div>
          )}
        </section>
      )}

      {error && <div className="error" role="alert">{error}</div>}
      {status && <div className="status" role="status">{status}</div>}
      {removedFood && (
        <div className="undo-remove" role="status">
          <span>{removedFood.food.name} removed</span>
          <button type="button" onClick={undoRemove}>Undo</button>
        </div>
      )}
      <form className="bottom-input-bar" onSubmit={send}>
        {photo && photoUrl && (
          <div className="composer-photo">
            <Image src={photoUrl} alt={`Selected meal photo: ${photoName}`} width={56} height={56} unoptimized />
            <button type="button" onClick={removeSelectedPhoto} aria-label="Remove selected photo">
              <CloseIcon />
            </button>
          </div>
        )}
        <div className="composer-controls">
          <label className="sr-only" htmlFor="chat-meal-input">Describe your meal</label>
          <input
            id="chat-meal-input"
            name="meal-message"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="e.g. 1 cup sinangag, chicken adobo..."
            aria-label="Meal text"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="send"
          />
          <button type="submit" aria-label="Send meal message" disabled={loading || (!text.trim() && !photo && !foods.length)}>
            <ArrowUpIcon />
          </button>
        </div>
      </form>
      <input ref={fileInput} className="hidden-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} />
    </main>
  );
}
