import twilio from 'twilio'
import { execute } from '@jeffi/resilience'
import { countryInfo } from '@jeffi/i18n'
import type { SenderOverride } from './senders.js'

const ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID
const AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN
const API_KEY_SID = process.env.TWILIO_API_KEY_SID
const API_KEY_SECRET = process.env.TWILIO_API_KEY_SECRET
const SMS_FROM = process.env.TWILIO_FROM_NUMBER || ''
const WA_FROM = process.env.TWILIO_WHATSAPP_FROM || ''

// Always the platform's Twilio account (env); a store's sender row only picks the number it sends from.
function client() {
  if (!ACCOUNT_SID) return null
  if (API_KEY_SID && API_KEY_SECRET) return twilio(API_KEY_SID, API_KEY_SECRET, { accountSid: ACCOUNT_SID })
  if (AUTH_TOKEN) return twilio(ACCOUNT_SID, AUTH_TOKEN)
  return null
}
export const twilioConfigured = () => client() !== null

/** Whether a status callback carries Twilio's signature for the URL we registered. */
export function twilioSignatureValid(signature: string, messageId: string, params: Record<string, string>): boolean {
  const token = process.env.TWILIO_AUTH_TOKEN
  const url = statusCallbackUrl(messageId)
  return !!(token && url && signature && twilio.validateRequest(token, signature, url, params))
}

const INDIA_CODE = countryInfo('IN')?.callingCode ?? ''
// No trunk prefix: the leading 0 is part of the number.
const KEEPS_ZERO = new Set(['IT', 'SM', 'VA'])

// A national number without the trunk prefix dialled before it at home, as store-core's lib/shared/phone has it: one 0;
// Hungary's 06; a 1 before ten digits in the +1 countries; nothing in Italy, San Marino and Vatican City.
function dropTrunkPrefix(digits: string, country: string, code: string): string {
  if (KEEPS_ZERO.has(country)) return digits
  if (country === 'HU') return digits.startsWith('06') ? digits.slice(2) : digits
  if (code === '1') return digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  return digits.startsWith('0') ? digits.slice(1) : digits
}

/**
 * E.164 for a provider. `country` is the store's, for a number without its code: India when not given, as every send
 * was before. Only India's numbers get India's code.
 */
export function normalizePhone(raw: string, country = 'IN'): string {
  const d = raw.replace(/[^\d+]/g, '')
  if (d.startsWith('+')) return d
  const home = countryInfo(country.trim().toUpperCase())
  if (!home || home.code === 'IN') {
    if (d.length === 10) return `+${INDIA_CODE}${d}`
    if (d.length === 12 && d.startsWith(INDIA_CODE)) return '+' + d
    return '+' + d
  }
  const digits = d.replace(/\D/g, '')
  if (digits.startsWith('00')) return '+' + digits.slice(2)
  return `+${home.callingCode}${dropTrunkPrefix(digits, home.code, home.callingCode)}`
}

/** The status callback URL a send registers, which is also what Twilio signs. */
export function statusCallbackUrl(messageId: string) {
  const base = process.env.PUBLIC_BASE_URL
  // Twilio rejects the whole send for a non-public callback (http://…localhost in dev).
  if (!base || !/^https:\/\//.test(base) || /localhost|127\.0\.0\.1/.test(base)) return undefined
  return `${base.replace(/\/$/, '')}/webhooks/twilio/status?m=${messageId}`
}

/** `ov`: the store's own sender; a messaging service SID picks the sender from its pool. */
export async function sendSms(o: { to: string; body: string; messageId: string; country?: string }, ov?: SenderOverride): Promise<string> {
  const c = client()
  const from = ov ? ov.sender : SMS_FROM
  const mss = ov?.config.messaging_service_sid
  if (!c || (!from && !mss)) throw new Error('Twilio SMS not configured')
  const m = await execute('twilio', () => c.messages.create({ ...(mss ? { messagingServiceSid: mss } : {}), ...(from ? { from } : {}), to: normalizePhone(o.to, o.country), body: o.body, statusCallback: statusCallbackUrl(o.messageId) }))
  return m.sid
}

export async function sendWhatsApp(o: {
  to: string
  body?: string
  contentSid?: string
  variables?: Record<string, string>
  messageId: string
  /** The store's, for a number without its code. */
  country?: string
}, ov?: SenderOverride): Promise<string> {
  const c = client()
  const from = ov ? ov.sender : WA_FROM
  if (!c || !from) throw new Error('Twilio WhatsApp not configured')
  const base = { from: `whatsapp:${from}`, to: `whatsapp:${normalizePhone(o.to, o.country)}`, statusCallback: statusCallbackUrl(o.messageId) }
  const m = await execute('twilio', () => o.contentSid
    ? c.messages.create({ ...base, contentSid: o.contentSid, contentVariables: JSON.stringify(o.variables ?? {}) })
    : c.messages.create({ ...base, body: o.body ?? '' }))
  return m.sid
}

/** Twilio reports price as a negative USD string on the status callback. */
export function priceUsd(raw: string | undefined): number | null {
  if (!raw) return null
  const n = Number(raw)
  return Number.isFinite(n) ? Math.abs(n) : null
}

/** No public callback URL (local dev) → delivery outcomes have to be polled. */
export const callbacksEnabled = () => statusCallbackUrl('x') !== undefined

export async function fetchStatus(sid: string): Promise<{ status: string; code?: string; message?: string }> {
  const c = client()
  if (!c) throw new Error('Twilio not configured')
  const m = await execute('twilio:status', () => c.messages(sid).fetch())
  return { status: m.status, code: m.errorCode ? String(m.errorCode) : undefined, message: m.errorMessage ?? undefined }
}
