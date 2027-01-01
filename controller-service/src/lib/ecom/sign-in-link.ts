import 'server-only'
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { controlPlanePool, normalizeOwnerPhone, ownerPhoneE164 } from '@/lib/tenant-registry'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { smsShortUrl } from '@/lib/messaging/short-links'
import { foreignNumber } from '@controller/lib/region/signup-countries'

// A sign-in address that already knows the owner's mobile (the call workflow sends it once the Showcase is made).
// Only a random code travels; the number stays in owner_sign_in_links. Opening it signs nobody in and sends nothing:
// the sign-in shows the number masked, and the code sent to that phone is still needed.

const TTL_DAYS = 30
export const LINK_MAX_SENDS = 10
const CODE_RE = /^[\w-]{22}$/

// Where sign-in may land: our own pages, as plain paths. A link lands on the dashboard or a claim link; the form's
// ?next= also returns to a store preview's "make this my store", the first page, the prices and the set-up.
const LINK_NEXT = /^\/(?:dashboard(?:\/[\w-]{1,64}){0,4}(?:\?tenant=[\w-]{1,64})?|claim\/[0-9a-z]{1,11}\.[\w-]{43})$/
const SITE_PAGES = ['/', '/pricing', '/onboard']
const PREVIEW_TAKE = /^\/store-preview\/[\w-]{22}\/take$/

export const linkNext = (next: unknown): string | null => (typeof next === 'string' && LINK_NEXT.test(next) ? next : null)
export const signInNext = (next: unknown): string | null =>
  linkNext(next) ?? (typeof next === 'string' && (PREVIEW_TAKE.test(next) || SITE_PAGES.includes(next)) ? next : null)

const hash = (code: string) => createHash('sha256').update(code).digest('hex')

// A claim link is a bearer credential, so the page to land on is stored sealed with the code, which only the link holds.
const sealKey = (code: string) => createHash('sha256').update(`next ${code}`).digest()

function seal(code: string, next: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', sealKey(code), iv)
  return Buffer.concat([iv, c.update(next, 'utf8'), c.final(), c.getAuthTag()]).toString('base64url')
}

function unseal(code: string, sealed: string | null): string | null {
  if (!sealed) return null
  try {
    const b = Buffer.from(sealed, 'base64url')
    const d = createDecipheriv('aes-256-gcm', sealKey(code), b.subarray(0, 12))
    d.setAuthTag(b.subarray(-16))
    return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString('utf8')
  } catch {
    return null
  }
}

export interface SignInLink {
  phone: string
  next: string | null
  sends: number
}

/** What the sign-in page may know of a link: the code it came with and the number with all but four digits hidden. */
export interface SignInLinkView {
  code: string
  masked: string
  /** False where no code can reach the number (abroad): the form asks for the email instead. */
  codes: boolean
}

/** Codes reach Indian mobiles only for now. */
export const canSendCode = (e164: string): boolean => !foreignNumber(e164) && !!normalizeOwnerPhone(e164)

export function maskedPhone(e164: string): string {
  const digits = normalizeOwnerPhone(e164)?.local ?? e164.replace(/\D/g, '')
  return '•'.repeat(Math.min(8, Math.max(2, digits.length - 4))) + digits.slice(-4)
}

export const linkUsedUp = (l: SignInLink): boolean => l.sends >= LINK_MAX_SENDS

export const linkView = (code: string, l: SignInLink): SignInLinkView => ({ code, masked: maskedPhone(l.phone), codes: canSendCode(l.phone) })

/**
 * The address of an owner's sign-in with the number filled in. `next` lands under /dashboard or on a claim link;
 * anything else is dropped. A number we can't read, or a failed save, gives the plain sign-in (with `next`) instead.
 */
export async function ownerSignInPage({ phone, next }: { phone: string; next?: string }): Promise<string> {
  const page = new URL('/signin', ecomOrigin())
  const to = linkNext(next)
  const e164 = ownerPhoneE164(phone)
  const code = e164 ? await saveLink(e164, to).catch(() => null) : null
  if (code) page.searchParams.set('k', code)
  else if (to) page.searchParams.set('next', to)
  return page.toString()
}

/** The same, short: for a message whose sender doesn't shorten links itself (a WhatsApp button does). */
export const ownerSignInLink = async (o: { phone: string; next?: string }): Promise<string> => smsShortUrl(await ownerSignInPage(o))

async function saveLink(phone: string, next: string | null): Promise<string> {
  const pool = controlPlanePool()
  // Ended links go when the next one is made: no number stays longer than it has to.
  await pool.query(`DELETE FROM owner_sign_in_links WHERE expires_at < now()`).catch(() => {})
  const code = randomBytes(16).toString('base64url')
  await pool.query(
    `INSERT INTO owner_sign_in_links (code_hash, phone, next_path, expires_at) VALUES ($1, $2, $3, now() + make_interval(days => $4))`,
    [hash(code), phone, next && seal(code, next), TTL_DAYS]
  )
  return code
}

/** The link behind a code, or null when it is malformed, unknown or ended (30 days). Sends are not checked here. */
export async function readSignInLink(code: unknown): Promise<SignInLink | null> {
  if (typeof code !== 'string' || !CODE_RE.test(code)) return null
  const r = await controlPlanePool()
    .query<{ phone: string; next_path: string | null; sends: number }>(
      `SELECT phone, next_path, sends FROM owner_sign_in_links WHERE code_hash = $1 AND expires_at > now()`,
      [hash(code)]
    )
    .catch(() => null)
  const row = r?.rows[0]
  return row ? { phone: row.phone, next: linkNext(unseal(code, row.next_path)), sends: Number(row.sends) || 0 } : null
}

/** The number a code may go to through the link, or null when the link is unknown, ended or used up. Counts nothing. */
export async function linkSendTo(code: unknown): Promise<string | null> {
  if (typeof code !== 'string' || !CODE_RE.test(code)) return null
  const r = await controlPlanePool().query<{ phone: string }>(
    `SELECT phone FROM owner_sign_in_links WHERE code_hash = $1 AND expires_at > now() AND sends < $2`,
    [hash(code), LINK_MAX_SENDS]
  )
  return r.rows[0]?.phone ?? null
}

/** Counts a code that went out through the link: a refused request (a wait, a limit, a failed delivery) counts nothing. */
export async function countLinkSend(code: string): Promise<void> {
  if (!CODE_RE.test(code)) return
  await controlPlanePool().query(`UPDATE owner_sign_in_links SET sends = sends + 1 WHERE code_hash = $1`, [hash(code)])
}
