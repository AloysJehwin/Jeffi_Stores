# Warehouses, packing station, Shiprocket and Team hub

Asked on 2026-12-12 as one batch. Four features, built in rounds of at most two coding agents (memory limit), each round checked and committed on `feat/feature-release` before the next.

## Where things stand today

- **Delivery.** Delhivery is wired in directly; there is no provider layer. Admin routes call `track.delhivery.com` themselves, the `orders` columns are named `delhivery_*`, and status comes from a 10-minute poll (`delhivery_sync`). There is no Shiprocket code, and ADR 0007 rejected Shiprocket as an aggregator. That ADR is superseded for multi-carrier support by ADR 0009.
- **Warehouses.**
  - `warehouses` (document-service, tenant set) is only a shelving bin tree: no address, pincode or phone.
  - Pickup addresses live separately in `delhivery_pickup_locations`, managed by the `WarehousesCard` on the Delhivery Pickups tab.
  - Nothing links products to warehouses, and order stock deduction ignores location.
- **Packaging.** No box or package tables. Dimensions come from product fields; `packIntoCartons` estimates cartons and a shipment is always one package. Packing slips are generated, not stored, and there is no "packed" state.
- **Team.**
  - `/admin/team` and the controller's `/team` manage staff and access, not collaboration.
  - Neither app has staff chat.
  - Realtime runs over Redis pub/sub plus SSE (support inbox, `/api/admin/events`); the controller has none.
  - Calendar, Meet and Gmail code exists only in the controller workflow nodes.

## 1. Shipping providers and Shiprocket

- **Provider layer.**
  - `infra/shared/store-core/src/lib/shipping/providers/` holds a `DeliveryProvider` interface (`types.ts`), with `delhivery.ts` wrapping today's code, a new `shiprocket.ts`, and `index.ts` to pick the provider.
  - Every admin, storefront and cron caller goes through it; no raw carrier URLs remain in routes.
- **Features each provider must cover:**
  - serviceability;
  - credential check;
  - pickup locations (create, list, deactivate, default);
  - checkout rate quote;
  - forward booking (COD or prepaid, dimensions, multi-package);
  - edit and cancel;
  - reverse pickup and its tracking;
  - tracking with status mapping, including NDR and RTO;
  - status sync;
  - courier EDD;
  - pickup scheduling;
  - labels (4×6 or A4, merged);
  - billed charges against the wallet;
  - e-way bill;
  - COD remittance;
  - overview, insights and exports.
- **Shiprocket specifics.**
  - API-user email and password; the token is cached about 9 days.
  - Courier rule: recommended, cheapest or fastest, or a pinned courier.
  - Webhook at `/api/webhooks/shiprocket`, plus the poll as a fallback.
  - Order and shipment ids are stored per order.
- **Accounts.**
  - Each tenant has a provider list with one default provider.
  - A tenant can use its own credentials (`tenant_integration_credentials`, provider `shiprocket`, typed by the store in the owner portal) or the platform account (`SHIPROCKET_*` secrets).
  - Wallet billing works exactly as for Delhivery, decided per carrier: a store on its own Delhivery but the platform
    Shiprocket is charged for its Shiprocket shipments (`own_delhivery` / `own_shiprocket`, `wallet.ts` `carrier`).
- **Data.**
  - `orders.shipping_provider` (default `delhivery`) plus provider shipment ids.
  - `pickup_requests` gets `provider` and `warehouse_id`.
  - Existing `delhivery_*` columns keep their names (renaming them is a later migration).

## 2. Warehouse section (admin)

- **Entity.** `warehouses` becomes the single warehouse: code, name, contact, phone, email, address, city, state, pincode, GSTIN, default flag, active, and operating hours/cutoff.
  - A data migration copies `delhivery_pickup_locations` into it.
  - Shelving bins stay under each warehouse.
- **Provider sync.** On add or edit, the warehouse is pushed to every connected provider as a pickup location. Each push is tracked in `warehouse_provider_locations` (provider, remote name/id, status, last error, synced at), with retry and re-sync buttons.
- **Products.** `product_warehouses` holds product, variant and sub-variant against a warehouse, with is_primary and optional stock. Products can be assigned in bulk from the section or from the product form.
- **Order routing.**
  - `orders.warehouse_id` and `orders.warehouse_assigned_by` (auto or manual).
  - Auto-assign on placement goes to the warehouse holding most of the order's items. Ties go to the warehouse with stock, then the nearest pincode, then the default.
  - A store setting turns it on or off, with "assign manually" as the alternative.
  - Orders list: filters for warehouse, unassigned, and suggested warehouse differs from assigned; a bulk "assign to warehouse" action; a column for the suggested warehouse with its item count (for example 3/5).
  - Order view: the warehouse card shows the per-item split and lets staff reassign.
  - A split-shipment action is available when items span warehouses.
- **Section layout.** `/admin/warehouses` with tabs Overview, Warehouses, Products, Routing, Pickups. Overview shows KPIs such as orders per warehouse, unassigned orders and sync failures, plus attention items and insights. Scopes `warehouses:read/write`, in the Inventory nav group.
- **Delhivery Pickups tab.** `WarehousesCard` is removed. Request pickup keeps a pickup-address (warehouse) select and gains:
  - provider choice;
  - per-warehouse eligible orders;
  - package count and time slot;
  - reschedule and cancel;
  - a status poll.

## 3. Packing station (admin, outgoing orders)

- **Reference.** The "Sortwren" demo, reworked for outgoing orders.
- **Route.** `/admin/orders/packing`, tabs Bench, Dispatch, On hold. Its scopes are `packing:read/write`, plus a packer staff role preset.
- **Bench** (one order at a time):
  - Left: a queue filtered by warehouse.
  - Centre: the open box, with a card per item showing image, SKU, quantity and shelf bin. Each card is marked packed, short or damaged.
  - Right: box choice from `packaging_boxes`, plus weight entry.
  - Bottom bar: packed x/y, box, weight, and Next order.
  - Every action shows a toast with Undo.
- **Scanning.** Uses the existing `scan` code: USB or Bluetooth keyboard scanners and the camera.
  - Scanning an order number, invoice or AWB opens that order.
  - Scanning a SKU or barcode packs one unit.
  - A scan that isn't in the order warns and isn't counted.
- **Proof photos.**
  - Camera or upload, per order and per box, stored in S3 and stamped with time, packer, AWB and weight.
  - Shown on the order timeline.
  - An optional station setting requires a sealed-box photo before an order can be marked done.
- **Existing features it reuses:**
  - packing slip, GST invoice, and AWB label print via the provider layer;
  - shelf-bin pick list;
  - stock deduction on dispatch;
  - the shipped notifications;
  - COD, gift-note and order-note flags;
  - multi-box shipments (`order_packages`);
  - tasks and the audit log.
- **Hook points.**
  - **Status changes.** All side effects already live in the status PATCH, `storefront-service/src/app/api/(public)/orders/[id]/route.ts`. It deducts stock on the move to processing (taking batch and serial assignments, which the station fills from scans), numbers the invoice, and sends the shipped notifications. The station calls it rather than copying it.
  - **Booking.** The station books after sealing, through `createOrderShipment(..., {packages})` with the measured boxes, which round 1 adds.
  - **Scanning.** `POST /api/admin/scan/resolve` resolves products. The station adds AWB and shelf-bin (`display_code`) lookups.
  - **Packer role.** It needs a `packing:write` scope on station routes, so a packer doesn't need `orders:write`.
- **Dispatch.** A conveyor view moving from packed to labelled to awaiting pickup to handed over, grouped by provider and pickup.
- **On hold.** Orders short or damaged, with release or reassign actions.
- **Data.**
  - `packaging_boxes`: name, inner dimensions, tare, max weight, cost, active.
  - `order_packages`: order, box, dimensions, weight, AWB, provider, items.
  - `pack_sessions`: order, packer, status, timestamps.
  - `pack_events`: scan or mark, with undo support.
  - `pack_photos`.
  - `orders.packed_at`.

## 4. Team hub (controller and admin, separately)

- **Name and access.**
  - "Team hub" at `/admin/team-hub` and `/controller/team-hub`, so it doesn't clash with staff management in "Team & access" or Settings.
  - Admin scopes: `team_hub:read/write`.
  - Controller: a new `collab` area granted to every role.
- **Features:**
  - members directory with presence;
  - direct messages and group channels;
  - threads, mentions, reactions, edits and attachments;
  - unread counts;
  - meetings, either one-off or tied to a channel.
- **Data.**
  - Admin, tenant set (`admin-service/database/tables/team-hub.sql`): `team_channels`, `team_channel_members`, `team_messages`, `team_meetings`, `team_meeting_attendees`, and `team_google_accounts` (per-admin refresh token, encrypted with token-cipher).
  - Controller, platform-only: the same shape with a `ctl_` prefix, tied to `controller_users`.
- **Realtime.**
  - Admin: `team` frames on the existing `/api/admin/events` SSE through `pubsub.ts`.
  - Controller: a new SSE stream.
  - Both support catching up with an `after` cursor.
  - `sseStream` moves to `lib/shared/sse.ts`.
- **Google.**
  - Each member connects Google: `openid email`, `calendar.events`, `gmail.send` (sensitive scopes, not restricted, so no CASA assessment).
  - A meeting becomes a Calendar event with a Meet link, and Google sends the invites. The Meetings tab lists the member's upcoming events.
  - "Email this" sends a message or channel summary through the member's Gmail.
  - Shared Google code lives in `infra/shared/store-core/src/lib/google/` (calendar, gmail, oauth). The workflow nodes keep their own copy for now.
- **Notifications.**
  - Admin: the bell (`admin_notifications`, category `team`).
  - Controller: an in-app unread badge.
  - Email reminders before meetings, sent by cron.

## Rounds

| Round | Agent A | Agent B |
|---|---|---|
| 1 | Provider layer + Shiprocket | Team hub: shared core + admin app |
| 2 | Warehouse section + routing + pickup controls | Team hub: controller app |
| 3 | Packing station (bench, scanning, photos) | Packing station (dispatch, on hold, boxes, settings) |

After each round the main session runs tsc, lint, the unit and route/component test ratchets, conventions and graphify, then commits.

## Steps only the founder can do

1. **Shiprocket.** Create an API user in the Shiprocket panel (Settings → API). Put its email and password in the platform secrets in both clouds as `SHIPROCKET_EMAIL` / `SHIPROCKET_PASSWORD`, if the platform should have a central account. Stores type their own in the owner portal.
2. **Google for Team hub.** Create an OAuth client on the admin@ Google Cloud project and put it in secrets as `GOOGLE_TEAM_OAUTH_CLIENT_ID/SECRET`; if they are absent, the code falls back to the existing client. Add `calendar.events` and `gmail.send` to the consent screen. Until verification, it works for up to 100 test users. Submit for verification after the current review closes.
