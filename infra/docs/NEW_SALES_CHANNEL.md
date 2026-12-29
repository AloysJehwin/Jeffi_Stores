# Adding a sales channel

A marketplace the store sells on (eBay, JioMart, …) is one description, one adapter and its texts. Menus, scopes,
plans, pages, routes, the webhook, the sync job, alerts, locks, filters, exports and dashboards read the description;
`infra/shared/store-core/tests/lib/marketplace/channels.test.ts` walks the list and fails where a place does not know a
channel. Amazon, Flipkart, Myntra and AJIO keep routes and pages of their own; every new channel uses the shared ones.

## Files, in this order

1. **Description**: an entry in `BUILT_IN` of `infra/shared/store-core/src/lib/marketplace/channels.ts`.
   - `id`: small letters and `_`, 2 to 16 characters (`CHANNEL_ID`; the marketplace channel columns are
     `varchar(16)` and their format checks take nothing else). It is also the order source and names the credentials row, so it never changes.
   - `name`, `orderPrefix` (three letters, unique), `provider` (`<id>_seller`), `countries` (`'IN'` = Indian stores
     only, `'all'` = every country), `connection` (`'api'`; `'file'` channels are not served by the shared routes yet),
     `brandApproval`, `subOptions`, `couriers` (`'marketplace'` = their label, `'self'` = the store's courier),
     `orders` (`'push'`, `'poll'`), `tabs` (start from Flipkart's; `conversions` only with a product standard), `plans` (`['pro', 'enterprise']`), `mark` (the
     logo: letters on a colour; the repository holds no logo files), optional `orderUrl` (`…{orderId}…`) and `images`
     (photo rules).
2. **Adapter**: a folder of its own, `infra/shared/store-core/src/lib/marketplace/<id>/`, with a `MarketplaceAdapter`
   (`adapter.ts`). Add its kit
   (the settings fields and the adapter factory) to `KITS` in `lib/marketplace/registry.ts`. Its API addresses go in
   `DEFAULTS` of `lib/marketplace/endpoints.ts`, or it starts from the neutral ones (push token header `x-push-token`).
   What the base calls besides orders, stock and documents:
   - `ack(orderIds)`: once polled orders are stored, and again for replays, in case an earlier one was lost (a channel
     that expects no acknowledgement does nothing there).
   - `pushPrices(updates)`, optional: price and MRP per SKU, sent by `POST /api/admin/marketplaces/<id>/prices` for
     listings whose price changed since it was last sent. Without it the route answers that prices go with the listing.
   - `handleEvent(event)`, optional: a push about no order (a ping, an account deletion). `afterOrder(orderId, order)`,
     optional: what the channel keeps beside an order once it is written (the currency paid in, a label address).
   - A channel-standard profile (`lib/channel-standard`) is optional: without one, listings send the store's own values.
3. **Texts** (English only; look for an existing text first):
   - `admin.marketing.marketplace.info.<id>.description`: one line on what it does (console, loading page and
     "Add a sales channel").
   - `admin.marketing.marketplace.info.<id>.needs`: what the seller needs for it (an account, which keys, from where).
   - the three scope texts `admin.core.scopes.<camelId>Read|Write|OrdersWrite` (label, description).
4. **Plans**: `('pro', '<id>:read')` … for `<id>:read`, `<id>:write`, `<id>_orders:write` in
   `controller-service/database/seeds/seed-plans.sql`, both lists, like Flipkart's.
5. **Generated files**: the sync job is in `CRON_JOBS` by itself; `infra/deploy/cron-jobs.json`,
   `infra/deploy/k8s/platform/cronjobs.yaml` and `49-routes.yaml` are rendered from it (`infra/deploy/k8s/gen-cronjobs.ts`, `gen-routes.ts`). The k8s tests fail until they
   are rendered again. The CLI manifest lists route files, so a new channel changes nothing there.
6. **Copies outside the description**: document-service does not import store-core; add the channel to `NAMES` in
   `document-service/src/lib/marketplace-guard.ts` and the list in `document-service/src/lib/invoice-stock.ts`.
   The setup guide needs a walkthrough: an entry with the channel's id in `HOW_TO` (`lib/setup-guide/how-to.ts`).

7. **Console panels** (only if the shared ones are not enough): an entry in `CHANNEL_PANELS`
   (`components/admin/marketplace/channel-panels.ts`): `files` takes the import tab, `listings` sits above the listings.

Nothing else: no route, page, menu, middleware, rate-limit, scope, lock or label file names the channel.

## What a channel gets from the description

| Where | What |
|---|---|
| `/admin/channels` | "Add a sales channel": every channel offered in the store's country with its mark, its two texts, whether it is connected, and a link for whoever holds `<id>:read` |
| `/admin/channels/<id>` | its console (the tabs of the description), with a loading page of the same shape |
| menu "Sales channels" | the channel, before "Add a sales channel", once it is connected (a `connected` credentials row of its `provider`) or was opened (site setting `sales_channels_opened`); channels nobody uses stay out |
| `/api/admin/marketplaces/<id>/…` | connection, console, orders/action, orders/[id]/document, returns/action, manifest, listings (+ submit, export, images), prices, settlements (+ import, pull), stock |
| `/api/admin/orders/[id]/marketplace/…` | one order, its actions and pickup slots (as for every channel) |
| `/api/webhooks/marketplaces/<id>` | pushes: checked through the adapter (signature) or the push token, stored, answered at once, worked on afterwards |
| `/api/cron/marketplace-sync/<id>` | every 10 minutes for stores whose plan grants `<id>:read`: polled orders (then `ack`), listing tasks, payouts, stock, alerts |
| scopes | `<id>:read`, `<id>:write`, `<id>_orders:write`; India-only scopes when `countries` is `'IN'` |
| locks | `<id>_sync`, `<id>_settlements`, `<id>_stock`, `<id>_prices`: one run of each at a time |

A channel not offered in the store's country, or unknown, is a 404 on every shared route and page.

## Testing with a fake server

- `infra/shared/store-core/tests/helpers/demo-channel.ts` registers made-up channels with `registerSalesChannel` (`demo`
  sells everywhere, `demo_in` in India only). Import it first in a test file, so modules that read the description at
  load (scopes, jobs, menus) know them. A mock factory that loads the real module (`importOriginal`) may run before the
  file's own imports: import the helper at the start of that factory too.
- `infra/shared/store-core/tests/helpers/demo-market.ts` is a fake seller API on `127.0.0.1` (tests may only talk to this
  computer) and a demo adapter that uses the whole contract; `registerDemoKit(server)` gives `demo` its kit.
- `admin-service/integration-tests/api-db/demo-channel-e2e.test.ts` goes through the shared routes against the
  database: connect, list, stock, prices, an order by push and one by poll, stock taken, label and manifest, the
  store's own courier, delivery, a return put back in stock, and the payout. Copy it for a real channel's fake server.
- The route tests under `admin-service/tests/api/admin/marketplaces/[channel]/` go over two channels each; copy one.

## The settings page

The connect panel shows the kit's fields (label, secret or not, placeholder, choices), the mode (live, sandbox,
mock) and, for push channels, the push address and token to paste at the marketplace. Every account is the store's
own: its seller account and, for OAuth, its own app keys (`lib/integrations/own-apps.ts`); there is no shared app.
A channel that signs in with a session keeps what `session()` returns in its encrypted credentials (`creds.session`),
as Myntra does.
