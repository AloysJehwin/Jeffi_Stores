# Observability: traces, metrics, logs

One setup, `infra/shared/telemetry` (`@jeffi/telemetry`), used by the five Next apps and the four Node services.
Nothing is patched or exported unless an OTLP endpoint is configured.

| Piece | Where |
|---|---|
| Next apps | `infra/shared/store-core/src/instrumentation.ts` (`register`, `onRequestError`), re-exported by each app |
| Node services | first line of `src/server.ts`: `import '@jeffi/telemetry/register'` |
| Config and metrics collector | `infra/deploy/k8s/platform/50-observability.yaml` |
| Coroot's settings and alert rules | `infra/deploy/k8s/platform/51-monitoring.yaml` |

Not instrumented: `ai-gateway-service/gateway` (its image does not copy `infra/shared/`), `voice-service` (Python), the
mobile app, the cron runner (`infra/deploy/cron-runner.mjs`; the runs it starts are traced in the controller).

## What is traced

- Incoming requests: Next's own server span in the apps (it carries the route), `instrumentation-http` in the Node
  services (Fastify routes are named from the route pattern).
- Outgoing `fetch`/undici and `http` calls, Postgres queries and Redis commands, with W3C `traceparent` on the way out.
- Queries with no request or job around them (pollers, bulk workers) are left out; they would each start a trace.
- Probes (`/api/health`, `/api/ready`, `/healthz`, `/readyz`) and `/_next/static` are never recorded.

Spans carry `service.name`, `deployment.environment`, `service.version`, `vcs.revision`, `http.host`,
`jeffi.request_id` and `jeffi.tenant` where the store is known: from a `*.jeffistores.in` host, a service token or
API key, or `SERVICE_TENANT_SLUG` on a tenant pod. A custom domain shows as `http.host` only.

## Following one request

1. Take `x-request-id` from the response (the apps also send `x-trace-id`). A caller's own `x-request-id` is kept
   if it is 8-128 characters of letters, digits and `._:-`; otherwise it is the trace id.
2. Coroot, Logs: search that value. Every JSON line has `trace_id`, `span_id`, `request_id`, `service`, `tenant`.
3. Coroot, Traces: open the `trace_id`. Services propagate `traceparent`, so one trace covers app, service,
   database and Redis. `x-request-id` is also forwarded to our own services (never to third parties).
4. Only a tenth of traces are kept. To keep one on purpose, send a sampled header:
   `traceparent: 00-<32 hex>-<16 hex>-01`.

## Settings

The `jeffi-telemetry` ConfigMap (namespace `jeffi`, copied into store namespaces by the controller) is taken with
`envFrom`. Anything set in a container's `env` wins over it.

| Variable | Meaning | Default |
|---|---|---|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | base URL; `/v1/traces` and `/v1/metrics` are appended | unset = off |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` / `..._METRICS_ENDPOINT` | full URL for one signal | from the base |
| `OTEL_TRACES_EXPORTER` / `OTEL_METRICS_EXPORTER` | `none` turns one signal off | on |
| `OTEL_SDK_DISABLED` | `true` turns everything off | |
| `OTEL_TRACES_SAMPLER` | `parentbased_traceidratio`, `traceidratio`, `always_on`, `always_off` | first |
| `OTEL_TRACES_SAMPLER_ARG` | share of new traces kept | `0.1` |
| `OTEL_SERVICE_NAME` | service name | `jeffi-stores-<name>-service` |
| `OTEL_RESOURCE_ATTRIBUTES` | extra resource attributes | |
| `OTEL_LOG_LEVEL` | the SDK's own diagnostics, e.g. `error` to see failed exports | silent |
| `LOG_LEVEL` | level for `log.*` and Fastify | `info` |
| `LOG_FORMAT` | `json` or `text` for `log.*`; `json` also converts `console.*` | json in production |

Sampling is parent-based: a service follows its caller's decision. A deployment with only
`OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` (today's manifests) gets traces and logs but no metrics.

## Collector

Coroot takes OTLP traces and logs (protobuf over HTTP). It does **not** take OTLP metrics: its `/v1/metrics` is
Prometheus remote write. So traces go straight to `coroot-coroot.observability:8080`, and metrics go to a small
OpenTelemetry Collector (`otel-collector.observability:4318`) that remote-writes into Coroot's Prometheus
(`coroot-prometheus:9090`, a name taken from the operator's source: check it on the first apply).

`50-observability.yaml` is not in the kustomization and a release does not apply it; apply it by hand. Not yet done on
Azure (checked 2026-12-29): neither the `jeffi-telemetry` ConfigMap nor the collector is there, so the series below are
missing. `51-monitoring.yaml` comes with every release (`rollout.sh platform prep`); rules set there can't be edited in
Coroot.

## Metrics

Every request and dependency call is counted, sampled or not.

| Prometheus series | Labels |
|---|---|
| `jeffi_server_duration_milliseconds_{count,sum,bucket}` | `job`, `http_route`, `http_request_method`, `http_response_status_code`, `error`, `jeffi_tenant` (tenant pods) |
| `jeffi_dependency_duration_milliseconds_{count,sum,bucket}` | `job`, `dependency_type` (db, http), `dependency_target`, `error`, `jeffi_tenant` |
| `jeffi_dependency_events_total` | `job`, `dependency_target`, `event_kind` |

```
sum by (job, http_route) (rate(jeffi_server_duration_milliseconds_count[5m]))
sum by (job) (rate(jeffi_server_duration_milliseconds_count{error="true"}[5m])) / sum by (job) (rate(jeffi_server_duration_milliseconds_count[5m]))
histogram_quantile(0.95, sum by (le, job, http_route) (rate(jeffi_server_duration_milliseconds_bucket[5m])))
```

`http_route` is a route pattern or `unmatched`, never a raw path. Dependency targets are a database system or a
host name, capped at 100 per process (the rest are `other`).

## Logging

```ts
import { log, createLogger, setTenant } from '@jeffi/telemetry'   // server code only
log.warn('payment capture failed', { orderId, err })
const sms = createLogger({ component: 'sms' })
```

Existing `console.*` calls are converted to the same JSON when telemetry is on (or `LOG_FORMAT=json`), so they need
no rewrite (a single argument that is already JSON with a `msg` keeps its fields). Fastify's logger gets the trace ids and redaction in production. Put values in fields, not in the
message string, and never use a field name to smuggle an id that looks like a credential.

## Redaction

Applied to log messages and fields, exported span names, URLs, SQL and Redis text, and exception messages.

- Fields whose name ends in `authorization`, `cookie`, `secret`, `password`, `token`, `signature`, `apiKey`,
  `privateKey`, `accessKey` (and `otp`, `pin`, `cvv`, session cookie names), and fields named like a phone, mobile,
  WhatsApp number or email: the whole value.
- In any text: emails, phone numbers (international, and bare Indian mobiles), JWTs, bearer tokens, our and common
  provider key prefixes, passwords in connection strings, `token=` / `password=` style pairs and query parameters.
- In URLs: the segment after `/view/`, `/d/`, `/s/`, `/reset-password/`, `/unsubscribe/`, `/invite/`,
  `/magic-link/`, long random segments, `code=`, and whatever a Fastify route calls `:token` or `:code`.
- Kept: UUIDs, slugs, order and invoice numbers, session row ids.
- Known cost: any bare 10-digit number starting 6-9 reads as a phone number.
- Not covered: names and postal addresses in free text, client IP addresses, Traefik's access logs.

## Dependency events (for retry, timeout and circuit-breaker code)

```ts
import { recordDependencyEvent } from '@jeffi/telemetry'
recordDependencyEvent({ target: 'razorpay', kind: 'retry' })
// kind: 'retry' | 'timeout' | 'breaker_open' | 'breaker_close' | 'rejected'
```

`target` is a short fixed name (it becomes a metric label): never a URL, host with ids, or tenant. It counts
`jeffi_dependency_events_total`, adds an event to the active span, and logs breaker open and close. It is safe to
call when telemetry is off.

`@jeffi/resilience` has its own hook; plug it in once both are merged, in `src/register.ts` and `src/next.ts` of
this package (and add `"@jeffi/resilience": "*"` to its `package.json`):

```ts
import { setDependencyRecorder } from '@jeffi/resilience'
import { recordResilienceEvent } from './metrics'
setDependencyRecorder(recordResilienceEvent)
```

It counts retries, timeouts, rejections and breaker changes; resilience writes the log lines itself.

## Limits

- Anyone can send a sampled `traceparent` and have their request kept. The edge should drop that header from the
  internet if it is abused.
- Traefik does not emit spans yet, so a trace starts at the app.
- Not yet seen running: that Postgres and Redis spans appear from the bundled Next server, and the metric names
  after remote write. Check both on the first deploy.
