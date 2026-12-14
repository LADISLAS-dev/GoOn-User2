# GoOn Design System

## Product principle

GoOn is an operational workspace, not a marketing landing page. The interface should feel calm, premium, fast to scan, and dependable. Brand expression belongs in the business storefront; the owner's workspace stays consistent so switching between companies never changes how core actions work.

### Five principles

1. **Calm over loud.** Neutral surfaces carry the interface; brand colour marks decisions, selection and navigation only.
2. **Scan first, read second.** One primary number or action per view. Labels are quiet, values are unmistakable.
3. **One system, two moods.** Light is the default workspace; dark is a preference, not a different product. Storefront palettes never leak into payments, forms or navigation.
4. **Explicit states.** Loading, empty, error, disabled and success are designed, never improvised.
5. **Earn every pixel.** Spacing, borders and elevation follow the tokens below. If a value is not in the system, it does not ship.

## Colour

### App brand

- GoOn brand: `#8B2FC9`; hover `#7A28B4`; pressed `#6A1FA0`.
- Brand tint: `#F3E9FB`; brand line: `#E3CDF5`.
- Success: `#157347`; warning: `#9A5B00`; danger: `#B42318`; information: `#245B6A`.
- Use the brand accent for the primary action and current navigation state, not for every surface.

### Usage ratio

Follow a 60 / 30 / 10 balance:

- **60%** neutral surfaces and typography.
- **30%** supporting neutrals: borders, tints, muted text, chrome.
- **10%** brand and semantic colour, reserved for primary actions, active navigation, selection and status.

Status is never communicated by colour alone: pair it with a label, a dot, an icon or a value.

### Surfaces

| Token | Light | Dark |
| --- | --- | --- |
| Background | `#F6F5F7` | `#100D13` |
| Surface | `#FFFFFF` | `#19151D` |
| Raised surface | `#F0EEF2` | `#242029` |
| Border | `#E3E0E7` | `#302B35` |
| Text | `#19171D` | `#F8F5F7` |
| Muted text | `#68636F` | `#A8A1AA` |

Use semantic tokens rather than raw hex values in new components. Company storefront palettes are separate from the owner's light/dark app preference.

### Business storefront presets

The owner can choose a preset; GoOn recommends one by business type. The recommendation is a starting point, never a lock-in. Presets affect the storefront cover and its category visuals, not payments, forms, or the user's app theme.

| Preset | Direction | Accent | Background |
| --- | --- | --- | --- |
| Signature GoOn | Existing category visual, minimal change | Category-matched | Category-matched |
| Studio | Precise, contemporary | `#245B6A` | `#EAF3F4` |
| Market | Warm, welcoming | `#9C452F` | `#F8EFE8` |
| Atelier | Expressive, creative | `#8A4264` | `#F7ECF2` |
| Essential | Calm, reassuring | `#25694F` | `#EDF5EF` |
| Editorial | Structured, timeless | `#775E25` | `#F5F2E9` |

AI may recommend only a known preset ID. It must not emit arbitrary CSS, colours, or assets. Keep text contrast readable against every preset surface.

## Typography

Use the native platform sans-serif for app UI so iOS uses the system text rendering and Android uses its system equivalent. Hierarchy comes from weight, size and tracking, not decorative fonts. Numbers that are compared or scanned (money, counts, dates, metrics) use tabular figures.

| Role | Size | Weight | Tracking | Use |
| --- | ---: | --- | --- | --- |
| Display | 34 | Bold | −0.03em | One primary onboarding or dashboard headline |
| Screen title | 28–30 | Bold | −0.022em | Screen heading |
| Section | 21 | Semibold | −0.012em | Major content group |
| Card title | 15 | Semibold | −0.012em | Panel, card or form group heading |
| Body | 15 | Regular | 0 | Main reading and input text |
| Compact body | 12.5–13 | Regular | 0 | Dense console tables, lists, controls |
| Caption | 12 | Medium | 0 | Metadata, helper text, timestamps |
| Eyebrow | 9.5 | Bold, uppercase | +0.16em | Section kicker, never a sentence |
| Metric | 30 | Bold | −0.028em | Revenue, booking and customer totals |

Use at least 1.25 line-height for multi-line body copy and 1.45 for table cells. Respect Dynamic Type and never truncate essential values.

## Spacing, radius, elevation

- Spacing follows a 4-point grid: 4, 8, 12, 16, 24, 32, 48.
- Controls use an 8-point radius; repeated items 12; panels 16; modals 20; pills 999.
- Interactive targets are at least 44 × 44 points on touch, 32 × 32 for pointer-only icon buttons.

| Elevation | Value | Use |
| --- | --- | --- |
| Flat | none | Surfaces on canvas, table rows |
| xs | `0 1px 2px rgba(16,13,19,.05)` | Cards, inputs, secondary buttons |
| sm | xs + `0 4px 12px rgba(16,13,19,.05)` | Hovered cards, popovers |
| md | `0 10px 28px rgba(16,13,19,.09), 0 2px 6px rgba(16,13,19,.05)` | Menus, dropdowns, inline dialogs |
| lg | `0 24px 60px rgba(16,13,19,.16)` | Auth panel, modals |

Never stack heavy shadows: one elevation per component surface.

## Density

- **Comfortable (default):** 13 px body, 44–56 px rows, 20 px panel padding. Used for dashboards, forms, business pages.
- **Compact:** 12.5 px body, 40–44 px rows, 16 px toolbar padding. Used for data tables, audit logs, queues.
- The same screen must not mix both densities. Change density per surface, not per row.

## Motion

- 140 ms for small state feedback (hover, focus, active nav).
- 220 ms for transitions (menus, panels, selections).
- 320 ms for rare onboarding reveals.
- Easing: `cubic-bezier(.22, .61, .36, 1)`. Never animate layout on scroll.
- Respect reduced-motion: transitions become instant, reveals become static.

## Component library contract

- **Buttons:** primary, secondary, quiet, destructive, and icon-only. Primary is solid brand with a pressed state; secondary is white with a hairline border and a brand-line hover. Include pressed/disabled/loading states, accessible labels, and tooltips for unfamiliar icon-only actions. One primary action per view.
- **Inputs:** persistent labels, 38 px height, white surface, hairline border, brand focus ring (3 px at 16% opacity), inline validation, clear required state, preserved input after errors.
- **Cards:** repeated business entities, a genuinely framed tool, or a modal surface. Radius 12, hairline border, elevation xs. Do not nest cards.
- **Tables:** uppercase eyebrow headers, tabular numerals, hairline row separators, brand-tint row hover, one selected row treatment. On mobile, convert dense tables to labelled rows rather than shrinking text.
- **Status tags:** pill, 24 px, hairline border, 10.5 px semibold, a leading dot plus a label. Success/attention variants carry tinted surfaces; neutral carries white.
- **Empty and loading states:** every collection has an icon chip, a one-line title, one sentence of guidance and the action that resolves it. Loading uses a single consistent line or skeleton; never a spinner inside a table cell without a label.
- **Notifications:** distinguish success, warning and failure with icon, label and action; not colour alone.
- **Modals:** focused task, clear title, one primary action, predictable close affordance, elevation lg.
- **Navigation:** stable tabs for top-level workspaces, back navigation for drill-down, visible company switcher in professional mode.
- **Charts:** show units, date range and empty states; use colour plus labels or markers so colour is never the only signal.
- **Profiles:** consistent avatar, business identity, location, verification and contact hierarchy.

## Admin console

The GoOn Operations console (`admin-web`) is a compact, high-trust workspace. It applies this charter with a dark chrome sidebar and a light content canvas.

- Shell: canvas `#F6F5F7`, sidebar `#19151D`, main panel radius 16, 14 px gutter.
- Sidebar: 264 px, 36 px navigation rows, brand mark on white, active item solid brand with a soft brand shadow. Superseded nav rows stay muted, never disabled-looking unless truly unavailable.
- Top bar: 60 px, translucent white, breadcrumb 11.5 px, connection state as a bordered pill with a success dot.
- Page header: eyebrow + 30 px title + one sentence of context, actions right-aligned and limited to one primary.
- Metrics: four-up maximum, 30 px tabular value, 11.5 px label, one-line note separated by a hairline.
- Tables: compact density, uppercase 9.5 px headers, 12.5 px cells, brand-tint hover.
- Forms and filters: 38 px controls, 8 px radius, brand focus ring, consistent dropdown behaviour with keyboard navigation.

## Accessibility and localisation

- Meet WCAG AA contrast for normal text where practical; verify each storefront preset, not only the global theme. Muted text on dark chrome uses `#A8A1AA`, never `#68636F`.
- Support VoiceOver/TalkBack names, focus order, selected/disabled/loading states and reduced motion.
- Focus is always visible: 3 px brand ring with 2 px offset on every interactive element.
- Localise labels, errors, dates, numbers, currency and plural forms. Allow long translated labels to wrap.
- Never communicate status using colour alone. Preserve larger system font settings and touch target sizes.

## Implementation

- `frontend/constants/designTokens.js` is the semantic token source (colour, spacing, radius, type, elevation, motion).
- `frontend/context/ThemeContext.js` remains the user's global light/dark preference.
- `frontend/utils/businessDesignPresets.js` defines approved storefront palettes and category recommendations.
- `admin-web/src/index.css` declares the console tokens (brand, surfaces, chrome, semantic colours, radii, elevation, motion) and the native font stack.
- `admin-web/src/App.css` ends with the *charter refinement layer*, which owns typography, elevation, table, form, button and status styling for the console. Add new console styles to that layer rather than patching legacy rules above it.
- `CompanyDesignPicker` previews styles during professional company creation and from the owner's existing company workspace. The backend persists only an allowlisted `designPresetId`; legacy companies receive a sector-matched recommendation.
- `CompanyCategoryVisual` resolves the selected preset and category fallback for storefronts.
- Adopt these tokens when screens are next touched. Avoid a one-shot restyle of payment, booking and checkout flows; verify each workflow and both themes independently.

## Do and don't

- **Do** use brand colour for the primary action, the active navigation item and selection.
- **Don't** tint whole panels with the brand colour; use a brand tint at 4–8% at most.
- **Do** keep one vertical rhythm per screen (4-point grid) and align actions to the header baseline.
- **Don't** introduce new radii, shadows or font sizes outside the tables above.
- **Do** show counts and money with tabular figures and a stable unit.
- **Don't** truncate a value to make a table fit; wrap, widen or switch to labelled rows.
- **Do** pair every destructive action with a confirmation that names the object.

## Rollout

1. Creation preview and persistence of the business storefront preset.
2. Apply presets to company cover and category visuals, with automatic recommendations for legacy businesses.
3. Keep the owner-facing appearance editor available on existing business pages; add a reset-to-recommended action and verify carousel-heavy profiles.
4. Migrate shared app components to semantic light/dark tokens, then update each business workflow with visual regression and accessibility checks.
5. Add optional, reviewed image and brand-asset generation only after ownership, licensing and storage workflows are defined.
