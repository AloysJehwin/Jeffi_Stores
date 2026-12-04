import { redactBuyerPii } from './pii'
import { stripBuyer } from './myntra-push'

// Myntra publishes no sample for several replies. Their parsers take what they can find, and the first
// reply of each kind is logged so the assumption can be checked against it.

const logged = new Set<string>()
export const resetMyntraReplyLog = () => logged.clear()

/** Download links carry their own access keys. */
const unsigned = (json: string) => json.replace(/(https?:\/\/[^"?\s]+)\?[^"\s]*/g, '$1?…')

export function logMyntraReply(what: string, assumption: string, reply: unknown): void {
  if (logged.has(what)) return
  logged.add(what)
  const body = typeof reply === 'string' ? reply : JSON.stringify(redactBuyerPii(stripBuyer(reply ?? null)))
  console.info(`[myntra] ${what}: shape unconfirmed. Assumed ${assumption}. First reply: ${unsigned(body).slice(0, 4000)}`)
}

/** Every object anywhere in a reply that has `key`, outermost first. */
export function objectsWith(v: unknown, key: string): Record<string, any>[] {
  if (Array.isArray(v)) return v.flatMap(x => objectsWith(x, key))
  if (!v || typeof v !== 'object') return []
  const o = v as Record<string, any>
  if (o[key] != null && o[key] !== '') return [o]
  return Object.values(o).flatMap(x => objectsWith(x, key))
}
