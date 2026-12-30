import { randomBytes } from 'crypto'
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

/** A multipart/form-data request body: Myntra's form calls take text fields and at most one file. */
export function multipart(fields: Record<string, string>, file?: { field: string; name: string; type: string; data: Buffer }): { headers: Record<string, string>; body: Buffer } {
  const boundary = `----jeffi${randomBytes(12).toString('hex')}`
  const part = (head: string) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; ${head}\r\n\r\n`)
  const parts: Buffer[] = Object.entries(fields).flatMap(([name, value]) => [part(`name="${name}"`), Buffer.from(`${value}\r\n`)])
  if (file) parts.push(part(`name="${file.field}"; filename="${file.name.replace(/["\r\n]/g, '_')}"\r\nContent-Type: ${file.type}`), file.data, Buffer.from('\r\n'))
  return { headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` }, body: Buffer.concat([...parts, Buffer.from(`--${boundary}--\r\n`)]) }
}

/** Every object anywhere in a reply that has `key`, outermost first. */
export function objectsWith(v: unknown, key: string): Record<string, any>[] {
  if (Array.isArray(v)) return v.flatMap(x => objectsWith(x, key))
  if (!v || typeof v !== 'object') return []
  const o = v as Record<string, any>
  if (o[key] != null && o[key] !== '') return [o]
  return Object.values(o).flatMap(x => objectsWith(x, key))
}
