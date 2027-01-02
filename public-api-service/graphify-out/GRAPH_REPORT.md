# Graph Report - public-api-service  (2027-01-02)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 236 nodes · 341 edges · 13 communities (11 shown, 2 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `e5604373`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- [[_COMMUNITY_Community 0|Community 0]]
- [[_COMMUNITY_Community 1|Community 1]]
- [[_COMMUNITY_Community 2|Community 2]]
- [[_COMMUNITY_Community 3|Community 3]]
- [[_COMMUNITY_Community 4|Community 4]]
- [[_COMMUNITY_Community 5|Community 5]]
- [[_COMMUNITY_Community 6|Community 6]]
- [[_COMMUNITY_Community 7|Community 7]]
- [[_COMMUNITY_Community 8|Community 8]]
- [[_COMMUNITY_Community 9|Community 9]]
- [[_COMMUNITY_Community 10|Community 10]]
- [[_COMMUNITY_Community 11|Community 11]]
- [[_COMMUNITY_Community 12|Community 12]]

## God Nodes (most connected - your core abstractions)
1. `cp()` - 8 edges
2. `ApiKeyRow` - 7 edges
3. `scripts` - 6 edges
4. `adminPaths()` - 6 edges
5. `specFor()` - 6 edges
6. `storeSpec()` - 6 edges
7. `lookupKey()` - 6 edges
8. `flagshipSpec()` - 5 edges
9. `operation()` - 5 edges
10. `classifyHost()` - 5 edges

## Surprising Connections (you probably didn't know these)
- `proxy()` --calls--> `signServiceToken()`  [EXTRACTED]
  public-api-service/src/server.ts → infra/shared/service-auth/src/index.ts
- `proxy()` --calls--> `toPaise()`  [EXTRACTED]
  public-api-service/src/server.ts → infra/shared/pricing/src/index.ts
- `cp()` --calls--> `mainPool()`  [EXTRACTED]
  public-api-service/src/keys.ts → infra/shared/tenancy/src/pools.ts
- `ApiKeyRow` --references--> `ApiScope`  [EXTRACTED]
  public-api-service/src/keys.ts → infra/shared/api-contracts/src/index.ts
- `FastifyRequest` --references--> `ApiKeyRow`  [EXTRACTED]
  public-api-service/src/server.ts → public-api-service/src/keys.ts

## Import Cycles
- None detected.

## Communities (13 total, 2 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.07
Nodes (25): adminHostFor(), AdminTokenRow, classifyHost(), DEVICE_PATHS, devPort(), FastifyRequest, GatewayDeps, inCluster() (+17 more)

### Community 1 - "Community 1"
Cohesion: 0.07
Nodes (20): app, dbReady, fail(), port, idempotencyKey(), priceList, signServiceToken(), toPaise() (+12 more)

### Community 2 - "Community 2"
Cohesion: 0.10
Nodes (21): FastifyRequest, g, API_SCOPES, ApiScope, ApiKeyRow, cache, cp(), generateKey() (+13 more)

### Community 3 - "Community 3"
Cohesion: 0.13
Nodes (26): ADMIN_NOTES, ADMIN_TOKEN, adminPaths(), adminRoutesFor(), flagshipSpec(), loadManifest(), Manifest, MANIFEST_URL (+18 more)

### Community 4 - "Community 4"
Cohesion: 0.08
Nodes (19): Case, cases, conforms(), deref(), document, errBody, message, problems() (+11 more)

### Community 5 - "Community 5"
Cohesion: 0.11
Nodes (18): devDependencies, @types/node, @types/pg, typescript, vitest, @vitest/coverage-v8, license, name (+10 more)

### Community 6 - "Community 6"
Cohesion: 0.12
Nodes (17): dependencies, @asteasolutions/zod-to-openapi, @aws-sdk/client-secrets-manager, fastify, @fastify/rate-limit, ioredis, @jeffi/api-contracts, @jeffi/pricing (+9 more)

### Community 7 - "Community 7"
Cohesion: 0.21
Nodes (13): Claim, dedupeKeyFor(), Held, idempotencyHooks(), IdempotencyStore, keepsKey(), Query, RELEASE (+5 more)

### Community 8 - "Community 8"
Cohesion: 0.33
Nodes (3): hashKey(), seed(), undiciMock

### Community 9 - "Community 9"
Cohesion: 0.40
Nodes (3): addCacheHeaders(), SHARED, app

### Community 10 - "Community 10"
Cohesion: 0.50
Nodes (3): exclude, extends, include

## Knowledge Gaps
- **101 isolated node(s):** `Case`, `cases`, `document`, `errBody`, `message` (+96 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **2 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `ApiKeyRow` connect `Community 2` to `Community 1`, `Community 4`?**
  _High betweenness centrality (0.047) - this node is a cross-community bridge._
- **Why does `buildOpenApi()` connect `Community 4` to `Community 1`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._
- **Why does `specFor()` connect `Community 3` to `Community 1`?**
  _High betweenness centrality (0.018) - this node is a cross-community bridge._
- **What connects `Case`, `cases`, `document` to the rest of the system?**
  _101 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.06794871794871794 - nodes in this community are weakly interconnected._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.07007575757575757 - nodes in this community are weakly interconnected._
- **Should `Community 2` be split into smaller, more focused modules?**
  _Cohesion score 0.0967741935483871 - nodes in this community are weakly interconnected._