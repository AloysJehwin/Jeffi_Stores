export type RejectReason = 'circuit_open' | 'bulkhead_full'

/** A call refused before anything was sent. Shaped like fetch's own network failure (a TypeError with
 *  cause.code) so every caller's existing "could not reach it" path handles it. Both messages say "circuit" or
 *  "breaker": the send queue reads that as safe to retry, and a timeout must never say either. */
export class ResilienceRejectedError extends TypeError {
  readonly code: 'ECIRCUITOPEN' | 'EBULKHEAD'
  constructor(readonly target: string, readonly reason: RejectReason, readonly retryAfterMs = 0) {
    super(reason === 'circuit_open' ? `fetch failed: ${target} circuit is open` : `fetch failed: ${target} is at its concurrency limit (load breaker, not sent)`)
    this.name = 'ResilienceRejectedError'
    this.code = reason === 'circuit_open' ? 'ECIRCUITOPEN' : 'EBULKHEAD'
    this.cause = { code: this.code }
  }
}

export const isRejected = (e: unknown): e is ResilienceRejectedError => e instanceof ResilienceRejectedError

/** What AbortSignal.timeout rejects with. */
export const timeoutError = (message: string) => new DOMException(message, 'TimeoutError')
