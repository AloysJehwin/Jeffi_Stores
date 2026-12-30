# Edge caching and rate limiting

Goal: a flood against the storefront never reaches the cluster. Repeated page requests are answered from CloudFront.
New ones reach the origin once and are cached after that. Traffic that cannot be cached is rate limited at the edge. A
client over a limit gets a proper 429 page or JSON body. When the origin is down, cached pages keep being served.

## Today (6 Dec 2026)

| Layer | State |
|---|---|
| CloudFront `E1M6ZFCWXAMF26` (jeffistores.in, www, forms) | Pages and `/api` use CachingDisabled. `/_next/static/*` and `/images/*` use CachingOptimized. Origin request policy is AllViewer. No WAF, no Origin Shield, no custom error pages. |
| Origin `origin.jeffistores.in` (Azure VM, k3s, Traefik) | Answers `Host: jeffistores.in` from any IP, so CloudFront can be bypassed. |
| Next pages | Every storefront page is dynamic (the root layout reads `headers()`), so it is sent as `private, no-store`. Anonymous loads set no cookies. Locale comes from the URL prefix (`/ta/products`), not a cookie. |
| Traefik | Per-IP rate limits and in-flight caps per route class (`30-edge.yaml`). The `-cf` classes (keyed on the CloudFront-set client address) cover only the :80 routes; HTTPS traffic from CloudFront, which is all of it, is keyed on the edge's address. |
| App limiter (`rate-limit.ts`) | Covers `/api/*` only. Keys on the **first** `X-Forwarded-For` entry, which the client can forge. |
| Autoscaling | Storefront HPA allows 2 to 3 pods on a single 4-vCPU node. |

## Target

```
viewer
  │
  ▼
CloudFront edge ── AWS WAF (web ACL) ─────────────── over limit → 429 (custom HTML/JSON body, Retry-After)
  │  cache hit → served from the edge (anonymous pages, images, static)
  │  miss → request collapsing, then
  ▼
Origin Shield (ap-south-1) ── one regional cache in front of the origin
  │
  ▼  X-Jeffi-Edge: <secret>, CloudFront-Viewer-Address
Traefik ── per-IP rate limit + in-flight cap (backstop) → 429
  ▼
Next middleware ── origin lock: fronted host without a valid X-Jeffi-Edge → 403
  │                app limiter (trusted client IP) → 429 JSON
  │                cacheability decision → Cache-Control for CloudFront
  ▼
storefront pods (HPA)

origin 5xx / unreachable → CloudFront serves the stale page (stale-if-error) or /edge-errors/503.html from S3
```

### A. Origin decides what is cacheable (store-core middleware)

When `EDGE_PAGE_CACHE=1`, the middleware sets
`Cache-Control: public, max-age=0, s-maxage=60, stale-while-revalidate=300, stale-if-error=86400` on a response only
when all of these hold:

- storefront host, method GET or HEAD;
- a public catalog/content path: `/products[/slug]`, `/categories…`, `/brands…`, `/about`, `/contact`,
  `/return-policy`, `/legal…`, `/p/…` (after the locale prefix is stripped). Not `/`: crawlers get every homepage
  section in the HTML while visitors load them on scroll, and the cache key has no crawler dimension;
- no session cookie (`*_sid`) and no `rsc` / `next-router-*` / `next-action` header. Documents only: RSC navigation
  payloads stay uncached in this phase;
- every query parameter is a known listing parameter (plus `sku`, which the product page renders) or a tracking
  parameter (`utm_*`, `fbclid`, `gclid`…). An unknown parameter makes the response uncacheable, so random query strings
  cannot fill the cache with junk entries. `preview` and `layout` are not on the list, which keeps site previews out;
- `CloudFront-Is-Mobile-Viewer` is present and agrees with the origin's own User-Agent reading. Phones get a different
  layout, so the device class is part of the cache key;
- `X-Forwarded-Host`, if sent, equals `Host`. Canonical, hreflang and og URLs are built from it, so a forged value
  must never be cached (the edge also strips the viewer's copy);
- the `jeffi_locale` cookie, if present, holds a real locale;
- the middleware is passing the request through (no redirect) and sets no cookie.

Next 15.5 keeps a `Cache-Control` set before render on dynamic pages (`app-page.js`: it only sets its own header
`if (!res.getHeader('Cache-Control'))`). Every other response keeps Next's `private, no-store`, so CloudFront caches
nothing it was not told to. With the flag off, behaviour is exactly as it is today.

`max-age=0` keeps browsers asking every time; they ask the edge, not us. A price or stock change is visible within
about 60 s; checkout re-prices on the server, so a stale page cannot change what is charged.

### B. CloudFront (as code: `infra/deploy/aws/edge/site-cdn.sh`)

- Cache policy `jeffi-site-pages`: TTL min 0 / default 0 / max 86400, so the origin's `s-maxage` rules. Key: `Host`
  and `CloudFront-Is-Mobile-Viewer`; the session and locale cookies (signed-in visitors get their own key, and the
  origin sends them `no-store`); all query strings except tracking parameters; gzip and brotli.
- The existing viewer-request function (`cloudfront-www-to-apex.js`) also deletes the viewer's `X-Forwarded-Host`.
- Every release already invalidates `/*` (the `cdn` job in `ci.yml`). Cached HTML names a build's chunks and Server
  Action ids, so it must not outlive the release.
- Default behaviour: `jeffi-site-pages` plus `Managed-AllViewerAndCloudFrontHeaders-2022-06`, which adds
  `CloudFront-Viewer-Address`. `/_next/static/*` and `/images/*` are unchanged. `/_next/image*` gets its own policy
  keyed on `Accept`, because the image format depends on it and CloudFront ignores `Vary`. `/edge-errors/*` is served
  from a private S3 bucket through OAC.
- Origin custom header `X-Jeffi-Edge: <secret>`, the same pattern as `mobile-cloudfront.sh`.
- Origin Shield in ap-south-1 (the origin is in Azure Central India).
- Custom error responses: 502, 503 and 504 return `/edge-errors/503.html` with status 503, error caching 10 s. Cached
  pages are served stale before this page is used.
- Request collapsing is built in for cacheable objects: N simultaneous misses for one key become one origin request.

### C. AWS WAF (web ACL on the distribution)

| # | Rule | Action |
|---|---|---|
| 1 | `AWSManagedRulesAmazonIpReputationList` | Block |
| 2 | `AWSManagedRulesKnownBadInputsRuleSet` | Block |
| 3 | `AWSManagedRulesCommonRuleSet` | Count for a week; `SizeRestrictions_BODY` stays Count (form uploads) |
| 4 | `rate-auth`: per IP, 5 min window, 100 requests; `/api/auth/*` except `/api/auth/me` (every page asks it, and many shoppers share one address of a phone network), `/api/admin/login`, `/api/forms/*` | Block → 429 JSON |
| 5 | `rate-api`: per IP, 5 min, 3000; `/api/*` | Block → 429 JSON |
| 6 | `rate-all`: per IP, 5 min, 6000; everything except `/_next/static/*` and `/images/*` | Block → 429 branded HTML |

The rate rules start in Count mode for a few days. The limits are generous because Jio and Airtel put many users
behind one carrier IP. A 429 carries `Retry-After`. The HTML body (under 4 KB, the WAF limit) has the store name, a
plain explanation, a countdown that reloads the page, and links back to the catalog. WAF evaluates before the cache, so
a blocked client costs neither the cache nor the origin.

### D. Origin lock

The lock is the secret header, checked in the store-core middleware (storefront, admin, business, controller) behind
`EDGE_ORIGIN_ENFORCE=1`. A request for a fronted host (`EDGE_FRONTED_HOSTS`: apex, www, forms) that carries
`X-Forwarded-For` or `X-Real-IP` (Traefik adds both) without a valid `X-Jeffi-Edge` gets a 403. In-cluster calls without
those headers are not affected. mobile-service is the exception: it proxies the app's API to the storefront as
`jeffistores.in` with its own `X-Forwarded-For`, so it sends `X-Jeffi-Edge` too, and the site distribution shares the
mobile distribution's secret. An IP allow list alone would not be enough: it admits every CloudFront customer,
including an attacker's own distribution.

A Traefik `cf-only` allow list (CloudFront ranges, checked by `infra/deploy/aws/edge/cloudfront-ranges.sh`) is defined but not
in any chain. It may go in only after a Traefik access log shows real CloudFront source addresses: if k3s ServiceLB
masquerades the source, the list would block the whole site.

The CloudFront hosts' HTTPS routes move to the `-cf` route classes, so Traefik's limits key on the viewer's address
(right-most `X-Forwarded-For` from a trusted CloudFront source) instead of the edge's. Today only the :80 routes use
them.

### E. Trusted client IP (app limiter)

Order: `CloudFront-Viewer-Address`, only when `X-Jeffi-Edge` matches `EDGE_ORIGIN_SECRET` (timing-safe compare; port
stripped; IPv6 aware); then `X-Real-IP` (believed to be set by Traefik from the socket; not yet confirmed on the live cluster); then the
right-most `X-Forwarded-For` entry. Until `EDGE_ORIGIN_SECRET` is set, the current lookup stays, so no rollout step
makes the limiter key on CloudFront edge IPs. A 429 from the app carries `Retry-After` and a JSON body.

### F. Request flows

| Traffic | Result |
|---|---|
| Same page hammered (anonymous) | Edge hit. The origin sees at most one request per minute per page per edge region, fewer with Origin Shield. |
| New filter or search combination | One origin request, then cached for everyone. |
| Random query strings or paths | Not cacheable, so they reach the origin, but WAF `rate-all` / `rate-api`, Traefik and the app limiter apply. |
| Login or OTP spam | WAF `rate-auth` 429, then the app's per-route OTP limits. |
| Direct to origin IP | 403 from the middleware's origin lock; Traefik's per-IP limits still apply. |
| Signed-in visitor | Own cache key, `no-store` from the origin: same as today. |
| Origin down or 5xx | Stale page for up to 24 h, else the S3 maintenance page. |

## Cost

Pay-as-you-go, which the distribution is on today.

| Item | Now (to 31 Jan 2027) | From 1 Feb 2027 (WAF simplified pricing) |
|---|---|---|
| WAF | $5 web ACL + 6 rules × $1 = **$11/month**, + $0.60 per million requests | **$7.30/month** per protected distribution + $0.60 per million |
| Origin Shield | $0.0090 per 10,000 requests that reach it (cache misses only): about $0.90 per million misses | same |
| CloudFront requests / transfer | First 10 M requests and 1 TB a month free, then $0.012 per 10,000 HTTPS requests and $0.109/GB (India) | same |
| S3 error-page bucket | under $0.01 | same |
| CloudFront Functions / Lambda@Edge | none added | none |

At about 3 M requests a month that comes to **about $12 to 14 a month now and about $9 to 10 after February**. Caching
itself costs nothing, and served hits mean fewer origin requests.

Flat-rate plans were considered. Pro ($15/month, WAF included, no overage) does not allow custom cache policies,
which section B needs; those start at Business ($200/month). Pay-as-you-go wins at this size.

## Rollout

Each step can be undone on its own; `site-cdn.sh rollback` returns the default behaviour to CachingDisabled and the WAF
rules to Count.

1. Merge the app and manifest changes with `EDGE_PAGE_CACHE` and `EDGE_ORIGIN_ENFORCE` off. Release. Nothing changes.
2. `site-cdn.sh stage` (founder runs it; it handles the secret). It creates the policies, S3 pages, the WAF ACL in
   Count mode, Origin Shield, `X-Jeffi-Edge` and `EDGE_ORIGIN_SECRET` in both clouds, the origin request policy
   switch, and the function that strips `X-Forwarded-Host`. Caching is still off.
3. Restart the storefront so the pods read `EDGE_ORIGIN_SECRET`. The limiter now keys on real viewer IPs.
4. Set `EDGE_ORIGIN_ENFORCE=1`. Check that a direct `curl --resolve jeffistores.in:443:<origin-ip>` returns 403 and
   the site still loads through CloudFront.
5. Set `EDGE_PAGE_CACHE=1`, then `site-cdn.sh cache-on`. Watch `x-cache: Hit from cloudfront` and the hit ratio. Each
   release's `/*` invalidation clears it.
6. After a few days of WAF counts, `site-cdn.sh enforce` turns the rate rules to Block.

## Risks

- A personalised server render cached for everyone. Mitigated by keying on the session cookies and sending `no-store`
  to any request that has one. The middleware is an allow list (paths, parameters), not a deny list.
- An app-router 500 thrown before the shell keeps the public header and is cached for up to 60 s. That is rare, short,
  and `stale-if-error` serves the previous good copy while one is still cached.
- A 404 for an unknown slug is cached like any page, so a product published a moment ago can 404 at the edge for
  about a minute. Featured and related rows (`ORDER BY RANDOM()`) keep one shuffle for the same minute.
- A junk `user_sid=…` cookie always misses the cache. Flood defence for that case is the WAF and the limiters.
- Error responses for `/api` that hit 502/503/504 become the HTML maintenance page; the status code is kept.
- Tenant stores on other hosts are not behind this distribution yet. Moving them means a wildcard alias, the same
  policies, and per-tenant origin routing.
