// The one SDK setup for every service. The OTel libraries are passed in: Node services require() them
// synchronously (register.ts), Next imports them (next.ts), and nothing loads them when telemetry is off.
import { hostname } from 'node:os'
import { diag, DiagConsoleLogger, DiagLogLevel, metrics } from '@opentelemetry/api'
import type { TelemetryConfig } from './config'
import { forwardRequestId, watchRequests, type RequestOptions } from './http'
import { correlationProcessor, redactionProcessor, redProcessor, requestSampler, type Framework } from './spans'

export interface OtelLibs {
  resources: typeof import('@opentelemetry/resources')
  traceNode: typeof import('@opentelemetry/sdk-trace-node')
  traceBase: typeof import('@opentelemetry/sdk-trace-base')
  sdkMetrics: typeof import('@opentelemetry/sdk-metrics')
  otlpTrace: typeof import('@opentelemetry/exporter-trace-otlp-proto')
  otlpMetrics: typeof import('@opentelemetry/exporter-metrics-otlp-proto')
  instrumentation: typeof import('@opentelemetry/instrumentation')
  http: typeof import('@opentelemetry/instrumentation-http')
  pg: typeof import('@opentelemetry/instrumentation-pg')
  ioredis: typeof import('@opentelemetry/instrumentation-ioredis')
  undici: typeof import('@opentelemetry/instrumentation-undici')
}

export interface StartOptions extends RequestOptions {
  framework: Framework
}

const STARTED = Symbol.for('jeffi.telemetry.started')
const globals = globalThis as { [STARTED]?: () => Promise<void> }

export const telemetryStarted = () => !!globals[STARTED]

/** Flushes what is still queued. Safe to call when telemetry never started. */
export async function shutdownTelemetry(): Promise<void> {
  await globals[STARTED]?.()
}

export function startSdk(libs: OtelLibs, config: TelemetryConfig, options: StartOptions): void {
  if (globals[STARTED] || !config.enabled) return
  // Exporter errors are silent unless OTEL_LOG_LEVEL asks for them.
  const diagLevel = DiagLogLevel[String(process.env.OTEL_LOG_LEVEL || '').toUpperCase() as keyof typeof DiagLogLevel]
  if (diagLevel !== undefined) diag.setLogger(new DiagConsoleLogger(), diagLevel)

  // Cluster workers share a hostname; their counters must not land in one series.
  const instance = process.env.NODE_UNIQUE_ID ? `${hostname()}-${process.pid}` : hostname()
  const resource = libs.resources
    .defaultResource()
    .merge(libs.resources.resourceFromAttributes({ ...config.resource, 'service.instance.id': instance }))

  let meterProvider: InstanceType<OtelLibs['sdkMetrics']['MeterProvider']> | undefined
  if (config.metricsUrl) {
    meterProvider = new libs.sdkMetrics.MeterProvider({
      resource,
      readers: [
        new libs.sdkMetrics.PeriodicExportingMetricReader({
          exporter: new libs.otlpMetrics.OTLPMetricExporter({ url: config.metricsUrl }),
          exportIntervalMillis: 30_000,
        }),
      ],
    })
    metrics.setGlobalMeterProvider(meterProvider)
  }

  const ratio = new libs.traceBase.TraceIdRatioBasedSampler(config.sampleRatio)
  const sampler = config.parentBased ? new libs.traceBase.ParentBasedSampler({ root: ratio }) : ratio
  const tracerProvider = new libs.traceNode.NodeTracerProvider({
    resource,
    sampler: requestSampler(sampler, !!meterProvider),
    spanProcessors: [
      correlationProcessor,
      ...(meterProvider ? [redProcessor(options.framework)] : []),
      ...(config.tracesUrl
        ? [redactionProcessor, new libs.traceBase.BatchSpanProcessor(new libs.otlpTrace.OTLPTraceExporter({ url: config.tracesUrl }))]
        : []),
    ],
  })
  // Sets the async context manager and the W3C traceparent/baggage propagator.
  tracerProvider.register()
  watchRequests(options)

  libs.instrumentation.registerInstrumentations({
    tracerProvider,
    // The instrumentations' own metrics are dropped (no reader); redProcessor is the one source of RED numbers.
    meterProvider: new libs.sdkMetrics.MeterProvider(),
    instrumentations: [
      // Next records the route only when its own server span is the root, so incoming requests are left to it.
      new libs.http.HttpInstrumentation({ disableIncomingRequestInstrumentation: options.framework === 'next' }),
      new libs.undici.UndiciInstrumentation({ requestHook: forwardRequestId as never }),
      // Queries outside a request or job (pollers) would each start a trace of their own.
      new libs.pg.PgInstrumentation({ requireParentSpan: true, ignoreConnectSpans: true }),
      new libs.ioredis.IORedisInstrumentation(),
    ],
  })

  globals[STARTED] = async () => {
    await Promise.allSettled([tracerProvider.shutdown(), meterProvider?.shutdown()])
  }
}
