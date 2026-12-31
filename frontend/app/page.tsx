"use client";

import Image from "next/image";
import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from "react";
import FoodsView from "./FoodsView";
import { PlanView, SavedPlanView, usePlan } from "./PlanView";
import ProgressView from "./ProgressView";
import SettingsView from "./SettingsView";
import {
  CloseIcon, GoalsNotice, SettingsData, SwapIcon, Totals, errorText, format, formatCalories, gramsError, mealSlots, number, parseAmount, priceError, slotName,
} from "./shared";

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

function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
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

const pageTitles = {
  settings: "Settings",
  progress: "Progress",
  plan: "Meal plan",
  "saved-plan": "Saved plan",
  foods: "My foods",
};

type View = "home" | "chat" | keyof typeof pageTitles;

type ChatMessage = {
  id: string;
  text: string;
  photoUrl?: string;
  photoName?: string;
};

type MealPayload = ChatMessage & {
  photo: File | null;
};

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const PASSCODE_KEY = "leanplate-passcode";
let passcode = "";

function getPasscode() {
  try {
    passcode ||= window.localStorage.getItem(PASSCODE_KEY) ?? "";
  } catch {
    // Storage is blocked: the passcode stays in memory until reload.
  }
  return passcode;
}

function storePasscode(value: string) {
  passcode = value;
  try {
    window.localStorage.setItem(PASSCODE_KEY, value);
  } catch {
    // Storage is blocked: the passcode stays in memory until reload.
  }
}

async function readResponse(response: Response | null, fallback: string) {
  const data = await response?.json().catch(() => null);
  if (response?.ok && data) return data;
  // A 422 has a list as detail. The server got the request and refused it.
  if (Array.isArray(data?.detail)) throw new Error("The server did not accept these values. Check them and try again");
  throw new Error((typeof data?.detail === "string" && data.detail) || fallback);
}

function viewFromUrl(): View {
  const view = new URLSearchParams(window.location.search).get("view");
  return view && (view === "chat" || view in pageTitles) ? view as View : "home";
}

function planIdFromUrl() {
  return Number(new URLSearchParams(window.location.search).get("plan")) || 0;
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
  const [view, setView] = useState<View>("home");
  const [planId, setPlanId] = useState(0);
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
  const [settingsData, setSettingsData] = useState<SettingsData | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsError, setSettingsError] = useState("");
  const [weighing, setWeighing] = useState(false);
  const [progressVersion, setProgressVersion] = useState(0);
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
  const [mealSlot, setMealSlot] = useState<string | null>(null);
  const [price, setPrice] = useState("");
  const [saving, setSaving] = useState(false);
  const [passcodeDraft, setPasscodeDraft] = useState("");
  const [passcodeError, setPasscodeError] = useState("");
  const passcodeDialogRef = useRef<HTMLDialogElement>(null);
  const searchIdRef = useRef(0);
  const saveLock = useRef(false);
  // The last try to save. The same content again gets the same time, so the server knows it is a retry.
  const lastTry = useRef({ content: "", eatenAt: "" });
  const fileInput = useRef<HTMLInputElement>(null);
  const photoDialogRef = useRef<HTMLDialogElement>(null);
  const photoUrlRef = useRef("");
  const messagePhotoUrlsRef = useRef<string[]>([]);
  const messageIdRef = useRef(0);
  const settingsIdRef = useRef(0);
  const viewTitleRef = useRef<HTMLHeadingElement>(null);
  const addPanelRef = useRef<HTMLElement>(null);
  const addCloseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const syncViewFromHistory = () => {
      setView(viewFromUrl());
      setPlanId(planIdFromUrl());
      setEditIndex(null);
    };
    // Read the URL after hydration, so the first render matches the server.
    const timer = window.setTimeout(syncViewFromHistory, 0);
    window.addEventListener("popstate", syncViewFromHistory);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("popstate", syncViewFromHistory);
    };
  }, []);

  useEffect(() => {
    if (!viewTitleRef.current) return;
    window.scrollTo(0, 0);
    viewTitleRef.current.focus();
  }, [view]);

  // A body makes it a POST, unless a method is given. FormData is sent as is, anything else as JSON.
  const api = useCallback(async (path: string, fallback: string, body?: object, method = body ? "POST" : "GET") => {
    const headers: Record<string, string> = { "X-Passcode": getPasscode() };
    const isForm = body instanceof FormData;
    if (body && !isForm) headers["Content-Type"] = "application/json";
    const response = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: isForm ? body : body && JSON.stringify(body),
    }).catch(() => null);
    const dialog = passcodeDialogRef.current;
    if (headers["X-Passcode"] !== getPasscode()) {
      // A newer passcode was entered while this request ran, so its answer says nothing about it.
    } else if (response?.status === 401) {
      setPasscodeError(headers["X-Passcode"] ? "Wrong passcode. Try again." : "");
      if (!dialog?.open) dialog?.showModal();
    } else if (response?.status === 429) {
      // Too many wrong passcodes: an open dialog stays open and says so.
      return readResponse(response, fallback).catch((cause: unknown) => {
        setPasscodeError(errorText(cause, fallback));
        throw cause;
      });
    } else if (response) {
      dialog?.close();
    } else {
      setPasscodeError("Could not reach the server. Try again.");
    }
    return readResponse(response, fallback);
  }, []);

  const loadToday = useCallback(async () => {
    setTotalsLoading(true);
    setTotalsError("");
    try {
      setTotals(await api("/today", "Could not load today's totals"));
    } catch (cause: unknown) {
      setTotalsError(cause instanceof Error ? cause.message : "Could not load today's totals");
    } finally {
      setTotalsLoading(false);
    }
  }, [api]);

  const loadSettings = useCallback(async () => {
    const id = ++settingsIdRef.current;
    setSettingsLoading(true);
    setSettingsError("");
    try {
      const data = await api("/settings", "Could not load your settings");
      if (id === settingsIdRef.current) setSettingsData(data);
    } catch (cause: unknown) {
      if (id === settingsIdRef.current) setSettingsError(cause instanceof Error ? cause.message : "Could not load your settings");
    } finally {
      if (id === settingsIdRef.current) setSettingsLoading(false);
    }
  }, [api]);

  // Lives here, not in Progress, because it can finish after the user opens Settings.
  const logWeight = async (weight_kg: number) => {
    setWeighing(true);
    try {
      await api("/weights", "Could not save your weight", { weight_kg });
      void loadSettings();
    } finally {
      setWeighing(false);
    }
  };

  const settingsSaved = (data: SettingsData) => {
    settingsIdRef.current += 1; // Ignore an older load that is still running.
    setSettingsData(data);
    setSettingsError("");
    setSettingsLoading(false);
  };

  const submitPasscode = (event: FormEvent) => {
    event.preventDefault();
    const value = passcodeDraft.trim();
    // Browsers refuse to send other characters in a header.
    if (!/^[\x20-\x7e]+$/.test(value)) {
      setPasscodeError("Wrong passcode. Try again.");
      return;
    }
    storePasscode(value);
    setPasscodeDraft("");
    setPasscodeError("");
    setError("");
    setProgressVersion((current) => current + 1);
    void loadToday();
    void loadSettings();
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadToday();
      void loadSettings();
    }, 0);
    const refreshSettings = () => {
      if (viewFromUrl() === "settings") void loadSettings();
    };
    window.addEventListener("popstate", refreshSettings);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("popstate", refreshSettings);
    };
  }, [loadToday, loadSettings]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const now = new Date();
      setTodayLabel(new Intl.DateTimeFormat("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        timeZone: "Asia/Manila",
      }).format(now));
      // en-CA writes dates as YYYY-MM-DD.
      setTodayDateTime(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(now));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!addSearchOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = addPanelRef.current;
    addCloseRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (passcodeDialogRef.current?.open) return;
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

  const openView = (next: View, id = 0) => {
    if (view !== next) {
      const url = new URL(window.location.href);
      url.searchParams.set("view", next);
      if (id) url.searchParams.set("plan", String(id));
      else url.searchParams.delete("plan");
      window.history.pushState({ leanPlateView: next }, "", url);
      if (next === "settings") void loadSettings();
    }
    setView(next);
    setPlanId(id);
  };

  // Lives here, so the plan and a running request survive leaving the page.
  const plan = usePlan({
    api,
    onStatus: setStatus,
    onSaved: (id) => {
      if (viewFromUrl() === "plan") openView("saved-plan", id);
    },
  });

  const goBack = () => {
    // Only entries we pushed have this mark. A view opened by its link has nothing behind it.
    if (window.history.state?.leanPlateView) {
      window.history.back();
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete("view");
    url.searchParams.delete("plan");
    window.history.replaceState(null, "", url);
    setView("home");
    setEditIndex(null);
  };

  // The click must stay in the same tap, or browsers block the picker.
  const openPhoto = (camera: boolean) => {
    photoDialogRef.current?.close();
    if (camera) fileInput.current?.setAttribute("capture", "environment");
    else fileInput.current?.removeAttribute("capture");
    fileInput.current?.click();
  };

  // Computers ignore capture, so they go straight to the file picker.
  const uploadPhoto = () => {
    if (window.matchMedia("(pointer: coarse)").matches) photoDialogRef.current?.showModal();
    else openPhoto(false);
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

  const busy = loading || saving;
  const gramsDirty = editIndex !== null && editIndex < foods.length && Number(gramsDraft) !== foods[editIndex].grams;

  // Clears what belongs to one meal, so the next meal starts clean.
  const resetMeal = () => {
    lastTry.current = { content: "", eatenAt: "" };
    setConfirmPhoto(null);
    setResultPhotoUrl("");
    setResultPhotoName("");
    setPrice("");
    setMealSlot(null);
    setEditIndex(null);
    setRemovedFood(null);
  };

  const analyzeMeal = async (payload: MealPayload) => {
    setLoading(true);
    setAnalyzing(true);
    setError("");
    setAnalysisError("");
    const form = new FormData();
    if (payload.text) form.append("text", payload.text);
    if (payload.photo) form.append("photo", payload.photo);
    form.append("current_foods", JSON.stringify(foods));
    try {
      const data = await api("/meals/analyze", "Could not analyze this meal", form);
      if (!data.foods?.length) {
        setAnalysisError("No food found. Try a clearer photo or add more detail.");
        return;
      }
      setFoods((data.foods as Food[]).map(normalizeFood));
      setEditIndex(null);
      setRemovedFood(null);
      if (!foods.length) resetMeal();
      if (payload.photo) {
        setConfirmPhoto(payload.photo);
        setResultPhotoUrl(payload.photoUrl ?? "");
        setResultPhotoName(payload.photoName ?? "");
      }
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
    if ((!text.trim() && !photo && !foods.length) || busy || gramsDirty) return;
    const sentPhotoUrl = photo ? URL.createObjectURL(photo) : "";
    if (sentPhotoUrl) messagePhotoUrlsRef.current.push(sentPhotoUrl);
    const payload: MealPayload = {
      id: String(++messageIdRef.current),
      text: text.trim(),
      photo,
      photoUrl: sentPhotoUrl || undefined,
      photoName: photoName || undefined,
    };
    if (!payload.text && !payload.photo && foods.length) {
      openView("chat");
      setMessages((current) => [...current, {
        id: payload.id,
        text: foods.map((food) => food.name).join(", "),
      }]);
      setRetryPayload(null);
      setAnalysisError("");
      setError("");
      setText("");
      return;
    }
    openView("chat");
    setMessages((current) => [...current, {
      id: payload.id,
      text: payload.text,
      photoUrl: payload.photoUrl,
      photoName: payload.photoName,
    }]);
    setRetryPayload(payload);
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
    if (gramsDirty) return;
    setEditIndex(index);
    setGramsDraft(String(foods[index].grams));
  };

  const saveGrams = async (index: number) => {
    if (busy || editIndex !== index) return;
    const target = foods[index];
    const grams = Number(gramsDraft);
    const invalid = gramsError(grams);
    if (invalid) {
      setError(invalid);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await api("/foods/scale", "Could not update grams", { food: target, grams });
      setFoods((current) => current.map((food) => (food === target ? normalizeFood(data as Food) : food)));
      setEditIndex(null);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Could not update grams");
    } finally {
      setLoading(false);
    }
  };

  const openSearch = (index: number | null) => {
    searchIdRef.current += 1;
    setSearching(false);
    setReplaceIndex(index);
    setAddQuery("");
    setAddResults([]);
    setAddCandidate(null);
    setAddGrams(index === null ? "100" : String(foods[index].grams));
    setAddSearchAttempted(false);
    setAddSearchOpen(true);
  };

  const runAddSearch = async () => {
    if (!addQuery.trim()) return;
    const searchId = ++searchIdRef.current;
    setSearching(true);
    setAddSearchAttempted(false);
    setError("");
    try {
      const data = await api(`/foods/search?query=${encodeURIComponent(addQuery.trim())}`, "Could not search foods");
      if (searchId !== searchIdRef.current) return;
      setAddResults((data.foods as Food[]).map(normalizeFood));
      setAddCandidate(null);
      setAddSearchAttempted(true);
    } catch (cause: unknown) {
      if (searchId !== searchIdRef.current) return;
      setError(cause instanceof Error ? cause.message : "Could not search foods");
    } finally {
      if (searchId === searchIdRef.current) setSearching(false);
    }
  };

  const addFood = async () => {
    if (!addCandidate) return;
    const grams = Number(addGrams);
    const invalid = gramsError(grams);
    if (invalid) {
      setError(invalid);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await api("/foods/scale", "Could not add food", { food: addCandidate, grams });
      if (replaceIndex === null) {
        if (!foods.length) resetMeal();
        setFoods((current) => [...current, normalizeFood(data as Food)]);
      } else {
        const target = foods[replaceIndex];
        setFoods((current) => current.map((food) => (food === target ? normalizeFood(data as Food) : food)));
        setEditIndex(null);
      }
      openView("chat");
      setAddSearchOpen(false);
      setReplaceIndex(null);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Could not add food");
    } finally {
      setLoading(false);
    }
  };

  const removeFood = (index: number) => {
    setEditIndex(null);
    setRemovedFood({ food: foods[index], index });
    setFoods((current) => current.filter((_, i) => i !== index));
  };

  const undoRemove = () => {
    if (!removedFood) return;
    setEditIndex(null);
    setFoods((current) => {
      const restored = [...current];
      restored.splice(Math.min(removedFood.index, restored.length), 0, removedFood.food);
      return restored;
    });
    setRemovedFood(null);
  };

  const confirmMeal = async () => {
    if (!foods.length || loading || gramsDirty || saveLock.current) return;
    const mealPrice = price.trim() ? parseAmount(price) : null;
    const invalid = mealPrice !== null && priceError(price, "Price");
    if (invalid) {
      setError(invalid);
      return;
    }
    saveLock.current = true;
    const photoFile = confirmPhoto && [confirmPhoto.name, confirmPhoto.size, confirmPhoto.lastModified];
    const content = JSON.stringify([foods, mealSlot, mealPrice, photoFile]);
    if (lastTry.current.content !== content) lastTry.current = { content, eatenAt: new Date().toISOString() };
    setSaving(true);
    setError("");
    try {
      let photoPath: string | null = null;
      if (confirmPhoto) {
        const photoForm = new FormData();
        photoForm.append("photo", confirmPhoto);
        const photoData = await api("/photos", "Could not upload photo", photoForm);
        photoPath = photoData.photo_path;
      }
      await api("/meals", "No reply, so the meal may be saved already. Save again before you change anything", {
        name: foods.map((food) => food.name).join(", "),
        meal_slot: mealSlot,
        eaten_at: lastTry.current.eatenAt,
        photo_path: photoPath,
        price: mealPrice,
        items: foods,
      });
      setProgressVersion((current) => current + 1);
      await loadToday();
      setStatus("Meal saved.");
      setFoods([]);
      resetMeal();
      setMessages([]);
      setRetryPayload(null);
      setAnalysisError("");
      messagePhotoUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      messagePhotoUrlsRef.current = [];
      // The user may have moved to another view while this saved.
      if (viewFromUrl() === "chat") goBack();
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
  const mealView = view === "home" || view === "chat";
  const goals = settingsError ? null : settingsData?.daily;
  const caloriePercent = goals ? (number(totals.calories) / goals.calories) * 100 : 0;
  return (
    <main className={`app-shell${mealView ? "" : " app-shell--page"}`}>
      {view === "home" ? (
        <header className="totals">
          <div className="totals-heading">
            <div>
              <span className="totals-brand">LeanPlate</span>
              <time className="totals-date" dateTime={todayDateTime}>{todayLabel}</time>
            </div>
            <nav aria-label="More pages">
              <button type="button" onClick={() => openView("progress")}>Progress</button>
              <button type="button" onClick={() => openView("settings")}>Settings</button>
            </nav>
          </div>
          <section aria-label="Today's nutrition summary" className="totals-summary">
            <article className="calorie-summary" aria-busy={totalsLoading}>
              <div className="calorie-summary-heading">
                <span>TODAY&apos;S CALORIES</span>
                <strong>{totalsLoading ? "Loading" : totalsError ? "Unavailable" : goals ? `${Math.round(caloriePercent)}% of goal` : ""}</strong>
              </div>
              <div className="calorie-summary-values">
                <strong>{totalsLoading ? "—" : totalsError ? "—" : formatCalories(totals.calories)}</strong>
                <small>{goals ? `/ ${formatCalories(goals.calories)} kcal` : "kcal"}</small>
              </div>
              {goals && (
                <div className="calorie-goal-track" role="progressbar" aria-label="Calories toward daily goal" aria-valuemin={0} aria-valuemax={goals.calories} aria-valuenow={Math.min(number(totals.calories), goals.calories)}>
                  <div style={{ width: totalsLoading || totalsError ? "0%" : `${Math.min(100, caloriePercent)}%` }} />
                </div>
              )}
              {totalsError && (
                <div className="totals-error" role="alert">
                  <span>{totalsError}</span>
                  <button type="button" onClick={() => void loadToday()}>Try again</button>
                </div>
              )}
              <GoalsNotice data={settingsData} error={settingsError} loading={settingsLoading} onRetry={() => void loadSettings()} onOpenSettings={() => openView("settings")} />
            </article>
            <div className="macro-summary">
              <article>
                <span>Protein</span>
                <strong>{totalsLoading || totalsError ? "—" : format(totals.protein)}<small>{totalsLoading || totalsError ? "" : "g"}</small></strong>
                {goals && <span>/ {format(goals.protein)}g</span>}
              </article>
              <article>
                <span>Carbs</span>
                <strong>{totalsLoading || totalsError ? "—" : format(totals.carbs)}<small>{totalsLoading || totalsError ? "" : "g"}</small></strong>
                {goals && <span>/ {format(goals.carbs)}g</span>}
              </article>
              <article>
                <span>Fats</span>
                <strong>{totalsLoading || totalsError ? "—" : format(totals.fats)}<small>{totalsLoading || totalsError ? "" : "g"}</small></strong>
                {goals && <span>/ {format(goals.fats)}g</span>}
              </article>
            </div>
          </section>
          <button className="plan-link" type="button" onClick={() => openView("plan")}>
            <CalendarIcon />
            <strong>Meal plan</strong>
            <span>{plan.working === "make" || plan.working === "remake" ? "Making your plan..." : plan.draft ? "Not saved yet" : "Plan your week"}</span>
          </button>
        </header>
      ) : (
        <header className="chat-header">
          <button type="button" onClick={goBack} aria-label="Back">
            <BackIcon />
          </button>
          {view === "chat" ? <span>Meal chat</span> : <h1 ref={viewTitleRef} tabIndex={-1}>{pageTitles[view]}</h1>}
        </header>
      )}

      {view === "settings" && (
        <SettingsView api={api} data={settingsData} loading={settingsLoading} weighing={weighing} error={settingsError} onRetry={() => void loadSettings()} onSaved={settingsSaved} />
      )}
      {view === "progress" && (
        <ProgressView
          api={api}
          reloadKey={progressVersion}
          data={settingsData}
          loading={settingsLoading}
          error={settingsError}
          onLogWeight={logWeight}
          onReloadSettings={() => void loadSettings()}
          onOpenSettings={() => openView("settings")}
        />
      )}
      {view === "plan" && (
        <PlanView
          api={api}
          plan={plan}
          reloadKey={progressVersion}
          data={settingsData}
          loading={settingsLoading}
          error={settingsError}
          onReloadSettings={() => void loadSettings()}
          onOpenSettings={() => openView("settings")}
          onOpenFoods={() => openView("foods")}
          onOpenPlan={(id) => openView("saved-plan", id)}
        />
      )}
      {view === "saved-plan" && (
        <SavedPlanView
          key={planId}
          api={api}
          id={planId}
          reloadKey={progressVersion}
          onDeleted={() => {
            setStatus("Plan deleted.");
            if (viewFromUrl() === "saved-plan") goBack();
          }}
        />
      )}
      {view === "foods" && <FoodsView api={api} reloadKey={progressVersion} onStatus={setStatus} />}
      {view === "home" && (
        <section className="welcome">
          <div className="welcome-copy">
            <h1>Start a chat</h1>
            <p>Snap your plate or type what you ate to break down calories and macros.</p>
          </div>
          <div className="empty-actions">
            <button className="empty-action" type="button" onClick={uploadPhoto}>
              <CameraIcon />
              <span>Upload meal photo</span>
            </button>
            <button className="empty-action" type="button" onClick={() => openSearch(null)} disabled={busy}>
              <SearchIcon />
              <span>Search food</span>
            </button>
          </div>
          <p className="empty-input-help">or type it below</p>
        </section>
      )}
      {view === "chat" && (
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
              <button type="button" onClick={() => void analyzeMeal(retryPayload)} disabled={busy || gramsDirty}>
                Try again
              </button>
            </div>
          )}

          {foods.length > 0 && !analyzing && (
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
                      onChange={(event) => {
                        setEditIndex(index);
                        setGramsDraft(event.target.value);
                      }}
                      readOnly={busy || (gramsDirty && editIndex !== index)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") saveGrams(index);
                      }}
                      aria-label={`${food.name} grams`}
                    />
                    <span>g</span>
                  </label>
                  {editIndex === index && (
                    <button type="button" className="change-grams" onClick={() => saveGrams(index)} disabled={busy}>Change grams</button>
                  )}
                  <button type="button" className="swap" onClick={() => openSearch(index)} disabled={busy}>
                    <SwapIcon /> Swap
                  </button>
                  <button type="button" className="remove" onClick={() => removeFood(index)} disabled={busy}>
                    <CloseIcon /> Remove
                  </button>
                </div>
              </article>
            ))}
            <button className="add-food-button" type="button" onClick={() => openSearch(null)} disabled={busy}>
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
                  onClick={() => setMealSlot(mealSlot === slot ? null : slot)}
                >
                  {slotName(slot)}
                </button>
              ))}
            </div>
            <label className="price-field">
              <span>Price (optional)</span>
              <span className="price-input">
                <span>₱</span>
                <input type="text" inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} aria-label="Price in pesos" placeholder="0" />
              </span>
            </label>
            <button className="save" type="button" onClick={confirmMeal} disabled={busy || gramsDirty}>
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
                onClick={() => setAddCandidate(result)}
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

      {mealView && error && <div className="error" role="alert">{error}</div>}
      {status && <div className="status" role="status">{status}</div>}
      {mealView && removedFood && !analyzing && (
        <div className="undo-remove" role="status">
          <span>{removedFood.food.name} removed</span>
          <button type="button" onClick={undoRemove} disabled={busy}>Undo</button>
        </div>
      )}
      {mealView && (
        <form className="bottom-input-bar" onSubmit={send}>
          {photo && photoUrl && (
            <div className="composer-photo">
              <Image src={photoUrl} alt={`Selected meal photo: ${photoName}`} width={56} height={56} unoptimized />
              <button type="button" onClick={removeSelectedPhoto} aria-label="Remove selected photo">
                <CloseIcon />
              </button>
            </div>
          )}
          {gramsDirty && <p className="grams-hint" role="status">Tap Change grams first</p>}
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
            <button type="submit" aria-label="Send meal message" disabled={busy || gramsDirty || (!text.trim() && !photo && !foods.length)}>
              <ArrowUpIcon />
            </button>
          </div>
        </form>
      )}
      <input ref={fileInput} className="hidden-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} />
      <dialog
        ref={photoDialogRef}
        className="passcode-dialog"
        aria-labelledby="photo-title"
        onClick={(event) => {
          // The form fills the dialog, so only a backdrop tap targets the dialog itself.
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <form method="dialog">
          <h2 id="photo-title">Add meal photo</h2>
          <button type="button" onClick={() => openPhoto(true)}><CameraIcon />Take photo</button>
          <button className="secondary" type="button" onClick={() => openPhoto(false)}><ImageIcon />Choose photo</button>
          <button className="secondary" type="submit">Cancel</button>
        </form>
      </dialog>
      <dialog ref={passcodeDialogRef} className="passcode-dialog" aria-labelledby="passcode-title">
        <form onSubmit={submitPasscode}>
          <h2 id="passcode-title">Enter passcode</h2>
          <label htmlFor="passcode-input">Passcode</label>
          <input
            id="passcode-input"
            type="password"
            value={passcodeDraft}
            onChange={(event) => setPasscodeDraft(event.target.value)}
            autoComplete="current-password"
            aria-invalid={Boolean(passcodeError)}
            aria-describedby="passcode-error"
            required
          />
          <p id="passcode-error" role="alert">{passcodeError}</p>
          <button type="submit" disabled={totalsLoading}>{totalsLoading ? "Checking..." : "Continue"}</button>
        </form>
      </dialog>
    </main>
  );
}
