// Which send failures are safe to retry: only those where the provider certainly did not take the message.
// Timeouts, resets and other 5xx are ambiguous (it may be on its way) and are not.

const NOT_REACHED = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT'])
const AWS_BUSY = new Set(['ThrottlingException', 'TooManyRequestsException', 'ServiceUnavailableException', 'ServiceUnavailable'])
const META_RATE = new Set([4, 80007, 130429, 131048, 131056])
const TWILIO_RATE = 20429
const SMTP_LATER = new Set([421, 450, 451, 452])

export function isTransient(err: unknown): boolean {
  const e = err as any
  if (!e) return false
  const code = e.code ?? e.cause?.code
  // An open circuit breaker never called the provider.
  if (code === 'EOPENBREAKER' || /circuit|breaker/i.test(`${e.name ?? ''} ${code ?? ''} ${e.message ?? ''}`)) return true
  const status = e.status ?? e.statusCode ?? e.$metadata?.httpStatusCode
  if (status === 429 || status === 503) return true
  if (e.name === 'SesQuotaError' || AWS_BUSY.has(e.name)) return true
  if (typeof code === 'string' && NOT_REACHED.has(code)) return true
  if (typeof code === 'number' && (code === TWILIO_RATE || (status !== undefined && META_RATE.has(code)))) return true
  // SMTP: a "try later" reply, or a failure before the connection was up.
  return SMTP_LATER.has(e.responseCode) || e.command === 'CONN'
}
