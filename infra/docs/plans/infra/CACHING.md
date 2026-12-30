# Caching

Takes repeated reads off Postgres and lets a CDN keep what is safe to keep. Code: `infra/shared/store-core/src/lib/cache/`.

## Layers

| Layer | What | Lifetime |
|---|---|---|
| In-process LRU | Copies of Redis entries, only while the invalidation subscriber is connected | 5 s, 500 entries, 4 M characters |
| Redis | The shared cache-aside entries | per entry, 1 h at most |
| Postgres | Source of truth. Stock is always read here | |

## API

- `getOrSet(key, ttlSeconds, loader, { swr, tags, local, keep, background })`: cache-aside read.
- `cachedStoreRead(namespace, args, { ttl, swr, domains, keep }, loader)`: the same for the current store. `args` must hold everything the result depends on besides the store. The loader may not read cookies, headers or the signed-in user.
- `invalidateTag(tag)` / `invalidateTags(tags)`: call after the write has committed. Never throws.
- `onInvalidate(handler)` and `listenForInvalidations()`: for caches kept elsewhere in a process.

## Keys

```
jc:1:<release>:e:<scope>:<namespace>:<sha256 of args, 32 hex>   entry
jc:1:t:store:<scope>:<catalog|settings|site>                    tag token
jc:1:t:global:plans                                             tag token
jc:1:invalidate                                                 pub/sub channel
```

- `jc:1` is the layout version. `<release>` is the first 12 characters of `NEXT_PUBLIC_GIT_SHA`, so a deploy never reads rows shaped by another build.
- `<scope>` is the tenant id, or `platform` when there is no tenant context. A write by either `platform` or the flagship tenant id bumps both names.
- Key segments are limited to `[A-Za-z0-9_.-]`, so one scope cannot spell another.
- A store's own pod that has not resolved its store caches nothing.

## Behaviour

- **Single flight:** concurrent misses in a process share one load. Host resolution does the same for the control-plane lookup.
- **Stale while revalidate:** past the TTL and within `swr`, the old value is served while one load refreshes it, inside the same tenant context.
- **Jitter:** each TTL is spread by 10 % either way.
- **Not stored:** `null`, values the `keep` check rejects (empty listings and rows), and values over 300,000 characters.
- **Invalidation:** each tag holds a random token. An entry records the tokens it was loaded under and is used only while they all match. A bump therefore voids stale-while-revalidate copies and loads that were running during the write. The same bump is published, and every replica drops its in-process copies.
- **Redis down or slow** (200 ms command timeout): the read goes to the database and one line is logged per minute. A bump that could not be sent is kept, that tag is read from the database in this process, and the bump is retried with backoff and on reconnect. After a subscriber reconnect the process drops everything it holds.
- **No `REDIS_URL`:** nothing is cached and nothing is invalidated.
- **Kill switch:** `CACHE_DISABLED=1` sends every read to the database. Invalidation still runs, so switching back on is safe.

## What is cached

| Namespace | Read | TTL / SWR (s) | Voided by | Notes |
|---|---|---|---|---|
| `listing.products` | storefront product listing | 60 / 60 | `catalog` | stock re-read on every hit |
| `listing.facets` | filter panel counts | 120 / 300 | `catalog` | "in stock" count re-read |
| `listing.categories`, `listing.brands`, `listing.banners` | listing shell | 120 / 300 | `catalog` | |
| `listing.offers` | offer chips | 60 / none | `catalog` | offers open and close by the clock |
| `product.page` | product row, media, FAQs | 60 / 60 | `catalog` | stock of product, variants and sub-variants re-read |
| `product.related` | a product page's related products | 300 / 600 | `catalog` | picked at random, so a recent pick serves; stock re-read |
| `home.categories`, `home.showcase`, `home.brands` | home sections | 120 / 300 | `catalog` | |
| `home.row` | home product rows | 60 / 60 | `catalog` | stock re-read; best sellers read through |
| `global:plans` | plan list on `ecom` pages | 60 / 60 | `global:plans` | only callers that pass `{ cached: true }` |
| site controls (in process) | store settings | existing TTL | `settings` | now cleared across replicas |
| site pages and theme (in process) | Site Builder | existing TTL | `site`, `settings` | now cleared across replicas |
| host → tenant (in process) | `tenant-registry/host-resolution.ts` | 60 | TTL only | single flight added |

A listing page is keyed only when its parameters are bounded: at most one of `category`, `brand` or `offer` (one value, no list), `page` 1 to 5, a known `sort` other than stock, and `dir`/`order`. `view` is ignored. Anything else reads through.

**Never cached:** stock, search and attribute-filter listings, hero slides, the offer slider, deal of the day, API key lookups, any plan read that charges or validates, and anything per user (cart, account, checkout, prices for a business account).

**Host resolution stays in process** on purpose: the controller, which changes tenants, does not share a Redis with the store pods, so a longer shared cache could not be voided.

## Invalidation map

`lib/shared/db.ts` inspects every statement run through `query()`, `getClient()` and `withTransaction()`. An `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE` or `MERGE` on a table below bumps the writing store's tag once the transaction ends. A new writer needs nothing extra. A new cached table needs a line in `lib/cache/write-hook.ts`.

| Domain | Tables |
|---|---|
| `catalog` | `products`, `product_variants`, `product_sub_variants`, `product_images`, `variant_images`, `product_units`, `product_media`, `product_faqs`, `categories`, `brands`, `product_offers`, `product_offer_items` |
| `settings` | `site_settings` (rows whose key starts `cron_` are ignored) |
| `site` | `site_pages`, `site_theme`, `homepage_sections`, `hero_slides` |
| `global:plans` | explicit: `api/(admin)/admin/ecom/compute-pricing/route.ts` after `UPDATE plans` |

Covered this way: admin actions and routes, store-core catalog, order and stock libraries, storefront routes, controller product import, and draft publishing (`mergeAndPublish`).

### Writers that do not invalidate (bounded by TTL + SWR)

| Writer | Writes | Why it is acceptable |
|---|---|---|
| document-service: `admin/invoices/edit.ts`, `admin/po/receive.ts`, `lib/inventory.ts`, `lib/shelf.ts` | stock, cost price | stock is never served from cache; cost price is not public. The service has no Redis |
| controller provisioning `seed.ts`, `seed-settings.ts` | a new store's first rows | uses `tenantAdminPool`; the store has no cache yet |
| any process on a different Redis (the controller writing into a store tenant's database) | whatever it changes | the bump reaches only the writer's own Redis |
| new order lines | "total sold" on cards | not worth voiding the catalog per order |
| database functions (view counts, search vectors) | not shown from cache | |
| release SQL, including `seed-plans.sql` | seeds | the release is part of the key |
| manual SQL | anything | wait out the TTL or restart the pods |

The longest stale window for a missed bump is about 7 minutes (categories and brands: 120 s + 300 s, plus jitter). Everything else is about 2 minutes.

## HTTP caching

Rules live in `infra/shared/store-core/next.cache-headers.js` and are added by `next.base.js`. Next's own defaults already cover the rest.

| Response | `Cache-Control` | Set by |
|---|---|---|
| Pages (all apps; they are dynamic) | `private, no-cache, no-store, ...` | Next |
| `/_next/static`, `/_<app>/_next/static` | `public, max-age=31536000, immutable` | Next |
| `/_next/image` | long `max-age`, 1 year minimum | Next config (`minimumCacheTTL`) |
| `robots.txt`, `sitemap.xml` | `public, max-age=0, must-revalidate` | Next |
| admin, business, controller `/api/*` | `private, no-store` | rules |
| storefront personal API areas | `private, no-store` | rules |
| event streams | `private, no-store, no-transform` | rules (a test checks every stream route) |
| storefront `/api/products/listing`, `/api/home`, legal, feed | as their routes set them | routes |
| public-api `/v1/pricing`, `/openapi.json` | `public, max-age=300` + `ETag` | `public-api-service/src/cache-headers.ts` |
| public-api other `/v1/*`, `/d/*` | `private, no-store`, unless the route set one | same |

**These config rules override a route's own header.** A route in a covered area that needs another value must be excluded from the rule.

### Anonymous shop pages (off by default)

A build with `CDN_PUBLIC_PAGES=1` also sends:

- `public, max-age=0, s-maxage=60, stale-while-revalidate=300` and `Vary: User-Agent` on `/`, `/products[/:slug]`, `/categories[/:slug]`, `/brands[/:slug]`, `/about`, `/contact`, `/return-policy`, `/legal[/:slug]`, `/p/:slug`;
- `public, max-age=0, s-maxage=3600, stale-while-revalidate=86400` on `robots.txt` and `sitemap.xml`.

Not sent when the request carries a session cookie (`user_sid`, `business_sid`, `session_id`, `admin_sid`, `staff_sid`, `owner_sid`, `controller_sid`), an `RSC` header or `?preview=`, or on a host that is not a shop.

It is a build-time setting. **Do not turn it on until the CDN policy below is in place**: with the wrong cache key a CDN would show one store's page on another, or a phone page on a desktop. Pages then show price and stock up to about 6 minutes old; cart and checkout still check both. ISR is not used: the store comes from the host, which a prerendered page cannot see.

Not done: locale-prefixed paths (`/hi/...`) are not in the page list. Add them once the i18n routes are merged. No ETag on dynamic pages or storefront APIs: Next does not hash streamed output, and hashing it ourselves would cost more than it saves.

## CloudFront recommendation

A document only; nothing in AWS was changed. The live distributions are configured by hand and could not be read while writing this, so compare before applying.

### Cache key

Every behaviour that caches HTML must key on:

| Part | Values | Why |
|---|---|---|
| `Host` | | the store is chosen from it. Forwarding it only in the origin request policy would share one entry across stores |
| Query strings | all | filters, pages, `_rsc` |
| Cookies | the seven session cookies above and `cert_portal`, `vault_sid` | a signed-in visitor must never be given the anonymous entry, and the other way round |
| Headers | `RSC`, `Next-Router-Prefetch`, `Next-Router-State-Tree`, `Next-Router-Segment-Prefetch`, `Next-Url` | the same URL answers with HTML or an RSC payload |
| Device class | a CloudFront Function that sets, say, `x-device-class` from `User-Agent` using the same rule as `lib/traffic/user-agent.ts` | the server renders a different page for phones. Forward `User-Agent` to the origin, but do not key on its raw value |

The locale is part of the path, so it needs no cookie or header in the key.

### Behaviours

| Path | Policy | TTL (min / default / max) | Forwarded to origin |
|---|---|---|---|
| `/_next/static/*`, `/_*/_next/static/*` | cache, compress | 1 d / 1 y / 1 y | nothing |
| `/_next/image*` | cache; key `url`, `w`, `q`, `Accept`, `Host` | 0 / 1 d / 1 y | the same |
| `/images/*`, `/screenshots/*`, icons | cache | 0 / 1 h / 1 d | `Host` |
| media CDN (uploads; names never reused) | cache | 1 d / 1 y / 1 y | nothing |
| `/api/*`, `/account/*`, `/cart*`, `/checkout*`, `/pay/*`, `/auth/*` | `CachingDisabled` | 0 / 0 / 0 | everything |
| admin, business, controller, vault, forms and document hosts | `CachingDisabled` | 0 / 0 / 0 | everything |
| public API host: `/v1/pricing`, `/openapi.json` | cache; key `Host`, query strings | 0 / 0 / 1 h | `Host` |
| public API host: everything else | `CachingDisabled` | 0 / 0 / 0 | everything |
| default (shop pages) | the cache key above | 0 / 0 / 1 d | all cookies, all query strings, all viewer headers |

- Minimum and default TTL must be 0, so a response without `Cache-Control` is never kept.
- The maximum TTL also caps `stale-while-revalidate`, hence 1 day on the default behaviour; the origin's header decides within it.
- CloudFront keeps `Set-Cookie` with a stored object, so a public page must never set a cookie. Shop pages set none today: check before adding one in middleware.
- `/api/products/listing` and `/api/home` send `s-maxage` but sit under `/api/*` here. Give them a behaviour of their own only after checking they do not vary by `Authorization`.
- Allow all methods: server actions are `POST`.
- Set the error caching minimum TTL to 0 for 4xx and 5xx.
- On deploy, invalidate `/*` (the release job already does for the current distribution). Hashed assets need no invalidation, but keeping old ones reachable helps open tabs.
- Turning page caching off in a hurry: switch the default behaviour to `CachingDisabled` and invalidate. No build needed.

## Operating notes

- **Redis size.** The flagship Redis is 96 MB, `volatile-lru`, append-only, and also holds OTPs and locks. Cache entries have TTLs, so under pressure any of them can be evicted, OTPs included. Give it more memory, or point `CACHE_REDIS_URL` at a separate instance, before heavy traffic. Watch `evicted_keys`.
- **Processes.** Only processes with a Redis URL cache or invalidate. A writer and its readers must use the same Redis: if `CACHE_REDIS_URL` is set, set the same value on every app of that store.
- **Rolling deploys** run two releases side by side with separate entries and shared tag tokens, so a write voids both.

## Settings

| Variable | Default | Effect |
|---|---|---|
| `CACHE_DISABLED` | unset | `1` reads the database every time |
| `CACHE_REDIS_URL` | `REDIS_URL` | a separate Redis for the cache |
| `CDN_PUBLIC_PAGES` | unset | build time; `1` lets a CDN keep anonymous shop pages |
