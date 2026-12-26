// Manual payment methods (PayPal, Wise, Zelle…): the owner's payee details shown to shoppers, paid outside any
// gateway and confirmed by a proof an admin approves. Stored as one JSON array in site_settings. Client-safe.
import { isBic, isIban, payeeErrors, SEPA_COUNTRIES } from './payee-checks'

export const MANUAL_PAYMENTS_SWITCH = 'feature_manual_payments_enabled'
export const MANUAL_METHODS_KEY = 'manual_payment_methods'
/** orders.payment_mode and payments.payment_gateway of an order paid this way. */
export const MANUAL_MODE = 'manual_method'
export const MAX_MANUAL_METHODS = 10

export const MANUAL_METHOD_TYPES = [
  'paypal', 'wise', 'intl_bank', 'zelle', 'venmo', 'cash_app', 'interac', 'pix', 'mpesa', 'other',
  'sepa', 'uk_bank', 'promptpay', 'paynow', 'duitnow', 'qrph', 'spei', 'payid', 'twint', 'swish',
] as const
export type ManualMethodType = (typeof MANUAL_METHOD_TYPES)[number]
/** The first ten, all a store had before: an Indian store's list offers these alone, in this order. */
export const CLASSIC_METHOD_TYPES: readonly ManualMethodType[] = MANUAL_METHOD_TYPES.slice(0, 10)

export const PAYEE_FIELDS = ['account', 'holder', 'bankName', 'swift', 'routing', 'bankAddress'] as const
export type PayeeField = (typeof PAYEE_FIELDS)[number]
export type ManualPayee = Partial<Record<PayeeField, string>>

/** Payee fields each type asks for, in display order. `account` is the type's own handle (email, IBAN, $cashtag…). */
export const METHOD_FIELDS: Record<ManualMethodType, readonly PayeeField[]> = {
  paypal: ['account'],
  wise: ['account', 'holder'],
  intl_bank: ['holder', 'account', 'bankName', 'swift', 'routing', 'bankAddress'],
  zelle: ['account', 'holder'],
  venmo: ['account'],
  cash_app: ['account'],
  interac: ['account', 'holder'],
  pix: ['account', 'holder'],
  mpesa: ['account', 'holder'],
  other: ['account', 'holder'],
  sepa: ['holder', 'account', 'swift'],
  uk_bank: ['holder', 'routing', 'account'],
  promptpay: ['account', 'holder'],
  paynow: ['account', 'holder'],
  duitnow: ['account', 'holder'],
  qrph: ['account', 'holder'],
  spei: ['holder', 'account', 'bankName'],
  payid: ['account', 'holder'],
  twint: ['account', 'holder'],
  swish: ['account', 'holder'],
}

/** What a newer type can't go without. QR Ph and TWINT, like the classic types, take an account, a link or a QR. */
export const REQUIRED_FIELDS: Partial<Record<ManualMethodType, readonly PayeeField[]>> = {
  sepa: ['holder', 'account'],
  uk_bank: ['holder', 'routing', 'account'],
  promptpay: ['account'],
  paynow: ['account'],
  duitnow: ['account'],
  spei: ['holder', 'account'],
  payid: ['account'],
  swish: ['account'],
}

// Labels that differ by type; `account` always reads fields.account.<type>, the rest fields.<field>.
const LABEL_KEYS: Partial<Record<ManualMethodType, Partial<Record<PayeeField, string>>>> = { uk_bank: { routing: 'sortCode' } }

/** The key of a payee field's label under checkout.manualPay.fields. */
export const payeeLabelKey = (type: ManualMethodType, f: PayeeField): string => (f === 'account' ? `account.${type}` : LABEL_KEYS[type]?.[f] ?? f)

/** Where a type is at home: a store there finds it at the top of the list. */
export const TYPE_COUNTRIES: Partial<Record<ManualMethodType, readonly string[]>> = {
  zelle: ['US'],
  venmo: ['US'],
  cash_app: ['US'],
  interac: ['CA'],
  pix: ['BR'],
  mpesa: ['KE', 'TZ'],
  sepa: SEPA_COUNTRIES,
  uk_bank: ['GB', 'GG', 'JE', 'IM'],
  promptpay: ['TH'],
  paynow: ['SG'],
  duitnow: ['MY'],
  qrph: ['PH'],
  spei: ['MX'],
  payid: ['AU'],
  twint: ['CH', 'LI'],
  swish: ['SE'],
}

export type MethodNote = 'paypal' | 'noProtection'

// Payments these ways have no buyer protection of the payment service.
const NO_PROTECTION: readonly ManualMethodType[] = ['intl_bank', 'sepa', 'uk_bank', 'spei', 'payid', 'zelle', 'wise', 'cash_app', 'venmo']

/** The notes shoppers and owners abroad read with a method: PayPal's goods and services, no buyer protection. */
export const methodNotes = (type: ManualMethodType): MethodNote[] => (type === 'paypal' ? ['paypal'] : NO_PROTECTION.includes(type) ? ['noProtection'] : [])

/**
 * The types the admin's list offers. An Indian store (or one whose region is not known yet): the ten classic ones in
 * their order. A store abroad: its own country's first (a national scheme before SEPA), then the rest, 'other' last.
 * `keep` (a saved method's type, the one picked now) always stays in the list.
 */
export function offeredMethodTypes(region: { country: string; isIndia: boolean } | null | undefined, keep: readonly ManualMethodType[] = []): ManualMethodType[] {
  let list: ManualMethodType[]
  if (!region || region.isIndia) list = [...CLASSIC_METHOD_TYPES]
  else {
    const wide = (t: ManualMethodType) => ((TYPE_COUNTRIES[t]?.length ?? 0) > 4 ? 1 : 0)
    const own = MANUAL_METHOD_TYPES.filter(t => TYPE_COUNTRIES[t]?.includes(region.country)).sort((a, b) => wide(a) - wide(b))
    list = [...own, ...MANUAL_METHOD_TYPES.filter(t => t !== 'other' && !own.includes(t)), 'other']
  }
  for (const t of keep) if (isManualType(t) && !list.includes(t)) list.push(t)
  return list
}

export const MANUAL_LIMITS = { name: 60, field: 200, link: 300, qr: 500, instructions: 1000 } as const

export interface ManualMethod {
  id: string
  type: ManualMethodType
  name: string
  payee: ManualPayee
  link: string
  qrUrl: string
  instructions: string
  requireReference: boolean
  requireScreenshot: boolean
  enabled: boolean
}

/** What shoppers see, and the copy an order and its proofs keep. */
export type PublicManualMethod = Omit<ManualMethod, 'enabled'>

/** A checkout choice for one method. ('manual' alone is the B2B contact-for-payment option.) */
export type ManualChoice = `method:${string}`
export const manualChoice = (id: string): ManualChoice => `method:${id}`
export const manualMethodIdOf = (v: string | null | undefined): string | null => (v?.startsWith('method:') ? v.slice(7) : null)

/** 'details': a newer type's value is wrong (payeeErrors names the field). */
export type MethodProblem = 'name' | 'payee' | 'link' | 'qr' | 'details'

/** A newer type's required fields still empty. */
export const missingFields = (m: Pick<ManualMethod, 'type' | 'payee'>): PayeeField[] => (REQUIRED_FIELDS[m.type] ?? []).filter(f => !m.payee[f])

const ID_RE = /^[A-Za-z0-9-]{4,40}$/

export const isManualType = (v: unknown): v is ManualMethodType => typeof v === 'string' && (MANUAL_METHOD_TYPES as readonly string[]).includes(v)

export function newMethodId(): string {
  // getRandomValues, unlike randomUUID, also works outside a secure context (a page over plain http).
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(6))
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** A bare host (paypal.me/shop) gets https:// in front; a path is left for methodProblem to refuse. */
function withScheme(v: string): string {
  return v && !v.startsWith('/') && !/^[a-z][a-z0-9+.-]*:/i.test(v) ? `https://${v}` : v
}

export function isHttpsUrl(v: string): boolean {
  try {
    return new URL(v).protocol === 'https:'
  } catch {
    return false
  }
}

/** Keeps only known fields, trimmed and capped; null for an unknown type. Does not judge completeness. */
export function normalizeMethod(raw: unknown): ManualMethod | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!isManualType(r.type)) return null
  const given = (r.payee && typeof r.payee === 'object' ? r.payee : {}) as Record<string, unknown>
  const payee: ManualPayee = {}
  for (const f of METHOD_FIELDS[r.type]) {
    const v = text(given[f], MANUAL_LIMITS.field)
    if (v) payee[f] = v
  }
  return {
    id: typeof r.id === 'string' && ID_RE.test(r.id) ? r.id : newMethodId(),
    type: r.type,
    name: text(r.name, MANUAL_LIMITS.name),
    payee,
    link: withScheme(text(r.link, MANUAL_LIMITS.link)),
    qrUrl: withScheme(text(r.qrUrl, MANUAL_LIMITS.qr)),
    instructions: text(r.instructions, MANUAL_LIMITS.instructions),
    requireReference: r.requireReference === true,
    requireScreenshot: r.requireScreenshot === true,
    enabled: r.enabled !== false,
  }
}

/** Why a method can't be offered yet; null when shoppers can pay with it. */
export function methodProblem(m: ManualMethod): MethodProblem | null {
  if (!m.name) return 'name'
  if (m.link && !isHttpsUrl(m.link)) return 'link'
  if (m.qrUrl && !isHttpsUrl(m.qrUrl)) return 'qr'
  const p = m.payee
  if (REQUIRED_FIELDS[m.type]) return missingFields(m).length ? 'payee' : Object.keys(payeeErrors(m)).length ? 'details' : null
  const ok = m.type === 'intl_bank' ? !!(p.holder && p.account) : !!(p.account || m.link || m.qrUrl || (m.type === 'other' && m.instructions))
  return ok ? null : 'payee'
}

/** Every stored method, malformed entries dropped and ids made unique. Never throws. */
export function parseManualMethods(raw: string | null | undefined): ManualMethod[] {
  let list: unknown
  try {
    list = raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
  if (!Array.isArray(list)) return []
  const seen = new Set<string>()
  const out: ManualMethod[] = []
  for (const item of list.slice(0, MAX_MANUAL_METHODS)) {
    const m = normalizeMethod(item)
    if (!m) continue
    if (seen.has(m.id)) m.id = newMethodId()
    seen.add(m.id)
    out.push(m)
  }
  return out
}

/** An IBAN and a BIC are written in capitals, however the owner typed them. */
const inCapitals = (p: ManualPayee): ManualPayee => ({
  ...p,
  ...(p.account && isIban(p.account) && { account: p.account.toUpperCase() }),
  ...(p.swift && isBic(p.swift) && { swift: p.swift.toUpperCase() }),
})

/** The shopper's copy: no on/off, and a link or QR that is not https never reaches a page. */
export function publicManualMethod(m: ManualMethod | PublicManualMethod): PublicManualMethod {
  return {
    id: m.id,
    type: m.type,
    name: m.name,
    payee: inCapitals(m.payee),
    link: isHttpsUrl(m.link) ? m.link : '',
    qrUrl: isHttpsUrl(m.qrUrl) ? m.qrUrl : '',
    instructions: m.instructions,
    requireReference: m.requireReference,
    requireScreenshot: m.requireScreenshot,
  }
}

/** A stored order/proof copy back into shape; null when it isn't one. */
export function readMethodCopy(raw: unknown): PublicManualMethod | null {
  const m = normalizeMethod(raw)
  return m ? publicManualMethod(m) : null
}

export const usableManualMethods = (methods: ManualMethod[]) => methods.filter(m => m.enabled && !methodProblem(m))

/** What shoppers are offered: the usable methods, less a type an automatic one stands in for (PayPal, when connected). */
export const shopperManualMethods = (c: { manualMethods?: ManualMethod[]; hiddenManualTypes?: readonly ManualMethodType[] }) =>
  usableManualMethods(c.manualMethods ?? []).filter(m => !c.hiddenManualTypes?.includes(m.type))
