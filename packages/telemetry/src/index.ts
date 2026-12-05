// What application code uses. Server-side only; safe to call when telemetry is off.
export { log, createLogger, installJsonConsole, logContext, type Logger, type LogFields, type LogLevel } from './logger'
export { recordDependencyEvent, recordResilienceEvent, type DependencyEventKind } from './metrics'
export { currentTrace, currentRequest, setTenant, type RequestInfo } from './context'
export { redactString, redactUrl, redactValue, redactError, REDACTED } from './redact'
export { telemetryConfig, type TelemetryConfig } from './config'
export { shutdownTelemetry, telemetryStarted } from './sdk'
