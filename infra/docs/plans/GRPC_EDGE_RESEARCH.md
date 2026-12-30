# gRPC on the edge and between services: research

Status: research only, 2026-12-04. No code, config or infrastructure changed. Live facts were read with read-only calls (`aws cloudfront get-distribution-config`, public DNS, `curl` timings from a client in India).

**The question (founder):** within the application the services talk REST; can the path from the CDN to the load balancer to our application servers use gRPC, for better communication and faster processing?

## Answer in one screen

**No gRPC on the CDN → Traefik → app path for pages, browsers, the mobile app or the public API.** On that path a typical API call spends about 70 % of its time on the network and most of the rest in the app and Postgres (§2.2). JSON encoding and decoding is under 3 %. gRPC speeds up only that last slice, and it would cost a protobuf toolchain plus a second API for about 100 mobile endpoints and 1,369 Next route handlers. Next.js cannot serve native gRPC at all.

**Do this instead, in order of gain per day of work** (option (d), REST kept):
1. **Trim the big responses.** The mobile product list returns 144 fields per product: 121 KB of JSON, 12.4 KB gzipped, for 20 cards. The 11 fields a card shows come to 1.8 KB gzipped, **86 % less on the wire**. The same payload encoded as protobuf would be about 9.3 KB gzipped, only **25 % less**.
2. **Compress the public API.** `public.jeffistores.in` sends JSON uncompressed: the 975 KB OpenAPI document goes out raw, and would be 94 KB gzipped. The mobile and showcase routes carry Traefik's `compress` middleware; the public-api route doesn't.
3. **Keep connections alive longer between services.** Node `fetch`/undici closes an idle socket after **4 s**. Any service call spaced further apart than that pays a fresh TCP handshake. That is about 1 ms inside the core, but about 200 ms when a store's pods sit in AWS us-east-1 and the callee is on the Azure core. A shared undici `Agent` with a 60 s keep-alive gives most of what HTTP/2 multiplexing would. On the other side of Traefik, the Next pods close idle sockets after 5 s (Node's default), while Traefik reuses backend sockets for up to 90 s. That race causes occasional 502s; set `KEEP_ALIVE_TIMEOUT` above 90 s.
4. **Turn on HTTP/2 from CloudFront to the origin.** It has been available since 2026-11 at no extra cost; today we use HTTP/1.1, the default. Then consider HTTP/3 for the hosts phones reach directly (`mobile.`, `public.`). That needs UDP 443 opened on the Azure NSG, and only iPhones would use it: Android's OkHttp has no HTTP/3.

**gRPC does belong between our own services, later, for contracts and streaming rather than speed.** Use the Connect protocol: one handler answers Connect, gRPC and gRPC-Web, and works over HTTP/1.1 or HTTP/2. Contracts go in protobuf under `infra/shared/api-contracts`, built with `buf`. Adopt it first on the existing HTTP/1.1 ports, so nothing in Traefik, Kubernetes or CloudFront changes. Expected latency gain inside the core: about 0–1 ms per call, which is noise. The real gains are typed, versioned calls shared with the Python voice-service, deadlines and cancellation carried across hops, and proper server-streaming for the AI gateway in place of hand-parsed SSE.

**Pilot: public-api-service → messaging-service.** Both are Fastify, and the message shapes already live in `@jeffi/api-contracts`. It's the one service-to-service call with a store-side copy on the AWS edge, so the only place a transport change could show any gain. It's not in the shopper's checkout or OTP path, and it keeps its REST twin behind a flag. Prerequisite: the services image moves from Node 20 to Node 22, which connect-node requires.

| Option | Latency gain | Effort | Verdict |
|---|---|---|---|
| (a) Connect/gRPC between services, in-cluster | ~0–1 ms per call in the core; cross-cloud gain same as tuned keep-alive | 1–2 weeks for toolchain + pilot, 2–5 days per further service | **Yes, later, for contracts and streaming.** Pilot one path. |
| (b) gRPC/Connect for the mobile app and public API via CloudFront → Traefik | 0 round trips saved (both payloads fit one TCP window); −25 % bytes | 4–8 weeks for the app's ~100 endpoints; old app builds need REST forever | **No.** Trim payloads instead. Public API stays REST + OpenAPI. |
| (c) HTML pages over gRPC | none possible (browsers can't, Next can't) | n/a | **No.** |
| (d) REST kept; HTTP/2 to origin, keep-alive, compression, trimmed payloads, HTTP/3 to phones | 1 RTT per idle-reopened call; 86 % fewer bytes on the heaviest list; 1 RTT on cold mobile connections with h3 | 3–6 days, mostly config | **Yes, now.** |

---

## 1. Today's path (verified 2026-12-04)

### 1.1 Hosts and hops

| Host | DNS → | Edge | Origin hop | Backend hop |
|---|---|---|---|---|
| `jeffistores.in`, `www`, `forms` | CloudFront `E1M6ZFCWXAMF26` (BLR POP from Bengaluru) | HTTP/2 + HTTP/3 to viewers, `Compress: true`; CachingDisabled for pages and `/api/*`, CachingOptimized for `/_next/static/*`, `/images/*`; origin request policy AllViewer (forwards `Host`); **no WAF, no Origin Shield, `GrpcConfig` off on every behavior** | `origin.jeffistores.in` (Azure core, 52.172.147.62), **https-only, TLS 1.2, HTTP/1.1** (`OriginHttpVersion` unset), read timeout 60 s, keep-alive 60 s | Traefik `websecure` → pod, plain HTTP/1.1 |
| `mobile.`, `public.`, `ecom.`, `admin.`, `business.`, `controller.`, `voice.`, `vault.`, `certificate.` | Azure core 52.172.147.62 directly: **no CDN** | Traefik terminates TLS, negotiates HTTP/2 with clients (curl shows `2`) | none | Traefik → pod, plain HTTP/1.1 |
| `*.jeffistores.in`, `*.business.jeffistores.in` (stores) | today the Azure core (`STORES_IP=$AZURE_IP` in `infra/deploy/aws/edge/route53-plan.sh`, checked with `demo.jeffistores.in`) | Traefik on the core | none | Traefik → store pods |
| Store hosts once a store has its own AWS nodes | the AWS tenant edge (t4g.small, us-east-1) | `traefik:v3.3.6` DaemonSet, hostPort 80/443 (`infra/deploy/k8s/edge/traefik-edge.yaml`) | none | edge Traefik → store pods in AWS, or across Tailscale to the core |

Infrastructure under that:
- **Azure core:** one `Standard_E4ps_v6` VM in Central India with a Standard static public IP on its NIC. The NSG opens 80/443 and Tailscale UDP 41641 (`infra/deploy/azure/modules/foundation.bicep` via `infra/deploy/azure/README.md`). There is no Azure Load Balancer, Application Gateway or Front Door: k3s ServiceLB (Klipper) exposes the k3s-bundled Traefik with `externalTrafficPolicy: Local` (`infra/deploy/k8s/platform/10-traefik.yaml`, `overlays/azure/patches/traefik-core.yaml`). k3s is v1.37.2 (`infra/docs/plans/AZURE_MOVE_AND_AI_GATEWAY_PLAN.md`).
- **One cluster across two clouds:** flannel runs over `tailscale0` (`infra/deploy/azure/cloud-init/core.sh`). AWS store and edge nodes join the Azure core's cluster, and a pod-to-pod call between Pune and N. Virginia crosses WireGuard at roughly 200–250 ms RTT (see §2.4).
- **Traefik never talks HTTP/2 to a backend today:** no IngressRoute uses `scheme: h2c` and no Service sets `appProtocol`. The `compress` middleware (`infra/deploy/k8s/platform/30-edge.yaml`) is attached only to the mobile and showcase routes.

### 1.2 Diagram

```mermaid
flowchart LR
  subgraph clients[Clients]
    B[Browser]
    M[Expo app]
    P[API customer]
  end
  subgraph aws_global[AWS global]
    CF["CloudFront E1M6ZFCWXAMF26<br/>apex, www, forms<br/>h2/h3 to viewers, no cache for pages and /api"]
  end
  subgraph az["Azure Central India: core VM 52.172.147.62"]
    T["Traefik (k3s bundled)<br/>TLS, h2 to clients"]
    NX["Next apps: storefront, admin,<br/>business, controller, showcase"]
    FS["Fastify: messaging, documents,<br/>public-api, mobile"]
    GW["ai-gateway (node:http)"]
    VO["voice (FastAPI + pipecat)"]
    PG[("flagship Postgres")]
  end
  subgraph aws_us["AWS us-east-1"]
    E["Traefik edge (t4g.small)"]
    SN["store nodes + store DBs"]
  end
  B -->|"HTTPS h2/h3"| CF
  CF -->|"HTTPS, HTTP/1.1, keep-alive 60 s"| T
  M -->|"HTTPS h2, direct"| T
  P -->|"HTTPS h2, direct"| T
  T -->|"HTTP/1.1"| NX
  T -->|"HTTP/1.1"| FS
  NX -->|"fetch JSON + HMAC token"| FS
  NX -->|"fetch JSON / SSE"| GW
  NX -->|"fetch JSON"| VO
  FS --> PG
  NX --> PG
  E --> SN
  SN -.->|"flannel over Tailscale, ~200 ms RTT"| FS
  SN -.->|"controlPlanePool() SQL, ~200 ms RTT"| PG
```

### 1.3 How each client calls

| Caller → callee | Transport today | Contract | Notes |
|---|---|---|---|
| Browser → Next apps | HTTPS via CloudFront (apex) or direct to Traefik (subdomains); RSC streaming, server actions POST to page URLs | none (React Server Components) | Homepage: 855 KB HTML raw, 130 KB gzipped, served by Next itself |
| Expo app → `mobile.jeffistores.in` | `fetch` (OkHttp on Android, NSURLSession on iOS) → Traefik → mobile-service (Fastify) → **proxied** to storefront `/api/*` in-cluster (`mobile-service/src/server.ts` `forward`) | TS types in the app; storefront route handlers | The proxy rewrites responses: it copies the `user_sid` cookie into a JSON `token`, sizes images, and drops `accept-encoding` on those routes. About 100 distinct paths in `mobile-service/client/src` |
| API customer → `public.jeffistores.in` | Fastify; API key → HMAC service token → undici `request` to messaging/documents (`public-api-service/src/server.ts` `proxy`) | Zod in `@jeffi/api-contracts` → OpenAPI 3.1 via `zod-to-openapi` | Idempotency and rate limits in Redis; **no response compression** |
| Next apps → messaging, documents | `fetch` + HMAC token (`infra/shared/store-core/src/lib/ecom/service-client.ts`, 60 s expiry), JSON | ad hoc; partly `@jeffi/api-contracts` | 7 files call `callService`/`fetchService`; `send-by-template.ts` is the hot path (OTP, order notifications) |
| Next apps → ai-gateway | `fetch` JSON, `/v1/chat/stream` as SSE parsed by hand (`infra/shared/store-core/src/lib/shared/ai-client.ts`) | TS types | Already has a reachability probe and a 30 s cooldown (a breaker in all but name) |
| controller ⇄ voice-service | `fetch` JSON + service token both ways (`controller-service/src/lib/outreach/voice-client.ts`) | TS on one side, Python (FastAPI) on the other | The only cross-language link |
| store pods → flagship DB | `pg` over TLS (`controlPlanePool()`, 551 uses in 200 non-test files) | SQL | Cross-cloud when the store runs in AWS |

### 1.4 Notes in the repo that are no longer true

- **"CloudFront reaches the apex over HTTP"** (`platform/10-traefik.yaml`, `infra/deploy/aws/aws-infrastructure.yaml`): false. The live origin is **https-only** to `origin.jeffistores.in`. The IngressRoute it once used on `web` (:80) has been removed.
- **"`@grpc/grpc-js` is already in the root package.json"** (this research's brief): false. It appears only in `mobile-service/client`, as a transitive dependency of Firebase Firestore, pinned by an `overrides` entry. The root lock has no gRPC package. The OpenTelemetry packages in the root have no OTLP/gRPC exporter.
- **`mobile.jeffistores.in` behind CloudFront** (`infra/deploy/k8s/bootstrap/mobile-cloudfront.sh`): never live. No distribution carries that alias, and DNS points straight at the core.

## 2. Where a request's time goes

### 2.1 Measured (2026-12-04, client in Bengaluru, warm DNS)

| Request | Connection | TTFB | Notes |
|---|---|---|---|
| `mobile.` `/healthz` | reused h2 | 26–30 ms | ≈ 1 RTT to Central India: the network floor |
| `jeffistores.in/api/products?limit=20` direct to origin | reused h2 | 48–52 ms | ⇒ **~20–25 ms in Traefik + Next + 3 sequential SQL queries + JSON** |
| same, direct to origin | new each time, n=20 | p50 127, p90 138 ms | handshake done at ~70 ms (TCP + TLS 1.3) |
| same, via CloudFront | new each time, n=20 | p50 119, p90 132 ms | handshake done at ~28 ms (BLR POP); the POP → origin leg gives the gain back |
| `mobile.` `/api/products?limit=20` (via mobile-service proxy) | new each time, n=20 | p50 138, p90 175 ms | the proxy hop adds ~10 ms |
| homepage via CloudFront | reused h2 | 80–190 ms; **total 400–770 ms** | 130 KB gzipped, streamed while Suspense boundaries render |

### 2.2 Budget of a typical API call (`/api/products`, cold connection from India)

| Slice | ms | Share | Changed by gRPC? |
|---|---|---|---|
| DNS + TCP + TLS | ~45–70 | ~45 % | no (HTTP/3 saves 1 RTT; CDN termination saves ~40 ms here but its origin leg costs it back) |
| request + response flight | ~27–30 | ~25 % | no: 12.4 KB gzipped already fits the initial congestion window (10 segments ≈ 14.6 KB) |
| Traefik + Next routing | ~2–5 | ~3 % | no |
| Postgres (3 sequential queries on the same VM) | ~12–18 | ~13 % | no |
| JSON.stringify 121 KB + gzip (server) | ~1–3 (estimate) | ≤ 3 % | partly |
| JSON.parse 121 KB (client) | ~1 ms in V8; 5–15 ms on a mid-range Android under Hermes (estimate, to measure) | client-side | protobuf-es decodes at about native JSON.parse speed in the vendor's benchmark (§3.10) |

### 2.3 What the bytes are

`/api/products?limit=20` (storefront `src/app/api/(public)/products/route.ts` selects `p.*`): 20 products × 144 fields ≈ 5.6 KB each, the largest field being `product_images` (1.5 KB). Measured with a script over the live response (estimated protobuf size: tag + length + value per field, numerics as doubles):

| Encoding | Raw | gzip -6 |
|---|---|---|
| JSON as served (144 fields) | 121,292 B | 12,452 B |
| Protobuf, same 144 fields (estimate) | 62,843 B | 9,296 B (**−25 %**) |
| JSON, 11 card fields (id, name, slug, mrp, variant_min_price, variant_min_mrp, variant_stock_total, stock_status, brands, categories, first image) | 9,316 B | 1,760 B (**−86 %**) |

### 2.4 Inside the cluster

- **Same node (everything on the core today):** a pod-to-pod HTTP/1.1 call over a kept-alive socket costs well under 1 ms. A fresh socket adds one in-node RTT, about 0.1 ms. A messaging send does about 13 SQL round trips plus a provider call (Meta Graph, AWS End User Messaging, SES, Twilio) inside the request (`messaging-service/src/send.ts`). The provider dominates, typically hundreds of ms. Transport is under 1 % of it.
- **Cross-cloud (a store with AWS nodes; public-api's edge copy → messaging/documents on the core; store pods → ai-gateway):** every round trip costs roughly 200–250 ms. From Bengaluru, TCP connect to an AWS us-east-1 endpoint took 244–249 ms (median 249), against 27 ms to Mumbai and to the Azure core. Pune ↔ N. Virginia over Tailscale should be similar; measure it from a store pod before acting.
  - **Keep-alive:** with the 4 s undici keep-alive, any call after a quiet spell pays one extra RTT to reconnect.
  - **Database:** a `controlPlanePool()` query is at least one RTT. A new TLS Postgres connection is 4–5 RTTs, about 1 s.
  - **What gRPC changes:** none of this. It sends the same number of round trips unless the API is redesigned to batch. What fixes it is co-location (as was done for public-api), caching, and longer-lived pooled connections.
- **AI and voice:** LLM calls take seconds, so transport doesn't register. Voice audio is WebSocket media streams from the telephony provider into pipecat; gRPC has no role there.

**Conclusion:** serialization is at most a few percent of any path we have. Network round trips, the database, payload size and (cross-cloud) connection reuse are where the time goes.

## 3. Findings with sources

AWS docs pages carry no date; dates below come from the What's New post or the CloudFront document history. "Fetched" means read on 2026-12-04.

### 3.1 CloudFront

- **gRPC origins launched 2024-11-20** in every edge location except China [S1]. Requirements [S2][S3]:
  - Configuration:
    - Enabled per cache behavior (`GrpcConfig`).
    - The distribution must offer HTTP/2 to viewers.
    - The behavior must allow all seven methods (gRPC needs POST).
  - Detection and origin:
    - A request with `Content-Type: application/grpc` is proxied as gRPC.
    - The origin must be HTTPS ("gRPC only supports end-to-end HTTPS"). An h2c origin is therefore out (inferred; no page names h2c).
  - What does and doesn't apply:
    - **Not cached:** responses never are, whatever the cache policy.
    - **Still applied:** origin request policies, CloudFront Functions and WAF. WAF rules that inspect the body are skipped.
    - **Not supported:** Lambda@Edge, Origin Shield, origin failover, custom error pages.
    - **Call types:** unary and all three streaming kinds work, over HTTP/2 only (no gRPC over HTTP/3).
  - **gRPC-Web** is not documented. It isn't `application/grpc`, so it presumably travels as ordinary HTTP (inferred).
- **HTTP/2 to custom origins launched in November 2026** at no extra cost [S4][S5]:
  - **Before:** "Until now, CloudFront connected to origins only over HTTP/1.1."
  - **Default and fallback:** HTTP/1.1 stays the default. HTTP/2 is negotiated by ALPN over HTTPS (origin TLS ≥ 1.2) and falls back to 1.1.
  - **Lambda@Edge caveat:** a behavior with origin-request or origin-response Lambda@Edge may still use 1.1.
  - **Viewer side only:** HTTP/3 is a viewer protocol. `OriginHttpVersion` takes only `http1.1` or `http2` [S6].
  - **Our distribution:** the field is unset, so it uses HTTP/1.1.
  - **Stale advice:** a re:Post article still says HTTP/2 to origins is impossible [S7].
- **Origin timeouts** [S6][S8]:
  - Keep-alive: default 5 s, maximum 300 s. Ours is 60 s.
  - Response (read) timeout: default 30 s, maximum 120 s. Ours is 60 s. Both can be raised on request.
  - A POST is not retried after a read timeout.
  - An optional response completion timeout (2025-07-30) caps a whole response [S9].
- **Origin Shield doesn't help dynamic traffic:**
  - Proxy methods (PUT, POST, PATCH, OPTIONS, DELETE) and dynamic requests "go directly to the origin from the POPs" [S10].
  - gRPC bypasses the regional edge cache and Origin Shield [S2].
- **Compression:**
  - **gRPC:** CloudFront compresses `application/protobuf` but not `application/grpc` [S11].
  - **Caching off:** it compresses nothing when caching is disabled [S12], and our pages and `/api/*` behaviors use CachingDisabled [S13]. Their gzip comes from Next itself.
- **Price** [S14][S15]:
  - **gRPC:** "no additional charge for sending data over WebSocket or gRPC protocols."
  - **India, pay as you go:** $0.0120 per 10,000 HTTPS requests; first 1 TB out free, then $0.109/GB; $0.160/GB to the origin.
  - **Flat-rate plans** (2025-11-18) [S16]: Free, Pro $15, Business $200, Premium $1,000 per month per distribution, with no overage charges.

### 3.2 Traefik

- **Versions:** the k3s stable channel is v1.37.3+k3s1, bundling **Traefik v3.7.19** [S17]. The AWS edge pins `traefik:v3.3.6` (`infra/deploy/k8s/edge/traefik-edge.yaml`).
- **h2c backends:**
  - An IngressRoute service needs `scheme: h2c`. The default is `http` (or `https` for port 443 or an "https" port name) [S18].
  - **Traefik's CRD and Ingress providers ignore the Service's `appProtocol`.** That is an open issue since 2024-09; only the Gateway API provider reads it [S19]. Set `scheme` explicitly; keep `appProtocol` as documentation and for other tools.
- **`grpcWeb` middleware (v3.0+):** "converts gRPC Web requests to HTTP/2 gRPC requests before forwarding them to the backends", with `allowOrigins` [S20][S21]. The backend must speak gRPC (h2c or h2), and gRPC-Web has no client or bidi streaming [S22]. An unanswered forum report describes a CORS preflight returning 405 in v3.1 [S23]. Connect handlers answer gRPC-Web themselves, so this middleware is optional for us.
- **ServersTransport** [S24]:
  - Defaults: `maxIdleConnsPerHost` 0, `dialTimeout` 30 s, `responseHeaderTimeout` 0, `idleConnTimeout` 90 s, `disableHTTP2` false.
  - HTTP/2-only settings: `readIdleTimeout` sends a ping when the connection is silent, and `pingTimeout` closes the connection if the ping goes unanswered.
  - In the v3.7 source the h2c transport is a clone of the HTTP transport with unencrypted HTTP/2 switched on, so these settings apply to h2c. `disableHTTP2: true` short-circuits it, so don't combine it with `scheme: h2c` (from source, not docs).
- **Health and balancing:**
  - **Health checks:**
    - Service health checks support `mode: grpc` (gRPC health protocol, healthy while `SERVING`) since v3.0 [S25][S26].
    - On an IngressRoute, active health checks apply only to ExternalName Services. Normal Services follow endpoint readiness (EndpointSlices since v3.1) [S18][S27]. A gRPC readiness probe on the pod is therefore what removes a bad replica.
  - **Balancing:**
    - Traefik sends traffic to pod IPs directly, weighted round robin by default (`p2c`, `hrw`, `leasttime` also offered) [S28].
    - `nativeLB` hands balancing to kube-proxy instead, with a warning that reused connections defeat it [S28].
    - So h2c from Traefik to pods is balanced per request (inferred from WRR over pod IPs).
- **HTTP/3:**
  - It is GA in v3 (no longer experimental; a leftover `experimental.http3` stops Traefik starting) [S29].
  - Enabling it on `websecure` also listens on UDP 443 and advertises it with `alt-svc` (`advertisedPort`) [S30]. Chart values: `ports.websecure.http3.enabled`, `advertisedPort` [S31].
  - k3s passes `valuesContent` through to Helm [S32].
  - k3s ServiceLB forwards UDP ports. The docs are silent, but the source DNATs with the port's own protocol [S33].

### 3.3 Azure

- **Our core has a Standard public IP on the VM's NIC and no Azure load balancer.**
  - **Idle timeout:** Standard public IPs have an inbound-originated flow idle timeout of 4–30 minutes, default 4 [S34]. Long-lived HTTP/2 or gRPC streams through the IP need keep-alive pings under 4 minutes, or a raised timeout.
  - **Protocols:** no HTTP/2 or gRPC restriction is documented for an instance-level IP (absence of evidence). The NSG filters on the five-tuple after translation [S35].
  - **QUIC:** an NSG rule takes protocol TCP, UDP, ICMP, ESP, AH or Any, so QUIC needs a UDP (or Any) rule for 443.
- **If an Azure L7 service were ever put in front:**
  - **Application Gateway v2:** "Communication to backend server pools is always HTTP/1.1"; no gRPC [S36].
  - **Application Gateway for Containers:** gRPC through a Gateway API `GRPCRoute` [S37]. It is built for AKS; not checked against k3s on a VM.
  - **Front Door:** gRPC is in public preview on Standard/Premium. It needs HTTPS and HTTP/2 on both legs, with no caching and no protobuf-aware WAF during the preview [S38].
  - None of these fits better than CloudFront plus Traefik for us.

### 3.4 Kubernetes

- **kube-proxy balances connections, not requests.** "Once the connection is established, there's no more balancing to be done", so one long-lived gRPC connection lands on one pod [S39] (Kubernetes blog, 2018-11-07).
  - This matters for in-cluster h2c calls to a ClusterIP.
  - Through Traefik it doesn't, because Traefik balances to pod IPs itself.
- **`appProtocol`:**
  - It has been stable since v1.20 as "a hint for implementations". The standard values `kubernetes.io/h2c`, `kubernetes.io/ws` and `kubernetes.io/wss` come from KEP-3726, stable in v1.27 [S40][S41].
  - Traefik's CRD provider doesn't read it (§3.2).
- **kubelet probes:** `httpGet` sends HTTP/1.1 by default; a `grpc` probe (stable since v1.27) speaks the gRPC health protocol. The h2c `httpGet` option (`protocol: HTTP2`) is alpha in 1.37 and off by default [S63]. An h2c-only listener needs a `grpc` probe, or a separate HTTP/1.1 port.

### 3.5 Browsers: gRPC-Web vs Connect

- **No native gRPC in browsers:** scripts get no access to HTTP/2 frames or trailers, so "no browser API with enough fine-grained control over the requests" exists [S42].
- **gRPC-Web** needs a translating proxy (Envoy by default, or Traefik's `grpcWeb`, §3.2) and has no client or bidirectional streaming [S22].
- **The Connect protocol** runs unary and server-streaming calls over HTTP/1.1 or HTTP/2, with binary protobuf or JSON bodies. Only bidirectional streaming needs HTTP/2 [S43].
  - A unary Connect call is a plain POST (`application/json` or `application/proto`), so CloudFront, Traefik and browser devtools see ordinary HTTP.
  - Methods marked `idempotency_level = NO_SIDE_EFFECTS` can be called with GET (client option `useHttpGet: true`), "easy to cache in browsers, proxies, and CDNs" [S43][S44].
- **For us:** the browser talks to Next pages and route handlers, not to an RPC client, so nothing here changes option (c).

### 3.6 Node: grpc-js, Connect-ES, protobuf-es, undici

- **Connect-ES** (connect, connect-node, connect-web, connect-fastify, connect-next):
  - v2.0.0 (2024-11-19) moved to Protobuf-ES v2 and added Next 15 and Fastify 5 [S45].
  - npm `latest` is 2.3.0 (2026-10-27). A GitHub release v2.3.1 (2026-11-25) is not on npm yet [S45].
  - **connect-node requires Node ≥ 22** (`engines`). `infra/deploy/services.Dockerfile` and `infra/deploy/next-app.Dockerfile` build on `node:20-alpine`; only the ai-gateway image is on Node 22. Bumping the base image is a prerequisite of the pilot (§8).
  - connect-fastify accepts Fastify `^4.22.1 || ^5.1.0`; we run 5.12.8.
  - One handler serves Connect, gRPC and gRPC-Web by default. Over HTTP/1.1 the gRPC protocol and bidirectional streaming are unavailable [S47].
  - Node clients pick `httpVersion: '1.1' | '2'`, and "The gRPC transport requires HTTP/2" [S48]. h2c is undocumented, but connect-node calls `http2.connect(origin)` and Node accepts an `http://` URL there [S49], so `baseUrl: 'http://…'` with `httpVersion: '2'` is h2c (from source).
- **Protobuf-ES v2** (released 2024-07-30, announced 2024-08-14) claims to be the only fully conformant JS/TS runtime; messages are plain objects, not classes [S50]. Current: @bufbuild/protobuf and protoc-gen-es 2.17.0 (2026-11-05), @bufbuild/buf 1.76.0 (2026-12-03).
- **buf** [S51]: `buf generate` runs the plugins listed in `buf.gen.yaml`; `buf lint` defaults to `STANDARD`; `buf breaking` compares against a past version. Breaking categories, strictest first: `FILE` (default, generated-code compatibility), `PACKAGE`, `WIRE_JSON` (binary and JSON encoding), `WIRE` (binary only).
- **@grpc/grpc-js 1.14.7** (2026-10-29) [S52][S53]:
  - Node only (it imports `http2` and `dns`); the maintainer says it "will not work with React Native".
  - Default policy `pick_first`; round robin through the service config; DNS resolution; client keepalive off by default.
  - connect-node covers the same server and client needs and adds the Connect and gRPC-Web protocols, so we don't need grpc-js. It is in the repo only as a Firebase dependency of the Expo client (§1).
- **undici (in the repo, v7.30.2)** (`node_modules/undici/docs/docs/api/Client.md`, `H2CClient.md`):
  - `keepAliveTimeout` "Default: `4e3`", so Node `fetch` and `request` close an idle socket after 4 s unless the server's `Keep-Alive` hint says otherwise.
  - `allowH2` enables HTTP/2 over TLS (ALPN).
  - `useH2c` and the `H2CClient` class speak cleartext HTTP/2.
  - So REST calls can move to h2c without any RPC framework, where a server listens h2c.
- **Fastify 5.12.8** (`node_modules/fastify/docs/Reference/HTTP2.md`, `Server.md`; Node's own docs list `allowHTTP1` only under `createSecureServer` [S49]):
  - It supports h2c with `http2: true`, but HTTP/1.1 fallback (`allowHTTP1`) exists only on the HTTPS server. Node's types show `allowHTTP1` on `SecureServerOptions` only (`@types/node` 20.19.30, `http2.d.ts`).
  - So a plaintext h2c listener refuses HTTP/1.1: kubelet `httpGet` probes, curl, and the current fetch callers.
  - `keepAliveTimeout` defaults to 72 s.

### 3.7 Next.js

- **Next 15.5.29 serves with Node's HTTP/1.1 server:** `http.createServer` (or `https.createServer` for the dev self-signed mode) in `node_modules/next/dist/server/lib/start-server.js` lines 246–249. There is no HTTP/2 or h2c listener.
  - A Next route handler can therefore answer Connect (unary, over HTTP/1.1) and gRPC-Web, never the gRPC protocol itself.
  - Traefik → Next stays HTTP/1.1 whatever we choose.
- **Keep-alive:** the standalone `server.js` reads `KEEP_ALIVE_TIMEOUT` (`node_modules/next/dist/build/utils.js`). Unset, it keeps Node's 5 s default. Our image (`infra/deploy/next-app.Dockerfile`, `infra/deploy/next-cluster-server.js`) doesn't set it.
- **Still HTTP/1.1 in Next 16.5.0** (`start-server.ts`, 2026-12-02) [S57]. Connect's docs agree: "Next.js does not support the http2 module", so a Next host serves only Connect and gRPC-Web [S47].
- **connect-next is Pages Router only:** "Your Connect API routes need to be placed in `pages/`" [S46].
  - Full App Router support "requires more investigation, tests, and documentation" (maintainer, 2025-07-07) [S46].
  - An App Router route handler can mount Connect through `createFetchHandler` from `@connectrpc/connect/protocol`, which turns a handler into `(req: Request) => Promise<Response>`. That is a low-level API the docs don't cover; a community snippet is in an open issue [S46].
- **For us:** the Next apps are callers of messaging, documents and ai-gateway, and a connect-node client works from any route or server action. Serving Connect from Next is the awkward case, and nothing in this plan needs it.
- Next's self-hosting guide puts "a reverse proxy (like nginx) in front", which is Traefik's job here [S57].

### 3.8 React Native and Expo

- **No official support statement,** but an official example (2026-11-02; Expo SDK 53, RN 0.79) uses `@connectrpc/connect-web`'s `createConnectTransport` with `fetch` from `expo/fetch`. It needs no polyfills and runs server streaming [S54]. A maintainer tested binary and JSON, Connect and gRPC-Web (2024-12-12) [S54].
- **Metro must resolve package exports,** which Connect-ES and Protobuf-ES use [S54]. Our `mobile-service/client/metro.config.js` doesn't set `unstable_enablePackageExports`; newer Metro may enable it by default (not checked).
- **Our app is on Expo ~58.0.26 and RN 0.88.1,** which is the good case:
  - `expo/fetch` (SDK 52, "supports download streaming") is the global `fetch` from SDK 56 [S55].
  - Hermes provides `TextEncoder`, and `TextDecoder` from SDK 58 / RN 0.88; web streams are available on native [S55].
  - Core RN `fetch` alone still has no response streams (open issue) [S56].
- **gRPC itself is out on the phone:** a native gRPC transport is "not planned" [S54] and grpc-js is Node only (§3.6). The app could use Connect or gRPC-Web over `fetch`, nothing else.
- **Known bugs:** on Expo 52 cancelling a stream did not abort it; an older Hermes `TextDecoder` returned non-strings, fixed by updating Hermes [S56].
- **HTTP stacks:**
  - Android (RN networking and `expo/fetch`) uses OkHttp, which negotiates HTTP/2 or HTTP/1.1. "HTTP/3 is not natively supported by OkHttp" [S61]. Cronet has HTTP/3 but would be a native networking swap [S61].
  - iOS uses URLSession, with HTTP/3 on by default since iOS 15, but only after the server advertised it with `Alt-Svc` [S62].

### 3.9 HTTP/2 and HTTP/3: CDN to origin, and to phones

- **CloudFront to origin:**
  - HTTP/1.1 by default. HTTP/2 is available since 2026-11 for HTTPS origins [S4][S5].
  - Never HTTP/3: that is viewer-side only [S6].
  - gRPC uses HTTP/2 to the origin regardless of that setting (gRPC requires HTTPS end to end) [S2].
- **Viewers to CloudFront:** HTTP/2 and HTTP/3 are already on (`http2and3`, and the `alt-svc: h3` header is present).
- **Phones to `mobile.` (direct to Traefik):** HTTP/2 over TLS today. HTTP/3 needs Traefik `http3` plus UDP 443 (§3.2, §3.3).
- **What phones gain from HTTP/3 on Traefik:** iOS switches to h3 after the first response carries `alt-svc`; Android stays on h2 [S61][S62]. So h3 helps iOS users on their later connections and on lossy networks, and nobody else.

### 3.10 Serialization performance

- **Vendor benchmark** (protobuf.js suite, Node 26.7, committed 2026-08-26) [S58]:
  - Decoding the "Common" message: protobuf.js 6.54M ops/s, protoc-gen-es 1.67M, JSON 1.58M.
  - Decoding the "Buf perf" message: protoc-gen-es 31.0K ops/s, JSON 21.0K.
  - The JSON cases include the bytes → string step before `JSON.parse`.
  - So protobuf-es decodes at about native `JSON.parse` speed, up to ~1.5× faster on some shapes. protobuf.js is ~4× faster but is not the conformant runtime [S50].
- **No independent, recent benchmark** of protobuf-es against `JSON.parse` turned up. Mostly-string data narrows protobuf's lead [S59], and our product rows are mostly strings (names, URLs, descriptions).
- **Size after compression** [S59]:
  - Auth0 (2017): protobuf 34 % smaller raw, 9 % smaller gzipped.
  - A 2017 comparison: protobuf 22–37 % of JSON's size raw, 43–86 % after gzip, with the gap shrinking as payloads grow.
- **V8's `JSON.parse`** got "up to 2.7× faster" in v7.6, and V8 notes JSON.parse beats an equivalent object literal [S60]. Hermes has no comparable published numbers; §2's phone estimate is to be measured.
- **Our own estimate (§2.3):**
  - The same 20-product list is 121 KB as JSON, about 63 KB as protobuf, and 9 KB as card-only JSON.
  - After gzip: 12.4 KB, about 9.3 KB, and 1.8 KB.
  - gzip removes most of JSON's field-name overhead, which is protobuf's main size advantage.

## 4. Options evaluated

Each option names the work the parallel sessions are adding now: the circuit breakers (resilience), the Traefik load-balancing middlewares (edge-lb), the health probes (health-beacons), OpenTelemetry (observability), the outbox (async-reliability) and caching.

### (a) Connect/gRPC for internal service-to-service calls (in-cluster, h2c)

Scope: the controller and store apps calling messaging, documents, ai-gateway and voice.

- **Latency/throughput gain.**
  - **In the core:** about 0–1 ms per call. HTTP/1.1 keep-alive already reuses sockets. A JSON codec over Connect changes nothing about encoding; the binary codec saves a fraction of a millisecond on bodies of a few KB.
  - **Cross-cloud:** HTTP/2 keeps one long-lived connection and multiplexes concurrent calls, saving about 200 ms per reconnect. A 60 s undici keep-alive on HTTP/1.1 (option d) gets nearly all of that.
  - **Throughput:** the binary codec cuts CPU per call slightly. No service here is CPU-bound on encoding.
- **Effort:**
  - Toolchain: `buf`, protoc-gen-es, a codegen script and CI drift/breaking checks, about 2–3 days.
  - The pilot (public-api → messaging, both ends with a REST twin): 3–5 days.
  - Each further service: 2–5 days.
  - voice-service (Python) needs `connect-python` or `grpcio` plus generated Python stubs.
  - **Prerequisite:** connect-node requires Node ≥ 22, and the services and Next images build on `node:20-alpine` (§3.6). The base-image bump is its own change, about a day plus a release. Node 20 is also past its upstream end of life (April 2026, per the Node release schedule; not re-checked today).
- **Risk:**
  - **Rollouts:** a second wire format to keep compatible through rollouts. Platform pods roll before every store's copy, so old and new must interoperate for a whole release.
  - **h2c ports:** a Node `http2.createServer` without TLS speaks only HTTP/2, which breaks kubelet's HTTP/1.1 probes and any curl-without-`--http2-prior-knowledge` debugging unless the port is separate.
  - **Load balancing:** long-lived HTTP/2 connections pin to one pod behind a ClusterIP (§3.4).
- **Operational cost:** generated code to keep in step; `buf breaking` in CI; one more thing for on-call to read (Connect error codes instead of HTTP statuses, though Connect's JSON mode stays curl-able).
- **Coexistence with REST:** full. A Connect handler mounts beside the Fastify REST routes on the same port over HTTP/1.1 (Connect protocol and gRPC-Web work on HTTP/1.1; only the gRPC protocol needs HTTP/2). The REST routes stay for the dashboard, the public API and anything not migrated.
- **Fit with the parallel work:**
  - **Circuit breakers:** wrap the Connect client as an interceptor. Count `unavailable`, `deadline_exceeded`, `internal` and `unknown` as failures, never `invalid_argument`/`not_found`/`permission_denied`. Connect's deadline header (`connect-timeout-ms`, or gRPC's `grpc-timeout`) lets each hop pass on the caller's remaining budget, which a breaker's timeout should honour.
  - **Load balancing:** in-cluster calls go to ClusterIP Services, not through Traefik, so Traefik middlewares don't apply. With HTTP/1.1 keep-alive pools kube-proxy still spreads connections. With h2c, either keep several connections per client, use a headless Service with client-side round robin, or have the server send GOAWAY after a maximum connection age.
  - **Health:** serve `grpc.health.v1.Health` on an h2c port and kubelet `grpc` probes can use it. Until then keep `/healthz` over HTTP/1.1.
  - **OpenTelemetry:** propagates in headers (`traceparent`), as it does for fetch today.
  - **Outbox:** the outbox's delivery worker can call the same Connect client.
  - **Caching:** methods marked `NO_SIDE_EFFECTS` can be served as Connect GET requests, cacheable like any GET.

### (b) gRPC/Connect for the mobile app and the public API through CloudFront → Traefik

- **Latency/throughput gain:**
  - **Round trips:** none saved. The heaviest list fits the initial congestion window either way (12.4 KB vs 9.3 KB gzipped).
  - **Bytes:** about 25 % fewer.
  - **Phone CPU:** about the same. JSON.parse is native in Hermes and V8, and protobuf-es decodes in JS at roughly the same speed in the vendor's benchmark (§3.10). The card-shaped list in (d) cuts parse work far more.
  - **Server-push streams:** order status, chat and price alerts would be the only real gain, and SSE or the existing push notifications cover them.
- **Effort:**
  - **Mobile:** about 100 endpoints in the app. They are served by the storefront's route handlers through the mobile-service proxy, so each one needs a proto contract, a Connect handler (in mobile-service, which then calls the storefront or the DB) and an app change shipped through store review. Builds already in users' hands keep calling REST, so REST stays for years (the `/v1/app` version gate can push upgrades, not remove the old routes). Realistically 4–8 weeks of focused work.
  - **Public API:** a second product surface. API customers expect REST, JSON, OpenAPI, curl examples and idempotency keys; gRPC would be an addition, never a replacement.
- **Risk:** CloudFront's native gRPC mode needs HTTPS to the origin, HTTP/2 viewers, all seven methods allowed, and no Lambda@Edge, Origin Shield or caching on those behaviors (§3.1). The Connect protocol avoids all of that: its unary calls are ordinary HTTP POSTs (or GETs), and CloudFront and Traefik already pass them. `mobile.` and `public.` don't use CloudFront today anyway.
- **Operational cost:** two contracts per mobile endpoint for years; protobuf in the app bundle (protobuf-es runtime plus generated code); harder debugging in the field (binary bodies in logs unless the JSON codec is used).
- **Coexistence:** possible (Connect JSON at a new path prefix), but it duplicates rather than replaces.
- **Fit:**
  - **Breakers:** the edge breakers apply per route either way.
  - **Traefik load balancing:** works per request for HTTP/2 to pods.
  - **Health:** unchanged.
  - **Caching:** Connect GET makes catalog reads cacheable at CloudFront, but so does adding `Cache-Control` to today's REST GETs.

### (c) HTML page traffic

Stays HTTP. Browsers can't speak native gRPC: they don't expose HTTP/2 framing or trailers to scripts. Next.js renders HTML and React Server Component streams over its own HTTP/1.1 Node server, and its server actions POST to page URLs. There is nothing to put in a protobuf: the page is the response. The page levers are the size of the RSC payload (130 KB gzipped on the homepage), Suspense streaming order, and CloudFront caching for anonymous pages. That is the caching session's territory.

### (d) Keep REST; fix the transport

| Change | Where | Gain | Effort |
|---|---|---|---|
| Card-shaped list responses for the app (and the storefront grid): `fields=card` or a dedicated `/api/products/cards` | storefront route, mobile app | −86 % bytes on the heaviest list; less JSON.parse on phones | 1–2 days plus an app release (old builds keep the full shape) |
| `compress` middleware on the public-api routes (`infra/deploy/k8s/platform/47-public-api-service.yaml`) and its edge copy | Traefik | OpenAPI 975 KB → 94 KB; every JSON response ~6–9× smaller | 1 hour |
| One shared undici `Agent` (keepAliveTimeout 60 s, below the servers' idle timeouts) for `service-client.ts`, public-api, mobile-service, ai-client | packages | −1 RTT on calls after more than 4 s idle; ~200 ms cross-cloud | 1 day |
| Server keep-alive above Traefik's backend `idleConnTimeout` (90 s): `KEEP_ALIVE_TIMEOUT=95000` on the Next pods and Fastify `keepAliveTimeout: 95_000` | pod env (`infra/deploy/k8s/platform/*.yaml`, `tenant-workload.ts`), service code | **avoids the reset race.** Next's standalone server keeps Node's 5 s and Fastify keeps 72 s, while Traefik keeps backend sockets up to 90 s and can send a request on a socket the app just closed (an occasional 502 that looks random). Nothing in `infra/deploy/` sets either today | config |
| CloudFront `OriginHttpVersion: http2` (HTTPS origin already) | CloudFront | concurrent viewer requests share fewer origin connections; header compression | config, founder |
| HTTP/3 on Traefik `websecure` for `mobile.`/`public.` (UDP 443 in the NSG, ServiceLB UDP port, Traefik `http3`) | Azure NSG, Traefik values | iOS uses h3 automatically when advertised: 1 RTT saved on cold connections, better on lossy mobile networks; Android OkHttp stays on h2 | half a day, founder (cloud setting) |
| Put `mobile.` behind CloudFront (the staged script exists) | CloudFront, DNS | TLS ends at an Indian POP (~28 ms vs ~70 ms handshake from Bengaluru) but the POP→origin leg gives it back for India; real gain only for users far from Pune; adds WAF option | config, founder |

- **Coexistence:** total; nothing new for callers.
- **Fit:** every parallel session's work applies unchanged, and their metrics are what proves these gains (§10).

## 5. Recommendation

1. **Now:** option (d). Trimmed list responses, compression on the public API, a shared keep-alive agent, server keep-alive set above Traefik's, and CloudFront HTTP/2 to origin. Measure before and after (§10). Decide HTTP/3 and the mobile CDN on the numbers.
2. **Next quarter, if the founder wants typed internal contracts:** option (a) with Connect, piloted on public-api → messaging. Do it on the existing HTTP/1.1 ports first and move to an h2c port only if the measurements earn it.
3. **Not planned:** (b) and (c). Revisit (b) only for a feature that needs a server stream to the app that push notifications can't serve.
4. **Bigger than protocol:** if stores move onto AWS nodes, cross-cloud round trips (store pods → flagship DB, → messaging, documents and ai-gateway on the core) will cost far more than any encoding. Co-locate store-facing copies (as `infra/deploy/k8s/edge/shared-services.yaml` does for public-api) and cache control-plane reads.

## 6. Target architecture

```mermaid
flowchart LR
  B[Browser] -->|"HTTPS h2/h3"| CF[CloudFront]
  CF -->|"HTTPS, HTTP/2 to origin"| T["Traefik (core)"]
  APP[Expo app] -->|"HTTPS h2; h3 once UDP 443 is open<br/>REST JSON, card-shaped lists"| T
  API[API customer] -->|"REST JSON + gzip, OpenAPI"| T
  T -->|"HTTP/1.1"| NX["Next apps"]
  T -->|"HTTP/1.1 REST"| PUB["public-api"]
  T -->|"HTTP/1.1 REST"| MOB["mobile-service"]
  NX -->|"Connect over HTTP/1.1, pooled 60 s<br/>(REST twin kept)"| MSG["messaging"]
  PUB ==>|"PILOT: Connect, h2c port 3111 (or HTTP/1.1)<br/>breaker + deadline interceptors"| MSG
  NX -->|"Connect"| DOC["documents"]
  NX -->|"Connect server-stream<br/>(replaces SSE parsing)"| GW["ai-gateway"]
  CTL["controller"] -->|"Connect (connect-python)"| VO["voice"]
  C[("infra/shared/api-contracts/proto<br/>buf lint + breaking + generate")] -.-> MSG
  C -.-> PUB
  C -.-> NX
  C -.-> VO
```

## 7. Contract approach

- **Layout:**
  - `packages/api-contracts/proto/jeffi/<domain>/v1/*.proto`, one package per service and major version (`jeffi.messaging.v1`, `jeffi.documents.v1`, `jeffi.aigateway.v1`, `jeffi.voice.v1`).
  - `buf.yaml` at `infra/shared/api-contracts/` (lint `STANDARD`, breaking `WIRE_JSON`) and `buf.gen.yaml` with `protoc-gen-es` (`target=ts`) writing to `infra/shared/api-contracts/src/gen/`.
  - The TS output is committed, like the other generated files in `infra/docs/CODE_STYLE.md`. Its regenerate command (`npm run contracts:gen`) and CI job (`buf lint`, `buf breaking --against '.git#branch=main,subdir=infra/shared/api-contracts'`, then regenerate and diff) get a row in that table.
  - Python stubs for voice-service are generated in its own build from the same files.
- **Source of truth:**
  - Internal calls: proto.
  - The public API: stays Zod → OpenAPI (`public-api-service/src/openapi.ts`), because that is the product customers read. public-api maps its Zod-validated body to the proto message, as it already maps responses (`map`).
  - Validation: rules move into the proto with protovalidate (buf's `validate` annotations) or stay in Zod at the edge. Don't keep the same rule in both.
- **Naming:** services `MessagingService`, methods `SendMessage`, `GetMessage`, `ListMessages`. Connect URLs are `/jeffi.messaging.v1.MessagingService/SendMessage`, which a Traefik `PathPrefix` can route if ever exposed.
- **Auth and context:**
  - The HMAC service token stays in `authorization`, added by a client interceptor (`@jeffi/service-auth` signs) and checked by a server interceptor.
  - `x-request-id`, `traceparent` and the tenant ride as headers. The tenant is also in the token's claims, as today.
- **Idempotency:**
  - Methods without side effects get `option idempotency_level = NO_SIDE_EFFECTS` (Connect GET, safe to retry).
  - `SendMessage` carries an `idempotency_key` field, the same key public-api already takes in the `Idempotency-Key` header, so the breaker's retry can't double-send.
- **Breaking-change rules (enforced by `buf breaking`, category WIRE_JSON):**
  1. Never change or reuse a field number. Removed fields become `reserved` (number and name).
  2. Never change a field's type, its `optional`/`repeated` cardinality, or its JSON name. Connect's JSON codec and our logs depend on names.
  3. Add fields only. A new field is optional and must have a safe zero value, because old callers won't send it. Old servers ignore unknown fields, so new callers must not depend on them being honoured.
  4. Enums start with `*_UNSPECIFIED = 0`. Values are never removed (reserve them), and a server must accept unknown values.
  5. Renaming a service, method or package is a breaking change to the URL. Instead add the new name, migrate callers, then remove the old one after every store has rolled.
  6. A real break means a `v2` package served beside `v1`. `v1` stays until no caller anywhere uses it: platform pods roll first and store pods follow, so check the store fleet's image tags, not just the platform's.
- **Errors:** Connect codes map to HTTP for the REST twins and dashboards:

  | Connect code | HTTP |
  |---|---|
  | `invalid_argument` | 400 |
  | `unauthenticated` | 401 |
  | `permission_denied` | 403 |
  | `not_found` | 404 |
  | `already_exists` | 409 |
  | `resource_exhausted` | 429 |
  | `unavailable` | 503 |
  | `deadline_exceeded` | 504 |

  Error details carry the existing `{ error, message }` pair.

## 8. Phased rollout

| Phase | What | Exit criterion |
|---|---|---|
| 0. Baseline (1–2 days) | Turn on the metrics in §10 using the observability session's OTel and Coroot. Record a week of p50/p95/p99 per path, bytes per response, new connections per second, and cross-cloud RTT from a store pod | numbers in this doc's appendix |
| 1. Option (d) (3–6 days) | Compression on public-api; card-shaped product lists; shared undici agent; server keep-alive above Traefik's 90 s; CloudFront HTTP/2 to origin. Founder decides HTTP/3 and the mobile CDN | p95 and bytes improve against phase 0; no error-rate change |
| 2. Toolchain (2–3 days) | Bump `infra/deploy/services.Dockerfile` to `node:22-alpine` (connect-node needs Node ≥ 22) as its own release first. `buf` config, `messaging/v1` proto mirroring `SendMessageRequest`/`Message`/`BatchMessageRequest` from `@jeffi/api-contracts`, codegen, CI drift and breaking checks | CI green, generated TS committed |
| 3. Pilot (3–5 days) | messaging-service mounts the Connect handler (`@connectrpc/connect-fastify`) on its existing port 3101. public-api calls it through a Connect client with the breaker and deadline interceptors, behind `MESSAGING_TRANSPORT=connect` (default `rest`). Start with `GetMessage`/`ListMessages` (read-only), then `SendMessage`. Optionally add an h2c listener on a second port and compare | §10 criteria met over 2 weeks on the platform and one store; REST twin still serves the dashboard |
| 4. Widen (per service, 2–5 days each) | documents; the ai-gateway chat stream as a Connect server-stream; voice (Python) | each one ships with a REST twin until its callers have all moved |
| 5. Retire REST twins | only internal routes with no remaining caller (check store image tags); public and mobile REST stay | n/a |

**Why public-api → messaging is the pilot:**
- **Both ends are Fastify 5,** where `@connectrpc/connect-fastify` mounts beside existing routes. Next's App Router is the harder host: connect-next supports only the Pages Router (§3.7).
- **The shapes already exist** in `@jeffi/api-contracts` (`SendMessageRequest`, `Message`, `BatchMessageRequest`), so the proto is a translation, not a design exercise.
- **It is the one call with a copy on the AWS tenant edge** (`jeffi-stores-public-api-service-edge` → `jeffi-stores-messaging-service` on the core), so it is the only place transport could show a gain, and where cross-cloud keep-alive matters.
- **It is out of the shopper's path.** OTP and order notifications go storefront → messaging (`send-by-template.ts`) and stay REST until the pilot proves out.
- **It is easy to measure.** public-api already records every call against the key (`touchKey`) with a request id, and idempotency keys make a fallback retry safe.

## 9. Config each hop needs

Only phase 3's optional h2c listener and a future edge exposure need any of this. A Connect handler on the existing HTTP/1.1 port needs none.

**Node server (messaging-service, h2c on a second port):**
```ts
// existing HTTP/1.1 app keeps port 3101 (REST + Connect over HTTP/1.1, /healthz for kubelet)
import { fastifyConnectPlugin } from '@connectrpc/connect-fastify'
await app.register(fastifyConnectPlugin, { routes: messagingRoutes, interceptors: [verifyServiceToken] })
// optional h2c listener: http2.createServer has no HTTP/1.1 fallback, so it gets its own port
const h2 = Fastify({ http2: true, http2SessionTimeout: 72_000 })
await h2.register(fastifyConnectPlugin, { routes: messagingRoutes, interceptors: [verifyServiceToken] })
await h2.listen({ port: 3111, host: '0.0.0.0' })
```

**Kubernetes Service** (`infra/deploy/k8s/platform/45-messaging-service.yaml`, and the store copy in `tenant-workload.ts`):
```yaml
ports:
  - { name: http, port: 3101, targetPort: 3101 }
  - { name: grpc, port: 3111, targetPort: 3111, appProtocol: kubernetes.io/h2c }
```
- **`appProtocol` is a hint:** Traefik's CRD provider ignores it (§3.2), so it documents the port and helps other tools.
- **More than one replica:** add a headless twin (`clusterIP: None`) for client-side round robin, or rely on server-side max connection age (§3.4).

**Probes:** keep `httpGet /healthz` on 3101. Add a `grpc` probe on 3111 only once `grpc.health.v1.Health` is served there.

**Client (public-api):**
```ts
import { createConnectTransport } from '@connectrpc/connect-node'
const transport = createConnectTransport({ baseUrl: 'http://jeffi-stores-messaging-service.jeffi.svc.cluster.local:3111', httpVersion: '2', useBinaryFormat: true, interceptors: [serviceToken, deadline, breaker] })
```

**NetworkPolicy:** admit port 3111 wherever 3101 is admitted (`42-netpol.yaml`, `overlays/azure/patches/netpol.yaml`, store namespaces).

**Traefik IngressRoute** (only if a Connect/gRPC service is ever exposed at the edge, e.g. mobile):
```yaml
- match: Host(`mobile.jeffistores.in`) && PathPrefix(`/jeffi.mobile.v1.`)
  kind: Rule
  middlewares: [{ name: strip-client-cert, namespace: jeffi-edge }]   # not `compress`: gRPC compresses per message
  services: [{ name: jeffi-stores-mobile-service, port: 3113, scheme: h2c }]
```
- **`scheme: h2c` is mandatory:** Traefik picks the protocol from it, not from `appProtocol`.
- **`grpcWeb`:** add the middleware only if a browser must call native-gRPC handlers. Connect handlers already answer gRPC-Web, so it's normally unnecessary.
- **Long streams:** reference a `ServersTransport` with `forwardingTimeouts.readIdleTimeout: 30s` and `pingTimeout: 15s`.
- **Bad replicas:** with no active health check on a normal Service (§3.2), a gRPC readiness probe is what takes a bad replica out of Traefik's list.

**CloudFront** (only for native gRPC through the website distribution; Connect unary needs none of it):
- a cache behavior for `/jeffi.*` with `GrpcConfig: { Enabled: true }`, all seven methods, CachingDisabled, origin request policy AllViewer;
- the origin stays `https-only` (gRPC requires HTTPS end to end);
- set the read timeout above the longest stream message gap;
- no Lambda@Edge on that behavior.

**Azure:** nothing is needed for HTTP/2 over TCP 443.
- **HTTP/3:** an NSG rule for UDP 443, plus `ports.websecure.http3.enabled: true` and `advertisedPort: 443` in the Traefik HelmChartConfig (`platform/10-traefik.yaml` and the Azure patch, kept in step). ServiceLB then forwards UDP 443.
- **Long-lived streams:** HTTP/2 pings must come more often than the public IP's 4-minute idle timeout, or the timeout must be raised (4–30 min).

## 10. Measure before and after

| Metric | Source | Why |
|---|---|---|
| p50/p95/p99 latency per route, split into Traefik `Duration` and `OriginDuration` | Traefik access logs (already on), Coroot | edge vs app time |
| Handler time split into DB time and serialization time | OTel spans (observability session): `db.query` spans, plus a span around `JSON.stringify`/encode | proves the serialization share in §2.2 |
| Bytes per response, raw and on the wire | Traefik access log `DownstreamContentSize`, OTel attribute | trimming and compression gains |
| New TCP connections per second per pod; socket reuse ratio | Coroot (eBPF), undici `ClientStats`/pool stats | keep-alive gain |
| Cross-cloud RTT from a store pod to the core | a CronJob running `curl -w` to `/healthz` across Tailscale | sizes every cross-cloud decision |
| Client-side timings: `fetch` duration per endpoint in the app, JSON.parse time on a low-end Android | app telemetry (Firebase Analytics events or OTel web) | the only place payload trimming shows end to end |
| CloudFront: origin latency, error rate, cache hit rate | CloudFront standard metrics plus additional metrics (`OriginLatency`) | HTTP/2-to-origin and mobile CDN decisions |
| Pilot only: Connect vs REST latency for the same method, error codes, breaker opens, requests per pod | OTel attribute `rpc.system`/`transport`, breaker metrics | pilot exit criteria |

**Pilot exit criteria:**
- p95 no worse than REST, and better by at least 10 % on the cross-cloud copy;
- error rate unchanged;
- CPU per call no higher;
- requests spread across replicas within ±20 %;
- zero double sends, checked against idempotency keys.

## 11. Open questions for the founder

1. **Goal:** is the aim speed, or typed contracts and streaming? Speed says do (d) and stop. Contracts say continue to the Connect pilot.
2. **CloudFront HTTP/2 to origin:** switch the website distribution's origin to HTTP/2? There's no extra cost.
3. **Mobile through CloudFront:** put `mobile.jeffistores.in` (and `public.`) behind CloudFront? The India gain is roughly a wash (§2.1). The benefit is far-away users and a WAF option. India pricing is $0.0120 per 10,000 HTTPS requests and $0.109/GB after the first free TB, or a flat-rate plan (Pro $15/month).
4. **WAF:** add AWS WAF to the website distribution (none today)? It's a monthly cost per web ACL and rule plus a per-request charge.
5. **HTTP/3:** open UDP 443 on the Azure NSG for `mobile.`/`public.`? It's a cloud setting change.
6. **Store placement:** if stores move to AWS nodes, co-locate store-facing copies of messaging and documents on the AWS side (as already done for public-api)? That is where the 200 ms round trips are.
7. **Toolchain:** adopt `buf` and committed generated code in `infra/shared/api-contracts` now, or after the multi-tenant split settles?
8. **Public API:** confirm it stays REST + OpenAPI, with gRPC only on customer demand.
9. **Node 22:** bump the services image from Node 20 to 22 ahead of any Connect work? connect-node needs it, and Node 20 is past end of life.

## Sources

All fetched 2026-12-04. The date in brackets is the page's own date or the version it covers. "No date" means the page shows none.

**CloudFront**
- [S1] Amazon CloudFront supports gRPC delivery (2024-11-20). https://aws.amazon.com/about-aws/whats-new/2024/11/amazon-cloudfront-supports-grpc-delivery/
- [S2] Using gRPC with CloudFront distributions (no date). https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/distribution-using-grpc.html
- [S3] Cache behavior settings: allowed methods (no date). https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesCacheBehavior.html; FAQ https://aws.amazon.com/cloudfront/faqs/
- [S4] Amazon CloudFront HTTP/2 to origins (posted 2026-11-23). https://aws.amazon.com/about-aws/whats-new/2026/01/amazon-cloudfront-http2-origins/
- [S5] Origin settings: Origin HTTP version (document history entry 2026-11-19). https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesOrigin.html; history https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/WhatsNew.html
- [S6] CustomOriginConfig API: `OriginHttpVersion`, keep-alive 1–300 s (default 5), read timeout 1–120 s (default 30) (no date). https://docs.aws.amazon.com/cloudfront/latest/APIReference/API_CustomOriginConfig.html
- [S7] Stale: re:Post "supported protocols" (no date). https://repost.aws/knowledge-center/cloudfront-supported-protocols
- [S8] CloudFront quotas (no date). https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html
- [S9] Origin response timeout controls (2025-07-30). https://aws.amazon.com/about-aws/whats-new/2025/07/amazon-cloudfront-origin-response-timeout-controls/
- [S10] How CloudFront works: regional edge caches and proxy methods (no date). https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/HowCloudFrontWorks.html; Origin Shield https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/origin-shield.html
- [S11] Serving compressed files (no date). https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/ServingCompressedFiles.html
- [S12] Troubleshoot compressed files (no date). https://repost.aws/knowledge-center/cloudfront-troubleshoot-compressed-files
- [S13] Managed cache policies (no date). https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-cache-policies.html
- [S14] CloudFront pay-as-you-go pricing (no date). https://aws.amazon.com/cloudfront/pricing/pay-as-you-go/
- [S15] CloudFront pricing and flat-rate allowances (no date). https://aws.amazon.com/cloudfront/pricing/; plan features https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html
- [S16] Flat-rate pricing plans (2025-11-18). https://aws.amazon.com/about-aws/whats-new/2025/11/aws-flat-rate-pricing-plans/

**Traefik and k3s**
- [S17] k3s release channels (stable v1.37.3+k3s1) and the v1.37.3+k3s1 release (Traefik v3.7.19). https://update.k3s.io/v1-release/channels; https://github.com/k3s-io/k3s/releases/tag/v1.37.3%2Bk3s1
- [S18] Traefik Kubernetes CRD HTTP service: `scheme`, health checks (v3.8). https://doc.traefik.io/traefik/reference/routing-configuration/kubernetes/crd/http/service/
- [S19] Traefik issue 11089, appProtocol support (opened 2024-09-16, open). https://github.com/traefik/traefik/issues/11089
- [S20] Traefik `grpcWeb` middleware (v3.8). https://doc.traefik.io/traefik/reference/routing-configuration/http/middlewares/grpcweb/
- [S21] Traefik PR 9451 (merged 2022-10-27, shipped in v3.0.0). https://github.com/traefik/traefik/pull/9451; https://github.com/traefik/traefik/releases/tag/v3.0.0
- [S22] grpc-web README: streaming limits (no date). https://github.com/grpc/grpc-web
- [S23] Traefik forum: grpcWeb CORS preflight 405 (2024-09-07, unanswered). https://community.traefik.io/t/grpc-web-middleware-cors-headers/24346
- [S24] Traefik ServersTransport (v3.8); h2c transport in source (v3.7). https://doc.traefik.io/traefik/reference/routing-configuration/kubernetes/crd/http/serverstransport/; https://github.com/traefik/traefik/blob/v3.7/pkg/server/service/smart_roundtripper.go
- [S25] Traefik load-balancing service: health check `mode: grpc` (v3.8). https://doc.traefik.io/traefik/reference/routing-configuration/http/load-balancing/service/
- [S26] Traefik PR 8583, gRPC health check (merged 2022-09-20, v3.0). https://github.com/traefik/traefik/pull/8583
- [S27] Traefik v3 migration notes: EndpointSlices from v3.1 (v3.8). https://doc.traefik.io/traefik/v3.8/migrate/v3/
- [S28] Traefik Kubernetes provider: pod IPs, strategies, `nativeLB` (v3.8). https://doc.traefik.io/traefik/reference/routing-configuration/kubernetes/gateway-api/
- [S29] Traefik v2→v3 details: HTTP/3 no longer experimental. https://doc.traefik.io/traefik/migrate/v2-to-v3-details/
- [S30] Traefik entrypoints: http3, advertisedPort (v3.8). https://doc.traefik.io/traefik/reference/install-configuration/entrypoints/
- [S31] Traefik Helm chart values (master branch). https://raw.githubusercontent.com/traefik/traefik-helm-chart/master/traefik/values.yaml
- [S32] k3s Helm add-ons: HelmChartConfig `valuesContent` (updated 2026-12-02). https://docs.k3s.io/add-ons/helm; https://docs.k3s.io/networking/networking-services
- [S33] k3s ServiceLB source (protocol passed through) and klipper-lb entry script. https://github.com/k3s-io/k3s/blob/master/pkg/cloudprovider/servicelb.go; https://github.com/k3s-io/klipper-lb/blob/master/entry

**Azure**
- [S34] Public IP addresses: idle timeout 4–30 min (updated 2026-02-25). https://learn.microsoft.com/en-us/azure/virtual-network/ip-services/public-ip-addresses
- [S35] Network security groups overview (2025-07-15). https://learn.microsoft.com/en-us/azure/virtual-network/network-security-groups-overview
- [S36] Application Gateway FAQ: backend always HTTP/1.1 (updated 2026-12-02). https://learn.microsoft.com/en-us/azure/application-gateway/application-gateway-faq
- [S37] Application Gateway for Containers: gRPC (updated 2026-08-03). https://learn.microsoft.com/en-us/azure/application-gateway/for-containers/grpc
- [S38] Azure Front Door gRPC, public preview (updated 2026-11-06). https://learn.microsoft.com/en-us/azure/frontdoor/grpc

**Kubernetes**
- [S39] gRPC Load Balancing on Kubernetes without Tears (2018-11-07). https://kubernetes.io/blog/2018/11/07/grpc-load-balancing-on-kubernetes-without-tears/
- [S40] Service `appProtocol` (last modified 2026-10-24). https://kubernetes.io/docs/concepts/services-networking/service/#application-protocol
- [S41] KEP-3726, standard application protocols (stable v1.27). https://www.kubernetes.dev/resources/keps/3726/

**Browsers, Connect, protobuf**
- [S42] The state of gRPC in the browser (2019-01-08). https://grpc.io/blog/state-of-grpc-web/
- [S43] Connect protocol reference (no date). https://connectrpc.com/docs/protocol/
- [S44] Connect for Node: GET requests and caching (no date). https://connectrpc.com/docs/node/get-requests-and-caching/
- [S45] connect-es v2.0.0 release (2024-11-19); npm registry, `@connectrpc/*` 2.3.0 (2026-10-27); v2.3.1 GitHub release (2026-11-25). https://github.com/connectrpc/connect-es/releases/tag/v2.0.0; https://registry.npmjs.org/@connectrpc/connect-node
- [S46] connect-next README (v2.3.0); issue 1513, App Router support (maintainer comment 2025-07-07); issue 542, route handlers (open). https://github.com/connectrpc/connect-es/blob/main/packages/connect-next/README.md; https://github.com/connectrpc/connect-es/issues/1513; https://github.com/connectrpc/connect-es/issues/542
- [S47] Connect for Node: server plugins (no date). https://connectrpc.com/docs/node/server-plugins/
- [S48] Connect for Node: using clients (no date). https://connectrpc.com/docs/node/using-clients/
- [S49] Node.js HTTP/2 API, `http2.connect`, `allowHTTP1` (v24.x). https://nodejs.org/api/http2.html
- [S50] Protobuf-ES v2 announcement (2024-08-14); npm `@bufbuild/protobuf` 2.17.0 (2026-11-05), `@bufbuild/buf` 1.76.0 (2026-12-03). https://buf.build/blog/protobuf-es-v2
- [S51] buf docs: generate, lint, breaking, breaking rules (no date). https://buf.build/docs/generate/; https://buf.build/docs/lint/; https://buf.build/docs/breaking/; https://buf.build/docs/breaking/rules/
- [S52] grpc-js README (1.14.7, 2026-10-29); grpc-node issue 1585, React Native (maintainer comment 2024-04-01). https://github.com/grpc/grpc-node/tree/master/packages/grpc-js; https://github.com/grpc/grpc-node/issues/1585
- [S53] gRPC custom load balancing (2024-11-12); keepalive (2025-11-10); naming (2024-10-15). https://grpc.io/docs/guides/custom-load-balancing/; https://grpc.io/docs/guides/keepalive/; https://github.com/grpc/grpc/blob/master/doc/naming.md

**React Native and Expo**
- [S54] Connect React Native example (2026-11-02); connect-es issue 199 (maintainer comment 2024-12-12); issue 1372, native transport not planned. https://github.com/connectrpc/examples-es/tree/main/react-native; https://github.com/connectrpc/connect-es/issues/199; https://github.com/connectrpc/connect-es/issues/1372
- [S55] Expo SDK 52 changelog (2024-11-12); `expo` SDK reference (SDK 58); `expo@56.0.0` `runtime.native.ts` (global fetch). https://expo.dev/changelog/2024/11-12-sdk-52; https://docs.expo.dev/versions/latest/sdk/expo/
- [S56] RN issue 27741, fetch streaming (open); connect-es issue 1363 and expo issue 33549, stream cancel; protobuf-es issue 1467, Hermes TextDecoder (closed 2026-07-20). https://github.com/react/react-native/issues/27741; https://github.com/connectrpc/connect-es/issues/1363; https://github.com/expo/expo/issues/33549; https://github.com/bufbuild/protobuf-es/issues/1467

**Next.js**
- [S57] Next.js self-hosting guide (2026-12-03); `start-server.ts` (v16.5.0, 2026-12-02). https://nextjs.org/docs/app/guides/self-hosting; https://github.com/vercel/next.js/blob/canary/packages/next/src/server/lib/start-server.ts

**Serialization**
- [S58] protobuf.js performance section (results committed 2026-08-26, Node v26.7.0). https://github.com/protobufjs/protobuf.js#performance
- [S59] Beating JSON performance with Protobuf (2017-01-31); Protobuf vs JSON sizes (2017-04-09); Is protobuf.js faster than JSON? (2021-04-21). https://auth0.com/blog/beating-json-performance-with-protobuf/; https://nilsmagnus.github.io/post/proto-json-sizes; https://dev.to/aspecto/is-protobuf-js-faster-than-json-ed4
- [S60] V8 release v7.6 (2019-06-19); The cost of JavaScript in 2019 (2019-06-25). https://v8.dev/blog/v8-release-76; https://v8.dev/blog/cost-of-javascript-2019

**Mobile HTTP stacks**
- [S61] OkHttp `OkHttpClient.kt` and `Protocol.kt` (repo now redirects to lysine-dev/okhttp, README 2026-10-22); Cronet (no date). https://github.com/lysine-dev/okhttp; https://developer.android.com/develop/connectivity/cronet
- [S62] WWDC21 "Accelerate networking with HTTP/3 and QUIC" (2021); WWDC18 "Optimizing your app for today's internet" (2018). https://developer.apple.com/videos/play/wwdc2021/10094/; https://developer.apple.com/videos/play/wwdc2018/714/

**Kubernetes probes**
- [S63] Configure liveness, readiness and startup probes (last modified 2026-08-04). https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/
