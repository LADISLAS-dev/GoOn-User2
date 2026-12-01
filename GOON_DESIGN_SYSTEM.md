# GoOn Design System

## Product principle

GoOn is an operational workspace, not a marketing landing page. The interface should feel calm, premium, fast to scan, and dependable. Brand expression belongs in the business storefront; the owner's workspace stays consistent so switching between companies never changes how core actions work.

## Color

### App brand

- GoOn brand: `#8B2FC9`; pressed state: `#6A1FA0`.
- Success: `#157347`; warning: `#9A5B00`; danger: `#B42318`; information: `#245B6A`.
- Use the brand accent for the primary action and current navigation state, not for every surface.

### Surfaces

| Token | Light | Dark |
| --- | --- | --- |
| Background | `#F6F5F7` | `#100D13` |
| Surface | `#FFFFFF` | `#19151D` |
| Raised surface | `#F0EEF2` | `#242029` |
| Border | `#E3E0E7` | `#302B35` |
| Text | `#19171D` | `#F8F5F7` |
| Muted text | `#68636F` | `#A8A1AA` |

Use semantic tokens rather than raw hex values in new app-wide components. Company storefront palettes are separate from the owner's light/dark app preference.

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

AI may recommend only a known preset ID. It must not emit arbitrary CSS, colors, or assets. Keep text contrast readable against every preset surface.

## Typography

Use the native platform sans-serif for app UI so iOS uses the system text rendering and Android uses its system equivalent. Use weight and spacing, not decorative fonts, to create hierarchy.

| Role | Size | Weight | Use |
| --- | ---: | --- | --- |
| Display | 34 | Bold | One primary onboarding or dashboard headline |
| Screen title | 28 | Bold | Screen heading |
| Section | 21 | Semibold | Major content group |
| Subtitle | 17 | Semibold | Card or form group heading |
| Body | 15 | Regular | Main reading and input text |
| Caption | 12 | Medium | Metadata, helper text, timestamps |
| Metric | 30 | Bold | Revenue, booking, and customer totals |

Use at least 1.25 line-height for multi-line body copy. Respect Dynamic Type and avoid truncating essential values.

## Layout and interaction tokens

- Spacing follows a 4-point grid: 4, 8, 12, 16, 24, 32, 48.
- Controls use an 8-point radius; repeated items use 12; major panels use 16; modals use 20.
- Interactive targets are at least 44 by 44 points. Keep loading, empty, error, disabled, and success states explicit.
- Motion is purposeful: 140 ms for small state feedback, 220 ms for transitions, and 320 ms for rare onboarding reveals. Respect reduced-motion settings.
- Use one clear primary action per view. Destructive actions are visually distinct and require confirmation when irreversible.

## Component library contract

- Buttons: primary, secondary, quiet, destructive, and icon-only. Include pressed/disabled/loading states, accessible labels, and tooltips for unfamiliar icon-only actions.
- Cards: use for repeated business entities, a genuinely framed tool, or a modal surface. Keep corners at 12 points or less by default; do not nest cards.
- Navigation: stable tabs for top-level workspaces, back navigation for drill-down, and a visible company switcher in professional mode.
- Forms: persistent labels, useful keyboard types, inline validation, clear required state, and preserved input after errors.
- Tables and lists: prioritize alignment, comparison, sorting, and scan speed. On mobile, convert dense tables to labeled rows rather than shrinking text.
- Charts: show units, date range, and empty states; use color plus labels or markers so color is never the only signal.
- Notifications: distinguish success, warning, and failure with icon, label, and action; do not rely on color alone.
- Modals: focused task, clear title, one primary action, and a predictable close affordance.
- Profiles: consistent avatar, business identity, location, verification, and contact hierarchy.

## Mobile experience

- Onboarding: short steps with progress, optional fields deferred, and an editable summary before saving.
- Business creation: manual path always available; AI suggestions are a draft. The style picker previews the actual cover, marks the sector recommendation, and allows an explicit alternative.
- Dashboard: show today's operational state first, then time-bounded metrics and prioritized actions. Provide loading and no-data states.
- Assistant: company-scoped context, source/evidence on analytics, and separate review/approve/reject controls for every proposed change.
- Invoices, inventory, CRM, and analytics: retain consistent navigation and form controls; optimize for repeated workflows, not decorative hero content.

## Accessibility and localization

- Meet WCAG AA contrast for normal text where practical; verify each storefront preset, not only the global theme.
- Support VoiceOver/TalkBack names, focus order, selected/disabled/loading states, and reduced motion.
- Localize labels, errors, dates, numbers, currency, and plural forms. Allow long translated labels to wrap.
- Never communicate status using color alone. Preserve larger system font settings and touch target sizes.

## Implementation and migration

- `frontend/constants/designTokens.js` is the semantic app token source for new components.
- `frontend/context/ThemeContext.js` remains the user's global light/dark preference.
- `frontend/utils/businessDesignPresets.js` defines approved storefront palettes and category recommendations.
- `CompanyDesignPicker` previews styles during professional company creation and from the owner's existing company workspace. The backend persists only an allowlisted `designPresetId`; legacy companies receive a sector-matched recommendation.
- `CompanyCategoryVisual` resolves the selected preset and category fallback for storefronts.
- Adopt these tokens when screens are next touched. Avoid a one-shot restyle of payment, booking, and checkout flows; verify each workflow and both themes independently.

## Rollout

1. Creation preview and persistence of the business storefront preset.
2. Apply presets to company cover and category visuals, with automatic recommendations for legacy businesses.
3. Keep the owner-facing appearance editor available on existing business pages; add a reset-to-recommended action and verify carousel-heavy profiles.
4. Migrate shared app components to semantic light/dark tokens, then update each business workflow with visual regression and accessibility checks.
5. Add optional, reviewed image and brand-asset generation only after ownership, licensing, and storage workflows are defined.
