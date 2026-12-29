import { errorStatus, execute, isDisabled, isRejected, policyFor } from '@jeffi/resilience'

type Callback = (error: unknown, data: unknown) => void
type Method = (params: unknown, cb?: Callback) => Promise<unknown>

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'postFormData'] as const

// The SDK rejects a network failure with no status at all, so that counts too.
const down = (e: unknown) => (errorStatus(e) ?? 500) >= 500

// The shape the SDK itself rejects with, so callers handle a refused call like any Razorpay outage.
const unavailable = () => ({ statusCode: 503, error: { code: 'SERVER_ERROR', description: 'Razorpay is not answering right now. Try again shortly.' } })

/** Gives a Razorpay client a time limit and a circuit breaker. Nothing is retried: a charge or refund may have gone through. */
export function guardRazorpay<T>(client: T, target = 'razorpay'): T {
  const api = (client as { api?: Partial<Record<(typeof METHODS)[number], Method>> & { rq?: { defaults?: { timeout?: number } } } } | null)?.api
  if (!api || isDisabled(target)) return client
  // The SDK's axios has no timeout of its own.
  if (api.rq?.defaults) api.rq.defaults.timeout = policyFor(target).timeoutMs
  for (const name of METHODS) {
    const send = api[name]
    if (typeof send !== 'function') continue
    api[name] = (params, cb) => {
      const result = execute(target, () => send.call(api, params), { isFailure: down, timeoutMs: 0 }).catch(e => {
        throw isRejected(e) ? unavailable() : e
      })
      if (!cb) return result
      return result.then(
        data => cb(null, data),
        error => cb(error, null)
      )
    }
  }
  return client
}
