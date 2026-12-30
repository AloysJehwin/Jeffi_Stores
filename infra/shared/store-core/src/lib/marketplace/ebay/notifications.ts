import { createHash, createVerify, randomBytes } from 'crypto'
import { EBAY_LIMITS } from './config'

// eBay's notices to us: the endpoint challenge, the signature on every notice, the account deletion
// notice (required before production keys work) and the user topics. Each store has its own keys, so
// each store has its own address and verification token.

/** A verification token eBay accepts: 32 to 80 of A-Z a-z 0-9 _ -. */
export function newVerificationToken(): string {
  return randomBytes(30).toString('base64url').slice(0, 40)
}

export const isVerificationToken = (t: string | null | undefined): t is string => {
  const { min, max } = EBAY_LIMITS.verificationToken
  return typeof t === 'string' && t.length >= min && t.length <= max && /^[A-Za-z0-9_-]+$/.test(t)
}

/** Answer to `GET <address>?challenge_code=…`: SHA-256 hex of code + token + address, in that order. */
export function challengeResponse(challengeCode: string, verificationToken: string, endpoint: string): string {
  return createHash('sha256').update(challengeCode).update(verificationToken).update(endpoint).digest('hex')
}

export interface EbaySignatureHeader {
  alg: string
  kid: string
  signature: string
  digest: string
}

/** X-EBAY-SIGNATURE is Base64 of JSON {alg, kid, signature, digest}; null when it is not. */
export function parseSignatureHeader(value: string | null | undefined): EbaySignatureHeader | null {
  if (!value) return null
  try {
    const o = JSON.parse(Buffer.from(value, 'base64').toString('utf8'))
    if (!o || typeof o.kid !== 'string' || typeof o.signature !== 'string') return null
    return { alg: String(o.alg ?? 'ecdsa'), kid: o.kid, signature: o.signature, digest: String(o.digest ?? 'SHA1') }
  } catch {
    return null
  }
}

/** eBay sends the public key's PEM on one line; Node wants line breaks. */
export function pemFromEbay(key: string): string {
  const body = key.replace(/-----(BEGIN|END) PUBLIC KEY-----/g, '').replace(/\s+/g, '')
  return `-----BEGIN PUBLIC KEY-----\n${body.match(/.{1,64}/g)?.join('\n') ?? ''}\n-----END PUBLIC KEY-----\n`
}

/** Checks the ECDSA signature over the body as sent (eBay's SDK signs the JSON it serialised, so that is tried too). */
export function verifyEbaySignature(rawBody: string, header: EbaySignatureHeader, publicKey: string): boolean {
  const algo = header.digest.toUpperCase() === 'SHA256' ? 'sha256' : 'sha1'
  const pem = pemFromEbay(publicKey)
  const candidates = [rawBody]
  try {
    const again = JSON.stringify(JSON.parse(rawBody))
    if (again !== rawBody) candidates.push(again)
  } catch {
    return false
  }
  for (const text of candidates) {
    try {
      if (createVerify(algo).update(text).verify(pem, header.signature, 'base64')) return true
    } catch {
      return false
    }
  }
  return false
}

const keys = new Map<string, { key: string; at: number }>()
const KEY_TTL_MS = 60 * 60_000

/** The public key for `kid`, kept an hour as eBay advises. */
export async function publicKeyFor(kid: string, fetchKey: (kid: string) => Promise<string>, now = Date.now()): Promise<string> {
  const hit = keys.get(kid)
  if (hit && now - hit.at < KEY_TTL_MS) return hit.key
  const key = await fetchKey(kid)
  keys.set(kid, { key, at: now })
  return key
}

export const clearPublicKeys = () => keys.clear()

export interface EbayNotice {
  topic: string
  notificationId: string
  eventDate: string | null
  data: Record<string, any>
}

/** The envelope every notice comes in; null for a body eBay would never send. */
export function parseNotice(body: unknown): EbayNotice | null {
  const o = body as any
  const topic = o?.metadata?.topic
  const n = o?.notification
  if (typeof topic !== 'string' || !n || typeof n !== 'object') return null
  return { topic, notificationId: String(n.notificationId ?? ''), eventDate: typeof n.eventDate === 'string' ? n.eventDate : null, data: n.data && typeof n.data === 'object' ? n.data : {} }
}

export interface DeletionRequest {
  username: string | null
  userId: string | null
  eiasToken: string | null
}

export function deletionRequest(notice: EbayNotice): DeletionRequest | null {
  if (notice.topic !== 'MARKETPLACE_ACCOUNT_DELETION') return null
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  const r = { username: s(notice.data.username), userId: s(notice.data.userId), eiasToken: s(notice.data.eiasToken) }
  return r.username || r.userId ? r : null
}

/** What we keep of an eBay buyer's account: a one-way reference, so a deletion notice finds their orders
 *  without the user name standing anywhere. */
export const buyerRef = (username: string | null | undefined): string | null =>
  username ? createHash('sha256').update(`ebay-buyer:${username.trim().toLowerCase()}`).digest('hex').slice(0, 32) : null

export const USER_TOPICS = ['ORDER_CONFIRMATION', 'ORDER_CANCELLATION_ACTIVITY', 'ORDER_RETURN_ACTIVITY', 'ORDER_INQUIRY_ACTIVITY', 'AUTHORIZATION_REVOCATION'] as const
