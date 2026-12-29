# Storefront theme contract

A store's theme comes from the controller studio or the admin Site Builder. Every storefront component must follow it: header, search, product cards, cart, checkout, account, modals and footer. The theme lives in CSS variables. A component follows it only if it reads those variables, so the rule is about which classes a component uses, never about which theme is live. Regenerating a theme then changes every component at once, with no per-page work.

## What a theme sets

`themeCssVars()` (`infra/shared/site-blocks/src/theme.ts`) is written on `body.site-theme` (`app-shell/RootLayout.tsx`). That covers everything inside `<body>`, overlays and toasts included.

| Theme token | Variables | Read by |
|---|---|---|
| primary, accent, neutral colour | `--c-primary-*`, `--c-accent-*`, `--c-secondary-*`, `--on-primary-500/600` | `primary-*`, `accent-*`, `secondary-*` classes |
| fonts | `--font-display`, `--font-body` | `font-display`; the body font is inherited |
| radius, button style | `--radius-card`, `--radius-button` | AI-designed sections |
| cards, inputs, buttons, badges | `--ui-card-*`, `--ui-input-*`, `--ui-btn-radius`, `--ui-badge-radius` | the `ui-*` hooks (`styles/globals.css`) |
| shadow depth | `--ui-shadow`, `--ui-shadow-raised` | `ui-card`, `ui-raised`, `ui-input` |
| heading font, case, tracking | `--ui-heading-*` | `ui-heading` |

Surfaces (`surface*`, `foreground*`, `border-*`) follow light and dark mode, not the theme. They are still the only neutrals to use: raw grays ignore both.

## Rules

1. **Colours: tokens only.** No `white`, `black`, `gray`, `slate`, `zinc`, `neutral` or `stone` classes, `dark:` variants included.

   | Instead of | Use |
   |---|---|
   | `bg-white` | `bg-surface-elevated` (cards, panels, popovers) or `bg-surface` (page) |
   | `bg-gray-50`, `bg-gray-100` | `bg-surface-secondary` |
   | `text-gray-900`, `text-black` | `text-foreground` |
   | `text-gray-600`, `text-gray-700` | `text-foreground-secondary` |
   | `text-gray-400`, `text-gray-500` | `text-foreground-muted` |
   | `border-gray-200`, `border-gray-300` | `border-border-default` |
   | `border-gray-400` | `border-border-secondary` |
   | `bg-black`, `bg-gray-900` buttons | `bg-primary-600` / `bg-accent-600` (or `bg-foreground text-surface` for a neutral solid) |
   | `hover:bg-gray-50/100` | `hover:bg-surface-secondary` |
   | `dark:bg-gray-800` and similar | delete it: the token already switches |

   - `text-white` on a brand fill is fine: `globals.css` turns it into the theme's ink colour.
   - A black scrim over a photo (`bg-black/40`, `from-black/60`) is fine.
   - Status colours (red, green, amber for stock, errors, sale) are not part of the theme. Keep them.
2. **Fields take `ui-input`.** That covers `<input>` (text-like), `<textarea>` and `<select>`, and custom selects' trigger buttons. Keep the corner and border classes the hook keys on: `rounded*`, `border`, `border-border-secondary`, `bg-surface` / `bg-surface-elevated`. A field's attached addon takes `ui-addon`.
3. **Buttons take `ui-btn`.** Any `<button>` or link styled as a button with a `rounded*` class.
4. **Cards and panels take `ui-card`.** Popovers, dropdowns, menus, sheets and modals take `ui-raised`, or `ui-card` when they sit flat. Images framed in a card take `ui-media`. Pills and badges take `ui-badge`.
5. **Headings take `ui-heading`.** Every `<h1>`–`<h3>`, and any text styled as a section title (uppercase, tracking).
6. **Shadows go through a hook.** `shadow-md` and up belong on an element that carries `ui-card`, `ui-raised`, `ui-input` or `ui-btn`, so the theme's shadow depth applies.
7. **Hooks key on utilities.** A hook only replaces a corner, border or shadow class that is already there (`:where()` keyed). Tag only elements whose matching utilities have no `sm:`/`md:`/`lg:` variant, except the product card's `sm:rounded-lg`, which is restated. Unset, every hook falls back to its utility, so admin and unthemed pages look as built.
8. **Exempt on purpose.** Put `theme-exempt: <why>` in a comment on the line, or the line above, for a deliberate exception: a photo caption on a black scrim, a brand logo colour. The vault (`components/vault`, deliberately dark) and staff areas are out of scope.

## Adding a style token

When the theme gains a style token (say `inputShadow`):

1. Add the token and its CSS variable in `styleCssVars()` (`infra/shared/site-blocks/src/theme.ts`), with a test in `infra/shared/site-blocks/tests/theme.test.ts`.
2. Add or extend a `ui-*` hook in `infra/shared/store-core/src/styles/globals.css` that reads the variable, with the utility's own value as the fallback.
3. Components already carrying the hook pick it up. Nothing else changes.

That is what makes a regenerated theme reach every component.

## Enforcement

- `npm run check:theme-classes` (`infra/scripts/check-theme-classes.mjs`, CI "Test ratchets") counts raw neutrals, unhooked fields and headings, and unhooked large shadows in `components/{visitor,shared,auth,subscriptions,payments,storefront-ai,business}`.
- `infra/scripts/theme-classes-allowlist.json` records each file's count. It only shrinks: a file going over fails, and so does a file going under until `--prune` records the new count.
- `--report <file>` lists every finding with its line.
