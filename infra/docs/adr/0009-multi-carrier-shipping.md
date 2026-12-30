# ADR-0009: Multi-carrier shipping behind a provider layer (Delhivery and Shiprocket)

- **Status**: Accepted
- **Date**: 2026-12-12
- **Authors**: engineering
- **Supersedes**: the carrier choice in ADR-0007 (single carrier, Shiprocket rejected). The own 4R label decision in ADR-0007 still stands.

## Context

ADR-0007 picked Delhivery as the only carrier and rejected Shiprocket as an aggregator. Since then stores asked to ship on their own Shiprocket account, to compare courier rates per parcel, and not to depend on one carrier's pickup coverage. Delhivery calls were spread over admin routes, storefront routes and `lib/shipping`, so a second carrier would have meant copying them.

## Decision

- One interface, `DeliveryProvider` (`infra/shared/store-core/src/lib/shipping/providers/types.ts`), with `delhivery.ts` wrapping the existing calls and `shiprocket.ts` as a client of `https://apiv2.shiprocket.in/v1/external`. Callers go through `getProvider(id)`, `providerForOrder(order)` (from `orders.shipping_provider`), `defaultProvider()` and `enabledProviders()`.
- The store default is `site_settings.default_shipping_provider` (fallback `delhivery`); an explicit `provider` in a create-shipment request wins. Shiprocket picks the courier by `site_settings.shiprocket_courier_rule` (`recommended`, `cheapest`, `fastest`, `pinned:<id>`).
- Credentials follow the Delhivery pattern. Own account: `tenant_integration_credentials` provider `shiprocket` (`{email,password}`) when `tenants.own_shiprocket` is true; platform account: env `SHIPROCKET_EMAIL` / `SHIPROCKET_PASSWORD`. Only the store owner changes this, from the ecom portal. Platform-account shipments are wallet billed, own-account ones are not.
- Each order records its carrier: `shipping_provider`, `provider_order_id`, `provider_shipment_id`, `courier_name`, `package_count`. Existing orders default to `delhivery`, so nothing is migrated.
- Status flows back by polling (`delhivery_sync` cron, now looping over carriers) and, for Shiprocket, a webhook at `/api/webhooks/shiprocket` authenticated by a shared token in `x-api-key`. Status only moves forward.
- Neither carrier takes several parcels in one shipment through our integration; packages are summed into one parcel and `package_count` keeps the count.

## Consequences

- A third carrier is one new provider file and one id in `PROVIDER_IDS`.
- Shiprocket has no per-AWB billed-charges API, so the wallet true-up applies to Delhivery only.
- Shiprocket's pickup API has no remove or default flag; "default" is our own `shiprocket_pickup_location` setting.
- The aggregator drawbacks named in ADR-0007 remain real for Shiprocket (courier can change by rule); that is why Delhivery stays the default.
