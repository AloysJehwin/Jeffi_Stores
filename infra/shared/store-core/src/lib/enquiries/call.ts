import { resilientFetch } from '@jeffi/resilience'
import { cleanText } from './parse'

// A call to IndiaMART or TradeIndia with the seller's own key, which stands in the address: neither the address nor an
// answer (buyers' names and phones) may get into an error or a log.

/** What went wrong, as a word the panel has a sentence for. `said`: the site's own short message, without the key. */
export type EnquiryProblem = 'key' | 'missing' | 'too_often' | 'range' | 'refused' | 'answer' | 'down'

export class EnquiryCallError extends Error {
  constructor(
    readonly problem: EnquiryProblem,
    readonly said: string | null = null
  ) {
    super(`The enquiries could not be read (${problem})`)
    this.name = 'EnquiryCallError'
  }
}

/** A site's message for people to read, the keys taken out. */
export function saidWithout(text: unknown, secrets: string[]): string | null {
  let t = cleanText(text, 400)
  for (const s of secrets) if (s && t) t = t.split(s).join('…')
  return t?.replace(/\n+/g, ' ').slice(0, 200) ?? null
}

const TIMEOUT_MS = 40_000

/** The status and text of an answer. No second try: a repeated call counts against the limits of the site. */
export async function ask(target: string, url: string): Promise<{ status: number; text: string }> {
  try {
    const res = await resilientFetch(target, url, { headers: { Accept: 'application/json' }, redirect: 'manual', cache: 'no-store' }, { retries: 0, idempotent: false, timeoutMs: TIMEOUT_MS })
    return { status: res.status, text: await res.text() }
  } catch {
    throw new EnquiryCallError('down')
  }
}

export function asJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
