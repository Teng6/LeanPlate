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
    fontFamily: "Inter, sans-serif"
    fontSize: "40px"
    fontWeight: 800
    lineHeight: "44px"
    letterSpacing: "-1.2px"
  headline:
    fontFamily: "Inter, sans-serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: "28px"
    letterSpacing: "-0.4px"
  title:
    fontFamily: "Inter, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: "22px"
  body:
    fontFamily: "Inter, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "20px"
  label:
    fontFamily: "Inter, sans-serif"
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

The incumbent design is operational rather than decorative. Home leads with today's real nutrition totals and a clear “Log your next Filipino meal” entry point; chat focuses on the submitted meal and editable analysis result. Cards organize real analysis results, while the fixed chat composer stays available without covering the conversation. The system avoids soft decorative shadows, decorative imagery outside the user's uploaded meal photo, and repeated ornamental cards.

**Key Characteristics:**
- Dark graphite surfaces with near-white text.
- Bright yellow-green reserved for primary actions and data emphasis.
- Inter for everything, with big bold numbers.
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

Inter is the only font. Size and weight make the order clear.

### Hierarchy
- **Display** (40px, 800, 44px line-height, -1.2px tracking): Large calorie totals.
- **Headline** (24px, 700, 28px line-height, -0.4px tracking): Section and page headings.
- **Title** (16px, 600, 22px line-height): Food names and important labels.
- **Body** (14px, 400, 20px line-height): Supporting text and controls.
- **Label** (12px, 600, 16px line-height): Metadata, units, and secondary labels.

Numbers in totals and macro values use tabular numerals.

## Layout

One column, at most 560px wide, with 20px page padding (12px below 381px). Spacing follows 4/8/12/16/24/32px steps, with 24px between cards. The whole page scrolls. There are no inner scroll areas.

**Tab bar.** Every view except Coach has a fixed bar at the bottom: Home, Progress, Plan, Foods, Settings. The current tab is Signal Yellow. Chat counts as Home. Saved plans and a saved plan count as Plan. Pages keep space at the bottom, so the bar and the composer never cover the end.

**Headers.** A tab page has its title on the left and one action on the right. Pages below a tab (chat, coach, saved plans, a saved plan) also have a back arrow. Opening a page moves the focus to its title. Chat and Home do not move it. Changes in Settings that are not saved stay until the app is reloaded. Every view works with the browser or phone Back button.

**Home** has a small Coach button with a spark icon at the right of its header. It shows today's calories and macros, then “Log your next Filipino meal” with Upload meal photo (on phones it asks: take or choose a photo) and Search food, then the composer. A meal or plan that is not saved yet shows as a row with “Open”.

**Chat** shows the sent message, then loading, an error, or the meal result. The title is “Meal result” once there is one. The result shows the photo, the meal card, the meal slot, the price and Save meal. Sending opens chat at once, with a pulsing skeleton and “Checking your plate...”. Try again sends the same text and photo without a second message. After a failed save the user can save again without making a duplicate. If the meal changed since that try, a dialog asks if it is the same meal (replaces the try) or a different meal (saved as well).

**Coach** opens on “Ask about your food” with three questions that send at once. In the chat, user messages are Signal Yellow with Signal Ink text on the right, and replies are Graphite on the left. Waiting shows “Coach is thinking...”. An error has Try again, which sends the same message without a second bubble. At the daily limit a card says to come back tomorrow, and the composer is off until Coach is opened again. There is no tab bar: the composer is at the bottom, with “The coach can be wrong. Check important things.” below it. The chat is kept while the user visits other views, but not after a reload.

**Search food** is a full-screen panel: search box, the selected food with its grams and Add food, then the results per 100 g. The selected numbers follow the typed grams.

**Progress** has a 7 or 30 days switch and four cards: calories per day, macros against the target, weight trend with Add weight, and money spent.

**Plan** shows the form (budget, meal slots, variety) or, if there is one, the draft. The form needs saved goals. The draft shows day buttons, meal slot pills, one meal at a time, the totals, then Reshuffle, Remake and Save plan. New plan opens the form and keeps the draft until a new one is made. The draft is kept while the user visits other views, but not after a reload. Days are named Monday to Sunday. Day 1 is Monday.

**Saved plans** has one card per plan: date, price of budget, variety, meal slots, Open and Delete.

**A saved plan** opens on its shopping list. A link at the top right switches between Shopping list and Meal plan. Ticks are kept on this phone only.

**Foods** has one card per food, with Like and Dislike, Edit and Delete. Add food is in the header.

**Settings** has one card for the profile, two cards for the daily and weekly targets, then Save settings with Log out right under it. Below that, quietly: the email of the account and Delete my account. Labels are sentence case.

**Account screens** (log in, sign up, forgot password, check your email, reset password) have no tab bar and no card around the form. “LeanPlate” is at the top (28px), then the title. Log in and sign up have a quiet 20px title, Continue with Google, an “or” line, then the form. The other screens have a 24px title and one line of help. Each password has an eye button to show it. New passwords are typed twice. “Check your email” is centered, with Resend email and Back to log in. Its words never tell if an email has an account. Privacy and Terms are at the bottom.

A selected image previews at 56x56px above the text field. A small X at its top right removes it.

## Elevation & Depth

LeanPlate uses flat surfaces with tonal layering rather than ambient shadows. The page background is Obsidian, containers use Graphite or Graphite High, and borders separate information.

Status messages, the undo bar and errors on Home sit above the page with a border and no shadow. On the other tabs, messages have their own room at the end of the page, just above the tab bar, and taps go through them. The fixed composer uses a compact structural shadow to distinguish it from the page.

**Shadow Vocabulary**
- `0 20px 25px rgb(0 0 0 / 35%)`: Fixed bottom composer only.

## Shapes

The interface uses a controlled radius ladder: 8px for compact controls, 12px for inputs and secondary cards, 16px for prominent controls and containers, 24px for large summary cards, and fully rounded pills for chips and primary actions.

Borders are thin and quiet, primarily using Outline Variant; stronger Outline is reserved for interactive boundaries.

## Components

### Meal Card

A Graphite container with a 24px radius and 16px padding: the meal total in Signal Yellow, three macro tiles (Graphite Low), then one row per food, and Add food.

### Food Row

Rows are separated by Outline Variant dividers. Each shows name, calories, the three macros, a grams control, and Swap and Remove pills. Change grams appears when the grams are tapped.

### Macros

Always protein, carbs, fats, in three equal columns with the gram value and the name. The label is “Carbs”, so it fits at 320px.

### Buttons

Primary actions are full-width Signal Yellow pills with Signal Ink text, 50px high. Secondary buttons are Graphite High. Header links are Signal Yellow text.

### Pills

Small rounded buttons for Lock, Swap, Remove and the meal slots of a plan. They look 32px high, with a 44px tap area. A pill that is on is Signal Yellow. A locked food cannot be swapped.

### Meal Slots

Six rounded chips, 44px high. A meal has one slot or none. The plan form takes more than one.

### Inputs

Graphite or Graphite High boxes, 12px radius, 16px text, at least 44px high. Focus is a 3px Signal Yellow ring.

### Choices

Settings choices, variety and “Do you like it?” are native radio buttons drawn as 12px-radius boxes, each with a short hint. The selected box is Signal Yellow with Signal Ink text. Height and weight have a small unit button (cm, kg) that changes the unit. Field errors sit under their fields in Danger.

### Food Form and Swap Panel

Full-screen panels with a close button. The food form has name, price per kg, “Do you like it?” and the four optional numbers per 100 g. The swap panel has a food search and the user's own foods that have numbers. Disliked foods are hidden. It asks for a price per kg if there is none, and swaps the food everywhere it is not locked.

### Like and Dislike

Two round buttons, saved at once. Like is Signal Yellow when on, Dislike is Soft White. Tapping the one that is on clears it. The last tap wins. If saving fails, the button goes back and the card says why.

### Shopping List

One row per food with a round checkbox, grams and price. A ticked row is Slate Muted with a line through the name. A card below shows the total cost.

### Errors

Errors are Danger text in the page, next to the button or field they belong to: above Save meal, in the food row, in the food card, or in the open panel. A new error in the meal chat or its search panel scrolls into view, so the composer does not hide it. Load, analysis and plan errors use Soft White or Slate Muted text with a Try again button. Away from chat, a failed meal save shows in a box above the composer or the tab bar.

On the account screens, an error is a box with a Slate Muted border, a Signal Yellow icon and Soft White text. Two passwords that are not the same show Danger text under the second field. A button that is working shows a small spinner and says what it does, such as “Logging in...”.

### Charts

Charts are plain HTML and SVG. Calories: yellow bars and a dashed target line, with grey bars for days over the target. Money: white bars, with the highest day in yellow. Weight: a yellow line between its lowest and highest value. The text says what each color means. Each chart has a spoken summary and a table with every number.

### Fixed Chat Composer

Graphite High with a 24px radius, a thin Outline border and a round Signal Yellow send button. It sits 12px above the tab bar, on Home and in chat only. Coach has its own at the bottom of the screen.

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
- **Don't** let the tab bar or composer cover content.
- **Don't** use repeated soft-shadow cards or all-caps labels above headings.
- **Don't** change existing API calls or backend contracts.
