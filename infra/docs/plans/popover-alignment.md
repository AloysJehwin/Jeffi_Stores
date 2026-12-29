# Popups anchored to their trigger

Every popup opened from a button (menus, row actions, selects, pickers, popovers, tooltips) sits against its trigger:
a 4px gap, the matching edge lined up, below the trigger or above it when there is no room, inside the viewport, and
not clipped by the scroll pane it was opened from.

## The shared piece

- `infra/shared/store-core/src/lib/shared/anchor.ts`: placement math (`placeFloating`: side + alignment, flip to the side
  with more room, shift inside an 8px viewport margin), the fixed-position origin under a transformed ancestor, and the
  "trigger scrolled out of its pane" test.
- `infra/shared/store-core/src/hooks/useAnchoredPosition.ts`: `useAnchoredPosition(open, anchor, opts)` keeps a
  `position: fixed` element placed (scroll in any pane, resize, visual viewport, size changes), and hides it while the
  trigger is scrolled out of view. `usePopoverDismiss(open, onDismiss, anchor)`: outside press and Escape; "inside"
  follows the React tree, so a nested popup in its own portal counts as inside its parent, and Escape closes the
  innermost one only. A touch that turns into a scroll does not dismiss.
- `infra/shared/store-core/src/components/ui/Popover.tsx`: `<Popover open anchor={triggerRef} placement="bottom-end"
  onDismiss={close} className="…">`. Portals to `portalRoot()` (the ecom scope or `body`) at z-index 9999, carries
  `data-popover` and `data-side`; `sameWidth` for selects and typeaheads, `fit` to cap the height to the room,
  `portal={false}` to stay in place, `as="ul"` for listboxes.

`@floating-ui/dom` is in `node_modules` only through `@tiptap/react`, not as a dependency of ours, so the piece is
in-house (about 150 lines) rather than a new package.

Rules the migration follows: anchor to the trigger itself; `-end` when the old panel had `right-0`, `-start` for
`left-0`; drop `top-full`, `mt-*`, `bottom-*`, hand-rolled flip/clamp code and the old `z-*` (the portal needs the
high one); keep the panel's own look, keyboard handling and focus; replace a `box.contains` outside-click handler with
`onDismiss`. Lists that closed on blur or had no outside close (typeahead results, mention lists, the support
canned-reply panel whose toggle sits outside its anchor) keep that: no `onDismiss`.

## Behaviour changes

- Outside press is `pointerdown` (touch waits for the click), not `mousedown`; tests fire `pointerDown`.
- Every popup's gap is 4px (Share menu and HoverCard were 6px) and its z-index is the portal's 9999 unless it set one
  (Share 60, saved views 900, notification bell 10000, draft note 10001).
- Phones: the notification bell panel and the WhatsApp timer menu were full-width sheets under `md`; they are now
  popovers clamped to the viewport (`max-w-[calc(100vw-…)]`).
- The WhatsApp thread search list sits 4px under the field, so it is a whole rounded box instead of joining the
  field's bottom edge.
- A popup whose trigger is hidden (a second copy for another breakpoint) does not answer outside presses, so the
  visible one alone toggles.

## Before

Admin › Conversations › WhatsApp (1440×900): the "⋯" on the first chat opens upward from the button
(`absolute bottom-7 right-0`, inside the list's scroll pane), so its top ("Pin", "Archive") is clipped under the list
header and it covers the filter chips. Measured: the popup's top corners are not hit-testable.

Orders page header: Share, period picker and the filter `AdminSelect`s open below and lined up, but with 6px, 4px and
4px gaps, three positioning codes, and no flip for the period panel.

## After

Same pages, same viewport, measured headless (trigger edge vs popup edge; all four popup corners hit-testable):

| Popup | Side | Gap | Edge |
|---|---|---|---|
| WhatsApp row 1 and row 3 "⋯" | below | 4 (5 on a half-pixel trigger) | right edges equal |
| Orders Share | below | 4 | right edges equal |
| Orders period | below | 4 | right edges equal |
| Orders Status `AdminSelect` | below | 4 | both edges equal (same width) |
| Period › From date field (nested) | below | 4 | left edges equal, above the period panel |

## Inventory

Status: **moved** = placed by `Popover`/`useAnchoredPosition`; **ok** = confirmed correct as is (reason given).

### Portal + own measuring code (store-core)

| Popup | File | Before | Status |
|---|---|---|---|
| AdminSelect list | admin/AdminSelect.tsx | portal, own flip, closes on scroll | moved |
| Select / MultiSelect | ui/Select.tsx | portal, two-frame measure, own flip | moved |
| DatePicker / DateTimePicker | ui/DatePicker.tsx, ui/DateTimePicker.tsx | portal, own flip | moved |
| HoverCard | ui/HoverCard.tsx | portal, own flip, estimated height | moved |
| AdminTypeahead suggestions | admin/AdminTypeahead.tsx | portal, below only | moved |
| Advanced filter panel | admin/AdvancedFilterPanel.tsx | portal, own math | moved |
| Notification bell panel | admin/NotificationBell.tsx | portal, own math | moved |
| Page-header Share menu | admin/share/ShareMenu.tsx | portal, right-aligned, 6px, no flip | moved |
| Saved views | admin/kit/saved-views.tsx | portal, own math | moved |
| Draft request popover | admin/kit/draft-request.tsx | portal, own math | moved |
| Email composer toolbar popovers | admin/email-composer/EmailComposer.tsx | absolute, left from root rect | moved |
| Storefront CustomSelect | visitor/CustomSelect.tsx | absolute, own flip | moved |
| Labels typeahead | admin-service labels/LabelsClient.tsx | portal, fixed from input rect | moved |
| Workflow canvas context menu | controller outreach/workflows/canvas/ContextMenu.tsx | portal at cursor, estimated height | moved (virtual anchor) |

### In place, CSS only (store-core admin)

| Popup | File | Before | Status |
|---|---|---|---|
| WhatsApp chat row "⋯" menu | admin/whatsapp/app/ChatList.tsx | `bottom-7 right-0`, clipped by the list | moved |
| Assign list | admin/support/AssignMenu.tsx | `right-0 top-9` | moved |
| Message bubble menu | admin/whatsapp/app/thread/WaBubble.tsx | `top-6` left/right | moved |
| Timer menu | admin/whatsapp/app/thread/TimerMenu.tsx | `top-full`, phone full width | moved |
| Composer emoji + attach menus | admin/whatsapp/app/thread/WaComposer.tsx | `bottom-full` | moved |
| Emoji picker | admin/messaging-templates/EmojiPicker.tsx | `mt-2` | moved |
| Quick replies, slash menu | thread/composer/QuickRepliesPanel.tsx, SlashMenu.tsx | `bottom-full` | moved |
| Thread search results | thread/ThreadSearch.tsx | `top-full` | moved |
| Product picker results | thread/ProductPicker.tsx | `top-full` | moved |
| Support quick-reply popup | admin/support/SupportConversation.tsx | `bottom-12` | moved |
| Support search results | admin/support/SupportOpsPanel.tsx | `top-9` | moved |
| Template picker | admin/support/TemplatePicker.tsx | hand-rolled up/down | moved |
| WhatsApp engagement popup | admin/WhatsAppEngagement.tsx | `bottom-12` | moved |
| Team hub mention + record lists | team-hub/Composer.tsx | `bottom-full` | moved |
| Meeting people list | team-hub/MeetingForm.tsx | `top-full` | moved |
| Message action menu | team-hub/MessageBubble.tsx | `top-full` | moved |
| Drive item menu | admin/drive/DriveItems.tsx | `right-0 top-full` | moved |
| Period picker | admin/kit/period.tsx | `right-0 top-full` | moved |
| Push editor list | admin/campaigns/PushEditor.tsx | `mt-1` | moved |
| WA params picker | admin/campaigns/WaParamsForm.tsx | `right-0 mt-1` | moved |
| Add-on picker | admin/line-items/DocumentAddonPicker.tsx | `right-0 mt-1` | moved |
| Google taxonomy list | admin/GoogleTaxonomyPicker.tsx | `mt-1` | moved |
| Offer product list | admin/OffersProductPicker.tsx | `mt-1` | moved |
| Homepage product field | admin/homepage/editors/ProductPickerField.tsx | `mt-1` | moved |
| SAC suggestions | admin/tax/SacField.tsx | `mt-1` | moved |
| Tooltip | ui/Tooltip.tsx | CSS side classes, no flip | moved |

### In place, CSS only (store-core storefront and business)

| Popup | File | Status |
|---|---|---|
| Business header account menu | business/Header.tsx | moved |
| Business product share/actions menus (2) | business/ProductActions.tsx | moved |
| Product actions menu | visitor/ProductActions.tsx | moved |
| Account search results | visitor/AccountSearch.tsx | moved |
| Compare add / change pickers | visitor/CompareAddButton.tsx, CompareChangeButton.tsx, PdpCompareSection.tsx | moved |
| Products search suggestions | visitor/ProductsSearch.tsx | moved |
| Sort dropdown | visitor/SortDropdown.tsx | moved |
| User menu | visitor/UserMenu.tsx | moved |
| Vault account menu (desktop) | vault/VaultShell.tsx | moved; the phone variant is a bottom sheet (ok) |

### admin-service

| Popup | File | Status |
|---|---|---|
| Customer tag picker | customers/[id]/_components/CustomerTags.tsx | moved |
| Google Ads location search | google-ads/_components/wizard/StepBasics.tsx | moved |
| Invoice consignee / buyer search (2) | invoices/InvoicesClient.tsx | moved |
| Quotation consignee / buyer search (2) | quotations/QuotationsClient.tsx | moved |
| Messaging audience suggestions | marketing/messaging/new/page.tsx | moved |
| Meta ads creative product search | meta-ads/_components/AdCreativeDialogs.tsx | moved |
| Packing warehouse picker | orders/packing/PackingClient.tsx | moved |

### controller-service

| Popup | File | Status |
|---|---|---|
| Profitability store picker | billing/_components/profitability/StorePicker.tsx | moved |
| Access grant suggestions | team/AccessGrantsClient.tsx | moved |
| Ecom tenant switcher | ecom/dashboard/TenantSwitcher.tsx | moved |
| Owner conversation menus (2) | components/controller/support/OwnerConversation.tsx | moved |
| Tenant search | components/controller/support/TenantSearch.tsx | moved |
| Re-run from node menu | components/outreach/runs/RunPage.tsx | moved |
| Expression insert / suggestions (2) | components/outreach/workflows/ndv/ExpressionInput.tsx | moved |
| Param search picker | components/outreach/workflows/params/SearchPicker.tsx | moved |

### Confirmed correct, left as is

| What | Where | Why |
|---|---|---|
| Global search dropdowns | admin/search/AdminSearch.tsx, controller search/ControllerSearch.tsx | full width under the search field in the sticky top bar; nothing clips it, height capped to the viewport |
| Chart hover tooltips | kit/charts.tsx, RevenueTrendChart, traffic/charts, inventory and analytics charts, products catalog-overview | follow the hovered data point inside the chart; not opened from a button |
| Invoice tax pill focus hint | invoices/InvoicesClient.tsx (~2330) | keyboard twin of the pill's HoverCard (moved); non-interactive, CSS-only |
| Workflow node search | outreach/workflows/canvas/NodeSearch.tsx | a panel centred in the canvas, not anchored to a button |
| Storefront header search | visitor/SearchBar.tsx | a centred overlay; its panels flow under the field inside it |
| Hover toolbars and handles | team-hub/MessageBubble.tsx (`-top-8` reaction bar), workflows WfNode, ItemsExpressionInput | controls on the item, not popups |
| Dialogs, sheets, drawers | kit/dialog, Sheet, mobile sheets, FilterValueHelp, LineItemsSection, ScanActionPopup, RequestQuoteButton, ProductDetailClient, AdminUserActions, InsightsDrawer, ChatAppShell info pane, … | centred or edge-docked by design |
| Other `getBoundingClientRect` users | gallery zoom, slides, story viewer, site editor bridge, fly-to-cart, media seek, tag dots, form scroll | measure for something other than a popup |
