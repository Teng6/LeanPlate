"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BentoCard, IconButton, VoltButton } from "@/components/ui";
import { EditFoodSheet } from "@/components/EditFoodSheet";
import {
  API_URL,
  fmtInt,
  MEAL_SLOTS,
  saveTodayMeal,
  type Food,
  type MealSlot,
} from "@/lib/leanplate";

type CaptureMode = "scan" | "type";

export default function LogPage() {
  const router = useRouter();
  const [captureMode, setCaptureMode] = useState<CaptureMode>("scan");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [typedText, setTypedText] = useState("");

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [foods, setFoods] = useState<Food[] | null>(null);

  // Meal metadata for POST /meals
  const [mealSlot, setMealSlot] = useState<MealSlot>("lunch");
  const [mealName, setMealName] = useState("");
  const [mealPrice, setMealPrice] = useState("");

  // Edit / Add bottom sheet state
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [addingNew, setAddingNew] = useState(false);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setError(null);
    setFoods(null);
    setEditingIndex(null);
    setAddingNew(false);
    setLoading(true);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch(`${API_URL}/upload`, {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.detail || `Upload failed (${res.status})`);
      }

      const data = await res.json();
      setFoods(Array.isArray(data.foods) ? data.foods : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  async function handleTextSubmit() {
    const text = typedText.trim();
    if (!text) {
      setError("Please describe what you ate first.");
      return;
    }

    setSelectedFile(null);
    setPreviewUrl(null);
    setError(null);
    setFoods(null);
    setEditingIndex(null);
    setAddingNew(false);
    setLoading(true);

    try {
      const res = await fetch(`${API_URL}/text`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(
          errData?.detail || `Failed to analyze text (${res.status})`
        );
      }

      const data = await res.json();
      setFoods(Array.isArray(data.foods) ? data.foods : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  function handleResetToCapture() {
    setFoods(null);
    setSelectedFile(null);
    setPreviewUrl(null);
    setEditingIndex(null);
    setAddingNew(false);
    setError(null);
  }

  async function handleConfirm() {
    if (!foods || foods.length === 0) return;

    setSaving(true);
    setError(null);

    try {
      let photoPath: string | null = null;
      if (selectedFile) {
        const formData = new FormData();
        formData.append("file", selectedFile);

        const photoRes = await fetch(`${API_URL}/photos`, {
          method: "POST",
          body: formData,
        });

        if (!photoRes.ok) {
          const errData = await photoRes.json().catch(() => null);
          throw new Error(
            errData?.detail || `Photo upload failed (${photoRes.status})`
          );
        }

        const photoData = await photoRes.json();
        photoPath = photoData.photo_path ?? null;
      }

      const fallbackName =
        mealSlot.charAt(0).toUpperCase() + mealSlot.slice(1);
      const resolvedName =
        mealName.trim() ||
        (foods.length === 1
          ? foods[0].name
          : `${foods[0].name} + ${foods.length - 1} more`) ||
        fallbackName;

      const eatenAt = new Date().toISOString();
      const mealPayload = {
        name: resolvedName,
        meal_slot: mealSlot,
        items: foods,
        price: mealPrice === "" ? null : Number(mealPrice),
        photo_path: photoPath,
        eaten_at: eatenAt,
      };

      const mealRes = await fetch(`${API_URL}/meals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mealPayload),
      });

      if (!mealRes.ok) {
        const errData = await mealRes.json().catch(() => null);
        throw new Error(
          errData?.detail || `Save meal failed (${mealRes.status})`
        );
      }

      const savedData = await mealRes.json().catch(() => ({}));
      const totalCalories = foods.reduce((sum, f) => sum + f.calories, 0);
      const totalProtein = foods.reduce((sum, f) => sum + f.proteins, 0);

      saveTodayMeal({
        id: String(savedData.id ?? Date.now()),
        name: resolvedName,
        meal_slot: mealSlot,
        calories: totalCalories,
        protein: totalProtein,
        eaten_at: eatenAt,
        items_count: foods.length,
      });

      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save meal.");
    } finally {
      setSaving(false);
    }
  }

  const totalCalories = foods
    ? foods.reduce((sum, f) => sum + f.calories, 0)
    : 0;
  const totalProtein = foods
    ? foods.reduce((sum, f) => sum + f.proteins, 0)
    : 0;

  return (
    <div className="min-h-screen bg-[#0C0D10] text-[#F1F5F9]">
      {/* Hidden file inputs */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileSelect}
        className="hidden"
      />
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileSelect}
        className="hidden"
      />

      {/* 07 · Loading View */}
      {loading && (
        <main className="w-full max-w-[390px] mx-auto px-5 pt-6 pb-8 flex flex-col min-h-screen">
          <header className="flex items-center gap-3.5">
            <IconButton
              ariaLabel="Cancel analysis"
              onClick={() => {
                setLoading(false);
                handleResetToCapture();
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/figma/icon-back.svg"
                alt=""
                width={20}
                height={20}
                className="size-5"
              />
            </IconButton>
            <div>
              <p className="text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60">
                01 / CAPTURE
              </p>
              <h1 className="text-[25px] font-extrabold leading-[30px] tracking-[-1.225px]">
                {captureMode === "scan" ? "Scan meal" : "Type your meal"}
              </h1>
            </div>
          </header>

          {/* Analyzing Photo Viewfinder */}
          <div className="mt-7 relative h-[396px] w-full rounded-[16px] overflow-hidden bg-[#14161A]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewUrl || "/figma/sample-plate.png"}
              alt="Meal being analyzed"
              className="size-full object-cover"
            />
            <div className="absolute inset-0 bg-[#0C0D10]/40" />
            <div className="absolute inset-4 pointer-events-none">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/figma/corner-glow.svg"
                alt=""
                className="absolute inset-0 size-full"
              />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/figma/volt-corners.svg"
                alt=""
                className="absolute inset-0 size-full"
              />
            </div>
            <div className="animate-scan-line absolute left-[18px] right-[18px] h-[2px] rounded-full bg-[#D8FE01]/85 shadow-[0_0_12px_#D8FE01]" />
          </div>

          <h2 className="mt-8 text-[35px] font-extrabold leading-[42px] tracking-[-1.715px]">
            Reading your meal...
          </h2>
          <p className="mt-1.5 text-[14px] font-medium leading-[17px] text-[#F1F5F9]/60">
            Identifying foods and estimating macros.
          </p>

          <BentoCard className="mt-7 p-[15px]">
            <div className="flex items-center gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/figma/icon-spark.svg"
                alt=""
                width={17}
                height={17}
                className="size-[17px]"
              />
              <span className="text-[10px] font-bold leading-[12px] tracking-[1.55px]">
                {previewUrl ? "ANALYZING PHOTO" : "ANALYZING MEAL"}
              </span>
            </div>
            <div className="mt-3.5 h-[7px] w-full rounded-full bg-[#F1F5F9]/10 overflow-hidden">
              <div className="h-full w-[62%] rounded-full bg-[#D8FE01] animate-pulse" />
            </div>
            <p className="mt-2.5 text-[12px] font-medium leading-[15px] text-[#F1F5F9]/60">
              You can review every item before saving.
            </p>
          </BentoCard>
        </main>
      )}

      {/* 03 · Review meal View */}
      {!loading && foods !== null && (
        <>
          <main className="w-full max-w-[390px] mx-auto px-5 pt-6 pb-56 flex flex-col">
            <header className="flex items-center gap-3.5">
              <IconButton
                ariaLabel="Back to capture"
                onClick={handleResetToCapture}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/figma/icon-back.svg"
                  alt=""
                  width={20}
                  height={20}
                  className="size-5"
                />
              </IconButton>
              <div>
                <p className="text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60">
                  02 / VERIFY
                </p>
                <h1 className="text-[25px] font-extrabold leading-[30px] tracking-[-1.225px]">
                  Review meal
                </h1>
              </div>
            </header>

            {error && (
              <div
                role="alert"
                className="mt-4 rounded-[16px] bg-red-500/10 border border-red-500/30 text-red-300 px-4 py-3 text-sm"
              >
                {error}
              </div>
            )}

            {/* Captured meal summary card */}
            <BentoCard className="mt-5 p-2 pr-3 flex items-center gap-3 min-h-[87px]">
              <div className="size-[71px] shrink-0 rounded-[12px] overflow-hidden bg-[#F1F5F9]/[0.06] flex items-center justify-center">
                {previewUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={previewUrl}
                    alt="Captured meal"
                    className="size-full object-cover"
                  />
                ) : (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src="/figma/icon-plate.svg"
                    alt=""
                    width={32}
                    height={32}
                    className="size-8 opacity-75"
                  />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60">
                  AI ESTIMATE
                </p>
                <input
                  type="text"
                  value={mealName}
                  onChange={(e) => setMealName(e.target.value)}
                  placeholder={
                    foods[0]?.name ? `${foods[0].name} meal` : "Name this meal"
                  }
                  className="mt-1 w-full bg-transparent text-[16px] font-bold leading-[20px] text-[#F1F5F9] placeholder:text-[#F1F5F9]/50 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={handleResetToCapture}
                className="h-12 px-4 rounded-[16px] bg-[#F1F5F9]/[0.04] border border-[#F1F5F9]/10 text-[12px] font-bold leading-[15px] text-[#F1F5F9] shrink-0 active:scale-[0.97] transition"
              >
                Retake
              </button>
            </BentoCard>

            {/* Meal slot selector */}
            <div className="mt-3 grid grid-cols-4 gap-2">
              {MEAL_SLOTS.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  onClick={() => setMealSlot(slot)}
                  className={`h-10 rounded-[12px] text-[12px] font-semibold capitalize border transition ${
                    mealSlot === slot
                      ? "bg-[#D8FE01] border-[#D8FE01] text-[#0C0D10] font-bold"
                      : "bg-[#F1F5F9]/[0.04] border-[#F1F5F9]/10 text-[#F1F5F9]/70"
                  }`}
                >
                  {slot}
                </button>
              ))}
            </div>

            <BentoCard className="mt-3 p-3.5">
              <label htmlFor="meal-price" className="block text-[10px] font-bold tracking-[1.4px] text-[#F1F5F9]/60">
                PRICE (₱) · OPTIONAL · WHOLE MEAL
              </label>
              <div className="relative mt-2">
                <span className="absolute left-3 top-[13px] text-[14px] font-semibold text-[#F1F5F9]/55">₱</span>
                <input
                  id="meal-price"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={mealPrice}
                  onChange={(event) => setMealPrice(event.target.value)}
                  placeholder="Meal total"
                  className="h-12 w-full rounded-[12px] border border-[#F1F5F9]/10 bg-[#0C0D10] pl-8 pr-3 text-[15px] font-semibold text-[#F1F5F9] outline-none focus:border-[#D8FE01]"
                />
              </div>
            </BentoCard>

            {/* Detected foods header */}
            <div className="mt-5 flex items-baseline justify-between">
              <h2 className="text-[25px] font-extrabold leading-[30px] tracking-[-1.225px]">
                Detected foods
              </h2>
              <span className="text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60 tabular-nums">
                {String(foods.length).padStart(2, "0")} ITEMS
              </span>
            </div>

            {foods.length === 0 ? (
              <BentoCard className="mt-3 p-6 text-center">
                <p className="text-[14px] text-[#F1F5F9]/60">
                  No foods detected. Add one manually or retake.
                </p>
              </BentoCard>
            ) : (
              <ul className="mt-3 flex flex-col gap-2.5">
                {foods.map((food, index) => (
                  <li key={`${food.name}-${index}`}>
                    <BentoCard className="min-h-[70px] px-3.5 py-2.5 flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-bold leading-[18px] truncate">
                          {food.name}
                        </p>
                        <p className="text-[12px] font-medium leading-[15px] text-[#F1F5F9]/60 mt-1 tabular-nums">
                          {fmtInt(food.grams)} g
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="flex items-baseline justify-end gap-1">
                          <span className="text-[20px] font-extrabold leading-[24px] tracking-[-0.66px] text-[#D8FE01] tabular-nums">
                            {fmtInt(food.calories)}
                          </span>
                          <span className="text-[10px] font-bold leading-[12px] text-[#F1F5F9]/60">
                            kcal
                          </span>
                        </div>
                        <p className="text-[11px] font-medium leading-[14px] text-[#F1F5F9]/60 mt-0.5 tabular-nums">
                          {fmtInt(food.proteins)} g protein
                        </p>
                      </div>

                      <IconButton
                        ariaLabel={`Edit ${food.name}`}
                        onClick={() => {
                          setAddingNew(false);
                          setEditingIndex(index);
                        }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src="/figma/icon-edit.svg"
                          alt=""
                          width={20}
                          height={20}
                          className="size-5"
                        />
                      </IconButton>
                    </BentoCard>
                  </li>
                ))}
              </ul>
            )}

            {/* Add a food button */}
            <button
              type="button"
              onClick={() => {
                setEditingIndex(null);
                setAddingNew(true);
              }}
              className="mt-3 h-[49px] w-full rounded-[16px] bg-[#F1F5F9]/[0.04] border border-[#F1F5F9]/10 flex items-center justify-center gap-2.5 text-[14px] font-bold leading-[17px] active:scale-[0.98] transition"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/figma/icon-plus.svg"
                alt=""
                width={19}
                height={19}
                className="size-[19px]"
              />
              <span>Add a food</span>
            </button>

            <p className="mt-4 text-[13px] font-medium leading-[16px] text-[#F1F5F9]/60">
              Tap an edit icon to adjust an estimate.
            </p>
          </main>

          {/* Sticky Meal Summary */}
          <div className="fixed bottom-0 inset-x-0 z-20 bg-[#0C0D10]/95 backdrop-blur border-t border-[#F1F5F9]/10">
            <div className="max-w-[390px] mx-auto px-5 pt-4 pb-6">
              <div className="flex items-end justify-between">
                <div>
                  <span className="block text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60">
                    MEAL TOTAL
                  </span>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-[35px] font-extrabold leading-[42px] tracking-[-0.155px] text-[#D8FE01] tabular-nums">
                      {fmtInt(totalCalories)}
                    </span>
                    <span className="text-[13px] font-semibold leading-[16px] text-[#F1F5F9]/60">
                      kcal
                    </span>
                  </div>
                </div>

                <div className="text-right">
                  <span className="block text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60">
                    PROTEIN
                  </span>
                  <p className="mt-1 text-[33px] font-extrabold leading-[40px] tracking-[-1.089px] text-[#F1F5F9] tabular-nums">
                    {fmtInt(totalProtein)} g
                  </p>
                </div>
              </div>

              <div className="mt-4">
                <VoltButton
                  disabled={saving || foods.length === 0}
                  onClick={handleConfirm}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/figma/icon-check-dark.svg"
                    alt=""
                    width={20}
                    height={20}
                    className="size-5"
                  />
                  <span>{saving ? "Saving..." : "Confirm meal"}</span>
                </VoltButton>
              </div>
            </div>
          </div>

          {/* 04 · Edit food Bottom Sheet */}
          {(editingIndex !== null || addingNew) && (
            <EditFoodSheet
              key={addingNew ? "new" : `edit-${editingIndex}`}
              food={editingIndex !== null ? foods[editingIndex] : null}
              isNew={addingNew}
              onClose={() => {
                setEditingIndex(null);
                setAddingNew(false);
              }}
              onSave={(updated) => {
                if (addingNew) {
                  setFoods((prev) => (prev ? [...prev, updated] : [updated]));
                } else if (editingIndex !== null) {
                  setFoods((prev) =>
                    prev
                      ? prev.map((item, i) =>
                          i === editingIndex ? updated : item
                        )
                      : prev
                  );
                }
                setEditingIndex(null);
                setAddingNew(false);
              }}
              onRemove={
                editingIndex !== null
                  ? () => {
                      const idx = editingIndex;
                      setFoods((prev) =>
                        prev ? prev.filter((_, i) => i !== idx) : prev
                      );
                      setEditingIndex(null);
                    }
                  : undefined
              }
            />
          )}
        </>
      )}

      {/* 02 · Scan meal / 05 · Type your meal */}
      {!loading && foods === null && (
        <main className="w-full max-w-[390px] mx-auto px-5 pt-6 pb-8 flex flex-col min-h-screen">
          <header className="flex items-center gap-3.5">
            <IconButton
              ariaLabel="Back to Today"
              onClick={() => router.push("/")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/figma/icon-back.svg"
                alt=""
                width={20}
                height={20}
                className="size-5"
              />
            </IconButton>
            <div>
              <p className="text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60">
                01 / CAPTURE
              </p>
              <h1 className="text-[25px] font-extrabold leading-[30px] tracking-[-1.225px]">
                {captureMode === "scan" ? "Scan meal" : "Type your meal"}
              </h1>
            </div>
          </header>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-[16px] bg-red-500/10 border border-red-500/30 text-red-300 px-4 py-3 text-sm"
            >
              {error}
            </div>
          )}

          {captureMode === "scan" ? (
            <>
              <h2 className="mt-5 text-[37px] font-extrabold leading-[45px] tracking-[-1.813px]">
                Frame your plate
              </h2>
              <p className="mt-1 text-[14px] font-medium leading-[17px] text-[#F1F5F9]/60">
                Keep every item inside the corners.
              </p>

              {/* Camera Viewfinder */}
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="mt-4 relative h-[382px] w-full rounded-[16px] overflow-hidden bg-[#14161A] text-left group"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/figma/sample-plate.png"
                  alt="Meal framing preview"
                  className="size-full object-cover opacity-85 group-hover:scale-[1.01] transition duration-300"
                />
                <div className="absolute inset-0 bg-[#0C0D10]/18" />
                <div className="absolute inset-4 pointer-events-none">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/figma/corner-glow.svg"
                    alt=""
                    className="absolute inset-0 size-full"
                  />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/figma/volt-corners.svg"
                    alt=""
                    className="absolute inset-0 size-full"
                  />
                </div>
              </button>

              {/* Capture Controls */}
              <div className="mt-auto pt-8 flex flex-col items-center">
                <div className="w-full grid grid-cols-3 items-center">
                  {/* Gallery */}
                  <div className="flex flex-col items-center gap-2">
                    <IconButton
                      ariaLabel="Choose from gallery"
                      onClick={() => uploadInputRef.current?.click()}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src="/figma/icon-gallery.svg"
                        alt=""
                        width={20}
                        height={20}
                        className="size-5"
                      />
                    </IconButton>
                    <span className="text-[11px] font-medium leading-[14px] text-[#F1F5F9]/60">
                      Gallery
                    </span>
                  </div>

                  {/* Capture Shutter */}
                  <div className="flex flex-col items-center gap-2">
                    <button
                      type="button"
                      aria-label="Capture meal photo"
                      onClick={() => cameraInputRef.current?.click()}
                      className="size-[80px] rounded-full border-2 border-[#F1F5F9]/30 p-[5px] flex items-center justify-center active:scale-[0.96] transition"
                    >
                      <span className="size-[66px] rounded-full bg-[#D8FE01] flex items-center justify-center shadow-[0_0_24px_rgba(216,254,1,0.25)]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src="/figma/icon-camera-shutter.svg"
                          alt=""
                          width={24}
                          height={24}
                          className="size-6"
                        />
                      </span>
                    </button>
                    <span className="text-[11px] font-semibold leading-[14px]">
                      Capture
                    </span>
                  </div>

                  <div />
                </div>

                {/* Type it instead */}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setCaptureMode("type");
                  }}
                  className="mt-5 h-12 px-4 rounded-[16px] flex items-center justify-center gap-3 text-[13px] font-semibold leading-[16px] text-[#F1F5F9] hover:bg-[#F1F5F9]/[0.04] transition"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/figma/icon-keyboard.svg"
                    alt=""
                    width={18}
                    height={18}
                    className="size-[18px]"
                  />
                  <span>Type it instead</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 className="mt-6 text-[37px] font-extrabold leading-[45px] tracking-[-1.813px]">
                What did you eat?
              </h2>
              <p className="mt-1.5 text-[15px] font-medium leading-[18px] text-[#F1F5F9]/60">
                List each food and its portion.
              </p>

              {/* Capture mode selector */}
              <BentoCard className="mt-6 h-[56px] p-1 grid grid-cols-2 items-center">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setCaptureMode("scan");
                  }}
                  className="h-12 rounded-[14px] flex items-center justify-center gap-2.5 text-[14px] font-semibold text-[#F1F5F9]/60 hover:text-[#F1F5F9] transition"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/figma/icon-camera-light.svg"
                    alt=""
                    width={18}
                    height={18}
                    className="size-[18px] opacity-60"
                  />
                  <span>Photo</span>
                </button>
                <div className="h-12 rounded-[14px] bg-[#F1F5F9]/[0.04] border border-[#F1F5F9]/10 flex items-center justify-center gap-2 text-[13px] font-bold text-[#F1F5F9]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/figma/icon-keyboard.svg"
                    alt=""
                    width={18}
                    height={18}
                    className="size-[18px]"
                  />
                  <span>Typed grams only</span>
                </div>
              </BentoCard>

              {/* Meal description textarea */}
              <div className="mt-6">
                <label className="block text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60">
                  MEAL DESCRIPTION
                </label>
                <BentoCard className="mt-2 relative h-[213px] p-4">
                  <textarea
                    value={typedText}
                    onChange={(e) => setTypedText(e.target.value)}
                    placeholder={"Example: 350g white rice,\n3 longganisa"}
                    className="size-full resize-none bg-transparent text-[17px] leading-[25px] text-[#F1F5F9] placeholder:text-[#F1F5F9]/45 focus:outline-none"
                  />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/figma/icon-keyboard.svg"
                    alt=""
                    width={23}
                    height={23}
                    className="size-[23px] opacity-60 absolute right-4 bottom-4 pointer-events-none"
                  />
                </BentoCard>
              </div>

              <p className="mt-5 text-[14px] font-medium leading-[22px] text-[#F1F5F9]/60">
                Use grams for weighed foods and counts for individual items.
              </p>

              <div className="mt-auto pt-8">
                <VoltButton onClick={handleTextSubmit}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/figma/icon-check-dark.svg"
                    alt=""
                    width={20}
                    height={20}
                    className="size-5"
                  />
                  <span>Find foods</span>
                </VoltButton>
              </div>
            </>
          )}
        </main>
      )}
    </div>
  );
}
