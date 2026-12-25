---
name: leanplate-design
description: Use when working on LeanPlate frontend screens, Next.js styles, layout, components, responsive behavior, or UI text.
---

# LeanPlate Design

LeanPlate is a phone-first meal logging app for Filipino users. Every screen should make photo or text meal logging fast and make calorie/protein numbers trustworthy.

## Make choices

The owner does not provide frontend decisions. Read the current frontend, choose the visual direction, and implement it. Do not ask frontend or design questions.

## Scope

- Change only `frontend/`.
- Preserve existing API calls, request shapes, routes, and features.
- Do not add pages, features, fake numbers, or UI libraries.
- Use the project styling approach.

## Required direction

- Background `#0C0D10`.
- Text `#F1F5F9`; boxes and borders use text at low opacity.
- Accent `#D8FE01`.
- Font: Inter.
- Text on yellow/accent buttons must be `#0C0D10`.
- The plate bar uses accent/yellow for protein, text at 60% opacity for carbs, and text at 30% opacity for fats. Keep gram text labels.
- Use tabular numbers and 4/8/12/16/24/32px spacing steps.

## Chat box

Raise the floating chat box at least 24px from the bottom, plus the phone safe-area inset. Make it rounded and border-thin, with content width capped at 560px. It must not cover messages; reserve space for it and let only the chat scroll.

## Layout

Keep the header and meal input in place. Empty chat uses one prominent "Upload your meal" action and "or type it below" beneath it. Put food items as rows in one meal card. Keep one centered desktop column, maximum 560px.

## Work sequence

1. Read current screens and styles.
2. Make a short plan covering colors, fonts, layout, and a 320/390px wireframe.
3. Build while preserving behavior.
4. Verify at 320px, 390px, and desktop.
5. Remove one decoration that does not help.

## Must pass

- Tap targets are at least 44x44px.
- Inputs use at least 16px text.
- Text contrast is at least 4.5:1.
- Focus rings are visible and `prefers-reduced-motion` is respected.
- Loading, empty, and error states are real; errors explain what happened and offer retry.
- Action buttons use action words such as "Save meal", not "Submit".
- No repeated soft-shadow rounded cards, ALL-CAPS labels above headings, colored words inside headlines, emoji icons, or whole-screen fade-ins.
- `npm run lint` and `npm run build` pass.

## Common mistakes

| Mistake | Correct choice |
|---|---|
| Using the old banana-leaf palette | Use background `#0C0D10`, text `#F1F5F9`, and accent `#D8FE01` |
| Putting the chat box at the screen edge | Raise it 24px plus safe-area inset and keep messages unobscured |
| Changing backend or API shapes | Change only frontend and preserve existing behavior |
| Plate bar with no gram text | Include protein/carbs/fats gram values beside or below the bar |
| Treating desktop-only checks as enough | Check 320px and 390px widths plus desktop |

## Done

Reply briefly with what changed and how to run it.
