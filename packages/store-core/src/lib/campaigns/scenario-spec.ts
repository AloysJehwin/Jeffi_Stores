// Scenario filter spec: the types, value lists and defaults the builder UI edits, and normalizeScenarioSpec, which
// cleans a spec from a draft, the AI or the client before scenario-builder compiles it. Client-safe (no DB).

export const SCENARIO_SPEC_VERSION = 1
export const MAX_GROUPS = 6
export const MAX_CONDITIONS = 12
const MAX_IDS = 50

export type TimeUnit = 'hours' | 'days'
export type DateRule =
  | { op: 'in_last'; n: number; unit?: TimeUnit }
  | { op: 'more_than_ago'; n: number; unit?: TimeUnit }
  | { op: 'between'; from: string; to: string }
  | { op: 'never' }
  | { op: 'anniversary' }
export type NumberRule = { op: 'gte' | 'lte' | 'eq'; n: number } | { op: 'between'; min: number; max: number }

export const ORDER_STATUS_VALUES = ['pending', 'confirmed', 'processing', 'shipped', 'out_for_delivery', 'delivered', 'cancel_requested', 'cancelled', 'return_requested', 'return_approved', 'return_received', 'returned'] as const
export const PAYMENT_STATUS_VALUES = ['paid', 'unpaid', 'cod_pending', 'cod_collected', 'refunded', 'cancelled'] as const
export const ORDER_SOURCE_VALUES = ['online', 'offline', 'business', 'cash_sale'] as const
export const SIGNUP_METHOD_VALUES = ['email', 'google'] as const
export const ACCOUNT_TYPE_VALUES = ['customer', 'business'] as const
export const CUSTOMER_TYPE_VALUES = ['retail', 'wholesale', 'dealer', 'contractor', 'business'] as const
export const CHURN_RISK_VALUES = ['healthy', 'rising_concern', 'high'] as const
export const HEALTH_METRICS = ['score', 'recency_score', 'frequency_score', 'monetary_score', 'engagement_score', 'satisfaction_score'] as const
export const EMAIL_ACTIONS = ['received', 'opened', 'clicked', 'converted'] as const
export const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh',
  'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha',
  'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh',
  'Lakshadweep', 'Puducherry',
] as const

type Ids = { ids: string[]; names?: string[]; within?: number }
export type ConditionBody =
  | { field: 'signed_up'; date: DateRule }
  | { field: 'last_login'; date: DateRule }
  | { field: 'birthday'; when: 'today' | 'next_days' | 'month' | 'known'; n?: number; month?: number }
  | { field: 'signup_method'; values: string[] }
  | { field: 'account_type'; values: string[] }
  | { field: 'customer_type'; values: string[] }
  | { field: 'phone_verified'; value: boolean }
  // India picks states and PIN digits; a store abroad has postcodePrefix, since postcodes can hold letters.
  | { field: 'location'; states?: string[]; city?: string; pincodePrefix?: string; postcodePrefix?: string }
  | { field: 'order_count'; num: NumberRule; within?: number }
  | { field: 'total_spent'; num: NumberRule; within?: number }
  | { field: 'avg_order_value'; num: NumberRule; within?: number }
  | { field: 'last_order'; date: DateRule }
  | { field: 'first_order'; date: DateRule }
  | { field: 'delivered'; minDays: number; maxDays: number }
  | { field: 'order_status'; values: string[]; within?: number }
  | { field: 'payment_status'; values: string[]; within?: number }
  | { field: 'order_source'; values: string[]; within?: number }
  | ({ field: 'bought_products' } & Ids)
  | ({ field: 'bought_category' } & Ids)
  | ({ field: 'bought_brand' } & Ids)
  | { field: 'cart'; idleHours?: number; minValue?: number; minItems?: number; categoryIds?: string[]; categoryNames?: string[] }
  | { field: 'wishlist'; minItems?: number; priceDropPct?: number; backInStock?: boolean }
  | { field: 'reviews'; num: NumberRule; within?: number; minRating?: number; maxRating?: number }
  | { field: 'email_activity'; action: (typeof EMAIL_ACTIONS)[number]; within: number; kinds?: string[]; channel?: 'email' | 'whatsapp' }
  | { field: 'health_score'; metric: (typeof HEALTH_METRICS)[number]; num: NumberRule }
  | { field: 'churn_risk'; values: string[] }
export type ConditionField = ConditionBody['field']
export type Condition = ConditionBody & { id: string; negate?: boolean }
export interface ConditionGroup { id: string; match: 'all' | 'any'; conditions: Condition[] }

export const PRODUCT_PICKS = ['featured', 'newest', 'bestsellers', 'trending', 'on_sale', 'top_rated', 'selected'] as const
export interface ProductSpec {
  pick: (typeof PRODUCT_PICKS)[number]
  ids?: string[]
  names?: string[]
  categoryIds?: string[]
  categoryNames?: string[]
  brandIds?: string[]
  brandNames?: string[]
  minPrice?: number
  maxPrice?: number
  inStockOnly?: boolean
  bestsellerDays?: number
  limit: number
}
export interface ScenarioSpec { version: typeof SCENARIO_SPEC_VERSION; groups: ConditionGroup[]; products: ProductSpec | null }

/** Every field, in the order the picker lists them, with the section it sits in. */
export const CONDITION_FIELDS: Array<{ field: ConditionField; section: 'profile' | 'orders' | 'products' | 'cart' | 'engagement' }> = [
  { field: 'signed_up', section: 'profile' },
  { field: 'last_login', section: 'profile' },
  { field: 'birthday', section: 'profile' },
  { field: 'location', section: 'profile' },
  { field: 'signup_method', section: 'profile' },
  { field: 'account_type', section: 'profile' },
  { field: 'customer_type', section: 'profile' },
  { field: 'phone_verified', section: 'profile' },
  { field: 'order_count', section: 'orders' },
  { field: 'total_spent', section: 'orders' },
  { field: 'avg_order_value', section: 'orders' },
  { field: 'last_order', section: 'orders' },
  { field: 'first_order', section: 'orders' },
  { field: 'delivered', section: 'orders' },
  { field: 'order_status', section: 'orders' },
  { field: 'payment_status', section: 'orders' },
  { field: 'order_source', section: 'orders' },
  { field: 'bought_products', section: 'products' },
  { field: 'bought_category', section: 'products' },
  { field: 'bought_brand', section: 'products' },
  { field: 'cart', section: 'cart' },
  { field: 'wishlist', section: 'cart' },
  { field: 'reviews', section: 'engagement' },
  { field: 'email_activity', section: 'engagement' },
  { field: 'health_score', section: 'engagement' },
  { field: 'churn_risk', section: 'engagement' },
]

let seq = 0
export const newRuleId = () => `r${Date.now().toString(36)}${(seq++).toString(36)}`

/** A sensible starting rule for a field the admin just picked. */
export function defaultCondition(field: ConditionField): Condition {
  const id = newRuleId()
  switch (field) {
    case 'signed_up': return { id, field, date: { op: 'in_last', n: 30, unit: 'days' } }
    case 'last_login': return { id, field, date: { op: 'more_than_ago', n: 60, unit: 'days' } }
    case 'birthday': return { id, field, when: 'next_days', n: 7 }
    case 'signup_method': return { id, field, values: ['google'] }
    case 'account_type': return { id, field, values: ['customer'] }
    case 'customer_type': return { id, field, values: ['retail'] }
    case 'phone_verified': return { id, field, value: true }
    case 'location': return { id, field, states: [] }
    case 'order_count': return { id, field, num: { op: 'gte', n: 1 } }
    case 'total_spent': return { id, field, num: { op: 'gte', n: 5000 } }
    case 'avg_order_value': return { id, field, num: { op: 'gte', n: 1000 } }
    case 'last_order': return { id, field, date: { op: 'more_than_ago', n: 90, unit: 'days' } }
    case 'first_order': return { id, field, date: { op: 'in_last', n: 7, unit: 'days' } }
    case 'delivered': return { id, field, minDays: 3, maxDays: 7 }
    case 'order_status': return { id, field, values: ['delivered'], within: 30 }
    case 'payment_status': return { id, field, values: ['unpaid'], within: 2 }
    case 'order_source': return { id, field, values: ['online'] }
    case 'bought_products': case 'bought_category': case 'bought_brand': return { id, field, ids: [], names: [] }
    case 'cart': return { id, field, idleHours: 24 }
    case 'wishlist': return { id, field, minItems: 1 }
    case 'reviews': return { id, field, num: { op: 'gte', n: 1 } }
    case 'email_activity': return { id, field, action: 'opened', within: 30 }
    case 'health_score': return { id, field, metric: 'score', num: { op: 'gte', n: 70 } }
    case 'churn_risk': return { id, field, values: ['rising_concern', 'high'] }
  }
}

export function emptyScenarioSpec(): ScenarioSpec {
  return { version: SCENARIO_SPEC_VERSION, groups: [{ id: newRuleId(), match: 'all', conditions: [] }], products: null }
}

// ── normalising untrusted input (drafts, the AI, the client) ──

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ISO = /^\d{4}-\d{2}-\d{2}$/
const KIND = /^[a-z0-9_]{1,64}$/
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown, min: number, max: number, dflt: number) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt
}
const int = (v: unknown, min: number, max: number, dflt: number) => Math.round(num(v, min, max, dflt))
const optInt = (v: unknown, min: number, max: number) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) || Number(v) <= 0 ? undefined : int(v, min, max, min))
const isoDate = (v: unknown) => (typeof v === 'string' && ISO.test(v) && !Number.isNaN(Date.parse(v)) ? v : null)
const pickList = (v: unknown, allowed: readonly string[]) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && allowed.includes(x)))] : [])
const strList = (v: unknown, max = MAX_IDS) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map(s => s.slice(0, 120)).slice(0, max) : [])
const idList = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && UUID.test(x)).map(s => s.toLowerCase()))].slice(0, MAX_IDS) : [])
const cleanText = (v: unknown, max: number) => (typeof v === 'string' ? v.normalize('NFC').replace(/[^\p{L}\p{N} .,'&()-]/gu, '').trim().slice(0, max) : '')
const within = (v: unknown) => optInt(v, 1, 3650)
/** The start of a postcode as addresses are compared: capitals and digits only, so "sw1a 1" is "SW1A1". */
export const postcodeStart = (v: unknown) => (typeof v === 'string' ? v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) : '')

function dateRule(v: unknown, allow: Array<DateRule['op']>): DateRule {
  const r = isObj(v) ? v : {}
  const op = allow.includes(r.op) ? (r.op as DateRule['op']) : allow[0]
  const unit: TimeUnit = r.unit === 'hours' ? 'hours' : 'days'
  if (op === 'in_last' || op === 'more_than_ago') return { op, n: int(r.n, 1, unit === 'hours' ? 720 : 3650, 30), unit }
  if (op === 'between') {
    const from = isoDate(r.from) ?? new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10)
    const to = isoDate(r.to) ?? new Date().toISOString().slice(0, 10)
    return from <= to ? { op, from, to } : { op, from: to, to: from }
  }
  return { op } as DateRule
}

function numberRule(v: unknown, max: number, dflt: number): NumberRule {
  const r = isObj(v) ? v : {}
  if (r.op === 'between') {
    const a = num(r.min, 0, max, 0)
    const b = num(r.max, 0, max, dflt)
    return { op: 'between', min: Math.min(a, b), max: Math.max(a, b) }
  }
  return { op: r.op === 'lte' || r.op === 'eq' ? r.op : 'gte', n: num(r.n, 0, max, dflt) }
}

const ALL_DATE: Array<DateRule['op']> = ['in_last', 'more_than_ago', 'between']

function normalizeCondition(v: unknown): Condition | null {
  if (!isObj(v) || !CONDITION_FIELDS.some(f => f.field === v.field)) return null
  const id = typeof v.id === 'string' && /^[\w-]{1,40}$/.test(v.id) ? v.id : newRuleId()
  const base = { id, ...(v.negate === true ? { negate: true } : {}) }
  const field = v.field as ConditionField
  switch (field) {
    case 'signed_up': return { ...base, field, date: dateRule(v.date, [...ALL_DATE, 'anniversary']) }
    case 'last_login': return { ...base, field, date: dateRule(v.date, [...ALL_DATE, 'never']) }
    case 'last_order': case 'first_order': return { ...base, field, date: dateRule(v.date, [...ALL_DATE, 'never']) }
    case 'birthday': {
      const when = ['today', 'next_days', 'month', 'known'].includes(v.when) ? v.when : 'next_days'
      return { ...base, field, when, ...(when === 'next_days' ? { n: int(v.n, 1, 60, 7) } : {}), ...(when === 'month' ? { month: int(v.month, 1, 12, new Date().getMonth() + 1) } : {}) }
    }
    case 'signup_method': return { ...base, field, values: pickList(v.values, SIGNUP_METHOD_VALUES) }
    case 'account_type': return { ...base, field, values: pickList(v.values, ACCOUNT_TYPE_VALUES) }
    case 'customer_type': return { ...base, field, values: pickList(v.values, CUSTOMER_TYPE_VALUES) }
    case 'churn_risk': return { ...base, field, values: pickList(v.values, CHURN_RISK_VALUES) }
    case 'phone_verified': return { ...base, field, value: v.value !== false }
    case 'location': {
      const states = pickList(v.states, INDIAN_STATES)
      const city = cleanText(v.city, 60)
      const pincodePrefix = typeof v.pincodePrefix === 'string' ? v.pincodePrefix.replace(/\D/g, '').slice(0, 6) : ''
      const postcodePrefix = postcodeStart(v.postcodePrefix)
      return { ...base, field, states, ...(city ? { city } : {}), ...(pincodePrefix ? { pincodePrefix } : {}), ...(postcodePrefix ? { postcodePrefix } : {}) }
    }
    case 'order_count': return { ...base, field, num: numberRule(v.num, 100000, 1), ...(within(v.within) ? { within: within(v.within) } : {}) }
    case 'total_spent': case 'avg_order_value': return { ...base, field, num: numberRule(v.num, 1e9, 1000), ...(within(v.within) ? { within: within(v.within) } : {}) }
    case 'delivered': {
      const a = int(v.minDays, 0, 365, 3)
      const b = int(v.maxDays, 0, 365, 7)
      return { ...base, field, minDays: Math.min(a, b), maxDays: Math.max(a, b, Math.min(a, b) + 1) }
    }
    case 'order_status': return { ...base, field, values: pickList(v.values, ORDER_STATUS_VALUES), ...(within(v.within) ? { within: within(v.within) } : {}) }
    case 'payment_status': return { ...base, field, values: pickList(v.values, PAYMENT_STATUS_VALUES), ...(within(v.within) ? { within: within(v.within) } : {}) }
    case 'order_source': return { ...base, field, values: pickList(v.values, ORDER_SOURCE_VALUES), ...(within(v.within) ? { within: within(v.within) } : {}) }
    case 'bought_products': case 'bought_category': case 'bought_brand': {
      const ids = idList(v.ids)
      const names = strList(v.names).slice(0, ids.length)
      return { ...base, field, ids, names, ...(within(v.within) ? { within: within(v.within) } : {}) }
    }
    case 'cart': {
      const categoryIds = idList(v.categoryIds)
      return {
        ...base, field,
        ...(optInt(v.idleHours, 1, 2160) ? { idleHours: optInt(v.idleHours, 1, 2160) } : {}),
        ...(Number(v.minValue) > 0 ? { minValue: num(v.minValue, 0, 1e9, 0) } : {}),
        ...(optInt(v.minItems, 1, 1000) ? { minItems: optInt(v.minItems, 1, 1000) } : {}),
        ...(categoryIds.length ? { categoryIds, categoryNames: strList(v.categoryNames).slice(0, categoryIds.length) } : {}),
      }
    }
    case 'wishlist': return {
      ...base, field,
      ...(optInt(v.minItems, 1, 1000) ? { minItems: optInt(v.minItems, 1, 1000) } : {}),
      ...(Number(v.priceDropPct) > 0 ? { priceDropPct: int(v.priceDropPct, 1, 90, 10) } : {}),
      ...(v.backInStock === true ? { backInStock: true } : {}),
    }
    case 'reviews': return {
      ...base, field, num: numberRule(v.num, 10000, 1),
      ...(within(v.within) ? { within: within(v.within) } : {}),
      ...(optInt(v.minRating, 1, 5) ? { minRating: optInt(v.minRating, 1, 5) } : {}),
      ...(optInt(v.maxRating, 1, 5) ? { maxRating: optInt(v.maxRating, 1, 5) } : {}),
    }
    case 'email_activity': {
      const kinds = Array.isArray(v.kinds) ? [...new Set(v.kinds.filter((k: unknown): k is string => typeof k === 'string' && KIND.test(k)))].slice(0, 20) : []
      return {
        ...base, field,
        action: EMAIL_ACTIONS.includes(v.action) ? v.action : 'opened',
        within: int(v.within, 1, 3650, 30),
        ...(kinds.length ? { kinds } : {}),
        ...(v.channel === 'email' || v.channel === 'whatsapp' ? { channel: v.channel } : {}),
      }
    }
    case 'health_score': return { ...base, field, metric: HEALTH_METRICS.includes(v.metric) ? v.metric : 'score', num: numberRule(v.num, 100, 70) }
  }
}

function normalizeProducts(v: unknown): ProductSpec | null {
  if (!isObj(v)) return null
  const pick = PRODUCT_PICKS.includes(v.pick) ? (v.pick as ProductSpec['pick']) : 'featured'
  const ids = idList(v.ids)
  const categoryIds = idList(v.categoryIds)
  const brandIds = idList(v.brandIds)
  const minPrice = Number(v.minPrice) > 0 ? num(v.minPrice, 0, 1e9, 0) : undefined
  const maxPrice = Number(v.maxPrice) > 0 ? num(v.maxPrice, 0, 1e9, 0) : undefined
  return {
    pick,
    ...(pick === 'selected' ? { ids, names: strList(v.names).slice(0, ids.length) } : {}),
    ...(categoryIds.length ? { categoryIds, categoryNames: strList(v.categoryNames).slice(0, categoryIds.length) } : {}),
    ...(brandIds.length ? { brandIds, brandNames: strList(v.brandNames).slice(0, brandIds.length) } : {}),
    ...(minPrice !== undefined ? { minPrice } : {}),
    ...(maxPrice !== undefined ? { maxPrice: minPrice !== undefined ? Math.max(minPrice, maxPrice) : maxPrice } : {}),
    ...(v.inStockOnly === true ? { inStockOnly: true } : {}),
    ...(pick === 'bestsellers' ? { bestsellerDays: int(v.bestsellerDays, 1, 3650, 30) } : {}),
    limit: int(v.limit, 1, 8, 6),
  }
}

/** Checks and clamps a spec from anywhere: unknown fields and values are dropped, numbers clamped, IDs kept only as UUIDs. */
export function normalizeScenarioSpec(input: unknown): ScenarioSpec {
  const v = isObj(input) ? input : {}
  const groups = (Array.isArray(v.groups) ? v.groups : [])
    .slice(0, MAX_GROUPS)
    .map((g: unknown) => {
      const o = isObj(g) ? g : {}
      return {
        id: typeof o.id === 'string' && /^[\w-]{1,40}$/.test(o.id) ? o.id : newRuleId(),
        match: o.match === 'any' ? ('any' as const) : ('all' as const),
        conditions: (Array.isArray(o.conditions) ? o.conditions : []).slice(0, MAX_CONDITIONS).map(normalizeCondition).filter((c: Condition | null): c is Condition => !!c),
      }
    })
  return { version: SCENARIO_SPEC_VERSION, groups: groups.length ? groups : emptyScenarioSpec().groups, products: normalizeProducts(v.products) }
}
