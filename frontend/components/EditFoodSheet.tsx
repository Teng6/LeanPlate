"use client";

import { useState } from "react";
import { BentoCard, IconButton, VoltButton } from "@/components/ui";
import {
  API_URL,
  fmt,
  fmtInt,
  type Food,
  type SearchMatch,
} from "@/lib/leanplate";

type EditFoodSheetProps = {
  food: Food | null;
  isNew?: boolean;
  onClose: () => void;
  onSave: (updated: Food) => void;
  onRemove?: () => void;
};

export function EditFoodSheet({
  food,
  isNew = false,
  onClose,
  onSave,
  onRemove,
}: EditFoodSheetProps) {
  const [draft, setDraft] = useState<Food>(
    food ?? {
      name: "",
      grams: 100,
      calories: 0,
      proteins: 0,
      carbohydrates: 0,
      fats: 0,
    }
  );
  const [gramsText, setGramsText] = useState(String(food?.grams ?? 100));
  const [searchQuery, setSearchQuery] = useState(food?.name ?? "");
  const [searching, setSearching] = useState(false);
  const [scaling, setScaling] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchMatch[]>([]);
  const [sheetError, setSheetError] = useState<string | null>(null);

  async function applyNewGrams(targetGrams: number) {
    const clamped = Math.max(5, Math.round(targetGrams));
    setGramsText(String(clamped));

    if (draft.grams <= 0) {
      setDraft((prev) => ({ ...prev, grams: clamped }));
      return;
    }

    // Immediate local proportional preview
    const ratio = clamped / draft.grams;
    const optimistic: Food = {
      ...draft,
      grams: clamped,
      calories: fmt(draft.calories * ratio),
      proteins: fmt(draft.proteins * ratio),
      carbohydrates: fmt(draft.carbohydrates * ratio),
      fats: fmt(draft.fats * ratio),
    };
    setDraft(optimistic);

    // Confirm with backend /foods/scale
    setScaling(true);
    try {
      const res = await fetch(
        `${API_URL}/foods/scale?new_grams=${encodeURIComponent(clamped)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(draft),
        }
      );
      if (res.ok) {
        const scaled: Food = await res.json();
        setDraft(scaled);
        setGramsText(String(fmt(scaled.grams)));
      }
    } catch {
      // Keep optimistic scale if offline
    } finally {
      setScaling(false);
    }
  }

  async function handleSearch() {
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    setSheetError(null);
    try {
      const res = await fetch(
        `${API_URL}/foods/search?q=${encodeURIComponent(q)}`
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.detail || `Search failed (${res.status})`);
      }
      const data = await res.json();
      const matches: SearchMatch[] = Array.isArray(data.foods)
        ? data.foods
        : [];
      setSearchResults(matches.slice(0, 4));
    } catch (err) {
      setSheetError(err instanceof Error ? err.message : "Food search failed.");
    } finally {
      setSearching(false);
    }
  }

  function handlePickMatch(match: SearchMatch) {
    const grams = parseFloat(gramsText) || draft.grams || 100;
    const factor = grams / 100;
    const updated: Food = {
      name: match.name,
      grams,
      calories: fmt((match.calories ?? 0) * factor),
      proteins: fmt((match.proteins ?? 0) * factor),
      carbohydrates: fmt((match.carbohydrates ?? 0) * factor),
      fats: fmt((match.fats ?? 0) * factor),
    };
    setDraft(updated);
    setSearchQuery(match.name);
    setSearchResults([]);
  }

  function handleGramsBlur() {
    const parsed = parseFloat(gramsText);
    if (Number.isFinite(parsed) && parsed > 0 && parsed !== draft.grams) {
      applyNewGrams(parsed);
    } else {
      setGramsText(String(fmt(draft.grams)));
    }
  }

  function handleSaveClick() {
    const finalName = draft.name.trim() || searchQuery.trim();
    if (!finalName) {
      setSheetError("Please search and select or enter a food name.");
      return;
    }
    onSave({ ...draft, name: finalName });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#0C0D10]/70 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={isNew ? "Add food" : "Edit food"}
    >
      <div className="w-full max-w-[390px] rounded-t-[16px] bg-[#14161A] border-t border-x border-[#F1F5F9]/10 px-5 pt-2.5 pb-7 max-h-[90vh] overflow-y-auto">
        {/* Handle */}
        <div className="w-10 h-1 rounded-full bg-[#F1F5F9]/60 mx-auto mb-4" />

        {/* Sheet Header */}
        <div className="flex items-center justify-between">
          <h2 className="text-[32px] font-extrabold leading-[39px] tracking-[-1.568px]">
            {isNew ? "Add food" : "Edit food"}
          </h2>
          <IconButton onClick={onClose} ariaLabel="Close sheet">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/figma/icon-close.svg"
              alt=""
              width={20}
              height={20}
              className="size-5"
            />
          </IconButton>
        </div>

        {sheetError && (
          <div className="mt-3 rounded-[12px] bg-red-500/10 border border-red-500/30 text-red-300 px-3 py-2 text-xs">
            {sheetError}
          </div>
        )}

        {/* Food Name Search */}
        <div className="mt-4">
          <label className="block text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60">
            FOOD NAME
          </label>
          <BentoCard className="mt-1.5 h-[51px] px-3.5 flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/figma/icon-search.svg"
              alt=""
              width={20}
              height={20}
              className="size-5 shrink-0"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setDraft((prev) => ({ ...prev, name: e.target.value }));
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleSearch();
                }
              }}
              placeholder="Search food name..."
              className="flex-1 min-w-0 bg-transparent text-[16px] font-semibold leading-[20px] text-[#F1F5F9] placeholder:text-[#F1F5F9]/40 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleSearch}
              disabled={searching}
              className="px-2.5 py-1.5 rounded-[10px] bg-[#F1F5F9]/[0.08] text-[11px] font-bold text-[#F1F5F9] hover:bg-[#F1F5F9]/[0.14] transition disabled:opacity-50 shrink-0"
            >
              {searching ? "..." : "Find"}
            </button>
          </BentoCard>
        </div>

        {/* Portion Stepper */}
        <div className="mt-4">
          <label className="block text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60">
            PORTION
          </label>
          <BentoCard className="mt-1.5 h-[54px] p-[3px] flex items-center justify-between">
            <IconButton
              ariaLabel="Decrease grams by 25"
              disabled={scaling}
              onClick={() => applyNewGrams(draft.grams - 25)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/figma/icon-minus.svg"
                alt=""
                width={20}
                height={20}
                className="size-5"
              />
            </IconButton>

            <div className="flex items-baseline justify-center gap-1">
              <input
                type="number"
                inputMode="decimal"
                min="1"
                step="any"
                value={gramsText}
                onChange={(e) => setGramsText(e.target.value)}
                onBlur={handleGramsBlur}
                className="w-20 bg-transparent text-right text-[26px] font-extrabold leading-[31px] text-[#F1F5F9] tabular-nums focus:outline-none"
              />
              <span className="text-[26px] font-extrabold leading-[31px] text-[#F1F5F9]">
                g
              </span>
            </div>

            <IconButton
              ariaLabel="Increase grams by 25"
              disabled={scaling}
              onClick={() => applyNewGrams(draft.grams + 25)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/figma/icon-plus.svg"
                alt=""
                width={20}
                height={20}
                className="size-5"
              />
            </IconButton>
          </BentoCard>
        </div>

        {/* Suggestions */}
        <div className="mt-4">
          <span className="block text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60">
            SUGGESTIONS
          </span>
          <BentoCard className="mt-1.5 divide-y divide-[#F1F5F9]/10 overflow-hidden">
            {draft.name && (
              <div className="h-12 px-3.5 flex items-center justify-between gap-2">
                <span className="text-[14px] font-bold leading-[17px] truncate">
                  {draft.name}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] font-medium text-[#F1F5F9]/60">
                    Selected
                  </span>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/figma/icon-check-light.svg"
                    alt=""
                    width={17}
                    height={17}
                    className="size-[17px]"
                  />
                </div>
              </div>
            )}

            {searchResults.length === 0 ? (
              <button
                type="button"
                onClick={handleSearch}
                className="w-full h-12 px-3.5 flex items-center justify-between text-left hover:bg-[#F1F5F9]/[0.04] transition"
              >
                <span className="text-[13px] font-medium text-[#F1F5F9]/60">
                  Tap Find to search USDA food matches
                </span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/figma/icon-plus.svg"
                  alt=""
                  width={17}
                  height={17}
                  className="size-[17px] opacity-60"
                />
              </button>
            ) : (
              searchResults.map((match, idx) => (
                <button
                  key={`${match.name}-${idx}`}
                  type="button"
                  onClick={() => handlePickMatch(match)}
                  className="w-full min-h-12 px-3.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#F1F5F9]/[0.04] transition"
                >
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium leading-[17px] truncate">
                      {match.name}
                    </p>
                    <p className="text-[11px] text-[#F1F5F9]/60 tabular-nums">
                      {fmtInt(match.calories ?? 0)} kcal / 100g
                    </p>
                  </div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/figma/icon-plus.svg"
                    alt=""
                    width={17}
                    height={17}
                    className="size-[17px] shrink-0"
                  />
                </button>
              ))
            )}
          </BentoCard>
        </div>

        {/* Updated Nutrition */}
        <BentoCard className="mt-4 h-[76px] px-3.5 flex items-center">
          <div className="flex-1">
            <span className="block text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60">
              UPDATED CALORIES
            </span>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-[29px] font-extrabold leading-[35px] text-[#D8FE01] tabular-nums">
                {fmtInt(draft.calories)}
              </span>
              <span className="text-[11px] font-semibold text-[#F1F5F9]/60">
                kcal
              </span>
            </div>
          </div>
          <div className="w-px h-[50px] bg-[#F1F5F9]/10 mx-4" />
          <div className="flex-1">
            <span className="block text-[10px] font-bold leading-[12px] tracking-[1.55px] text-[#F1F5F9]/60">
              PROTEIN
            </span>
            <p className="mt-1 text-[29px] font-extrabold leading-[35px] text-[#F1F5F9] tabular-nums">
              {fmtInt(draft.proteins)} g
            </p>
          </div>
        </BentoCard>

        {/* Save & Remove Actions */}
        <div className="mt-4 flex flex-col gap-2">
          <VoltButton onClick={handleSaveClick}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/figma/icon-check-dark.svg"
              alt=""
              width={20}
              height={20}
              className="size-5"
            />
            <span>Save changes</span>
          </VoltButton>

          {!isNew && onRemove && (
            <button
              type="button"
              onClick={onRemove}
              className="h-12 w-full rounded-[16px] text-[13px] font-semibold text-[#F1F5F9]/80 hover:text-red-400 transition"
            >
              Remove food
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
