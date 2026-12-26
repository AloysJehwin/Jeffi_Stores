# Adding a sales channel

A marketplace the store sells on (eBay, JioMart, …) is one description, one adapter, its texts and its logo. Menus,
scopes, plans, the console, routes, the webhook, the sync job, alerts, locks, filters, exports and dashboards read the
description; `packages/store-core/tests/lib/marketplace/channels.test.ts` walks the list and fails where a place does
not know a channel. Flipkart, Myntra and AJIO keep routes and pages of their own; every new channel uses the shared ones.

## Files, in this order

1. **Description**: an entry in `BUILT_IN` of `packages/store-core/src/lib/marketplace/channels.ts`.
   - `id`: small letters and `_`, 2 to 16 characters, so every table's format check takes it. It is also the order
     source and the credentials row, so it never changes.
   - `name`, `orderPrefix` (three letters, unique), `provider` (`<id>_seller`), `countries` (`'IN'` = Indian stores
     only, `'all'` = every country), `connection` (`'api'`; `'file'` channels are not served by the shared routes yet),
     `brandApproval`, `subOptions`, `couriers` (`'marketplace'` = their label, `'self'` = the store's courier),
     `orders` (`'push'`, `'poll'`), `tabs` (start from Flipkart's), `plans` (`['pro', 'enterprise']`), `mark` (logo
     letters and colour), optional `orderUrl` (`…{orderId}…`) and `images` (photo rules).
2. **Adapter**: `packages/store-core/src/lib/marketplace/<id>.ts`, a `MarketplaceAdapter` (`adapter.ts`). Add its kit
   (the settings fields and the adapter factory) to `KITS` in `lib/marketplace/registry.ts`. Its API addresses go in
   `DEFAULTS` of `lib/marketplace/endpoints.ts`, or it starts from the neutral ones (push token header `x-push-token`).
3. **Texts** (English only): `admin.marketing.marketplace.info.<id>.description` (one line: what it does) and the
   three scope texts `admin.core.scopes.<camelId>Read|Write|OrdersWrite` (label, description). Look for an existing
   text first.
4. **Plans**: `('pro', '<id>:read')` … for `<id>:read`, `<id>:write`, `<id>_orders:write` in
   `controller-service/database/seeds/seed-plans.sql`, both lists, like Flipkart's.
5. **Generated files**: the sync job is in `CRON_JOBS` by itself; `deploy/k8s/platform/cronjobs.yaml` and
   `49-routes.yaml` are rendered from it (`deploy/k8s/gen-cronjobs.ts`, `gen-routes.ts`). The k8s tests fail until they
   are rendered again.
6. **Copies outside store-core**: document-service does not import store-core; add the channel to `NAMES` in
   `document-service/src/lib/marketplace-guard.ts` and the list in `document-service/src/lib/invoice-stock.ts`.
   The finance pages (`admin-service/src/app/(admin)/admin/financial/_components/OverviewTab.tsx`,
   `MarketplaceSettlementsTab.tsx`) keep a colour, path and label per channel; their lane adds the line.

Nothing else: no route, page, menu, middleware, rate-limit, scope, lock or label file names the channel.

## What a channel gets from the description

| Where | What |
|---|---|
| `/admin/channels/<id>` | its console (the tabs of the description) |
| `/api/admin/marketplaces/<id>/…` | connection, console, orders/action, orders/[id]/document, returns/action, manifest, listings (+ submit, export, images), settlements (+ import, pull), stock |
| `/api/admin/orders/[id]/marketplace/…` | one order, its actions and pickup slots (as for every channel) |
| `/api/webhooks/marketplaces/<id>` | pushes: checked through the adapter (signature) or the push token, stored, answered at once, worked on afterwards |
| `/api/cron/marketplace-sync/<id>` | every 10 minutes for stores whose plan grants `<id>:read`: polled orders, listing tasks, payouts, stock, alerts |
| scopes | `<id>:read`, `<id>:write`, `<id>_orders:write`; India-only scopes when `countries` is `'IN'` |

A channel not offered in the store's country, or unknown, is a 404 on every shared route.

## Testing with a fake server

- `packages/store-core/tests/helpers/demo-channel.ts` registers made-up channels with `registerSalesChannel`; import it
  first in a test file, so modules that read the description at load know them. `registerMarketplaceKit(id, kit)`
  gives such a channel its adapter.
- The route tests under `admin-service/tests/api/admin/marketplaces/[channel]/` go over two channels each; copy one.
- End to end: a fake server for the marketplace's API on `127.0.0.1` (tests may only talk to this computer), the
  adapter pointed at it through the endpoints override, and a database test from connect to payout (see the demo
  channel's test).

## The settings page

The connect panel shows the kit's fields (label, secret or not, placeholder, choices), the mode (live, sandbox,
mock) and, for push channels, the push address and token to paste at the marketplace. Every account is the store's
own: its seller account and, for OAuth, its own app keys (`lib/integrations/own-apps.ts`); there is no shared app.
