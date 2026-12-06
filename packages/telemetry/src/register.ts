// Node services import this first: `import '@jeffi/telemetry/register'`. Everything is require()d, synchronously,
// so the patches are in place before the service's other imports run (a top-level await would let them run first).
import { createRequire } from 'node:module'
import { setDependencyRecorder } from '@jeffi/resilience'
import { nodeServiceName, telemetryConfig } from './config'
import { instrumentFastify } from './fastify'
import { installJsonConsole, setLogIdentity } from './logger'
import { recordResilienceEvent } from './metrics'
import { patchPino } from './pino'
import { startSdk, type OtelLibs } from './sdk'

const config = telemetryConfig(process.env, { serviceName: nodeServiceName(process.argv[1]) })
setLogIdentity({ service: config.serviceName, tenant: config.tenant })
const load = createRequire(import.meta.url)

// Log redaction is wanted in production with or without an exporter.
if (config.enabled || process.env.NODE_ENV === 'production') patchPino(load)
if (config.enabled || process.env.LOG_FORMAT === 'json') installJsonConsole()

// A telemetry fault must not stop the service.
try {
  if (config.enabled) start()
} catch (err) {
  console.error('[telemetry] not started:', err)
}

function start(): void {
  const libs: OtelLibs = {
    resources: load('@opentelemetry/resources'),
    traceNode: load('@opentelemetry/sdk-trace-node'),
    traceBase: load('@opentelemetry/sdk-trace-base'),
    sdkMetrics: load('@opentelemetry/sdk-metrics'),
    otlpTrace: load('@opentelemetry/exporter-trace-otlp-proto'),
    otlpMetrics: load('@opentelemetry/exporter-metrics-otlp-proto'),
    instrumentation: load('@opentelemetry/instrumentation'),
    http: load('@opentelemetry/instrumentation-http'),
    pg: load('@opentelemetry/instrumentation-pg'),
    ioredis: load('@opentelemetry/instrumentation-ioredis'),
    undici: load('@opentelemetry/instrumentation-undici'),
  }
  startSdk(libs, config, { framework: 'node' })
  setDependencyRecorder(recordResilienceEvent)
  instrumentFastify()
  // An ESM `import pg from 'pg'` skips the require hook, so load these through it first, as the service resolves them.
  const fromService = createRequire(process.argv[1] || import.meta.url)
  for (const name of ['node:http', 'node:https', 'pg', 'ioredis']) {
    try {
      fromService(name)
    } catch {
      // not a dependency of this service
    }
  }
}
