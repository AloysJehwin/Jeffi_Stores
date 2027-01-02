# Phones

Below 768 px every page of the admin, the staff console, the owner portal, the business portal and the shop's own
components has one control size and one page order. From 768 px up nothing changes: tablets and desktops keep the sizes
shops use every day. A store's own site design (`components/visitor/{site,home,slides,brand}`, `lib/site`) keeps its look.

Why: 32 px is the height of the fields and buttons on a computer, so a page looks the same on both, stays compact, and a
button is still easy to hit (WCAG 2.5.8 asks for 24). One size and one order mean a person who knows one page knows them all. iOS zooms into a field whose text is under 16 px. Text under 11 px is
not read.

## Sizes

**One height: 32 px** for everything drawn as a box: button, icon button (32 × 32), field, select, tab, segmented bar
(the outer box; its options are 26 inside a 3 px frame, `h-segment`), stepper, pager button and main action. There is no small or
large size on phones. The number stands once, in `infra/shared/store-core/tailwind.preset.ts`.

- Use the shared classes. They read `--control-h`:
  - buttons: `control-md`, `control-sm`, `control-xs`, `control-lg`, with `control-icon` for a square;
  - inputs and selects: `field-md`, `field-sm`, `field-xs`;
  - anything else: `h-control`, `w-control`, `size-control`, `min-h-control`. With `min-h-control` a long text may take a
    second line; a rule in `globals.css` fits the padding of a one-line one to the height.
  
  The kit's controls already use them (`AdminSelect`, `FormButton`, `SegmentedControl`, `Tabs`, `ActionButton`,
  `Dialog`…).
- A control that sizes itself gets the phone size beside its own: `h-9 max-md:h-control`,
  `py-2 max-md:min-h-control max-md:items-center`, `size-7 max-md:size-control`. `h-8`, `w-8` and `size-8` are the
  32 px control size, so write `h-control`, `w-control` and `size-control` instead.
- Only `max-md:` classes change phones. A control takes no `sm:` height, because between 640 and 767 px it beats
  `max-md:`. A phone size that holds only under 640 (`max-sm:h-10`, or `min-h-11 sm:min-h-0`) moves to md:
  `max-md:h-control`, `min-h-control md:min-h-0`.
- Never write 44 for a box (`h-11`, `min-h-[44px]`): give it `max-md:h-control` beside it, or the shared class alone.
- What has no box may be taller, because its height isn't seen: bare icons 32 to 44, menu and list rows and text links on
  a line of their own 44 (`min-h-11`).
- Small marks keep their look and get a 44 px tap area: `hit-44`, or `max-md:hit-44`. It needs a
  position (`relative`, or `max-md:relative`; without one its area covers everything around it, and the check
  refuses it) and room around it. This covers:
  - copy marks, links on a line of their own, switches, checkboxes;
  - chips (legend chips are 32 high), drag handles;
  - buttons laid over a picture.
- Exceptions:
  - text links inside a sentence;
  - calendar days, colour swatches and keypad keys, which may be 40.
- Fields hold 16 px text on phones, selects of our own (`role="combobox"`) too. A rule in `globals.css` does this for
  every app.
- No text is under 11 px. In the admin, the console, the owner portal and the business portal a rule in `globals.css`
  turns `text-[9px]`, `text-[10px]` and `text-[10.5px]` into 11 px on phones; a class with its own phone size keeps it.
  Write 11 px or more in new code. A store's own design shown inside an app (a section preview) sits in a
  `data-site-design` box and keeps its sizes.
- Charts draw at the width they have. One with a fixed `viewBox` scales its labels with it, down to 5 px on a phone, so
  on phones it takes its box's width from `usePhoneWidth()` (`kit/chart-size.ts`), one unit to a pixel, with
  `PHONE_LABEL` (11) for its labels and no `min-w` that pushes it out of the card. From md up it keeps its `viewBox`.

## Page order

1. **Top bar.** Its icon buttons are bare and 44. Where a page has a sticky bar of its own (the sign-up wizard's step bar), the
   site header scrolls away on phones and only that bar stays.
2. **Header line**, at least 32: icon, title, and at most two buttons, the main action (icon-only when it has an icon)
   and "…". `PageHeader` and `DetailHeader` fold their other actions behind "…" (`ActionCorner`), a menu that works by
   keyboard. The main action takes the header's primary slot (`TabAction`, or `PrimarySlot` around an `ActionButton` or
   an outside link), so it is never folded; from md up it stands after Share. Under it at most one **status line**
   (`data-status-line`): `PageHeader`'s badges, on one line that scrolls sideways when long, or `DetailHeader`'s one chip
   that matters now (the first state, else the first status) and "+n". Facts leave the top: a page's description is
   hidden; a record's other chips, subtitle and identifiers wait in a "Details" sheet, opened by "+n" or a row of "…"
   (`DetailHeader` chooses its phone layout on the client, as the fold does).
3. **Tabs** (`TabStrip`, `Tabs`, `TabLinks`). A tab's tools (`TabActionsPortal`) go on the line under them. A stepper
   (the studios' Brief, Pages, Look, Build) shows its steps as numbers on phones, the current one with its name, with no
   connectors: one line in every language.
4. **Tools line.** The period is at the start, the tools at the end. A tab that draws its numbers before its period keeps
   the line for it with `<TabActionsHost keepLine>`.
5. **Search line** (`DataToolbar`). The field fills the line, then come the filter button and "…".
6. **KPI cards**, two columns 12 apart. Holding a card opens its settings (`widgets/Adjustable.tsx`); "Add KPI cards"
   and "Customise dashboard" are rows of a "…" menu, never buttons of their own (`data-fold-always` folds even one).
7. **Blocks**, 16 apart, 16 inside, radius 12. A card inside a card loses its frame: kit cards carry `data-card`, list
   cards `data-list-card`, and a hand-built frame adds the mark itself. A stack or grid that is wider apart on desktop adds `max-md:space-y-4` or `max-md:gap-4`; a card padded `p-5` or `p-6` adds `max-md:p-4`; `rounded-2xl` adds `max-md:rounded-xl`. A list that runs to the card's edge follows that padding (`-mx-6 -mb-6` adds `max-md:-mx-4 max-md:-mb-4`, `-m-6` adds `max-md:-m-4`) and its rows' `px-6` adds `max-md:px-4`.
8. **Sort** at the end of the list's first line, with the count at the start (`SortBar` in `kit/list-sort.tsx`, which
   `DataTable` draws; a hand-built list uses `MobileSort`, the same bar on `?sort&dir`, without the count).
9. **List cards**, 12 apart (`MobileListCard`).
   Rows that can be selected are picked like pictures in a gallery: hold a card, and while one is picked a tap picks
   the others (`TickCard` in `kit/tick-card.tsx`; `DataTable` puts it around every card of a `selectable` list). No
   checkbox column on phones; only pop-ups that exist for choosing keep their boxes.
10. **Pager.**

Buttons that end a form or a card (`ButtonRow`, dialog footers):
- one button fills the width;
- two share it;
- with more, the main one is full width and the others go two per line;
- a second choice whose words don't fit one line goes under the main button as a text link, 44 high.

Dialogs (`Dialog`, `ConfirmDialog`, `Sheet`) are bottom sheets, with the main button on the last line. A notice that
floats in a corner from md up (the wizard's welcome gift) stands in the page on phones, so it covers no button.

One pop-up at a time, on every width (`useOnePopup`):
- a menu or popover that opens closes the others; a list inside one (a select in the share form) leaves it open;
- a dialog or sheet closes them too, and is never closed by one;
- a row chosen in a "…" menu closes the menu, and what it opened hangs on "…" and gives the focus back to it;
- Esc, a tap outside or a tap on "…" closes it. The phone's back gesture leaves the page as before: pop-ups add no
  history entry.

A chat's top on phones (`admin/support/ChatTop.tsx`) is one line:
- back, picture, then the name over one status line with what matters now: closed, waiting for an agent, the reply window
  gone or ending within 3 hours, else who has the chat;
- tapping the name opens the details sheet, which holds what the top leaves out (number, channel, ticket, reply window,
  own number, the customer's language);
- then the one main action ("Join chat") and "…" with the rest (the chat language and the assignment are rows there).

A chat list's top (`ChatListHeader`) keeps its main action (`primary`: a new chat, message or meeting) and folds the others
behind "…"; under the search, the support inbox's views and channels share one line that scrolls sideways.

A note the assistant leaves at a handover takes two lines, opens with "More" and closes with "×", for this staff member
and this handover on every device; the full text stays in the details.

### The on-screen keyboard

What is typed in stays above the keyboard on every page, without work in the page (`lib/client/keyboard.ts`, mounted by
`KeyboardRoom` in the root layout). Android shrinks the page (`interactiveWidget`), on iPhones the field's layer and
scroll area get the room, and the field is scrolled clear of bars that stick to the foot.

- a bar fixed to the foot of the page carries `data-bottom-bar` or `data-foot-bar`: it goes while somebody types,
  unless the field is in it;
- a chat's message list is a `role="log"` or carries `data-chat-log`: one that shows its newest message keeps showing it;
- a layer's height is in `dvh`, never `vh` or `h-screen`.

### Notes

Every coloured note is `ClosableNote` (`components/ui`): two lines at most, "More" for the rest, "×" to close. A closed
note stays closed on this device (`id`: one per note and record, e.g. `order-paid:<id>`, so a new state shows a new note);
the support handover note is the one kept per staff member on every device. A note that stops the work itself (a failed
payment, a change waiting for an answer) is `blocking`: no "×". A note about what just happened (a phone brought back from
a form that needs a computer) closes with `onClose` and comes back the next time. Pay cards, forms and errors after an
action are no notes.

A shopper's record page (an order, a quote) starts with `RecordTop` (`components/shared`), the shop's own `DetailHeader`:
the title and its icons, then one status line with the chip that matters now, "+n" and the main action; the facts under
the title and the other chips open under "+n" (or "Details"). Wider screens show everything, as before.

## Checks

- `node infra/scripts/phone-controls.mjs [--write] [<file or folder>…]` finds buttons, links styled as buttons and fields
  that size themselves.
  - It gives them the phone size where it can decide (`--write`).
  - It lists the rest for a person: marks, positioned buttons, and class helpers it can't read.
  - A control whose size is right as it is takes `phone-controls: keep (why)` on its line or the line above.
  - It is idempotent. Run it again on a merged tree.
- `npm run check:conventions` fails a change that gives a control its own height on phones (`[control-size]`).
  - `infra/scripts/phone-controls-allowlist.json` holds what each file still has, and the count only goes down.
  - After fixing some, run `node infra/scripts/phone-controls.mjs --prune`.
- Pictures: `node infra/scripts/razer/run.mjs shots --app <app> … --widths 375 --audit --out <dir>`.
  - Then `node infra/scripts/mobile-audit.mjs <dir>/shots.json…` prints, per page, what breaks which rule, with the
    control's text and place, plus totals per rule (`--json`, `--rule`).
  - `--compare <before> <after>` shows what moved between two runs. At 1280 the answer must be nothing.
  - The top of a page: its content (the first list, table, card, chat log or `data-content` area) starts within 35% of
    the screen (`top`), under two rows of buttons, fields or chips at most, tabs not counted (`top-rows`). A coloured
    note higher than three lines has a close button (`note`).
  - `infra/scripts/mobile-audit-exceptions.json` holds the accepted exceptions, each with its reason.
  - In the shop and the business portal the store's theme sets the corners and the shop's container the edge (16 or
    more, the same both sides), and titles have no page icon. A store's own design (`cs-` blocks, `data-site-design`)
    is not audited. A flat area with no corner, border or shadow is a band of the page, not a card.

## For coding agents

- Build with kit controls or the shared classes. When something must size itself, add the `max-md:` phone size and
  leave its own classes as they are.
- After a UI change, run `node infra/scripts/phone-controls.mjs <your files>`. It should print nothing for them.
- Never change anything from 768 px up. Use logical classes only (`ms-`, `pe-`, `start-`: `npm run check:rtl`).
- Every icon button keeps its name (`aria-label`). Menus and tabs keep their roles. Focus stays visible.
