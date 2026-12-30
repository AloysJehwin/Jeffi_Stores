# Health probes and shutdown

Every service answers two questions: can this process serve (liveness, no dependency calls), and should it be
sent traffic (readiness, 503 when a dependency it can't work without is unreachable, and while draining). On
SIGTERM or SIGINT it stops taking new work, finishes what it has within a deadline, closes its pools and exits 0.

## Per service

| Service | Port | Liveness | Readiness | Readiness checks | On SIGTERM | Default deadline |
|---|---|---|---|---|---|---|
| controller, storefront, admin, business | 3000 | `/api/health` | `/api/ready` | `db`, `storeDb` (pinned store pods), `redis`* | Next drain (below); in-process cron stops | 20 s |
| showcase | 3000 | `/api/health` | `/api/ready` | `db` (control plane), `redis`* | Next drain | 20 s |
| messaging | 3101 | `/healthz` | `/readyz` | `db` | HTTP drain; bulk queue and sync loops stop, running work finishes | 20 s |
| documents | 3102 | `/healthz` | `/readyz` | `db` | HTTP drain; bulk queue as above | 20 s |
| public-api | 3100 | `/healthz` | `/readyz` | `db` (control plane), `redis`* if configured | HTTP drain | 20 s |
| mobile | 3103 | `/healthz` (also `/api/health`) | `/readyz` | `db`, `redis`* if configured | HTTP drain | 20 s |
| ai gateway | 8080 | `/healthz` | `/readyz` | Redis queue; Ollama when no cloud text provider | Listener closes; jobs run while this replica's requests wait | 135 s |
| voice | 8080 | `/healthz` | `/readyz` | models preloaded | New calls get 503; live calls run on | 20 s |

\* Redis is reported but does not fail readiness unless `READY_REQUIRE_REDIS=1`.

## Readiness checks

`infra/shared/tenancy/src/probes.ts` is the one implementation for the Next apps and the Fastify services.

- Each check has 1 s, its result is held for 2 s, and one call is in flight at a time (a call stuck for 30 s is
  replaced).
- Body: `{ "status": "ready" | "not_ready" | "draining", "checks": { "db": "ok" } }`. A failure reads
  `fail: <code>` (`ECONNREFUSED`, `28P01`, `timeout`) or `error`: never the message, which can name hosts and
  users. The message is logged once per kind of failure, with connection strings cut out.
- A pool with every connection in use counts as answering (`busy`).
- The Next route is `infra/shared/store-core/src/app-shell/probes/ready.ts` (showcase has its own, over the control
  plane). Liveness stays `app-shell/probes/health.ts`.

The AI gateway builds on its own, so `ai-gateway-service/gateway/src/lifecycle.ts` holds its copy of the drain; its
health bodies pass through `redacted()` (no backend URLs, IPs or host names).

### Redis does not gate readiness by default

Redis holds rate limits, locks and short-lived keys, and every replica shares it: failing readiness on it would
take all pods out together.

The store-core client (`lib/shared/redis.ts`) still gives up after three quick retries, so commands fail at once
during an outage. ioredis never reconnects by itself after that (a pod used to stay without Redis until
restarted), so the client now tries again every 5 s, failing commands rather than queueing them meanwhile. The
pub/sub subscriber connection never gives up and re-subscribes when it is back.

## Shutdown

Shared state is `infra/shared/tenancy/src/lifecycle.ts`, on `globalThis[Symbol.for('jeffi.lifecycle')]`:
`draining`, stop hooks (stop taking work) and close hooks (close pools).

### Fastify services

`shutdownOnSignals(app)`: readiness 503, stop hooks, `app.close()` while sweeping idle keep-alive sockets,
wait for running queue items (`trackWork`), close pools and Redis, exit 0. The signal reaches them through
`infra/deploy/load-secrets.mjs`, which forwards it.

Background work stops with the drain, and the drain waits for what is running, inside the same deadline:

- the `@jeffi/bulk` worker: its stop resolves once the running items have finished (`onStopAndWait`);
- messaging's approval, Meta template and delivery sync loops: each starter returns a stop; a running pass ends
  after its current store or send (`trackWork`).

### Next standalone servers

The images run `node infra/deploy/load-secrets.mjs`, which spawns `cluster-server.js`
(`infra/deploy/next-cluster-server.js`), which requires Next's `server.js`.

Next's own signal handler stays on (no `NEXT_MANUAL_SIG_HANDLE`). It closes the server, waits for requests and
`after()` work, then exits; `after()` work (KYB checks, showcase leads, agent replies) can only be awaited from
inside Next, so a replacement handler would drop it. `installDrain` adds what Next lacks, from a listener that
runs first:

1. marks draining, so `/api/ready` answers 503, and runs stop hooks (cron timers);
2. drops idle keep-alive sockets every 250 ms;
3. at the deadline closes the remaining connections, and exits 1 s later even if `after()` work is still going;
4. wraps `process.exit` so pools and Redis (registered in `instrumentation.ts`) close first.

Before this, a request had until the kubelet's SIGKILL (grace period minus preStop). It now has
`SHUTDOWN_GRACE_MS`.

### `next start`

There is no `cluster-server.js` around it, so `instrumentation.ts` calls `drainNextStart`
(`infra/shared/tenancy/src/node-shutdown.ts`) in production when `installDrain` has not run: draining, stop hooks,
the deadline and the pool closes, with Next's own handler still closing the server. It has no sweep of idle
keep-alive sockets (it holds no server handle), so Next may take its keep-alive timeout longer to finish.
`next dev` is left alone.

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
