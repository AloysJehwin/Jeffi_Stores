/** A mail sender's answer; `status` is the message service's when it refused (402: the store's wallet can't pay). */
type Sent = { success?: boolean; error?: unknown; status?: number } | null | undefined

/** Why a mail did not go, in the message service's words, with a status a route can answer (never 5xx, which the
 *  callers' circuit breakers count and retry); null when it went or the sender reported nothing. */
export function mailFailure(r: Sent): { status: number; error: string } | null {
  if (!r || r.success) return null
  const status = r.status && r.status >= 400 && r.status < 500 ? r.status : 424
  return { status, error: typeof r.error === 'string' && r.error.trim() ? r.error : 'The email could not be sent.' }
}

/** What a route that also mails answers about it, never throwing: `emailed`, and when false the reason. */
export async function mailOutcome(send: () => Promise<Sent>): Promise<{ emailed: boolean; emailError?: string }> {
  const failed = mailFailure(await send().catch((error: unknown): Sent => ({ success: false, error })))
  return failed ? { emailed: false, emailError: failed.error } : { emailed: true }
}
