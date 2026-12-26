// Shared product create/edit/publish validation. Client-safe: no server imports; DB helpers take
// an executor (pool helper or a transaction client).

import { STORED_DIMS_REQUIRED } from '@/lib/shipping/shipping'
import { currencyDigits } from '@jeffi/i18n'
import { moneyCurrency, moneyText, roundStoreMoney } from '@/lib/orders/store-money'
import { distinctMsgs, msgEnglish, msgText, type ProductMsg, productScope } from '@/lib/catalog/product-msg'
import { ALLOWED_GST_RATES } from '@/lib/catalog/gst-rates'

export { distinctMsgs, msgEnglish, msgText, productScope, type ProductMsg, ALLOWED_GST_RATES }

export interface Exec {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>
}

/** Bind a transaction client to the query/queryOne/queryMany shape used by the product actions. */
export function txDb(client: Exec) {
  return {
    query: (sql: string, params?: unknown[]) => client.query(sql, params),
    queryOne: async <T = any>(sql: string, params?: unknown[]): Promise<T | null> =>
      ((await client.query(sql, params)).rows[0] as T) ?? null,
    queryMany: async <T = any>(sql: string, params?: unknown[]): Promise<T[]> =>
      (await client.query(sql, params)).rows as T[],
  }
}

// ── Slug ──────────────────────────────────────────────────────────────────────

export function slugify(name: string | null | undefined): string {
  return String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 240)
    .replace(/-$/, '')
}

/** base, or base-2, base-3 … — the first not in `taken`. */
export function pickUniqueSlug(base: string, taken: Iterable<string>): string {
  const set = new Set(taken)
  if (!set.has(base)) return base
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`
    if (!set.has(candidate)) return candidate
  }
}

export async function uniqueProductSlug(db: Exec, name: string, excludeId?: string | null): Promise<string> {
  const base = slugify(name) || 'product'
  const { rows } = await db.query(
    `SELECT slug FROM products WHERE (slug = $1 OR slug LIKE $1 || '-%') AND ($2::uuid IS NULL OR id <> $2::uuid)`,
    [base, excludeId ?? null]
  )
  const re = new RegExp(`^${base}(-\\d+)?$`)
  return pickUniqueSlug(
    base,
    (rows || []).map((r: any) => String(r.slug)).filter(s => re.test(s))
  )
}

// ── Prices ────────────────────────────────────────────────────────────────────

const MAX_AMOUNT = 9_999_999_999.99 // numeric(12,2)

export type AmountInput = string | number | null | undefined

/** null when blank, NaN when not a finite number. */
export function toAmount(v: AmountInput): number | null {
  if (v == null) return null
  const s = String(v).trim()
  if (s === '' || s === 'null' || s === 'undefined') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : NaN
}

// ── Paise rounding ───────────────────────────────────────────────────────────

export const MONEY_KEYS = [
  'price',
  'mrp',
  'price_ex_gst',
  'mrp_ex_gst',
  'base_price',
  'cost_price',
  'subscription_price',
  'unit_cost',
  'price_override',
]

/** Display string for a loaded money value, rounded to the currency's minor unit (paise without one). A number (or
 *  float-noise string like "999.9999679999") is rounded; anything else (typed "10.", "") passes through untouched. */
export function paiseString(v: unknown, currency?: string | null): string {
  if (v == null) return ''
  if (typeof v === 'number') return Number.isFinite(v) ? String(roundStoreMoney(v, currency)) : ''
  const s = String(v)
  const extra = new RegExp(`^-?\\d*\\.\\d{${currencyDigits(moneyCurrency(currency)) + 1},}$`)
  return extra.test(s.trim()) ? String(roundStoreMoney(Number(s), currency)) : s
}

/** Copy of `row` with its money fields rounded to the currency's minor unit (blank / non-numeric left alone). */
export function roundMoneyFields<T extends Record<string, any>>(row: T, keys: string[] = MONEY_KEYS, currency?: string | null): T {
  if (!row || typeof row !== 'object') return row
  const out: Record<string, any> = { ...row }
  for (const k of keys) {
    const n = toAmount(out[k])
    if (n != null && !Number.isNaN(n)) out[k] = roundStoreMoney(n, currency)
  }
  return out as T
}

const PV = 'productValidation.'

export function gstMsg(rate: AmountInput): ProductMsg | null {
  const n = toAmount(rate)
  if (n == null) return null
  if (Number.isNaN(n) || !ALLOWED_GST_RATES.includes(n)) {
    const rates = ALLOWED_GST_RATES.join(', ')
    return { key: `${PV}gst.slab`, values: { rates }, text: `GST rate must be one of ${rates}%.` }
  }
  return null
}

export const gstError = (rate: AmountInput): string | null => gstMsg(rate)?.text ?? null

export interface PriceSet {
  /** Selling price incl. GST. */
  price?: AmountInput
  mrp?: AmountInput
  priceExGst?: AmountInput
  mrpExGst?: AmountInput
  cost?: AmountInput
  discountPct?: AmountInput
}

/** One thing wrong with a price set, as data: a route words it in the caller's language, `priceIssueText` in English. */
export type PriceIssue =
  | { code: 'notNumber' | 'negative' | 'tooLarge'; field: keyof PriceSet }
  | { code: 'discountRange' | 'priceRequired' }
  | { code: 'aboveMrp' | 'exGstAboveMrp'; price: number; mrp: number }

const PRICE_FIELD_NAMES: Record<keyof PriceSet, string> = {
  price: 'selling price',
  mrp: 'MRP',
  priceExGst: 'selling price (ex. GST)',
  mrpExGst: 'MRP (ex. GST)',
  cost: 'cost price',
  discountPct: 'discount',
}

/** The English sentence for one issue, without the label prefix; amounts in the store's currency (INR without one). */
export function priceIssueText(i: PriceIssue, currency?: string | null): string {
  switch (i.code) {
    case 'notNumber':
      return `${PRICE_FIELD_NAMES[i.field]} must be a number.`
    case 'negative':
      return `${PRICE_FIELD_NAMES[i.field]} cannot be negative.`
    case 'tooLarge':
      return `${PRICE_FIELD_NAMES[i.field]} is too large.`
    case 'discountRange':
      return 'discount must be between 0 and 100%.'
    case 'priceRequired':
      return 'selling price is required to publish.'
    case 'aboveMrp':
      return `selling price (${moneyText(i.price, currency)}) cannot be higher than MRP (${moneyText(i.mrp, currency)}).`
    case 'exGstAboveMrp':
      return `selling price ex. GST (${moneyText(i.price, currency)}) cannot be higher than MRP ex. GST (${moneyText(i.mrp, currency)}).`
  }
}

/** Issues for one product / variant / sub-variant price set. */
export function priceIssues(p: PriceSet, opts: { requirePrice?: boolean; skipMrpCheck?: boolean } = {}): PriceIssue[] {
  const issues: PriceIssue[] = []
  const fields: (keyof PriceSet)[] = ['price', 'mrp', 'priceExGst', 'mrpExGst', 'cost']
  const vals: Partial<Record<keyof PriceSet, number | null>> = {}
  for (const field of fields) {
    const n = toAmount(p[field])
    vals[field] = n
    if (n == null) continue
    if (Number.isNaN(n)) issues.push({ code: 'notNumber', field })
    else if (n < 0) issues.push({ code: 'negative', field })
    else if (n > MAX_AMOUNT) issues.push({ code: 'tooLarge', field })
  }
  const disc = toAmount(p.discountPct)
  if (disc != null && (Number.isNaN(disc) || disc < 0 || disc > 100)) issues.push({ code: 'discountRange' })
  if (issues.length > 0) return issues

  const price = vals.price ?? null
  const mrp = vals.mrp ?? null
  if (opts.requirePrice && !(price != null && price > 0)) issues.push({ code: 'priceRequired' })
  // Stored prices the admin did not touch are not re-judged against MRP (see samePrices).
  if (opts.skipMrpCheck) return issues
  if (price != null && mrp != null && mrp > 0 && price - mrp > 0.005) issues.push({ code: 'aboveMrp', price, mrp })
  const pex = vals.priceExGst ?? null
  const mex = vals.mrpExGst ?? null
  if (pex != null && mex != null && mex > 0 && pex - mex > 0.005) issues.push({ code: 'exGstAboveMrp', price: pex, mrp: mex })
  return issues
}

/** The price problems as messages; `scope` leads each (productScope.pricing(), .variant(name), .subVariant(name, variant)). */
export function priceMsgs(
  scope: ProductMsg | undefined,
  p: PriceSet,
  opts: { requirePrice?: boolean; skipMrpCheck?: boolean; currency?: string | null } = {}
): ProductMsg[] {
  return priceIssues(p, opts).map(i => {
    const values: Record<string, string | number> = {}
    if ('field' in i) values.field = i.field
    if ('price' in i) {
      values.price = String(i.price)
      values.mrp = String(i.mrp)
    }
    return { key: `${PV}price.${i.code}`, values, text: priceIssueText(i, opts.currency), scope }
  })
}

/** Errors for one product / variant / sub-variant price set. `label` prefixes each message. */
export function priceErrors(
  label: string,
  p: PriceSet,
  opts: { requirePrice?: boolean; skipMrpCheck?: boolean; currency?: string | null } = {}
): string[] {
  const prefix = label ? `${label}: ` : ''
  return priceIssues(p, opts).map(i => `${prefix}${priceIssueText(i, opts.currency)}`)
}

type StoredPrices = { price?: AmountInput; mrp?: AmountInput; price_ex_gst?: AmountInput; mrp_ex_gst?: AmountInput }

/** True when a staged row's four prices equal the stored row's (to the paisa). */
export function samePrices(a: StoredPrices | null | undefined, b: StoredPrices | null | undefined): boolean {
  if (!a || !b) return false
  return (['price', 'mrp', 'price_ex_gst', 'mrp_ex_gst'] as const).every(k => {
    const x = toAmount(a[k])
    const y = toAmount(b[k])
    if (x == null || y == null) return x == null && y == null
    return Math.abs(x - y) < 0.005
  })
}

// ── Publish shipping (weight / package dims) ─────────────────────────────────

export interface ShippingDims {
  weight_grams?: AmountInput
  package_type?: string | null
  length_cm?: AmountInput
  breadth_cm?: AmountInput
  height_cm?: AmountInput
}
export interface ShippingSubVariant extends ShippingDims {
  label: string
}
export interface ShippingVariant extends ShippingDims {
  label: string
  /** Set when "has sub-variants" is on: the effective (non-cleared) sub-variant set. */
  subVariants?: ShippingSubVariant[] | null
}

const blank = (x: unknown) => x == null || String(x).trim() === ''
const firstFilled = (...vals: unknown[]) => {
  const hit = vals.find(x => !blank(x))
  return hit == null ? '' : String(hit)
}
const needsDims = (pt: string) => (STORED_DIMS_REQUIRED as string[]).includes(pt)

const shipMsg = (code: string, text: string, values?: Record<string, string | number>): ProductMsg => ({ key: `${PV}shipping.${code}`, values, text })

/** First weight/dimension problem blocking publish, or null. Digital products skip it. */
export function publishShippingMsg(input: {
  isDigital: boolean
  hasVariants: boolean
  product: ShippingDims
  variants: ShippingVariant[]
}): ProductMsg | null {
  if (input.isDigital) return null
  const p = input.product
  if (!input.hasVariants) {
    if (!(parseFloat(firstFilled(p.weight_grams)) > 0)) return shipMsg('weight', 'Shipping weight is required and must be greater than 0.')
    if (
      p.package_type &&
      needsDims(p.package_type) &&
      (blank(p.length_cm) || blank(p.breadth_cm) || blank(p.height_cm))
    )
      return shipMsg('dims', 'Dimensions required for this package type')
    return null
  }
  for (const v of input.variants) {
    if (v.subVariants) {
      if (v.subVariants.length === 0)
        return shipMsg('noSubVariants', `Variant "${v.label}" has sub-variants enabled but none added. Add a sub-variant or turn off "Has sub-variants".`, { variant: v.label })
      for (const sv of v.subVariants) {
        const names = { name: sv.label, variant: v.label }
        if (!(parseFloat(firstFilled(sv.weight_grams, v.weight_grams, p.weight_grams)) > 0))
          return shipMsg('subVariantWeight', `Shipping weight is required for sub-variant "${sv.label}" of "${v.label}" and must be greater than 0.`, names)
        const pt = firstFilled(sv.package_type, v.package_type, p.package_type) || 'flat_poly_auto'
        if (
          needsDims(pt) &&
          (blank(firstFilled(sv.length_cm, v.length_cm)) ||
            blank(firstFilled(sv.breadth_cm, v.breadth_cm)) ||
            blank(firstFilled(sv.height_cm, v.height_cm)))
        )
          return shipMsg('subVariantDims', `Dimensions required for this package type (sub-variant "${sv.label}" of "${v.label}")`, names)
      }
      continue
    }
    if (!(parseFloat(firstFilled(v.weight_grams)) > 0))
      return shipMsg('variantWeight', `Shipping weight is required for variant "${v.label}" and must be greater than 0.`, { variant: v.label })
    const pt = v.package_type || 'flat_poly_auto'
    if (needsDims(pt) && (blank(v.length_cm) || blank(v.breadth_cm) || blank(v.height_cm)))
      return shipMsg('variantDims', `Dimensions required for this package type (variant "${v.label}")`, { variant: v.label })
  }
  return null
}

export const publishShippingError = (input: Parameters<typeof publishShippingMsg>[0]): string | null => publishShippingMsg(input)?.text ?? null

// ── SKUs ─────────────────────────────────────────────────────────────────────

const skuMsg = (code: string, text: string, values: Record<string, string | number>): ProductMsg => ({ key: `${PV}sku.${code}`, values, text })

/** Two entries sharing one SKU (case-insensitive), as a friendly message. */
export function duplicateSkuMsg(entries: { label: string; sku: string }[]): ProductMsg | null {
  const seen = new Map<string, string>()
  for (const { label, sku } of entries) {
    const key = String(sku ?? '')
      .trim()
      .toUpperCase()
    if (!key) continue
    const prev = seen.get(key)
    if (prev != null)
      return prev.toLowerCase() === label.toLowerCase()
        ? skuMsg('variantTwice', `Variant "${label}" is listed twice. Variant names must be unique.`, { label })
        : skuMsg('sameSku', `Variants "${prev}" and "${label}" both have SKU "${key}". Rename one of them.`, { first: prev, second: label, sku: key })
    seen.set(key, label)
  }
  return null
}

export const duplicateSkuError = (entries: { label: string; sku: string }[]): string | null => duplicateSkuMsg(entries)?.text ?? null

/** Variants listed twice or sharing a SKU, typed or made from the name, and a name that makes none. */
export function variantSkuCollisionMsg(variants: (string | { name: string; sku?: string | null })[], toSku: (name: string) => string): ProductMsg | null {
  const names: { label: string; sku: string }[] = []
  const entries: { label: string; sku: string }[] = []
  for (const raw of variants) {
    const name = String((typeof raw === 'object' && raw ? raw.name : raw) ?? '').trim()
    const typed = typeof raw === 'object' && raw ? raw.sku : null
    if (!name) continue
    if (!typed && !/[a-z0-9]/i.test(name)) return skuMsg('nameNeedsAlnum', `Variant name "${name}" must contain letters or numbers (it forms the SKU).`, { name })
    names.push({ label: name, sku: name })
    entries.push({ label: name, sku: typed || toSku(name) })
  }
  return duplicateSkuMsg(names) ?? duplicateSkuMsg(entries)
}

export const variantSkuCollisionError = (names: string[], toSku: (name: string) => string): string | null => variantSkuCollisionMsg(names, toSku)?.text ?? null

/** SKU already owned by ANOTHER product (or its variants / sub-variants), as a friendly message. */
export async function skuConflictMsg(
  db: Exec,
  args: { productSku?: string | null; variantSkus?: string[]; productId?: string | null }
): Promise<ProductMsg | null> {
  const variantSkus = (args.variantSkus || []).filter(Boolean)
  if (!args.productSku && variantSkus.length === 0) return null
  const { rows } = await db.query(
    `SELECT kind, sku, name FROM (
       SELECT 'product' AS kind, p.sku, p.name FROM products p
        WHERE $1::text IS NOT NULL AND p.sku = $1 AND ($3::uuid IS NULL OR p.id <> $3::uuid)
       UNION ALL
       SELECT 'variant', v.sku, p.name FROM product_variants v JOIN products p ON p.id = v.product_id
        WHERE v.sku = ANY($2::text[]) AND ($3::uuid IS NULL OR v.product_id <> $3::uuid)
       UNION ALL
       SELECT 'sub-variant', sv.sku, p.name FROM product_sub_variants sv JOIN products p ON p.id = sv.product_id
        WHERE sv.sku = ANY($2::text[]) AND ($3::uuid IS NULL OR sv.product_id <> $3::uuid)
     ) c LIMIT 1`,
    [args.productSku || null, variantSkus, args.productId ?? null]
  )
  const hit = rows?.[0]
  if (!hit) return null
  return hit.kind === 'product'
    ? skuMsg('usedByProduct', `SKU "${hit.sku}" is already used by product "${hit.name}". Use a different SKU.`, { sku: hit.sku, name: hit.name })
    : skuMsg('usedByOther', `SKU "${hit.sku}" is already used by a ${hit.kind} of "${hit.name}". Change this product's SKU or rename the variant.`, { sku: hit.sku, kind: hit.kind === 'variant' ? 'variant' : 'subVariant', name: hit.name })
}

export const skuConflictError = async (db: Exec, args: Parameters<typeof skuConflictMsg>[1]): Promise<string | null> => (await skuConflictMsg(db, args))?.text ?? null

// ── DB error → admin message ─────────────────────────────────────────────────

const dbMsg = (code: string, text: string, values?: Record<string, string | number>): ProductMsg => ({ key: `${PV}db.${code}`, values, text })

const UNIQUE_MESSAGES: Record<string, (v: string) => ProductMsg> = {
  products_sku_key: v => dbMsg('skuExists', `A product with SKU "${v}" already exists. Use a different SKU.`, { value: v }),
  products_slug_key: v => dbMsg('slugExists', `Another product already uses the URL "${v}". Change the product name slightly.`, { value: v }),
  product_variants_sku_key: v =>
    dbMsg('variantSkuExists', `Variant SKU "${v}" is already used by another variant. Change the product SKU or rename the variant.`, { value: v }),
  product_sub_variants_sku_key: v =>
    dbMsg('subVariantSkuExists', `Sub-variant SKU "${v}" is already used by another sub-variant. Rename the sub-variant.`, { value: v }),
  products_pkey: () => dbMsg('alreadySaved', 'This product was already saved. Reload the page to continue editing it.'),
}

/** Maps a Postgres error to a clear message; null when it is not a recognised DB error. */
export function friendlyProductDbMsg(err: any): ProductMsg | null {
  if (!err || typeof err !== 'object') return null
  const code: string | undefined = err.code
  const raw = String(err.message || '')
  const detail = String(err.detail || '')
  if (code === '23505' || /duplicate key/i.test(raw)) {
    const constraint: string =
      err.constraint || Object.keys(UNIQUE_MESSAGES).find(k => raw.includes(k) || detail.includes(k)) || ''
    const value = detail.match(/=\((.*)\) already exists/)?.[1] ?? ''
    const fn = UNIQUE_MESSAGES[constraint]
    if (fn) return fn(value)
    return value
      ? dbMsg('valueInUse', `"${value}" is already in use. Use a different value.`, { value })
      : dbMsg('recordExists', 'A record with these details already exists.')
  }
  if (code === '23502') {
    const column = err.column || 'unknown'
    return dbMsg('requiredMissing', `Required field "${column}" is missing.`, { column })
  }
  if (code === '23503') return dbMsg('selectionGone', 'A selected category, brand or supplier no longer exists. Re-select it and save again.')
  if (code === '22P02' || /invalid input syntax for type (uuid|numeric|integer)/i.test(raw))
    return /uuid/i.test(raw)
      ? dbMsg('selectionInvalid', 'A selected category, brand or supplier is invalid. Re-select it and save again.')
      : dbMsg('numberInvalid', 'A number field contains an invalid value. Check prices, weights and quantities.')
  if (code === '22003') return dbMsg('numberTooLarge', 'A number is too large. Check prices, weights and quantities.')
  if (code === '23514') {
    if (/digital_no_variants/.test(raw + (err.constraint || ''))) return dbMsg('digitalNoVariants', 'Digital products cannot have variants.')
    if (/cycles/.test(raw + (err.constraint || ''))) return dbMsg('cyclesPositive', 'Subscription cycle counts must be greater than 0.')
    return dbMsg('outOfRange', 'A value is outside the allowed range.')
  }
  return null
}

export const friendlyProductDbError = (err: any): string | null => friendlyProductDbMsg(err)?.text ?? null

export function productErrorMessage(err: any, fallback: string): string {
  return friendlyProductDbError(err) || (err instanceof Error && err.message) || fallback
}

/** `productErrorMessage` in the reader's language: an error that carries a `msg` (ProductValidationError,
 *  MalformedFieldError) or a recognised DB error is worded from the catalog; any other message shows as written. */
export function productErrorText(t: Parameters<typeof msgText>[0], err: any, fallback: string): string {
  const msg: ProductMsg | null = (err && typeof err === 'object' ? err.msg : null) ?? friendlyProductDbMsg(err)
  if (msg) return msgText(t, msg)
  return (err instanceof Error && err.message) || fallback
}

/** Parse a JSON form field; throws a labelled error for malformed input. */
export function parseJsonField<T>(raw: FormDataEntryValue | null, field: string, fallback: T): T {
  if (raw == null || raw === '') return fallback
  try {
    const v = JSON.parse(String(raw))
    return v ?? fallback
  } catch {
    throw new MalformedFieldError(field)
  }
}

const FIELD_CODES: Record<string, string> = {
  'uploaded images': 'uploadedImages',
  'gallery images': 'galleryImages',
  'image order': 'imageOrder',
  variants: 'variants',
  suppliers: 'suppliers',
  'images to keep': 'imagesToKeep',
  specifications: 'specifications',
  'stock assignment': 'stockAssignment',
}

export class MalformedFieldError extends Error {
  msg: ProductMsg
  constructor(field: string) {
    const text = `The form sent malformed data for "${field}". Reload the page and try again.`
    super(text)
    this.name = 'MalformedFieldError'
    this.msg = { key: `${PV}form.malformed`, values: { field: FIELD_CODES[field] ?? 'other', label: field }, text }
  }
}

export const DRAFT_NAME_PLACEHOLDER = 'Untitled draft'

/** Everything blocking publish of a create-draft (is_draft = true) straight from its stored rows. */
export async function storedProductPublishMsgs(db: Exec, productId: string): Promise<ProductMsg[]> {
  const p = (
    await db.query(
      `SELECT name, category_id, base_price, mrp, price_ex_gst, mrp_ex_gst, cost_price, gst_percentage,
              has_variants, is_digital, weight_grams, package_type, length_cm, breadth_cm, height_cm
         FROM products WHERE id = $1`,
      [productId]
    )
  ).rows[0]
  if (!p) return [{ key: `${PV}publish.notFound`, text: 'Product not found.' }]
  const errors: ProductMsg[] = []
  if (!String(p.name ?? '').trim() || p.name === DRAFT_NAME_PLACEHOLDER) errors.push({ key: 'products.errors.nameRequired', text: 'Product name is required.' })
  if (!p.category_id) errors.push({ key: 'products.errors.categoryRequired', text: 'Category is required.' })
  const gst = gstMsg(p.gst_percentage)
  if (gst) errors.push(gst)
  const hasVariants = !!p.has_variants && !p.is_digital
  let variants: ShippingVariant[] = []
  if (hasVariants) {
    const vrows = (
      await db.query(
        `SELECT id, variant_name, sku, price, mrp, price_ex_gst, mrp_ex_gst, cost_price, sub_variant_type_on,
                weight_grams, package_type, length_cm, breadth_cm, height_cm
           FROM product_variants WHERE product_id = $1 AND is_active = true ORDER BY created_at`,
        [productId]
      )
    ).rows
    const srows = (
      await db.query(
        `SELECT variant_id, sub_variant_name, price, mrp, weight_grams, package_type, length_cm, breadth_cm, height_cm
           FROM product_sub_variants WHERE product_id = $1 AND is_active = true`,
        [productId]
      )
    ).rows
    if (vrows.length === 0) errors.push({ key: 'products.errors.variantRequired', text: 'Add at least one variant, or turn off variants.' })
    variants = vrows.map((v: any) => {
      const label = v.variant_name || v.sku || ''
      const subs = srows.filter((s: any) => s.variant_id === v.id)
      if (v.sub_variant_type_on || subs.length > 0) {
        for (const s of subs)
          errors.push(...priceMsgs(productScope.subVariant(s.sub_variant_name, label), { price: s.price, mrp: s.mrp }, { requirePrice: true }))
        return { ...v, label, subVariants: subs.map((s: any) => ({ ...s, label: s.sub_variant_name })) }
      }
      errors.push(
        ...priceMsgs(
          productScope.variant(label),
          { price: v.price, mrp: v.mrp, priceExGst: v.price_ex_gst, mrpExGst: v.mrp_ex_gst, cost: v.cost_price },
          { requirePrice: true }
        )
      )
      return { ...v, label }
    })
  } else {
    errors.push(
      ...priceMsgs(
        productScope.pricing(),
        { price: p.base_price, mrp: p.mrp, priceExGst: p.price_ex_gst, mrpExGst: p.mrp_ex_gst, cost: p.cost_price },
        { requirePrice: true }
      )
    )
  }
  const ship = publishShippingMsg({ isDigital: !!p.is_digital, hasVariants, product: p, variants })
  if (ship) errors.push(ship)
  return distinctMsgs(errors)
}

export async function storedProductPublishErrors(db: Exec, productId: string): Promise<string[]> {
  return (await storedProductPublishMsgs(db, productId)).map(msgEnglish)
}

/** A publish/save problem the admin can fix (bad input, SKU/slug clash) — a 4xx, not a server fault. `msg`
 *  words it in the reader's language (see productErrorText); `message` is the English. */
export class ProductValidationError extends Error {
  msg?: ProductMsg
  constructor(message: string, options?: { cause?: unknown; msg?: ProductMsg }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined)
    this.name = 'ProductValidationError'
    this.msg = options?.msg
  }

  static from(msg: ProductMsg, cause?: unknown): ProductValidationError {
    return new ProductValidationError(msgEnglish(msg), { cause, msg })
  }
}
