# Owner portal shapes

How the owner portal (`controller-service/src/app/(ecom)/ecom`) draws its surfaces, so the same thing looks the same on
every page. Below 768 px [`MOBILE_UI.md`](MOBILE_UI.md) applies as well.

## The look: "Slash"

- **Ground:** a pale lavender page (`bg-surface`) with one soft coral glow in the bottom corner (`.ecom-page`, on the
  layout only). Cards are paler (`bg-surface-elevated`) and have **no frame and no shadow**: the step in tone is the edge.
  Wells inside a card go back to `bg-surface`. Only what floats (menus, dialogs, pop-ups) has a shadow.
- **One family,** the slab serif Aleo (`--font-ecom`), for everything; scripts it lacks use the reader's script font.
  Titles are larger and closer set, never heavier (`font-display font-black` is weight 500 here, `font-semibold` 550).
- **The mark "/"** (`Slash` in `_ui`, not read aloud) stands before a page title, a section title and the menu entry you
  are at. Not on card titles, not in tables.
- **Ink** (`ecom-accent-bg`, `--org-action`) for what you press: pill buttons and round icon buttons. **Orchid**
  (`org-accent-*`) only for chosen, added, current and links; coral, mint and amber only as tints that mean a state.
- **The menu** is words without icons; the entry you are at is larger.
- **The focal card** of a page (`org-glow`: the overview's wallet, a balance, a plan) is a pale card with the glow in its
  corner. One per page. The one dark surface is `org-band` (code samples, the plan to pick).
- No small capitals, no threads or rules under titles, no gradients on buttons, no icon before every line.
- Things we sell are drawn (`_ui/art.tsx`): flat shapes in the page's own colours.

Two kinds of page:

- **Public pages** (home, pricing, apps, tools, partners, help, sign-in, sign-up) win a visitor over. They may use larger
  corners, display type and motion when something first comes into view.
- **The dashboard and the sign-up wizard** are where owners work, often every day. They are calm and quick to read: the
  same place for the same thing, nothing that moves by itself.

## Corners

| What | Class |
| --- | --- |
| Buttons, chips, pills, switches, avatars, dots | `rounded-full` |
| Surfaces: card, tile, panel, table frame, empty state, dialog | `rounded-2xl` (`max-md:rounded-xl`) |
| Inside a surface: wells, choice cards, previews, pictures, fields | `rounded-xl` |
| Small marks inside: icon squares and thumbnails up to 40 px | `rounded-lg` |
| Hairlines: progress tracks, skeleton lines, code, a text link's focus ring | `rounded` |

No other corner: no `rounded-3xl`, no bracket values, no `rounded-md` or `rounded-sm`. Drawn art keeps its own: blob shapes, and devices drawn in code (a phone, a browser window).

## Surfaces

- **One card.** `Card` in `dashboard/_components/Card.tsx`; a frame built by hand uses `cardCls` from
  `dashboard/_components/surface.ts`. A tile with one figure is a `StatTile` (`tileCls`).
- **No card in a card.** Inside a card, group with space, a line (`border-t border-border-default pt-4`) or a well
  (`wellCls`: a tint, no border). A choice card the owner picks shows its choice with an ink outline and an orchid check.
- **Card title**: `cardTitleCls`, 18 px in the text colour, in sentence case. Labels over figures and columns
  use `labelCls`. No small capitals with wide letter spacing on a work page: they pull Indian scripts apart and read
  slower.

## Space

| Between | Desktop | Phone |
| --- | --- | --- |
| Page header and content | 36 (`mb-9`) | 24 |
| Sections and cards of a page | 24 (`space-y-6`) | 16 |
| Cards in a grid | 16 (`gap-4`) | 16 |
| Figure tiles in a grid | 12 (`gap-3`) | 12 |
| Inside a card: padding | 24 (`p-6`) | 16 |
| Inside a figure tile | 20 (`p-5`) | 16 |
| Inside a card: groups / rows | 16 / 8 to 12 | same |

## Type (dashboard and wizard)

| Role | Class |
| --- | --- |
| Page title | `font-display text-[1.75rem] sm:text-5xl font-black`, with the mark |
| Card title | `text-lg font-medium text-foreground` |
| Body | `text-sm`; secondary lines `text-foreground-secondary` |
| Labels | `text-sm text-foreground-muted`, sentence case; hints and dates may be `text-xs` |
| Figures | `font-display font-black tabular-nums` |

Nothing under 11 px. Public pages keep their display sizes.

## Page header

`PageHeader`: the way back (`Overview / Finance`, a link), the title, one line on what the page is for, the page's
actions at the end of the line. The way back is drawn only when it leads somewhere; a label
above a title that only names the page again is not drawn.

## Empty and loading

- Empty: `EmptyState` says what is missing, why, and the one next step, with the page's icon on a pale disc. Inside a
  card it is `bare`.
- Loading: every dashboard page that reads data on the server has a `loading.tsx` built from `Skeleton.tsx`, with the
  page's real header and card titles; only the data shimmers. No spinner for a page.

## Motion and decoration

- Dashboard: content is there at first paint. `ConsoleShell` wraps pages in `CalmMotion` (`Reveal`, `Stagger` and
  `CountUp` draw at once; other motion keeps only its fade) and marks the frame `ecom-calm`, which turns off CSS rises.
  Nothing floats or rises. Hover and press feedback stay, under 250 ms.
- Public pages and the wizard: things may rise into view once. `prefers-reduced-motion` turns all of it off.
- Kept everywhere: tints that mean a state (paid, waiting, failed). Nowhere: floating beads, dashed orbits, gradient
  fills, glow shadows.

## Words

Buttons name what happens next in plain words: "Finish payment", "Open a store", not the payment provider's steps
("Approve autopay"). No kicker line above a heading: the heading says it, and the way back names the menu group.

## Check

`controller-service/tests/app/ecom-shapes.test.ts` reads the portal's files and fails on a corner outside this list or a
floating decoration in the dashboard. The Showcase design steps (`onboard/showcase`, `onboard/_studio`, the site editor) are
being rebuilt elsewhere and are skipped until that work has landed.
