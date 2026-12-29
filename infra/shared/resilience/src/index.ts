// Timeouts, retries, circuit breakers and bulkheads for outbound calls. infra/docs/plans/infra/RESILIENCE.md.
export { CircuitBreaker, type BreakerPolicy } from './breaker'
export { Bulkhead } from './bulkhead'
export { ResilienceRejectedError, isRejected, type RejectReason } from './errors'
export {
  setResilienceHooks,
  setResilienceLogger,
  setDependencyRecorder,
  type BreakerState,
  type DependencyEvent,
  type ResilienceHooks,
} from './events'
export {
  execute,
  resilientFetch,
  resilienceSnapshot,
  resetResilience,
  defaultIsFailure,
  errorStatus,
  isNetworkError,
  type CallOptions,
  type ExecuteOptions,
  type FetchOptions,
} from './execute'
export { policyFor, isDisabled, POLICIES, DEFAULT_POLICY, type Policy, type PolicyOverride } from './policies'
export { backoffMs, retryAfterMs, isRepeatable, RETRY_STATUSES } from './retry'
