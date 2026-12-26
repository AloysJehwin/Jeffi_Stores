import { createHash } from 'crypto'
import { parseIst } from './ist'
import type { EnquiryKind, EnquirySource } from './sources'

// An enquiry of IndiaMART, TradeIndia or JustDial in one shape. Read loosely: a field that is missing, empty or new never
// loses an enquiry, and everything the site sent stays in `raw`.

export interface IncomingEnquiry {
  externalId: string
  kind: EnquiryKind
  /** The site's own time; the time it came in when it gave none that can be read. */
  receivedAt: Date
  buyerName: string | null
  buyerCompany: string | null
  buyerPhone: string | null
  buyerPhoneAlt: string | null
  buyerEmail: string | null
  buyerEmailAlt: string | null
  buyerAddress: string | null
  buyerCity: string | null
  buyerState: string | null
  buyerPincode: string | null
  buyerCountry: string | null
  /** The number is on a do-not-call list. */
  doNotCall: boolean
  productName: string | null
  categoryName: string | null
  quantity: string | null
  subject: string | null
  message: string | null
  callSeconds: number | null
  raw: Record<string, unknown>
}

type Row = Record<string, unknown>
export const isRow = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v)

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const HALF_PAIR = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g
/** Postgres takes neither NUL nor half a surrogate pair, which a text cut short upstream can carry. */
export const safeText = (s: string) => s.replace(/\u0000/g, '').replace(HALF_PAIR, '')

/** Text of a site for people to read: line breaks kept, tags, entities and stray space gone. */
export function cleanText(v: unknown, max = 5000): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null
  const text = safeText(String(v))
    .replace(/<\s*br\s*\/?\s*>|<\/\s*(?:p|div|li|tr)\s*>/gi, '\n')
    .replace(/<\/?[a-z][^<>]*>/gi, '')
    .replace(/&(?:#(\d{1,6})|([a-z]{2,6}));/gi, (all, code, name) => (code ? String.fromCodePoint(Math.min(Number(code), 0x10ffff)) : (ENTITIES[String(name).toLowerCase()] ?? all)))
    .replace(/\r\n?/g, '\n')
    .replace(/[\t\f\v \u00a0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return text ? text.slice(0, max) : null
}
const line = (v: unknown, max = 300) => cleanText(v, max)?.replace(/\n+/g, ' ') ?? null

/** The first of these fields that holds something, whatever the case of its name. */
function field(row: Row, ...names: string[]): unknown {
  for (const n of names) {
    const v = row[n] ?? row[n.toUpperCase()] ?? row[n.toLowerCase()]
    if (v != null && String(v).trim() !== '') return v
  }
  return null
}

export const phoneKey = (phone: string | null): string | null => {
  const digits = String(phone ?? '').replace(/\D/g, '')
  return digits.length >= 10 ? digits.slice(-10) : null
}

const email = (v: unknown): string | null => {
  const t = line(v, 255)
  return t && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? t : null
}
const phone = (v: unknown): string | null => {
  const t = line(v, 40)
  return t && /\d{5,}/.test(t.replace(/\D/g, '')) ? t : null
}

/** None of the sites documents a field for the quantity; buyers' messages often carry a line of it. */
export function quantityIn(message: string | null): string | null {
  const m = message?.match(/(?:^|\n|[.,;|] ?)\s*(?:approx(?:imate)?\.?\s+)?(?:order\s+)?(?:quantity|qty)(?:\s+required)?\s*[:=-]\s*([^\n,;|]{1,60})/i)
  const q = m?.[1].trim()
  return q && /\d/.test(q) ? q : null
}

/** Told apart by its whole content when the site gave no number of its own. */
function idOf(row: Row, ...names: string[]): string {
  const id = line(field(row, ...names), 120)
  return id ?? `raw-${createHash('sha256').update(JSON.stringify(row)).digest('hex').slice(0, 40)}`
}

const seconds = (v: unknown): number | null => {
  const t = String(v ?? '').trim()
  const clock = t.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/)
  const n = clock ? +(clock[1] ?? 0) * 3600 + +clock[2] * 60 + +clock[3] : t ? Number(t) : NaN
  return Number.isFinite(n) && n >= 0 && n < 86_400 ? Math.round(n) : null
}

/** IndiaMART writes "IndiaMART Buyer" where the buyer gave no name. */
const named = (name: string | null) => (name && !/^india\s?mart buyer$/i.test(name) ? name : null)

const INDIAMART_KIND: Record<string, EnquiryKind> = { W: 'message', B: 'buy_lead', P: 'call', BIZ: 'catalogue', WA: 'whatsapp' }

export function parseIndiamart(row: Row, now = new Date()): IncomingEnquiry {
  const message = cleanText(field(row, 'QUERY_MESSAGE'))
  return {
    externalId: idOf(row, 'UNIQUE_QUERY_ID'),
    kind: INDIAMART_KIND[String(field(row, 'QUERY_TYPE') ?? '').trim().toUpperCase()] ?? 'message',
    receivedAt: parseIst(field(row, 'QUERY_TIME')) ?? now,
    buyerName: named(line(field(row, 'SENDER_NAME'))),
    buyerCompany: line(field(row, 'SENDER_COMPANY')),
    buyerPhone: phone(field(row, 'SENDER_MOBILE', 'SENDER_PHONE')),
    buyerPhoneAlt: phone(field(row, 'SENDER_MOBILE_ALT', 'SENDER_PHONE_ALT')),
    buyerEmail: email(field(row, 'SENDER_EMAIL')),
    buyerEmailAlt: email(field(row, 'SENDER_EMAIL_ALT')),
    buyerAddress: line(field(row, 'SENDER_ADDRESS'), 500),
    buyerCity: line(field(row, 'SENDER_CITY')),
    buyerState: line(field(row, 'SENDER_STATE')),
    buyerPincode: line(field(row, 'SENDER_PINCODE'), 20),
    buyerCountry: line(field(row, 'SENDER_COUNTRY_ISO'), 60),
    doNotCall: false,
    productName: line(field(row, 'QUERY_PRODUCT_NAME'), 500),
    categoryName: line(field(row, 'QUERY_MCAT_NAME'), 500),
    quantity: quantityIn(message),
    subject: line(field(row, 'SUBJECT'), 500),
    message,
    callSeconds: seconds(field(row, 'CALL_DURATION')),
    raw: row,
  }
}

export function parseTradeindia(row: Row, now = new Date()): IncomingEnquiry {
  const message = cleanText(field(row, 'message'))
  return {
    externalId: idOf(row, 'rfi_id'),
    kind: 'message',
    receivedAt: parseIst(field(row, 'generated_date'), field(row, 'generated_time')) ?? now,
    buyerName: line(field(row, 'sender_name')),
    buyerCompany: line(field(row, 'sender_co')),
    buyerPhone: phone(field(row, 'sender_mobile', 'sender_other_mobiles')),
    buyerPhoneAlt: field(row, 'sender_mobile') ? phone(field(row, 'sender_other_mobiles')) : null,
    buyerEmail: email(field(row, 'sender_email')),
    buyerEmailAlt: null,
    buyerAddress: line(field(row, 'address'), 500),
    buyerCity: line(field(row, 'sender_city')),
    buyerState: line(field(row, 'sender_state')),
    buyerPincode: null,
    buyerCountry: line(field(row, 'sender_country'), 60),
    doNotCall: false,
    productName: line(field(row, 'product_name'), 500),
    categoryName: null,
    quantity: quantityIn(message),
    subject: line(field(row, 'subject'), 500),
    message,
    callSeconds: null,
    raw: row,
  }
}

const flagged = (v: unknown) => /^(?:1|y|yes|true)$/i.test(String(v ?? '').trim())

export function parseJustdial(row: Row, now = new Date()): IncomingEnquiry {
  const mobile = phone(field(row, 'mobile'))
  const landline = phone(field(row, 'phone'))
  const name = line(field(row, 'name'))
  return {
    externalId: idOf(row, 'leadid'),
    kind: 'message',
    receivedAt: parseIst(field(row, 'date'), field(row, 'time')) ?? now,
    buyerName: name && [line(field(row, 'prefix'), 20), name].filter(Boolean).join(' '),
    buyerCompany: line(field(row, 'company')),
    buyerPhone: mobile ?? landline,
    buyerPhoneAlt: mobile ? landline : null,
    buyerEmail: email(field(row, 'email')),
    buyerEmailAlt: null,
    buyerAddress: line(field(row, 'area')),
    buyerCity: line(field(row, 'city')),
    buyerState: null,
    buyerPincode: line(field(row, 'pincode'), 20),
    buyerCountry: null,
    // The number shown is the mobile when there is one.
    doNotCall: flagged(field(row, mobile ? 'dncmobile' : 'dncphone')),
    productName: null,
    categoryName: line(field(row, 'category'), 500),
    quantity: null,
    subject: null,
    message: null,
    callSeconds: null,
    raw: row,
  }
}

export const PARSERS: Record<EnquirySource, (row: Row, now?: Date) => IncomingEnquiry> = {
  indiamart: parseIndiamart,
  tradeindia: parseTradeindia,
  justdial: parseJustdial,
}
