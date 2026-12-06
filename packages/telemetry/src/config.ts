// Telemetry settings from the standard OTEL_* env. Pure: nothing here loads the SDK.

export type Env = Record<string, string | undefined>

export interface TelemetryConfig {
  /** False when no OTLP endpoint is configured: nothing is patched or exported. */
  enabled: boolean
  tracesUrl: string | null
  metricsUrl: string | null
  serviceName: string
  environment: string
  sampleRatio: number
  parentBased: boolean
  /** The store this pod is pinned to (tenant pods only). */
  tenant: string | null
  resource: Record<string, string>
}

export const DEFAULT_SAMPLE_RATIO = 0.1

const trimSlashes = (s: string): string => {
  let end = s.length
  while (end > 0 && s[end - 1] === '/') end--
  return s.slice(0, end)
}

const signalUrl = (specific: string | undefined, base: string | undefined, path: string): string | null =>
  specific?.trim() || (base?.trim() ? `${trimSlashes(base.trim())}${path}` : null)

export function parseResourceAttributes(raw: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  for (const pair of (raw || '').split(',')) {
    const i = pair.indexOf('=')
    const key = pair.slice(0, i).trim()
    const value = pair.slice(i + 1).trim()
    if (i <= 0 || !key || !value) continue
    try {
      out[key] = decodeURIComponent(value)
    } catch {
      out[key] = value
    }
  }
  return out
}

function sampling(env: Env): { sampleRatio: number; parentBased: boolean } {
  const name = (env.OTEL_TRACES_SAMPLER || 'parentbased_traceidratio').toLowerCase()
  const parentBased = name.startsWith('parentbased_')
  if (name.endsWith('always_on')) return { sampleRatio: 1, parentBased }
  if (name.endsWith('always_off')) return { sampleRatio: 0, parentBased }
  const raw = env.OTEL_TRACES_SAMPLER_ARG?.trim()
  const arg = Number(raw)
  return { sampleRatio: raw && arg >= 0 && arg <= 1 ? arg : DEFAULT_SAMPLE_RATIO, parentBased }
}

export function telemetryConfig(env: Env, defaults: { serviceName: string }): TelemetryConfig {
  const off = env.OTEL_SDK_DISABLED === 'true'
  const base = env.OTEL_EXPORTER_OTLP_ENDPOINT
  const tracesUrl =
    off || env.OTEL_TRACES_EXPORTER === 'none' ? null : signalUrl(env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT, base, '/v1/traces')
  const metricsUrl =
    off || env.OTEL_METRICS_EXPORTER === 'none' ? null : signalUrl(env.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT, base, '/v1/metrics')
  const attributes = parseResourceAttributes(env.OTEL_RESOURCE_ATTRIBUTES)
  const serviceName = env.OTEL_SERVICE_NAME || attributes['service.name'] || defaults.serviceName
  const environment =
    attributes['deployment.environment'] || attributes['deployment.environment.name'] || env.NODE_ENV || 'development'
  const tenant = env.SERVICE_TENANT_SLUG || null
  return {
    enabled: !!(tracesUrl || metricsUrl),
    tracesUrl,
    metricsUrl,
    serviceName,
    environment,
    ...sampling(env),
    tenant,
    resource: {
      ...attributes,
      'service.name': serviceName,
      'service.version': env.NEXT_PUBLIC_APP_VERSION || env.APP_VERSION || 'unknown',
      'vcs.revision': env.NEXT_PUBLIC_GIT_SHA || env.GIT_SHA || 'unknown',
      'deployment.environment': environment,
      'deployment.environment.name': environment,
      ...(tenant ? { 'jeffi.tenant': tenant } : {}),
    },
  }
}

/** `.../messaging-service/src/server.ts` -> `jeffi-stores-messaging-service`, the platform deployment's name. */
export function nodeServiceName(entry: string | undefined): string {
  const dir = entry?.match(/([a-z]+(?:-[a-z]+)*-service)[\\/]/)?.[1]
  return dir ? `jeffi-stores-${dir}` : 'jeffi-service'
}
