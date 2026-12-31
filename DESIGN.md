# Design System: LeanPlate

---
name: "LeanPlate"
description: "A phone-first dark nutrition logger for fast Filipino meal capture."
colors:
  surface: "#0c0d10"
  on-surface: "#f1f5f9"
  muted: "#94a3b8"
  primary: "#d8fe01"
  on-primary: "#0c0d10"
  container: "#1b1e25"
  container-high: "#232730"
  container-low: "#14161b"
  outline: "#383d4a"
  outline-variant: "#262a34"
  danger: "#ff5449"
typography:
  display:
    fontFamily: "Archivo, Arial, sans-serif"
    fontSize: "40px"
    fontWeight: 800
    lineHeight: "44px"
    letterSpacing: "-1.2px"
  headline:
    fontFamily: "Archivo, Arial, sans-serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: "28px"
    letterSpacing: "-0.4px"
  title:
    fontFamily: "Commissioner, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: "22px"
  body:
    fontFamily: "Commissioner, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "20px"
  label:
    fontFamily: "Commissioner, Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: "16px"
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  primary-button:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.full}"
    padding: "16px 24px"
  card:
    backgroundColor: "{colors.container}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.xl}"
    padding: "16px"
  input:
    backgroundColor: "{colors.container}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.md}"
    padding: "12px"
  chip:
    backgroundColor: "{colors.container-high}"
    textColor: "{colors.muted}"
    rounded: "{rounded.full}"
    padding: "8px"
---

## Overview

**Creative North Star: "The Night Plate"**

LeanPlate uses a restrained, phone-first dark interface where bright yellow-green accent color directs attention to the next useful action. The visual system favors dense but clear information, strong numeric hierarchy, and a quiet container language that keeps meal data trustworthy.

The incumbent design is operational rather than decorative. Home leads with today's real nutrition totals and a clear “Start a chat” entry point; chat focuses on the submitted meal and editable analysis result. Cards organize real analysis results, while the fixed chat composer stays available without covering the conversation. The system avoids soft decorative shadows, decorative imagery outside the user's uploaded meal photo, and repeated ornamental cards.

**Key Characteristics:**
- Dark graphite surfaces with near-white text.
- Bright yellow-green reserved for primary actions and data emphasis.
- Archivo for large numeric and heading hierarchy.
- Commissioner for readable body and label text.
- Compact 4/8/12/16/24/32px spacing rhythm.

## Colors

The palette is dark, neutral, and high-contrast, with one energetic accent for actions and selected states.

### Primary
- **Signal Yellow** (`#d8fe01`): Primary actions, active selections, calorie emphasis, and key progress indicators.
- **Signal Ink** (`#0c0d10`): Text on the signal-yellow surfaces.

### Neutral
- **Obsidian** (`#0c0d10`): Page and flat card background.
- **Soft White** (`#f1f5f9`): Primary text and icons.
- **Slate Muted** (`#94a3b8`): Secondary copy and labels.
- **Graphite** (`#1b1e25`): Primary elevated containers.
- **Graphite High** (`#232730`): Raised controls and selected input surfaces.
- **Graphite Low** (`#14161b`): Lower-emphasis containers.
- **Outline** (`#383d4a`): Strong borders.
- **Outline Variant** (`#262a34`): Dividers and quiet card borders.

### Named Rules

**The Accent Rule.** Use Signal Yellow only where the interface needs emphasis or a primary action; do not turn ordinary headings or body copy yellow.

**The Contrast Rule.** Keep primary text at Soft White and secondary text at Slate Muted; when using text opacity overlays, maintain readable contrast.

## Typography

Archivo supplies the display and heading voice. Commissioner supplies body copy and labels and remains highly readable at small sizes.

### Hierarchy
- **Display** (Archivo, 40px, 800, 44px line-height, -1.2px tracking): Large calorie totals.
- **Headline** (Archivo, 24px, 700, 28px line-height, -0.4px tracking): Section and page headings.
- **Title** (Commissioner, 16px, 600, 22px line-height): Food names and important labels.
- **Body** (Commissioner, 14px, 400, 20px line-height): Supporting text and controls.
- **Label** (Commissioner, 12px, 600, 16px line-height): Metadata, units, and secondary labels.

Numbers in totals and macro values use tabular numerals.

## Layout

The app centers the experience in a single column capped at 560px on desktop. The existing phone layout uses 20px page padding, with 12px side padding at widths below 381px. Home orders content as today's analytics, “Start a chat,” Upload meal photo (on phones it asks: take or choose a photo) and Search food actions, then the composer. Chat replaces analytics with a back-arrow header and the user's submitted message, followed by loading, error, or meal-result content.

The whole page scrolls; chat has no nested scroll container. Bottom space is reserved so the fixed composer does not cover content. It is raised at least 24px plus the device safe-area inset and remains capped at 560px. Settings and Progress are two more views, opened by labelled Progress and Settings buttons in the Home header. They share the back-arrow header with the page title, hide the composer and stack cards with 16px gaps.

A selected image previews at 56x56px above the text field; a compact X at the preview's top-right removes it.

Sending immediately opens chat while the text/photo message appears. Analysis uses a pulsing meal-card skeleton with “Checking your plate...”. Failure shows an accessible error and Try again; retry reuses the same text and photo without duplicating the message. Native History API state keeps Home, Chat, Settings and Progress navigable with both the back arrow and browser/phone Back while retaining the mounted component and payload. Save meal keeps the existing photo upload, meal save, and today's totals requests; after a successful save, totals refresh and the app returns home.

Spacing follows 4/8/12/16/24/32px steps. Chat components use 16px gaps, while the meal card uses 24px between major result sections.

## Elevation & Depth

LeanPlate uses flat surfaces with tonal layering rather than ambient shadows. The page background is Obsidian, containers use Graphite or Graphite High, and borders separate information.

The fixed composer uses a compact structural shadow to distinguish it from the page.

**Shadow Vocabulary**
- `0 20px 25px rgb(0 0 0 / 35%)`: Fixed bottom composer only.

## Shapes

The interface uses a controlled radius ladder: 8px for compact controls, 12px for inputs and secondary cards, 16px for prominent controls and containers, 24px for large summary cards, and fully rounded pills for chips and primary actions.

Borders are thin and quiet, primarily using Outline Variant; stronger Outline is reserved for interactive boundaries.

## Components

### Meal Card

The meal card is a Graphite container with a 24px radius and 16px padding. It presents the meal total, a macro split, and food rows in one continuous card.

### Food Row

Food rows are separated by Outline Variant dividers. Each row shows the food name, calories, protein, carbohydrates, fats, grams control, and compact swap/remove actions.

### Primary Button

Primary actions use Signal Yellow, Signal Ink text, a fully rounded shape, and a minimum 48px height. The default and active states preserve strong contrast.

### Chips

Meal-slot chips use Graphite High, Slate Muted text, thin borders, and 44px minimum tap height. Selected chips use Signal Yellow with Signal Ink text.

### Inputs

Inputs use Graphite surfaces, Soft White text, 16px input text, thin borders, and 44px minimum height. Focus uses a visible 3px Signal Yellow ring.

### Choices

Settings choices (sex, units, activity, goal) are native radio buttons drawn as 12px-radius Graphite High boxes, 44px minimum height. The selected box is Signal Yellow with Signal Ink text. Field errors sit under their field in Danger.

### Charts

Charts are plain HTML and SVG with one series each: Signal Yellow marks, Outline Variant gridlines, Slate Muted 12px labels, and a dashed Soft White line for the target. Each chart has a spoken summary and a table with every number.

### Fixed Chat Composer

The composer uses Graphite High, a 16px radius, a thin Outline border, and a circular Signal Yellow send action. It remains fixed at the bottom and is kept clear of chat content.

## Do's and Don'ts

### Do:
- **Do** keep meal result data inside the chat.
- **Do** preserve the bottom chat composer and reserve space for it.
- **Do** use tabular numerals for calorie and macro values.
- **Do** use 44px minimum tap targets and 16px input text.
- **Do** keep meal totals and individual food values tied to real API data.

### Don't:
- **Don't** use icon words or emoji where inline SVG icons are appropriate.
- **Don't** add fake meal data or invent macro values.
- **Don't** place the chat composer at the viewport edge.
- **Don't** use repeated soft-shadow cards or all-caps labels above headings.
- **Don't** change existing API calls or backend contracts.
