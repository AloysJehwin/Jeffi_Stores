# Health probes and shutdown

Every service answers two questions: can this process serve (liveness, no dependency calls), and should it be
sent traffic (readiness, 503 when a dependency it can't work without is unreachable, and while draining). On
SIGTERM or SIGINT it stops taking new work, finishes what it has within a deadline, closes its pools and exits 0.

## Per service

| Service | Port | Liveness | Readiness | Readiness checks | On SIGTERM | Default deadline |
|---|---|---|---|---|---|---|
| controller, storefront, admin, business | 3000 | `/api/health` | `/api/ready` | `db`, `storeDb` (pinned store pods), `redis`* | Next drain (below); in-process cron stops | 20 s |
| showcase | 3000 | `/api/health` | `/api/ready` | `db` (control plane), `redis`* | Next drain | 20 s |
| messaging | 3101 | `/healthz` | `/readyz` | `db` | HTTP drain; bulk queue stops claiming, running items finish | 20 s |
| documents | 3102 | `/healthz` | `/readyz` | `db` | HTTP drain; bulk queue as above | 20 s |
| public-api | 3100 | `/healthz` | `/readyz` | `db` (control plane), `redis`* if configured | HTTP drain | 20 s |
| mobile | 3103 | `/healthz` (also `/api/health`) | `/readyz` | `db`, `redis`* if configured | HTTP drain | 20 s |
| ai gateway | 8080 | `/healthz` | `/readyz` | Redis queue; Ollama when no cloud text provider | Listener closes; jobs run while this replica's requests wait | 135 s |
| voice | 8080 | `/healthz` | `/readyz` | models preloaded | New calls get 503; live calls run on | 20 s |

\* Redis is reported but does not fail readiness unless `READY_REQUIRE_REDIS=1`.

## Readiness checks

`packages/tenancy/src/probes.ts` is the one implementation for the Next apps and the Fastify services.

- Each check has 1 s, its result is held for 2 s, and one call is in flight at a time (a call stuck for 30 s is
  replaced).
- Body: `{ "status": "ready" | "not_ready" | "draining", "checks": { "db": "ok" } }`. A failure reads
  `fail: <code>` (`ECONNREFUSED`, `28P01`, `timeout`) or `error`: never the message, which can name hosts and
  users. The message is logged once per kind of failure, with connection strings cut out.
- A pool with every connection in use counts as answering (`busy`).
- The Next route is `packages/store-core/src/app-shell/probes/ready.ts` (showcase has its own, over the control
  plane). Liveness stays `app-shell/probes/health.ts`.

The AI gateway builds on its own, so `ai-platform/gateway/src/lifecycle.ts` holds its copy of the drain; its
health bodies pass through `redacted()` (no backend URLs, IPs or host names).

### Redis does not gate readiness by default

Redis holds rate limits, locks and short-lived keys, and every replica shares it: failing readiness on it would
take all pods out together. The store-core client also stops retrying after three attempts
(`lib/shared/redis.ts`), so with `READY_REQUIRE_REDIS=1` a pod that lost Redis once would stay unready until
restarted. Fix the retry strategy before turning the flag on.

## Shutdown

Shared state is `packages/tenancy/src/lifecycle.ts`, on `globalThis[Symbol.for('jeffi.lifecycle')]`:
`draining`, stop hooks (stop taking work) and close hooks (close pools).

### Fastify services

`shutdownOnSignals(app)`: readiness 503, stop hooks, `app.close()` while sweeping idle keep-alive sockets,
wait for running queue items (`trackWork`), close pools and Redis, exit 0. The signal reaches them through
`deploy/load-secrets.mjs`, which forwards it.

The messaging approval and delivery sync loops have no stop handle. They are unref'd, idempotent polls and end
with the process.

### Next standalone servers

The images run `node deploy/load-secrets.mjs`, which spawns `cluster-server.js`
(`deploy/next-cluster-server.js`), which requires Next's `server.js`.

Next's own signal handler stays on (no `NEXT_MANUAL_SIG_HANDLE`). It closes the server, waits for requests and
`after()` work, then exits; `after()` work (KYB checks, showcase leads, agent replies) can only be awaited from
inside Next, so a replacement handler would drop it. `installDrain` adds what Next lacks, from a listener that
runs first:

1. marks draining, so `/api/ready` answers 503, and runs stop hooks (cron timers);
2. drops idle keep-alive sockets every 250 ms;
3. at the deadline closes the remaining connections, and exits 1 s later even if `after()` work is still going;
4. wraps `process.exit` so pools and Redis (registered in `instrumentation.ts`) close first.

Before this, a request had until the kubelet's SIGKILL (grace period minus preStop). It now has
`SHUTDOWN_GRACE_MS`. `next start` outside the images gets none of this.

### AI gateway

`node` is PID 1 there and had no handler, so the container ran on until SIGKILL at its 150 s grace period. The
drain keeps that room (135 s by default) and ends as soon as nothing waits.

### Voice

`DrainingServer` (`voice-service/src/voice_service/app.py`) drains before uvicorn closes the sockets. A second
signal stops at once. Calls still up at the deadline are ended and reported as before. Longer calls need a larger
`VOICE_DRAIN_S` and a matching `terminationGracePeriodSeconds`.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `SHUTDOWN_GRACE_MS` | `20000` (gateway `135000`) | Time for requests and jobs to finish |
| `READY_CHECK_TIMEOUT_MS` | `1000` | Per check |
| `READY_CACHE_MS` | `2000` | How long a result is held; `0` = none |
| `READY_REQUIRE_REDIS` | unset | `1` = a Redis failure fails readiness |
| `VOICE_DRAIN_S` | `SHUTDOWN_GRACE_MS / 1000` | Voice only; `0` = stop at once |

## Pod settings these assume

`preStop + SHUTDOWN_GRACE_MS + about 4 s <= terminationGracePeriodSeconds`.

- Fastify services and showcase: preStop 5, grace 30 (29 s worst case).
- Next apps: preStop 10, grace 60. There is room for `SHUTDOWN_GRACE_MS=45000` if long requests must survive a
  rollout.
- AI gateway: preStop 5, grace 150. Voice: preStop 5, grace 60.

Probes: point `readinessProbe` at the readiness path and `livenessProbe` at the liveness path. The exception is
the AI gateway, which keeps both on `/healthz`: its `/readyz` checks Redis and Ollama, which every replica
shares.
