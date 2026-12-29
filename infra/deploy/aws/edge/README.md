# Site edge: caching, WAF, origin lock

Runbook for `infra/docs/plans/EDGE_CDN_RATE_LIMITING.md` on the site distribution (`E1M6ZFCWXAMF26`: jeffistores.in, www,
forms). Only the `cdn` job (below) touches it from CI; the founder runs `site-cdn.sh` with an AWS login (and `az login`
for `stage`).

| File | What |
|---|---|
| `site-cdn.sh` | `plan`, `stage`, `cache-on`, `enforce [common]`, `rollback`. `plan` is read-only and prints what each step would change. |
| `site-cdn-edit.py` | The JSON edits behind it (no network; run as `python3 -I`): cache policies, distribution, web ACL, secret merge. |
| `waf/acl.json`, `waf/rules/*.json` | The web ACL `jeffi-site` (CLOUDFRONT scope, us-east-1), one rule per file, priorities 10 to 60. |
| `pages/429.html`, `429.json`, `503.html` | The WAF's 429 bodies (inline in the ACL, 4 KB limit) and the S3 maintenance page behind 502/503/504. |
| `../cloudfront-www-to-apex.js` | The viewer-request function: www redirect, and it deletes the viewer's `X-Forwarded-Host`. `stage` publishes it. |
| `cloudfront-ranges.sh` | `check` / `print`: AWS's `CLOUDFRONT_ORIGIN_FACING` prefixes against the manifests. |

Origin side: `infra/deploy/k8s/gen-routes.ts` (the CloudFront hosts on `-cf` chains), `platform/30-edge.yaml` (`cf-only`,
defined but not attached), `platform/40-store-services.yaml` (`EDGE_PAGE_CACHE`, `EDGE_ORIGIN_ENFORCE`).

## Rollout order

Each step undoes on its own. Run `bash infra/deploy/aws/edge/site-cdn.sh plan` first at any point.

1. **Release with the flags off** (`EDGE_PAGE_CACHE=0`, `EDGE_ORIGIN_ENFORCE=0`). Traefik now keys its rate limits on
   the viewer address for apex, www and forms; nothing else changes at the edge.
2. **`site-cdn.sh stage`.** Creates or updates, in this order: `EDGE_ORIGIN_SECRET` (kept if either cloud has one), the
   private bucket `jeffi-edge-pages` with the 503 page (OAC, readable by this distribution only), the origin access
   control, the cache policies `jeffi-site-pages` and `jeffi-site-images` (created, not attached), the web ACL
   `jeffi-site` (rate rules in Count, the two AWS baseline rules in Block), the viewer function (published at once, no
   distribution deploy), then the distribution: `X-Jeffi-Edge` origin header, Origin Shield (ap-south-1), the origin
   request policy that forwards the CloudFront viewer headers, the S3 origin and the `/edge-errors/*` behaviour, the
   function on every behaviour that goes to the site origin, the ACL. The default behaviour keeps CachingDisabled. It
   prints the whole plan and asks before writing.
3. **Restart the flagship storefront, admin, business and controller pods** so they read `EDGE_ORIGIN_SECRET` (it
   arrives with `jeffi/store`, `jeffi-store` in Key Vault; the controller reads `jeffi/production`). The limiter then
   keys on the real viewer address. Until then it behaves as before. If `stage` warned about the mobile secret, fix that
   and restart mobile-service too.
4. **Set `EDGE_ORIGIN_ENFORCE=1`** (storefront, admin, business, controller) and release. Check that a request that
   skips CloudFront is refused, the site still loads through it (Verifying, 3) and the app's catalogue still loads.
5. **Set `EDGE_PAGE_CACHE=1`**, release, then **`site-cdn.sh cache-on`**: default behaviour to `jeffi-site-pages`,
   `/_next/image*` to `jeffi-site-images`, 502/503/504 to `/edge-errors/503.html` (status kept, cached 10 s). All
   methods stay allowed on the default behaviour, which page server actions need.
6. **After the WAF counts look right, `site-cdn.sh enforce`**: rate rules Block with the 429 pages.
   `enforce common` also moves the AWS common rule set to Block (`SizeRestrictions_BODY` stays Count).

The `cdn` job in `.github/workflows/ci.yml` already runs `create-invalidation --paths '/*'` and waits for it after every
release. With caching on, each release therefore starts from an empty edge cache, and deploys never serve a page built
by the old version.

## Rollback

```bash
bash infra/deploy/aws/edge/site-cdn.sh rollback
```

Default behaviour back to CachingDisabled, `/_next/image*` removed, rate and common rules to Count. The two AWS
baseline rules, the secret, Origin Shield, the bucket, the policies and the viewer function stay (they change no
traffic that matters). To stop all caching at the origin as well, set `EDGE_PAGE_CACHE=0` and release; cached copies
expire within a day (`MaxTTL` 86400) or after an invalidation
(`aws cloudfront create-invalidation --distribution-id E1M6ZFCWXAMF26 --paths '/*'`). If a request that should pass
is answered 403 by the app, set `EDGE_ORIGIN_ENFORCE=0` and release first: the secret, the header and the pods have to
agree again before it goes back on.

## Verifying

```bash
# 1. caching: the second request is a hit (the origin sends s-maxage only on anonymous catalog pages)
curl -sI https://jeffistores.in/products | grep -i '^x-cache\|^age\|^cache-control'
curl -sI https://jeffistores.in/products | grep -i '^x-cache'      # Hit from cloudfront

# 2. a signed-in browser is never served a shared copy: x-cache is Miss from cloudfront, cache-control is no-store

# 3. origin lock (EDGE_ORIGIN_ENFORCE=1): straight at the origin IP, no X-Jeffi-Edge header
curl -s -o /dev/null -w '%{http_code}\n' --resolve jeffistores.in:443:<origin-ip> https://jeffistores.in/   # 403
curl -s -o /dev/null -w '%{http_code}\n' https://jeffistores.in/                                          # 200 via CloudFront

# 4. a forged X-Forwarded-Host never reaches a page: it is deleted at the edge
curl -s -H 'X-Forwarded-Host: evil.example' https://jeffistores.in/ | grep -ci 'evil.example'            # 0

# 5. WAF counts per rule (Count mode shows what Block would do)
aws cloudwatch get-metric-statistics --region us-east-1 --namespace AWS/WAFV2 --metric-name CountedRequests \
  --dimensions Name=WebACL,Value=jeffi-site Name=Rule,Value=jeffi-rate-auth Name=Region,Value=Global \
  --start-time "$(date -u -v-1d +%FT%TZ)" --end-time "$(date -u +%FT%TZ)" --period 3600 --statistics Sum
```

Rule metric names: `jeffi-rate-auth`, `jeffi-rate-api`, `jeffi-rate-all`, `jeffi-aws-common-rules`,
`jeffi-aws-ip-reputation`, `jeffi-aws-known-bad-inputs`. Sampled requests are in the WAF console under `jeffi-site`.
Look at `rate-auth` and `rate-all` before `enforce`: an office or a mobile carrier behind one NAT address is the false
positive to look for. A 429 from the WAF has `Retry-After: 300`.

## Origin lock

**The lock is the app's check**, not Traefik's: with `EDGE_ORIGIN_ENFORCE=1`, storefront, admin, business and the
controller (which the apex routes `/ecom`, `/api/ecom`, `/api/internal`, `/api/certportal` and the platform webhooks to)
refuse a request on a CloudFront host that does not carry `X-Jeffi-Edge` equal to `EDGE_ORIGIN_SECRET`. That identifies
this distribution; an IP list cannot (it admits every CloudFront customer). Two limits:

- **mobile-service calls the storefront as `jeffistores.in`**, so it sends the same header with its own
  `EDGE_ORIGIN_SECRET` (`jeffi/mobile/production`, `jeffi-mobile-production`). The two values must match: `stage` takes
  the mobile one on a first run and warns when they differ.
- **A secret rotation is a window of 403s while enforcing** (see below).

**`cf-only` (Traefik allow list) is defined in `30-edge.yaml` and attached to nothing.** It tests the connection's own
address. k3s ServiceLB very likely masquerades that address to a pod's (`infra/docs/plans/infra/EDGE_AND_NETWORK.md` expects
it, the check was never done), so on `websecure` it would 403 CloudFront itself. It may go first in the `class-*-cf`
chains only after the core Traefik's access log shows real CloudFront source addresses: the first field of a log line
for a request through CloudFront must be a CloudFront address, not `10.42.x.x`. (The live pod ran without an access log
when this was written.) Until then `EDGE_ORIGIN_ENFORCE` is the lock.

**Traefik's rate limits on the CloudFront hosts.** apex, www and forms are on the `-cf` chains (`gen-routes.ts`, route
`jeffi-stores-cloudfront-tls`). The distribution's origin has to stay https-only: :80 does nothing but redirect to
HTTPS, so an origin set back to HTTP would be a redirect loop. Those chains key on the last
`X-Forwarded-For` entry, which is the viewer address CloudFront appended. `websecure` believes `X-Forwarded-For` only
from CloudFront's addresses, so a caller who skips CloudFront cannot forge it. If ServiceLB masquerades, nothing from
CloudFront is trusted, the header is dropped and the key is empty: every request shares one budget per route, which is
what the masqueraded connection address gave before. The access-log check above settles which case this is. vault. and
the other hosts without a CDN keep the connection-address chains.

The ranges: the manifests hold 184 prefixes (the whole CloudFront set, the same list `10-traefik.yaml` trusts for
forwarded headers); AWS's origin-facing subset is about 50. Wider is safe, narrower can lock CloudFront out.

```bash
bash infra/deploy/aws/edge/cloudfront-ranges.sh check   # exits 1 if an AWS origin-facing prefix is missing from a list
bash infra/deploy/aws/edge/cloudfront-ranges.sh print   # the merged origin-facing prefixes as a flow list, to tighten a manifest
```

Run `check` after AWS announces a range change and before a release that touches the edge. A prefix missing from the
`trustedIPs` means that edge's `X-Forwarded-For` is ignored and its viewers share one rate-limit budget. IPv4 only:
`origin.jeffistores.in` has no AAAA record.

## Viewer function

`cloudfront-www-to-apex.js` redirects www to the apex (307, as before) and deletes the viewer's `X-Forwarded-Host` on
every other request. Traefik passes that header on from CloudFront's addresses and the layout builds canonical, hreflang
and og URLs from it, so a forged value would otherwise land in a page, and once pages are cached, in the cached copy.
CloudFront allows a function to delete it (the disallowed and read-only header lists do not name it).

Before this change nothing in the repo published the function; it was created by hand. `stage` now does: it takes the
viewer-request function already on the default behaviour (it must be the www redirect: it refuses any other), updates it
in place and publishes it, or creates `jeffi-site-viewer` when there is none. The function is attached to the default
behaviour and to every other behaviour that goes to the site origin, unless one has a different viewer-request function
(CloudFront allows one per behaviour); `stage` then says so in its plan and leaves that behaviour alone. `/_next/image*`
(added by `cache-on`) gets the same function. The viewer-response function `cloudfront-fix-redirects.js` is not touched.

## Certificates

No certificate depends on HTTP-01. jeffistores.in and www are issued by the DNS-01 wildcard issuer, and the HTTP-01
issuer serves only customer domains, so nothing here can break issuance.

## The origin secret

`EDGE_ORIGIN_SECRET` (64 hex characters) lives in `jeffi/production` (Secrets Manager, us-east-1) and `jeffi-production`
(Key Vault `jeffi-prod-kv`), the same two places as every platform key. `store-secret.sh` copies it to `jeffi/store`
and `jeffi-store`, which the storefront, admin and business pods read; it also reaches tenant stores' copies, where
nothing uses it. It is optional everywhere: pods start without it and fall back to today's address lookup.
The same value is the `X-Jeffi-Edge` custom header on the distribution's origins, and the mobile distribution's secret:
`stage` takes the mobile value when neither platform secret has one, so a rotation has to update
`jeffi/mobile/production`, `jeffi-mobile-production` and the mobile distribution (`mobile-cloudfront.sh stage`) too.

To rotate: set `EDGE_ORIGIN_ENFORCE=0` and release, remove the key from both secrets, run `site-cdn.sh stage` (generates
a new one, writes both clouds, re-runs `store-secret.sh` and updates the header), restart the pods, then set
`EDGE_ORIGIN_ENFORCE=1` again. Skipping the first step means that between the header change (about 5 minutes) and the
restart every request is refused, because CloudFront sends the new value and the pods hold the old one.

## Choices worth knowing

- **Cache key.** `Host` and `CloudFront-Is-Mobile-Viewer` (the storefront lays phones out differently and caches only
  when the header agrees with its own User-Agent reading; the origin request policy forwards every `CloudFront-*`
  header, and a header in the cache key is sent anyway), 8 cookies (`user_sid`, `business_sid`, `owner_sid`,
  `admin_sid`, `staff_sid`, `vault_sid`, `controller_sid`, `jeffi_locale`; the quota is 10), and every query string
  except 10 tracking parameters (`utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, `fbclid`,
  `gclid`, `gbraid`, `wbraid`, `msclkid`). Gzip and Brotli are on. Edit the lists in `site-cdn-edit.py` and re-run
  `stage`. A tablet is not a mobile viewer to CloudFront; if the app reads it as one it declines to cache that response.
- **TTL.** Min 0, default 0, max 86400: the origin's `s-maxage` decides, and a page with no `Cache-Control` is never
  cached.
- **Rate rules** (per client IP, 5-minute window): `rate-auth` 100 on the login, OTP, form and signup paths, `rate-api`
  3000 on `/api/`, `rate-all` 6000 on everything except `/_next/static/` and `/images/`. All three answer 429 with
  `Retry-After: 300`; `rate-auth` and `rate-api` return JSON, `rate-all` the HTML page.
- **Error pages.** The distribution-wide custom error responses replace a 502/503/504 body with the maintenance page,
  the status code is kept. An API client that gets a 5xx from the origin therefore sees HTML, not JSON.
- **Re-running** `stage` or `enforce` keeps each rule's current mode, so it never undoes an `enforce`.
- **Not touched.** Allowed methods (every method stays allowed on the default behaviour), aliases, the certificate,
  and the other distributions (mobile, FestiveKit). Behaviours other than the default are only given the new origin
  request policy where they already used AllViewer.
