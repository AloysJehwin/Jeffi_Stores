// The Next apps' side of the setup, called from instrumentation.ts in the Node runtime only.
import { setDependencyRecorder } from '@jeffi/resilience'
import { trace } from '@opentelemetry/api'
import { telemetryConfig, type Env } from './config'
import type { RequestOptions } from './http'
import { installJsonConsole, log, setLogIdentity } from './logger'
import { recordResilienceEvent } from './metrics'
import { redactString, redactUrl } from './redact'
import { startSdk, telemetryStarted, type OtelLibs } from './sdk'

export interface NextOptions extends RequestOptions {
  app?: string
  env?: Env
}

async function loadLibs(): Promise<OtelLibs> {
  const [resources, traceNode, traceBase, sdkMetrics, otlpTrace, otlpMetrics, instrumentation, http, pg, ioredis, undici] =
    await Promise.all([
      import('@opentelemetry/resources'),
      import('@opentelemetry/sdk-trace-node'),
      import('@opentelemetry/sdk-trace-base'),
      import('@opentelemetry/sdk-metrics'),
      import('@opentelemetry/exporter-trace-otlp-proto'),
      import('@opentelemetry/exporter-metrics-otlp-proto'),
      import('@opentelemetry/instrumentation'),
      import('@opentelemetry/instrumentation-http'),
      import('@opentelemetry/instrumentation-pg'),
      import('@opentelemetry/instrumentation-ioredis'),
      import('@opentelemetry/instrumentation-undici'),
    ])
  return { resources, traceNode, traceBase, sdkMetrics, otlpTrace, otlpMetrics, instrumentation, http, pg, ioredis, undici }
}

export async function startNextTelemetry({ app, env = process.env, tenantFromHost }: NextOptions = {}): Promise<boolean> {
  const config = telemetryConfig(env, { serviceName: `jeffi-stores-${app || 'storefront'}-service` })
  setLogIdentity({ service: config.serviceName, tenant: config.tenant })
  if (config.enabled || env.LOG_FORMAT === 'json') installJsonConsole()
  if (!config.enabled) return false
  startSdk(await loadLibs(), config, { framework: 'next', tenantFromHost })
  setDependencyRecorder(recordResilienceEvent)
  // Server externals: requiring them now lets the hooks patch them (they may be loaded already).
  await Promise.allSettled([import('http'), import('https'), import('pg'), import('ioredis')])
  return true
}

/** Next's onRequestError: one structured line with the route, and the error on the span. */
export function logRequestError(
  error: unknown,
  request: { path: string; method: string },
  context: { routePath?: string; routeType?: string }
): void {
  if (!telemetryStarted()) return
  const err = error instanceof Error ? error : new Error(String(error))
  trace.getActiveSpan()?.recordException({ name: err.name, message: redactString(err.message) })
  log.error('request error', {
    err,
    method: request.method,
    path: redactUrl(request.path),
    route: context.routePath,
    routeType: context.routeType,
  })
}
