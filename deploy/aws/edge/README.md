# Site edge: caching, WAF, origin lock

Runbook for `docs/plans/EDGE_CDN_RATE_LIMITING.md` on the site distribution (`E1M6ZFCWXAMF26`: jeffistores.in, www,
forms). Nothing here runs from CI; the founder runs `site-cdn.sh` with an AWS login (and `az login` for `stage`).

| File | What |
|---|---|
| `site-cdn.sh` | `plan`, `stage`, `cache-on`, `enforce [common]`, `rollback`. `plan` is read-only and prints what each step would change. |
| `site-cdn-edit.py` | The JSON edits behind it (no network; run as `python3 -I`): cache policies, distribution, web ACL, secret merge. |
| `waf/acl.json`, `waf/rules/*.json` | The web ACL `jeffi-site` (CLOUDFRONT scope, us-east-1), one rule per file, priorities 10 to 60. |
| `pages/429.html`, `429.json`, `503.html` | The WAF's 429 bodies (inline in the ACL, 4 KB limit) and the S3 maintenance page behind 502/503/504. |
| `cloudfront-ranges.sh` | `check` / `print`: AWS's `CLOUDFRONT_ORIGIN_FACING` prefixes against the manifests. |

Origin side: `deploy/k8s/platform/30-edge.yaml` (`cf-only`), `40-store-services.yaml` (`EDGE_PAGE_CACHE`).

## Rollout order

Each step undoes on its own. Run `bash deploy/aws/edge/site-cdn.sh plan` first at any point.

1. **Release with the flag off.** The app (store-core middleware, limiter) and these manifests ship with
   `EDGE_PAGE_CACHE=0`. Nothing changes at the edge.
2. **`site-cdn.sh stage`.** Creates or updates, in this order: `EDGE_ORIGIN_SECRET` (kept if either cloud has one),
   the private bucket `jeffi-edge-pages` with the 503 page (OAC, readable by this distribution only), the origin access
   control, the cache policies `jeffi-site-pages` and `jeffi-site-images` (created, not attached), the web ACL
   `jeffi-site` (rate rules in Count, the two AWS baseline rules in Block), then the distribution: `X-Jeffi-Edge`
   origin header, Origin Shield (ap-south-1), the origin request policy that forwards the CloudFront viewer headers, the
   S3 origin and the `/edge-errors/*` behaviour, the ACL. The default behaviour keeps CachingDisabled. It prints the
   whole plan and asks before writing.
3. **Restart the flagship storefront, admin and business pods** so they read `EDGE_ORIGIN_SECRET` (it arrives with
   `jeffi/store`, `jeffi-store` in Key Vault). The limiter then keys on the real viewer address. Until then it behaves
   as before.
4. **Release the `cf-only` allow list** and check it (below). Read "What the lock covers" first.
5. **`EDGE_PAGE_CACHE=1`**, release, then **`site-cdn.sh cache-on`**: default behaviour to `jeffi-site-pages`,
   `/_next/image*` to `jeffi-site-images`, 502/503/504 to `/edge-errors/503.html` (status kept, cached 10 s). All
   methods stay allowed on the default behaviour, which page server actions need.
6. **After a few days of WAF counts, `site-cdn.sh enforce`**: rate rules Block with the 429 pages.
   `enforce common` also moves the AWS common rule set to Block (`SizeRestrictions_BODY` stays Count).

## Rollback

```bash
bash deploy/aws/edge/site-cdn.sh rollback
```

Default behaviour back to CachingDisabled, `/_next/image*` removed, rate and common rules to Count. The two AWS
baseline rules, the secret, Origin Shield, the bucket and the policies stay (they change no traffic). To stop all
caching at the origin as well, set `EDGE_PAGE_CACHE=0` and release; cached copies expire within a day
(`MaxTTL` 86400) or after an invalidation (`aws cloudfront create-invalidation --distribution-id E1M6ZFCWXAMF26 --paths '/*'`).
The `cf-only` allow list rolls back by removing `{ name: cf-only }` from the chains and releasing.

## Verifying

```bash
# 1. caching: the second request is a hit (the origin sends s-maxage only on anonymous catalog pages)
curl -sI https://jeffistores.in/products | grep -i '^x-cache\|^age\|^cache-control'
curl -sI https://jeffistores.in/products | grep -i '^x-cache'      # Hit from cloudfront

# 2. a signed-in browser is never served a shared copy: x-cache is Miss from cloudfront, cache-control is no-store

# 3. origin lock, straight at the origin IP (the :80 route is the one that is locked, see below)
curl -s -o /dev/null -w '%{http_code}\n' --resolve jeffistores.in:80:<origin-ip> http://jeffistores.in/   # 403
curl -s -o /dev/null -w '%{http_code}\n' https://jeffistores.in/                                          # 200 via CloudFront

# 4. WAF counts per rule (Count mode shows what Block would do)
aws cloudwatch get-metric-statistics --region us-east-1 --namespace AWS/WAFV2 --metric-name CountedRequests \
  --dimensions Name=WebACL,Value=jeffi-site Name=Rule,Value=jeffi-rate-auth Name=Region,Value=Global \
  --start-time "$(date -u -v-1d +%FT%TZ)" --end-time "$(date -u +%FT%TZ)" --period 3600 --statistics Sum
```

Rule metric names: `jeffi-rate-auth`, `jeffi-rate-api`, `jeffi-rate-all`, `jeffi-aws-common-rules`,
`jeffi-aws-ip-reputation`, `jeffi-aws-known-bad-inputs`. Sampled requests are in the WAF console under `jeffi-site`.
Look at `rate-auth` and `rate-all` before `enforce`: an office or a mobile carrier behind one NAT address is the false
positive to look for. A 429 from the WAF has `Retry-After: 300`.

## What the lock covers (read before step 4)

`cf-only` is an `ipAllowList` of the CloudFront ranges and sits first in every `class-*-cf` chain of `30-edge.yaml`.
Three limits, found while wiring it:

- **It guards the :80 route only today.** The `-cf` classes belong to the HTTP route; live CloudFront traffic arrives
  over HTTPS on `websecure` with the non-`cf` classes, so a direct `curl --resolve jeffistores.in:443:<ip>` is **not**
  stopped by this change. Locking `websecure` needs `gen-routes.ts` to put the apex, www and forms hosts on a route with
  `cloudFront: true`. Do that only after the next point is settled.
- **The source address Traefik sees may not be the client's.** k3s ServiceLB masquerades the connection, so the allow
  list could see a node or pod address and 403 CloudFront itself. Before any `websecure` lock, read the first field of a
  Traefik access-log line for a CloudFront request: it must be a CloudFront address. (The live pod ran without an access
  log when this was written; enabling it, and real client addresses at Traefik with `hostPort`, are the follow-ups.)
- **The list admits every CloudFront customer, not just this distribution.** Only the `X-Jeffi-Edge` secret header
  identifies us, so an app-level check of it (in the storefront middleware) is the real lock. That check is not part of
  this change.

The ranges: the manifests hold 184 prefixes (the whole CloudFront set, the same list `10-traefik.yaml` trusts for
forwarded headers); AWS's origin-facing subset is about 50. Wider is safe, narrower can lock CloudFront out.

```bash
bash deploy/aws/edge/cloudfront-ranges.sh check   # exits 1 if an AWS origin-facing prefix is missing from a list
bash deploy/aws/edge/cloudfront-ranges.sh print   # the merged origin-facing prefixes as a flow list, to tighten a manifest
```

Run `check` after AWS announces a range change and before a release that touches the edge. IPv4 only:
`origin.jeffistores.in` has no AAAA record.

## Certificates

No certificate depends on HTTP-01. jeffistores.in and www are issued by the DNS-01 wildcard issuer, and the HTTP-01
issuer serves only customer domains. A solver route (`/.well-known/acme-challenge/*`) is more specific than the
`cf-only` chains, so a customer-domain challenge is unaffected even if the lock is widened to those hosts later.

## The origin secret

`EDGE_ORIGIN_SECRET` (64 hex characters) lives in `jeffi/production` (Secrets Manager, us-east-1) and `jeffi-production`
(Key Vault `jeffi-prod-kv`), the same two places as every platform key. `store-secret.sh` copies it to `jeffi/store`
and `jeffi-store`, which the storefront, admin and business pods read; it also reaches tenant stores' copies, where
nothing uses it. It is optional everywhere: pods start without it and fall back to today's address lookup.
The same value is the `X-Jeffi-Edge` custom header on the distribution's origins.

To rotate: remove the key from both secrets, run `site-cdn.sh stage` (generates a new one, writes both clouds,
re-runs `store-secret.sh` and updates the header), then restart the pods. Between the header change (about 5 minutes) and
the restart the limiter falls back to the proxy address, which is the pre-change behaviour.

## Choices worth knowing

- **Cache key.** `Host`, 8 cookies (`user_sid`, `business_sid`, `owner_sid`, `admin_sid`, `staff_sid`, `vault_sid`,
  `controller_sid`, `jeffi_locale`; the quota is 10), and every query string except 10 tracking parameters
  (`utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, `fbclid`, `gclid`, `gbraid`, `wbraid`,
  `msclkid`). Gzip and Brotli are on. Edit the lists in `site-cdn-edit.py` and re-run `stage`.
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
