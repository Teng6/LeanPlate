"use client";

import Image from "next/image";
import Link from "next/link";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { authReady, cleanAddress, linkAdvice, linkResult, supabase } from "./auth";
import CoachView, { useCoach } from "./CoachView";
import Composer from "./Composer";
import FoodsView, { useThumbs } from "./FoodsView";
import MealsView, { SavedMeal, mealDay, mealTitle } from "./MealsView";
import LoginView, { AccountSection, LoginPage, NewPasswordView } from "./LoginView";
import { PlanView, SavedPlanView, SavedPlansView, usePlan } from "./PlanView";
import ProgressView from "./ProgressView";
import SettingsView, { Form as SettingsForm } from "./SettingsView";
import {
  BackButton, CalendarIcon, ConfirmDialog, CameraIcon, CloseIcon, FoodResult, GoalsNotice, Macros, SearchBox, SearchIcon, SettingsData, SwapIcon, Totals, errorText, format, formatCalories, gramsError, mealSlots, newId, number, parseAmount, priceError, slotName,
} from "./shared";

function SparkIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m10 5 2 5 5 2-5 2-2 5-2-5-5-2 5-2ZM19 3v4M17 5h4" />
    </svg>
  );
}

function HomeIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 10.5 12 4l8 6.5V20h-5.5v-6h-5v6H4Z" />
    </svg>
  );
}

function ChartIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 20v-7M12 20V4M19 20v-4" strokeWidth="4" strokeLinecap="butt" />
    </svg>
  );
}

function FoodsIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 3v18M5 3v5a3 3 0 0 0 6 0V3M17 21V3c-2 1-3 3.5-3 6v4h3" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="6.5" />
      <circle cx="12" cy="12" r="2" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4" strokeWidth="3.5" strokeLinecap="butt" />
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

// The tab each view belongs to.
const viewTabs = {
  home: "home",
  chat: "home",
  coach: "home",
  meals: "home",
  progress: "progress",
  plan: "plan",
  "saved-plans": "plan",
  "saved-plan": "plan",
  foods: "foods",
  settings: "settings",
} as const;

type View = keyof typeof viewTabs;

const tabs = [
  { view: "home", label: "Home", Icon: HomeIcon },
  { view: "progress", label: "Progress", Icon: ChartIcon },
  { view: "plan", label: "Plan", Icon: CalendarIcon },
  { view: "foods", label: "Foods", Icon: FoodsIcon },
  { view: "settings", label: "Settings", Icon: SettingsIcon },
] as const;

type ChatMessage = {
  id: string;
  text: string;
  photoUrl?: string;
  photoName?: string;
};

// A saved meal or a plan's meal, to open in the meal screen. saved is set only when that meal is edited.
type MealDraft = { foods: Food[]; slot: string | null; price: number | null; saved?: SavedMeal };

type MealPayload = ChatMessage & {
  photo: File | null;
};

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

async function readResponse(response: Response | null, fallback: string) {
  const data = await response?.json().catch(() => null);
  if (response?.ok && data) return data;
  const cause = response?.status; // The coach needs it to know a daily limit (429).
  // A 422 has a list as detail. The server got the request and refused it.
  if (Array.isArray(data?.detail)) throw new Error("The server did not accept these values. Check them and try again", { cause });
  throw new Error((typeof data?.detail === "string" && data.detail) || fallback, { cause });
}

function viewFromUrl(): View {
  const view = new URLSearchParams(window.location.search).get("view");
  return view && Object.hasOwn(viewTabs, view) ? view as View : "home";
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

// Scrolls by the message's own height, so what was above it stays in view.
const makeRoom = (node: HTMLElement | null) => {
  if (node) window.scrollBy(0, node.offsetHeight + 8);
};

// Runs once, when the element appears.
const focusNode = (node: HTMLElement | null) => node?.focus();

// Runs once per error. In the middle of the screen, the fixed composer hides neither the error nor the button below it.
const showError = (node: HTMLElement | null) => node?.scrollIntoView({ block: "center" });

// Four digits and a decimal are too wide for a tile at the normal size.
const macroSize = (grams: number) => (Number(format(grams)) >= 1000 ? "macro-large" : undefined);

function MealError({ text }: { text: string }) {
  return text && <p className="field-error" role="alert" ref={showError}>{text}</p>;
}

type User = { id: string; email: string };

export default function Page() {
  const [user, setUser] = useState<User | null>(); // undefined until the saved login is read
  const [offline, setOffline] = useState(false); // there is a saved login, but the login server cannot be reached
  const [linkRead, setLinkRead] = useState(false);
  const [linkError, setLinkError] = useState("");
  const [recoveringId, setRecoveringId] = useState("");
  const clearLinkError = useCallback(() => setLinkError(""), []);

  useEffect(() => {
    try {
      window.localStorage.removeItem("leanplate-passcode"); // from before there were accounts
    } catch {
      // Storage is blocked, so nothing was saved.
    }
  }, []);

  useEffect(() => {
    if (linkRead) return; // This runs again after a visit to /privacy.
    window.setTimeout(cleanAddress, 0);
    void linkResult.then((result) => {
      setRecoveringId(result.recoveringId);
      setLinkError(result.error);
      setLinkRead(true);
    });
  }, [linkRead]);

  useEffect(() => {
    if (!supabase) return;
    const { auth } = supabase;
    const { data } = auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION" && !session) {
        // No login, or one that could not be renewed. Only the error tells which.
        void auth.getSession().then(({ data, error }) => {
          if (isAuthRetryableFetchError(error)) setOffline(true); // Keeps the user who is in the app.
          else if (!data.session) setUser(null);
        });
        return;
      }
      setUser(session && { id: session.user.id, email: session.user.email ?? "" });
      if (event === "SIGNED_OUT") {
        setRecoveringId("");
        // The next user starts at Home, not on this user's page.
        window.history.replaceState(null, "", window.location.pathname);
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (!authReady) {
    return (
      <LoginPage title="Login is not set up">
        <p role="alert">Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to the frontend settings, then start or deploy it again.</p>
      </LoginPage>
    );
  }
  if (linkRead && user === undefined && offline) {
    return (
      <LoginPage title="No connection">
        <p role="alert">Could not reach the login server. You are still logged in. Check your internet and try again.</p>
        <button className="save" type="button" onClick={() => window.location.reload()}>Try again</button>
      </LoginPage>
    );
  }
  if (!linkRead || user === undefined) return <main className="app-shell app-shell--text"><p className="view-note" role="status">Loading...</p></main>;
  if (!user) return <LoginView firstError={linkError} clearFirstError={clearLinkError} />;
  if (linkError) {
    return (
      <LoginPage title="The link did not work">
        <p role="alert">{linkError.replace(linkAdvice, "")}</p>
        <p>You are still logged in as {user.email}.</p>
        <button className="save" type="button" onClick={clearLinkError}>Continue</button>
      </LoginPage>
    );
  }
  if (user.id === recoveringId) return <NewPasswordView userId={user.id} email={user.email} onDone={() => setRecoveringId("")} />;
  // The key starts everything fresh for another user, so the last user's data is gone.
  return <Home key={user.id} userId={user.id} email={user.email} />;
}

function Home({ userId, email }: { userId: string; email: string }) {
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
  const [error, setError] = useState(""); // Why the meal could not be saved.
  const [priceInvalid, setPriceInvalid] = useState("");
  const [rowError, setRowError] = useState("");
  const [searchError, setSearchError] = useState("");
  const [status, setStatus] = useState("");
  const [totals, setTotals] = useState<Totals>({ calories: 0, protein: 0, carbs: 0, fats: 0 });
  const [totalsLoading, setTotalsLoading] = useState(true);
  const [totalsError, setTotalsError] = useState("");
  const [settingsData, setSettingsData] = useState<SettingsData | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsError, setSettingsError] = useState("");
  // Lives here, so what was typed in Settings survives leaving the page.
  const [settingsEdits, setSettingsEdits] = useState<Partial<SettingsForm>>({});
  const [settingsSave, setSettingsSave] = useState({ saving: false, error: "" });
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
  const [editing, setEditing] = useState<SavedMeal | null>(null); // The saved meal that the foods on screen will replace.
  const [replaceMeal, setReplaceMeal] = useState<{ run: () => void } | null>(null); // Waits for the answer to "replace your unsaved meal?"
  const searchIdRef = useRef(0);
  const saveLock = useRef(false);
  const mounted = useRef(false); // false after log out, when a late save must not move the next user's page
  // Made at a meal's first save try and kept until the next meal, so the server replaces an earlier try.
  // sent is what the last failed try sent. It is empty if nothing was sent.
  // photo is the one that is uploaded already, so another try does not use up one more upload.
  const mealTry = useRef<{ id: string; eatenAt: string; sent: string; photo?: { file: File; path: string } } | null>(null);
  const sameMealDialogRef = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const photoDialogRef = useRef<HTMLDialogElement>(null);
  const photoUrlRef = useRef("");
  const messagePhotoUrlsRef = useRef<string[]>([]);
  const messageIdRef = useRef(0);
  const settingsIdRef = useRef(0);
  const addPanelRef = useRef<HTMLElement>(null);
  const addCloseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const syncViewFromHistory = () => {
      setView(viewFromUrl());
      setPlanId(planIdFromUrl());
      setEditIndex(null);
      setReplaceMeal(null);
    };
    // Read the URL after hydration, so the first render matches the server.
    const timer = window.setTimeout(syncViewFromHistory, 0);
    window.addEventListener("popstate", syncViewFromHistory);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("popstate", syncViewFromHistory);
    };
  }, []);

  // A body makes it a POST, unless a method is given. FormData is sent as is, anything else as JSON.
  const api = useCallback(async (path: string, fallback: string, body?: object, method = body ? "POST" : "GET") => {
    // Asked every time, because the library renews the token about every hour.
    const session = (await supabase!.auth.getSession()).data.session;
    // A request that started before another user logged in must not use their account.
    if (session?.user.id !== userId) throw new Error("Could not check your login. Try again, or log in again.");
    const headers: Record<string, string> = { Authorization: `Bearer ${session.access_token}` };
    const isForm = body instanceof FormData;
    if (body && !isForm) headers["Content-Type"] = "application/json";
    const response = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: isForm ? body : body && JSON.stringify(body),
    }).catch(() => null);
    return readResponse(response, fallback);
  }, [userId]);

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

  const settingsSaving = (saving: boolean) => {
    setStatus((current) => (current === settingsSave.error ? "" : current)); // The old error may still show as a message.
    setSettingsSave({ saving, error: "" });
  };

  const settingsSaveFailed = (message: string) => {
    setSettingsSave({ saving: false, error: message });
    if (viewFromUrl() !== "settings") setStatus(message);
  };

  const settingsSaved = (data: SettingsData) => {
    settingsIdRef.current += 1; // Ignore an older load that is still running.
    setSettingsData(data);
    setSettingsError("");
    setSettingsLoading(false);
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
      if (document.querySelector("dialog[open]")) return; // The question over this panel has its own keys.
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

  // Next.js keeps this page, hidden, when a link opens /privacy or /terms. An open dialog would block that page.
  // Photo URLs are kept, so the photos still show after coming back.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      document.querySelectorAll<HTMLDialogElement>("dialog[open]").forEach((dialog) => dialog.close());
    };
  }, []);

  const openView = (next: View, id = 0) => {
    if (view !== next) {
      const url = new URL(window.location.href);
      if (next === "home") url.searchParams.delete("view");
      else url.searchParams.set("view", next);
      if (id) url.searchParams.set("plan", String(id));
      else url.searchParams.delete("plan");
      window.history.pushState({ leanPlateView: next }, "", url);
      if (next === "settings") void loadSettings();
      if (next === "home") window.scrollTo(0, 0);
    }
    setView(next);
    setPlanId(id);
  };

  // Lives here, so the plan and a running request survive leaving the page.
  const plan = usePlan({
    api,
    onStatus: setStatus,
    onSaved: (id) => {
      if (mounted.current && viewFromUrl() === "plan") openView("saved-plan", id);
    },
  });

  const coach = useCoach(api, view === "coach");

  const thumbQueue = useThumbs(api, setStatus);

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
    mealTry.current = null;
    setError("");
    setPriceInvalid("");
    setConfirmPhoto(null);
    setResultPhotoUrl("");
    setResultPhotoName("");
    setPrice("");
    setMealSlot(null);
    setEditIndex(null);
    setRemovedFood(null);
    setEditing(null);
  };

  // Empties the meal screen.
  const clearMeal = () => {
    setFoods([]);
    resetMeal();
    setMessages([]);
    setRetryPayload(null);
    setAnalysisError("");
    messagePhotoUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    messagePhotoUrlsRef.current = [];
  };

  const reloadMeals = () => {
    setProgressVersion((current) => current + 1);
    void loadToday();
  };

  // Empties the meal screen without a save. True if an earlier try was sent, so it may be saved after all.
  const dropMeal = () => {
    const sent = Boolean(mealTry.current?.sent);
    clearMeal();
    if (sent) reloadMeals();
    return sent;
  };

  const mealBusy = () => {
    if (busy) setStatus("Your open meal is still being checked or saved. Try again in a moment.");
    return busy;
  };

  const putMeal = ({ foods, slot, price, saved }: MealDraft) => {
    dropMeal();
    setFoods(foods.map(({ name, grams, calories, protein, carbs, fats }) => normalizeFood({ name, grams, calories, protein, carbs, fats })));
    setMealSlot(slot);
    setPrice(price === null ? "" : String(price));
    setEditing(saved ?? null);
    openView("chat");
    window.scrollTo(0, 0);
    // The tapped button goes away, so give the focus to the title.
    window.setTimeout(() => document.getElementById("page-title")?.focus({ preventScroll: true }), 0);
  };

  const openMeal = (draft: MealDraft) => {
    if (mealBusy()) return;
    if (foods.length || editing || retryPayload) setReplaceMeal({ run: () => putMeal(draft) });
    else putMeal(draft);
  };

  const mealDeleted = (meal: SavedMeal) => {
    if (editing?.id === meal.id) clearMeal(); // Its changes have no meal to go to.
    setStatus("Meal deleted.");
    reloadMeals();
  };

  const analyzeMeal = async (payload: MealPayload, current = foods) => {
    setLoading(true);
    setAnalyzing(true);
    setError("");
    setAnalysisError("");
    const form = new FormData();
    if (payload.text) form.append("text", payload.text);
    if (payload.photo) form.append("photo", payload.photo);
    form.append("current_foods", JSON.stringify(current));
    try {
      const data = await api("/meals/analyze", "Could not analyze this meal", form);
      if (!data.foods?.length) {
        setAnalysisError("No food found. Try a clearer photo or add more detail.");
        return;
      }
      setFoods((data.foods as Food[]).map(normalizeFood));
      setEditIndex(null);
      setRemovedFood(null);
      if (!current.length && !editing) resetMeal();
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

  const canSend = Boolean(text.trim() || photo || foods.length) && !busy && !gramsDirty;

  // An edit is only changed on its own screen. From Home, a message is a new meal.
  const send = () => {
    if (view === "home" && editing && (text.trim() || photo)) {
      setReplaceMeal({
        run: () => {
          dropMeal();
          sendMeal([]);
        },
      });
    } else sendMeal(foods);
  };

  const sendMeal = (current: Food[]) => {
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
    void analyzeMeal(payload, current);
  };

  const openGrams = (index: number) => {
    if (gramsDirty) return;
    setEditIndex(index);
    setGramsDraft(String(foods[index].grams));
    setRowError("");
  };

  const saveGrams = async (index: number) => {
    if (busy || editIndex !== index) return;
    const target = foods[index];
    const grams = Number(gramsDraft);
    const invalid = gramsError(grams);
    if (invalid) {
      setRowError(invalid);
      return;
    }
    setLoading(true);
    setRowError("");
    try {
      const data = await api("/foods/scale", "Could not update grams", { food: target, grams });
      setFoods((current) => current.map((food) => (food === target ? normalizeFood(data as Food) : food)));
      setEditIndex(null);
    } catch (cause: unknown) {
      const message = errorText(cause, "Could not update grams");
      setRowError(message);
      if (viewFromUrl() !== "chat") setStatus(message);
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
    setSearchError("");
    setAddSearchOpen(true);
  };

  const runAddSearch = async () => {
    if (!addQuery.trim()) return;
    const searchId = ++searchIdRef.current;
    setSearching(true);
    setAddSearchAttempted(false);
    setSearchError("");
    try {
      const data = await api(`/foods/search?query=${encodeURIComponent(addQuery.trim())}`, "Could not search foods");
      if (searchId !== searchIdRef.current) return;
      setAddResults((data.foods as Food[]).map(normalizeFood));
      setAddCandidate(null);
      setAddSearchAttempted(true);
    } catch (cause: unknown) {
      if (searchId !== searchIdRef.current) return;
      setSearchError(errorText(cause, "Could not search foods"));
    } finally {
      if (searchId === searchIdRef.current) setSearching(false);
    }
  };

  const addFood = async (newMeal = false) => {
    if (!addCandidate) return;
    const grams = Number(addGrams);
    const invalid = gramsError(grams);
    if (invalid) {
      setSearchError(invalid);
      return;
    }
    if (view === "home" && editing && !newMeal) {
      setReplaceMeal({ run: () => void addFood(true) });
      return;
    }
    setLoading(true);
    setSearchError("");
    try {
      const data = await api("/foods/scale", "Could not add food", { food: addCandidate, grams });
      if (replaceIndex === null) {
        if (newMeal) dropMeal();
        else if (!foods.length && !editing) resetMeal();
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
      const message = errorText(cause, "Could not add food");
      setSearchError(message);
      if (!addPanelRef.current) setStatus(message); // The panel was closed while this ran.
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

  const confirmMeal = async (answer?: "same" | "different") => {
    if (!foods.length || loading || gramsDirty || saveLock.current) return;
    const mealPrice = price.trim() ? parseAmount(price) : null;
    const invalid = mealPrice !== null && priceError(price, "Price");
    if (invalid) {
      setError("");
      setPriceInvalid(invalid);
      return;
    }
    const photoFile = confirmPhoto && [confirmPhoto.name, confirmPhoto.size, confirmPhoto.lastModified];
    const content = JSON.stringify([foods, mealSlot, mealPrice, photoFile]);
    if (!editing && !answer && mealTry.current?.sent && mealTry.current.sent !== content) {
      sameMealDialogRef.current?.showModal();
      return;
    }
    if (answer === "different") mealTry.current = null;
    saveLock.current = true;
    setSaving(true);
    setError("");
    try {
      mealTry.current ??= { id: newId(), eatenAt: new Date().toISOString(), sent: "" };
      let photoPath: string | null = null;
      if (confirmPhoto && mealTry.current.photo?.file === confirmPhoto) {
        photoPath = mealTry.current.photo.path;
      } else if (confirmPhoto) {
        const photoForm = new FormData();
        photoForm.append("photo", confirmPhoto);
        const photoData = await api("/photos", "Could not upload photo", photoForm);
        photoPath = photoData.photo_path as string;
        mealTry.current.photo = { file: confirmPhoto, path: photoPath };
      }
      mealTry.current.sent = content;
      await api(editing ? `/meals/${editing.id}` : "/meals", "No reply from the server. Save again. It is safe: no duplicate is made", {
        request_id: mealTry.current.id,
        name: foods.map((food) => food.name).join(", "),
        meal_slot: mealSlot,
        eaten_at: editing?.eaten_at ?? mealTry.current.eatenAt,
        photo_path: photoPath,
        price: mealPrice,
        items: foods,
      }, editing ? "PUT" : "POST");
      setProgressVersion((current) => current + 1);
      await loadToday();
      setStatus(editing ? "Changes saved." : "Meal saved.");
      clearMeal();
      // The user may have moved to another view while this saved.
      if (mounted.current && viewFromUrl() === "chat") goBack();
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
  const hasComposer = mealView || view === "coach";
  const goals = settingsError ? null : settingsData?.daily;
  const planWorking = plan.working === "make" || plan.working === "remake";
  const addRatio = gramsError(Number(addGrams)) ? 0 : Number(addGrams) / 100;
  const caloriePercent = goals ? (number(totals.calories) / goals.calories) * 100 : 0;
  const mealMessage = error && foods.length > 0 && (
    <>
      <span role="alert">{editing ? "Changes" : "Meal"} not saved. {error}</span>
      <button
        type="button"
        aria-label="Close message"
        onClick={() => {
          setError("");
          // This button goes away, so give the focus to the title, or on Home to the unsaved meal.
          document.querySelector<HTMLElement>("#page-title, .resume")?.focus({ preventScroll: true });
        }}
      >
        <CloseIcon />
      </button>
    </>
  );
  const mealResume = (foods.length > 0 || analyzing || editing) && (
    <button className="resume" type="button" onClick={() => openView("chat")}>
      <strong>{analyzing ? "Checking your meal…" : editing ? "Your changes are not saved yet" : "Your meal is not saved yet"}</strong>
      <span>Open</span>
    </button>
  );
  const cancelEdit = editing && (
    <button
      className="secondary-button"
      type="button"
      onClick={() => {
        if (dropMeal()) setStatus("The last save may have worked. Check the meal here.");
        goBack();
      }}
      disabled={busy}
    >
      Cancel changes
    </button>
  );
  return (
    <main className={`app-shell${hasComposer ? "" : " app-shell--page"}`}>
      {view === "home" && (
        <header className="totals">
          <div className="totals-heading">
            <span className="totals-brand">LeanPlate</span>
            <time className="totals-date" dateTime={todayDateTime}>{todayLabel}</time>
            <button className="pill coach-button" type="button" onClick={() => openView("coach")}><SparkIcon />Coach</button>
          </div>
          <section aria-label="Today's nutrition summary" className="totals-summary">
            <article className="calorie-summary" aria-busy={totalsLoading}>
              <div className="calorie-summary-heading">
                <span>Today&apos;s calories</span>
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
                <strong className={macroSize(totals.protein)}>{totalsLoading || totalsError ? "—" : format(totals.protein)}<small>{totalsLoading || totalsError ? "" : "g"}</small></strong>
                {goals && <span>/ {format(goals.protein)}g</span>}
              </article>
              <article>
                <span>Carbs</span>
                <strong className={macroSize(totals.carbs)}>{totalsLoading || totalsError ? "—" : format(totals.carbs)}<small>{totalsLoading || totalsError ? "" : "g"}</small></strong>
                {goals && <span>/ {format(goals.carbs)}g</span>}
              </article>
              <article>
                <span>Fats</span>
                <strong className={macroSize(totals.fats)}>{totalsLoading || totalsError ? "—" : format(totals.fats)}<small>{totalsLoading || totalsError ? "" : "g"}</small></strong>
                {goals && <span>/ {format(goals.fats)}g</span>}
              </article>
            </div>
          </section>
          {mealResume}
          {(plan.draft || planWorking) && (
            <button className="resume" type="button" onClick={() => openView("plan")}>
              <strong>{planWorking ? "Making your plan..." : "Your plan is not saved yet"}</strong>
              <span>Open</span>
            </button>
          )}
          <button className="resume" type="button" onClick={() => openView("meals")}>
            <strong>Past meals</strong>
            <span>Fix or log again</span>
          </button>
        </header>
      )}
      {view === "chat" && (
        <header className="page-header page-header--sub">
          <BackButton label="Back" onClick={goBack} />
          <h1 id="page-title" tabIndex={-1}>{editing ? "Edit meal" : foods.length > 0 || analyzing ? "Meal result" : "Meal chat"}</h1>
        </header>
      )}

      {view === "meals" && (
        <MealsView
          api={api}
          reloadKey={progressVersion}
          resume={mealResume}
          isBusy={mealBusy}
          onEdit={(meal) => openMeal({ foods: meal.items, slot: meal.meal_slot, price: meal.price, saved: meal })}
          onLogAgain={(meal) => openMeal({ foods: meal.items, slot: meal.meal_slot, price: meal.price })}
          onDeleted={mealDeleted}
          onDeleteFailed={reloadMeals}
          onBack={goBack}
        />
      )}
      {view === "coach" && <CoachView coach={coach} onBack={goBack} />}
      {view === "settings" && (
        <>
          <SettingsView api={api} data={settingsData} loading={settingsLoading} weighing={weighing} error={settingsError} edits={settingsEdits} setEdits={setSettingsEdits} saving={settingsSave.saving} saveError={settingsSave.error} onSaving={settingsSaving} onSaveFailed={settingsSaveFailed} onRetry={() => void loadSettings()} onSaved={settingsSaved} />
          <AccountSection api={api} email={email} />
        </>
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
          data={settingsData}
          loading={settingsLoading}
          error={settingsError}
          onReloadSettings={() => void loadSettings()}
          onOpenSettings={() => openView("settings")}
          onOpenSaved={() => openView("saved-plans")}
        />
      )}
      {view === "saved-plans" && (
        <SavedPlansView
          api={api}
          reloadKey={progressVersion}
          onStatus={setStatus}
          onOpen={(id) => openView("saved-plan", id)}
          onNew={() => openView("plan")}
          onBack={goBack}
        />
      )}
      {view === "saved-plan" && (
        <SavedPlanView
          key={planId}
          api={api}
          id={planId}
          reloadKey={progressVersion}
          onEat={(meal) => openMeal({
            foods: meal,
            slot: meal[0].meal_slot,
            price: Math.round(meal.reduce((sum, item) => sum + item.price, 0) * 100) / 100,
          })}
          onBack={goBack}
        />
      )}
      {view === "foods" && <FoodsView api={api} reloadKey={progressVersion} thumbQueue={thumbQueue} onStatus={setStatus} />}
      {view === "home" && (
        <section className="welcome">
          <div className="welcome-copy">
            <h1>Log your next Filipino meal</h1>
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
        </section>
      )}
      {view === "home" && (
        <nav className="text-links" aria-label="Legal">
          <Link className="text-link" href="/privacy">Privacy</Link>
          <Link className="text-link" href="/terms">Terms</Link>
        </nav>
      )}
      {view === "chat" && (
        <section className="chat">
          {messages.map((message) => {
            // The result shows this photo large, so it is not shown twice.
            const photoBelow = Boolean(message.photoUrl) && message.photoUrl === resultPhotoUrl && foods.length > 0 && !analyzing;
            if (photoBelow && !message.text) return null;
            return (
            <article className="sent-meal" key={message.id}>
              {message.photoUrl && !photoBelow && (
                <Image
                  className="message-photo"
                  src={message.photoUrl}
                  alt={message.photoName ? `My uploaded meal photo: ${message.photoName}` : "My uploaded meal photo"}
                  width={192}
                  height={128}
                  unoptimized
                />
              )}
              {message.text && <p className="message message--user">{message.text}</p>}
            </article>
            );
          })}
          {analyzing && (
            <div className="meal-card meal-loading">
              <div className="meal-loading-heading">
                <span className="pulse-dot" aria-hidden="true" />
                <strong role="status">Checking your meal…</strong>
                <i aria-hidden="true" />
              </div>
              <div className="macros macros--tiles" aria-hidden="true">
                <span><i /><i /></span>
                <span><i /><i /></span>
                <span><i /><i /></span>
              </div>
              <div className="meal-loading-row" aria-hidden="true"><i /><i /><i /><i /><i /></div>
              <div className="meal-loading-row" aria-hidden="true"><i /><i /><i /><i /><i /></div>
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

          {editing && !analyzing && (
            <p className="view-note">
              {mealTitle(editing)} of {mealDay(editing)}. {foods.length ? !error && "Nothing changes until you save." : "No foods left. Add one, or cancel. To remove the whole meal, delete it in Past meals."}
            </p>
          )}
          {editing && !foods.length && !analyzing && (
            <>
              <button className="add-food-button" type="button" onClick={() => openSearch(null)} disabled={busy}>
                <span aria-hidden="true">+</span> Add food
              </button>
              {cancelEdit}
            </>
          )}

          {foods.length > 0 && !analyzing && (
            <>
              {resultPhotoUrl && (
                <div className="meal-photo">
                  <Image src={resultPhotoUrl} alt={`Uploaded meal photo: ${resultPhotoName}`} width={520} height={192} unoptimized />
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
              <Macros values={mealTotals} className="macros--tiles" />
            </div>
            {foods.map((food, index) => (
              <article className="food-row" key={`${food.name}-${index}`}>
                <div className="food-heading">
                  <strong>{food.name}</strong>
                  <span className="kcal"><b>{formatCalories(food.calories)}</b> kcal</span>
                </div>
                <Macros values={food} />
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
                    <button type="button" className="pill change-grams" onClick={() => saveGrams(index)} disabled={busy}>Change grams</button>
                  )}
                  <button type="button" className="pill swap" onClick={() => openSearch(index)} disabled={busy}>
                    <SwapIcon /> Swap
                  </button>
                  <button type="button" className="pill remove" onClick={() => removeFood(index)} disabled={busy}>
                    <CloseIcon /> Remove
                  </button>
                </div>
                {editIndex === index && <MealError text={rowError} />}
              </article>
            ))}
            <button className="add-food-button" type="button" onClick={() => openSearch(null)} disabled={busy}>
              <span aria-hidden="true">+</span> Add food
            </button>
          </div>

          <div className="meal-confirm">
            <div className="field">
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
            </div>
            <label className="field">
              <span className="confirm-label">Price (optional)</span>
              <span className="price-input">
                <span>₱</span>
                <input type="text" inputMode="decimal" value={price} onChange={(event) => { setPrice(event.target.value); setPriceInvalid(""); }} aria-label="Price in pesos" placeholder="0" />
              </span>
            </label>
            <MealError text={priceInvalid || error} />
            {confirmPhoto && (
              <button
                className="plain-button"
                type="button"
                onClick={() => {
                  setConfirmPhoto(null);
                  setResultPhotoUrl("");
                  setResultPhotoName("");
                  setError("");
                }}
                disabled={busy}
              >
                Remove photo
              </button>
            )}
            <button className="save" type="button" onClick={() => void confirmMeal()} disabled={busy || gramsDirty}>
              {saving ? "Saving..." : editing ? "Save changes" : "Save meal"}
            </button>
            {cancelEdit}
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
          <div className="page-header page-header--sub">
            <BackButton
              ref={addCloseRef}
              label="Close search"
              onClick={() => {
                setAddSearchOpen(false);
                setReplaceIndex(null);
              }}
            />
            <h2 id="add-food-title">Search food</h2>
          </div>
          <SearchBox value={addQuery} placeholder="Search adobo, sinigang, kanin..." searching={searching} onChange={setAddQuery} onSearch={() => void runAddSearch()} />
          {!addCandidate && <MealError text={searchError} />}
          {addCandidate && (
          <div className="food-selected">
            <div className="food-heading">
              <div>
                <span className="selected-label">Selected</span>
                <h3 key={addResults.indexOf(addCandidate)} tabIndex={-1} ref={focusNode}>{addCandidate.name}</h3>
              </div>
              <span className="kcal"><b>{formatCalories(addCandidate.calories * addRatio)}</b> kcal</span>
            </div>
            <Macros
              className="macros--tiles"
              values={{ calories: 0, protein: addCandidate.protein * addRatio, carbs: addCandidate.carbs * addRatio, fats: addCandidate.fats * addRatio }}
            />
            <div className="add-food-grams">
              <label className="grams-control">
                <input type="number" min="1" value={addGrams} onChange={(event) => setAddGrams(event.target.value)} aria-label="Grams" />
                <span>grams</span>
              </label>
              <button className="save" type="button" onClick={() => void addFood()} disabled={loading}>
                {replaceIndex === null ? "Add food" : "Replace food"}
              </button>
            </div>
            <MealError text={searchError} />
          </div>
          )}
          {addResults.length > 0 && (
            <div className="food-results">
              <span className="confirm-label">Results (per 100g)</span>
              {addResults.map((result, index) => (
                <FoodResult
                  key={`${result.name}-${index}`}
                  food={result}
                  selected={addCandidate === result}
                  onClick={() => {
                    setAddCandidate(result);
                    setSearchError("");
                  }}
                />
              ))}
            </div>
          )}
          {addSearchAttempted && !searching && addResults.length === 0 && (
            <p className="view-note" role="status">No matching foods. Try a shorter name or another spelling.</p>
          )}
        </section>
      )}

      {(view === "home" || view === "coach") && mealMessage && <div className="error message-close">{mealMessage}</div>}
      {hasComposer ? status && <div className="status" role="status">{status}</div> : (
        <div className="page-messages">
          {mealMessage && <div className="status message-close" ref={makeRoom}>{mealMessage}</div>}
          {/* Settings already shows its own save error. */}
          {status && !(view === "settings" && status === settingsSave.error) && <div className="status" role="status">{status}</div>}
        </div>
      )}
      {mealView && removedFood && !analyzing && (
        <div className="undo-remove" role="status">
          <span>{removedFood.food.name} removed</span>
          <button type="button" onClick={undoRemove} disabled={busy}>Undo</button>
        </div>
      )}
      {mealView && (
        <Composer
          id="chat-meal-input"
          name="meal-message"
          label="Describe your meal"
          aria-label="Meal text"
          placeholder="Type your meal…"
          autoCorrect="off"
          spellCheck={false}
          text={text}
          setText={setText}
          readOnly={analyzing}
          micDisabled={addSearchOpen}
          hint={gramsDirty ? "Tap Change grams first" : ""}
          canSend={canSend}
          sendLabel="Send meal message"
          onSend={send}
          onPhoto={uploadPhoto}
          photo={photo && photoUrl ? { url: photoUrl, name: photoName } : null}
          onRemovePhoto={removeSelectedPhoto}
        />
      )}
      {view !== "coach" && (
        <nav className="tab-bar" aria-label="Main">
          <div>
            {tabs.map(({ view: tab, label, Icon }) => (
              <button type="button" key={tab} aria-current={viewTabs[view] === tab ? "page" : undefined} onClick={() => openView(tab)}>
                <Icon />
                {label}
              </button>
            ))}
          </div>
        </nav>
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
      {replaceMeal && (
        <ConfirmDialog
          title="Replace your unsaved meal?"
          text={editing ? "Your changes to a saved meal are not saved. They will be lost." : "The meal you have open is not saved. It will be lost."}
          action="Replace it"
          onConfirm={replaceMeal.run}
          onClose={() => setReplaceMeal(null)}
        />
      )}
      <dialog ref={sameMealDialogRef} className="passcode-dialog" aria-labelledby="same-meal-title" aria-describedby="same-meal-text">
        <form method="dialog">
          <h2 id="same-meal-title">Is this the same meal?</h2>
          <p className="view-note" id="same-meal-text">You changed the meal after the last try, and that try may be saved already. The same meal replaces it. A different meal is saved as well.</p>
          <button type="submit" onClick={() => void confirmMeal("same")}>Same meal, with changes</button>
          <button className="secondary" type="submit" onClick={() => void confirmMeal("different")}>A different meal</button>
          <button className="secondary" type="submit">Cancel</button>
        </form>
      </dialog>
    </main>
  );
}
